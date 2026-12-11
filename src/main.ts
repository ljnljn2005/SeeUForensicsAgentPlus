/**
 * SeeU Forensics Agent Plus — Electron 主进程。
 *
 * 职责边界：
 *   - 窗口 / 托盘 / 菜单 / 单实例 / 退出编排；
 *   - 拉起并守护 dsh Host 子进程（见 host.ts），把就绪 URL 载入窗口；
 *   - 品牌化加载页与故障页（renderer/），并暴露最小只读 IPC 给页面。
 *
 * 明确不负责：dsh agent 本身的工具、模型、会话 —— 那些在 dsh 运行时里。
 */

import { app, BrowserWindow, Menu, Tray, clipboard, dialog, ipcMain, nativeImage, session, shell, type MenuItemConstructorOptions } from 'electron'
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  APP_ID,
  APP_USER_MODEL_ID,
  COLORS,
  PRODUCT_DISPLAY_NAME,
  PRODUCT_NAME,
} from './brand.js'
import { pickStaleAuthCookies } from './auth-cookies.js'
import { DshHost, type HostState } from './host.js'
import { removeExport, resolveExportFile, uniqueExportPath } from '../tools/export-dir.mjs'
import {
  describeLocalModelConfig,
  diagnoseLocalGateway,
  disableLocalModel,
  localModelConfigFile,
  previewLocalModelPatch,
  probeableLocalModel,
  readLocalModelConfig,
  testLocalGateway,
  warmupLocalGateway,
  contextWindowMismatch,
  gatewayContextReported,
  detectLocalDeploy,
  LOCAL_DEPLOY_LABELS,
  writeLocalModelConfig,
} from './local-model.js'
import { LOVELY_TOOL_SPECS, lovelyToolsView, saveLovelyToolPaths } from './lovely-tools.js'
import { mountHostEnv, mountManager, setMountLogger } from './mounts.js'
import { TOOL_PATH_SPECS, saveToolPaths, toolPathsEnv, toolPathsView } from './tool-paths.js'
import { collectEnvReport, envFixTargets, envReportMarkdown, envReportText, mcpFacts } from './env-report.js'
import { collectAppInfo, formatAppInfoText } from './app-info.js'
import { ensureBundledPluginPackages, installBundledPluginBundles } from './dsh-plugins.js'
import { bundledSkillsDir, installBundledSkills, userSkillsDir } from './skills.js'
import {
  bundledSkillNames,
  importSkillFolder,
  importSkillZip,
  listInstalledSkills,
  removeInstalledSkill,
  type ImportResult,
} from './skill-upload.js'
import {
  dshHome,
  dshRuntimeDir,
  forensicsPatchPath,
  hostLogFile,
  logDir,
  appRoot,
  preloadFile,
  rendererDir,
  shellLogFile,
  trayIconPath,
  userDataDir,
  windowIconPath,
  workspaceDir,
} from './paths.js'

type StatusPhase = 'starting' | 'ready' | 'error'

interface StatusPayload {
  readonly phase: StatusPhase
  readonly message: string
  readonly detail?: string
  readonly url?: string
}

let mainWindow: BrowserWindow | undefined
let skillsWindow: BrowserWindow | undefined
let settingsWindow: BrowserWindow | undefined
let mountsWindow: BrowserWindow | undefined
let tray: Tray | undefined
let host: DshHost | undefined
let quitting = false
let appOrigin: string | undefined
let lastStatus: StatusPayload = { phase: 'starting', message: '正在启动取证运行时…' }

// ── 外壳日志 ────────────────────────────────────────────────────────────────

function appExportDir(): string {
  const custom = process.env.SEEU_EXPORT_DIR
  if (custom && custom.trim()) return custom.trim()
  return join(app.getPath('downloads'), 'seeu-exports')
}

function logShell(message: string): void {
  try {
    mkdirSync(logDir(), { recursive: true })
    appendFileSync(shellLogFile(), `[${new Date().toISOString()}] ${message}\n`, 'utf8')
  } catch {
    // 日志失败不能影响主流程
  }
}

// 镜像挂载模块的日志走同一份 shell 日志。
setMountLogger(logShell)

function errorDetail(error: unknown): string | undefined {
  if (error === undefined || error === null) return undefined
  if (error instanceof Error) {
    const extra = (error as Error & { diagnostic?: string }).diagnostic
    return extra ?? error.message
  }
  return String(error)
}

// ── 状态广播 ────────────────────────────────────────────────────────────────

function setStatus(next: StatusPayload): void {
  lastStatus = next
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('seeu:status', lastStatus)
  }
}

function broadcastStatus(contents: Electron.WebContents): void {
  if (!contents.isDestroyed()) contents.send('seeu:status', lastStatus)
}

// ── 页面装载 ────────────────────────────────────────────────────────────────

/**
 * 页面装载失败（常见 ERR_ABORTED：上一次导航被新导航打断）不应抛到未处理拒绝里，
 * 否则会在主进程刷 UnhandledPromiseRejectionWarning 并掩盖真正的启动错误。
 */
async function loadPage(win: BrowserWindow, target: string): Promise<boolean> {
  try {
    await win.loadFile(target)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code
    if (code !== 'ERR_ABORTED') logShell(`load ${target} failed: ${String(error)}`)
    return false
  }
}

async function showLoadingPage(): Promise<void> {
  if (mainWindow === undefined || mainWindow.isDestroyed()) return
  const loading = join(rendererDir(), 'loading.html')
  if (!existsSync(loading)) return
  await loadPage(mainWindow, loading)
}

async function showErrorPage(message: string, detail?: string): Promise<void> {
  setStatus({ phase: 'error', message, ...(detail === undefined ? {} : { detail }) })
  if (mainWindow === undefined || mainWindow.isDestroyed()) return
  const errorPage = join(rendererDir(), 'error.html')
  if (!existsSync(errorPage)) {
    // 兜底：没有错误页时把错误塞进窗口标题，日志里可查。
    mainWindow.setTitle(`${PRODUCT_NAME} — 启动失败`)
    return
  }
  await loadPage(mainWindow, errorPage)
}

// ── dsh Host 生命周期 ───────────────────────────────────────────────────────

/**
 * 已配置本地模型时，启动阶段先做一次短超时连通性探测。
 * 目的：本地网关没开时不要等到用户发第一条消息才报错——先在日志和加载页里说清楚。
 * 探测失败不阻塞启动（仍可以继续用官方模型），只更新提示。
 *
 * 结果会缓存到 `localModelProbeState`，供托盘 tooltip、菜单「本地模型状态…」和
 * 设置窗口显示；`reason = 'manual'` 时（用户主动点重新探测）不改加载页状态。
 */
interface LocalModelProbeState {
  readonly ok: boolean
  readonly baseURL: string
  readonly models: string[]
  /** 配置里写了、但网关 /v1/models 没返回的模型 id（通常是模型改名或抄错）。 */
  readonly missing?: string[]
  /** 配置的上下文窗口超过网关自报能力时给出两者数值。 */
  readonly mismatch?: { configured: number; gateway: number }
  /** 网关 /v1/models 没有自报任何上下文窗口（Ollama 等）时为 true：窗口只能按模型文档手填。 */
  readonly noContextWindow?: boolean
  /** 网关 /v1/models 的往返毫秒数（启动探测一次，用于判断本机部署是否在线）。 */
  readonly latencyMs?: number
  /** 由模型 id 推断出的本机部署类型。 */
  readonly deploy?: 'spark-single' | 'spark-dual'
  readonly error?: string
  readonly at: string
}

let localModelProbeState: LocalModelProbeState | undefined

function modelStatusLabel(): string {
  if (localModelProbeState === undefined) return '官方模型'
  if (localModelProbeState.ok) {
    const first = localModelProbeState.models[0]
    return first === undefined ? '本地模型（网关已连通）' : `本地模型 ${first}`
  }
  return '本地网关未连通（当前用官方模型）'
}

/** 托盘提示与菜单是外壳里唯一常驻的「我现在用哪个模型」提示位。 */
function refreshModelIndicators(): void {
  if (tray === undefined) return
  try {
    tray.setToolTip(`${PRODUCT_NAME} · ${modelStatusLabel()}`)
  } catch {
    // 托盘已销毁时忽略
  }
}

async function probeLocalModelGateway(reason: 'startup' | 'manual' = 'startup'): Promise<LocalModelProbeState | undefined> {
  const target = probeableLocalModel()
  if (target === undefined) {
    localModelProbeState = undefined
    refreshModelIndicators()
    broadcastLocalModelProbe()
    if (reason === 'manual') logShell('local model probe: 未配置本地模型，跳过')
    return undefined
  }
  const { baseURL, apiKey } = target
  try {
    const probeStartedAt = Date.now()
    const probe = await testLocalGateway({ baseURL, apiKey, timeoutMs: 4000 })
    const latencyMs = Math.max(0, Date.now() - probeStartedAt)
    const ids = (probe.models ?? []).map((item) => item.id ?? item.name ?? '').filter(Boolean)
    const deploy = detectLocalDeploy(probe.models)
    const missing = target.models.filter((id) => !ids.includes(id))
    const mismatch = contextWindowMismatch(target.contextWindow, target.models, probe.models)
    const noContextWindow = probe.ok && ids.length > 0 && !gatewayContextReported(probe.models)
    localModelProbeState = probe.ok
      ? {
          ok: true,
          baseURL,
          models: ids,
          ...(missing.length === 0 ? {} : { missing }),
          ...(mismatch === null ? {} : { mismatch }),
          ...(noContextWindow ? { noContextWindow: true } : {}),
          latencyMs,
          ...(deploy === undefined ? {} : { deploy }),
          at: new Date().toISOString(),
        }
      : { ok: false, baseURL, models: [], ...(probe.error === undefined ? {} : { error: probe.error }), at: new Date().toISOString() }
    refreshModelIndicators()
    broadcastLocalModelProbe()
    if (probe.ok) {
      logShell(`local model probe: ${baseURL} 可用（${ids.join(', ') || '网关未返回模型列表'}）· ${latencyMs} ms${deploy === undefined ? '' : ' · ' + LOCAL_DEPLOY_LABELS[deploy]}`)
      if (missing.length > 0) {
        logShell(`local model probe: 配置的模型 ${missing.join(', ')} 不在网关列表里（网关有：${ids.join(', ')}）`)
      }
      if (mismatch !== null) {
        logShell(`local model probe: 配置的上下文窗口 ${mismatch.configured} 超过网关自报的 ${mismatch.gateway}，超出部分请求会被拒`)
      }
      if (noContextWindow) {
        logShell(`local model probe: 网关没有自报上下文窗口（只有模型 id），按配置的 ${target.contextWindow} 使用，模型实际窗口更小会报 400`)
      }
      return localModelProbeState
    }
    logShell(`local model probe: ${baseURL} 不可用 → ${probe.error ?? '未知错误'}`)
    if (reason === 'startup' && lastStatus.phase === 'starting') {
      setStatus({ phase: 'starting', message: '本地模型网关暂未连通，先用官方模型启动…' })
    }
    return localModelProbeState
  } catch (error) {
    logShell(`local model probe 异常: ${errorDetail(error) ?? error}`)
    return undefined
  }
}

/** 把探测结果推给所有窗口：设置窗口可能在探测完成前就已经打开。 */
function broadcastLocalModelProbe(): void {
  const payload = localModelProbeState ?? null
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('seeu:local-model:probe', payload)
  }
}

/** 工具 → 本地模型状态…：把配置文件、探测地址/时间/结果一次讲清楚。 */
function showLocalModelStatus(): void {
  const view = describeLocalModelConfig()
  const probe = localModelProbeState
  const lines: string[] = [`配置文件：${view.path}${view.exists ? '' : '（不存在）'}`]
  if (view.error !== undefined) lines.push(`配置错误：${view.error}`)
  if (probe === undefined) {
    lines.push('启动探测：未配置本地模型（使用官方模型）')
  } else {
    lines.push(
      `启动探测：${probe.ok ? `可用 · ${probe.models.join(', ') || '网关未返回模型列表'}` : `不可用 · ${probe.error ?? '未知错误'}`}`,
      `探测地址：${probe.baseURL}`,
      `探测时间：${probe.at}`,
    )
  }
  lines.push('', '修改配置：工具 → 本地模型设置…（保存后需重启应用才生效）')
  const canProbe = probe !== undefined
  const buttons = canProbe ? ['重新探测', '关闭'] : ['关闭']
  void dialog
    .showMessageBox({
      type: probe?.ok === true ? 'info' : 'warning',
      title: '本地模型状态',
      message: modelStatusLabel(),
      detail: lines.join('\n'),
      buttons,
      defaultId: buttons.length - 1,
      cancelId: buttons.length - 1,
    })
    .then((result) => {
      if (result.response === 0 && canProbe) {
        void probeLocalModelGateway('manual').then(() => {
          showLocalModelStatus()
        })
      }
    })
}

async function startHost(): Promise<void> {
  if (host !== undefined) await host.stop()
  await showLoadingPage()
  setStatus({ phase: 'starting', message: '正在启动取证运行时…' })
  const skills = installBundledSkills(app.getVersion())
  logShell(
    `skills: ${skills.skills.length} 个（${skills.skills.join(', ') || '无'}）→ ${skills.dir}${skills.changed ? ' [已更新]' : ' [无变化]'}`,
  )
  logShell(`start host: runtime=${dshRuntimeDir()} home=${dshHome()} patch=${forensicsPatchPath()}`)
  // 随包 dsh 插件：把 bundles 补进 <DSH_HOME>/profiles/web/package.json（离线、无需 npm）。
  const dshPlugins = process.env.SEEU_DISABLE_DSH_PLUGINS === '1'
    ? { added: [], missing: [], changed: false, manifestPath: '(disabled)' }
    : installBundledPluginBundles()
  logShell(
    `dsh plugins: ${dshPlugins.added.length > 0 ? `已补 ${dshPlugins.added.join(', ')}` : '已就绪'}` +
      `${dshPlugins.missing.length > 0 ? `；缺少 ${dshPlugins.missing.join(', ')}` : ''}` +
      `${dshPlugins.error !== undefined ? `；错误 ${dshPlugins.error}` : ''} → ${dshPlugins.manifestPath}`,
  )
  // dsh 从 profile 目录导入插件行，插件包必须真在 <profile>/node_modules 里（只写 bundles 不够）。
  if (process.env.SEEU_DISABLE_DSH_PLUGINS === '1') {
    logShell('dsh plugins: 插件包复制已禁用（SEEU_DISABLE_DSH_PLUGINS=1）')
  } else {
    const dshPackages = ensureBundledPluginPackages(app.getVersion())
    logShell(
      `dsh plugins: 插件包 ${dshPackages.packages.length} 个${dshPackages.changed ? `（已复制 ${dshPackages.copied} 个` : '（已就绪'}` +
        `${dshPackages.removed.length > 0 ? `，清理 ${dshPackages.removed.length} 个旧包` : ''}` +
        `${dshPackages.missing.length > 0 ? `；缺少（必需） ${dshPackages.missing.join(', ')}` : ''}` +
        `${dshPackages.optionalMissing.length > 0 ? `；可选缺包 ${dshPackages.optionalMissing.length} 个（运行时由宿主提供）` : ''}` +
        `${dshPackages.error !== undefined ? `；错误 ${dshPackages.error}` : ''} → ${dshPackages.targetRoot}`,
    )
  }
  void probeLocalModelGateway()

  // 外部取证工具路径：设置窗口里改，随会话以 SEEU_TOOL_<ID> 环境变量下发（不存在的跳过）。
  const extraToolEnv = toolPathsEnv(process.env)
  logShell(`tool paths: 向会话注入 ${Object.keys(extraToolEnv).length} 个外部工具路径：${Object.keys(extraToolEnv).join(', ') || '（无）'}`)
  // SeeU 内置 MCP（stdio）：把索引列表/链路体检暴露成 AI 可调用工具。
  // 打包后 server.mjs 在 app.asar.unpacked 下；用 Electron 自带的 node 运行（ELECTRON_RUN_AS_NODE）。
  const seeuMcpDir = app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'tools', 'seeu-mcp')
    : join(appRoot(), 'tools', 'seeu-mcp')
  const seeuMcpEnv: NodeJS.ProcessEnv = {
    SEEU_MCP_NODE: process.execPath,
    SEEU_MCP_SERVER: join(seeuMcpDir, 'server.mjs'),
  }
  logShell(`seeu mcp: ${seeuMcpEnv.SEEU_MCP_SERVER}`)
  const next = new DshHost({ env: { ...mountHostEnv(), ...extraToolEnv, ...seeuMcpEnv, SEEU_EXPORT_DIR: appExportDir() } })
  host = next
  next.on('state', (state: HostState) => {
    if (state.phase === 'ready') {
      appOrigin = state.origin
      logShell(`host ready: ${state.url}`)
      setStatus({ phase: 'ready', message: '运行时已就绪', url: state.url })
      if (mainWindow !== undefined && !mainWindow.isDestroyed()) {
        const target = mainWindow
        void pruneStaleAuthCookies(state.url).finally(() => {
          if (!target.isDestroyed()) void target.loadURL(state.url)
        })
      }
    }
  })
  next.on('exit', ({ code, signal }: { code: number | null; signal: NodeJS.Signals | null }) => {
    if (quitting || next.stoppingFlag) return
    const detail = [`dsh host 意外退出 code=${String(code)} signal=${String(signal)}`, next.stderr].filter(Boolean).join('\n\n')
    logShell('host exited unexpectedly')
    void showErrorPage('取证运行时意外退出', detail)
  })

  try {
    await next.start()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    logShell(`startHost failed: ${message}`)
    await showErrorPage('取证运行时启动失败', errorDetail(error))
  }
}

/**
 * 127.0.0.1 的 cookie 不区分端口：外壳每次用新端口启动都会多一条 dsh-auth-<hash>。
 * 累积到 16 KB 后 dsh 的 Node HTTP 服务会直接回 431，首页永远白屏；加载首页前清掉非当前端口的旧 cookie。
 */
async function pruneStaleAuthCookies(url: string): Promise<void> {
  try {
    const { hostname, port } = new URL(url)
    const origin = `${hostname}:${port}`
    const cookies = await session.defaultSession.cookies.get({ domain: hostname })
    const stale = pickStaleAuthCookies(cookies, origin)
    for (const name of stale) await session.defaultSession.cookies.remove(`http://${hostname}/`, name)
    logShell(`auth cookies: 检查到 ${cookies.length} 条，清理 ${stale.length} 个旧端口的 dsh-auth cookie（127.0.0.1 不区分端口，攒多了会让首页 431）`)
  } catch (error) {
    logShell(`auth cookies: 清理失败（忽略）${error instanceof Error ? error.message : String(error)}`)
  }
}

async function retryHost(): Promise<void> {
  if (quitting) return
  logShell('retry requested')
  if (host !== undefined) await host.stop()
  host = undefined
  appOrigin = undefined
  await startHost()
}

async function requestQuit(): Promise<void> {
  if (quitting) return
  quitting = true
  logShell('quit requested')
  try {
    // 挂载点是 CLI 进程内的资源：先释放，再停 dsh。
    await mountManager.dispose()
  } catch (error) {
    logShell(`mounts dispose failed: ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    if (host !== undefined) await host.stop()
  } finally {
    host = undefined
    app.quit()
  }
}

// ── 窗口 / 托盘 / 菜单 ──────────────────────────────────────────────────────

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    backgroundColor: COLORS.background,
    title: PRODUCT_NAME,
    // 菜单栏常显（设置/镜像挂载/技能都在里面），不要让用户记快捷键或按 Alt。
    autoHideMenuBar: false,
    icon: existsSync(windowIconPath()) ? windowIconPath() : undefined,
    webPreferences: {
      preload: preloadFile(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webviewTag: false,
    },
  })

  win.once('ready-to-show', () => win.show())
  win.setMenuBarVisibility(true)

  // dsh Web UI 的 document.title 来自官方客户端包（"DeepSeek Harness"），页面加载后
  // 会把窗口标题改写掉。这里拦截标题变更，让任务栏/标题栏始终显示本产品名。
  win.on('page-title-updated', (event) => {
    event.preventDefault()
    win.setTitle(PRODUCT_NAME)
  })

  // 桌面版习惯：关闭窗口=最小化到托盘，真正退出走托盘/菜单。
  win.on('close', (event) => {
    if (quitting) return
    event.preventDefault()
    win.hide()
  })

  win.webContents.on('did-finish-load', () => broadcastStatus(win.webContents))

  // 外部链接一律交给系统浏览器，窗口内不允许新开窗口。
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    const allowed = url.startsWith('file://') || (appOrigin !== undefined && url.startsWith(appOrigin))
    if (allowed) return
    event.preventDefault()
    if (/^https?:/i.test(url)) void shell.openExternal(url)
  })

  win.webContents.on('render-process-gone', (_event, details) => {
    logShell(`renderer gone: ${details.reason}`)
    if (!quitting) void showErrorPage('界面进程异常退出', `reason=${details.reason} exitCode=${String(details.exitCode)}`)
  })

  void showLoadingPage()
  return win
}

function focusMainWindow(): void {
  if (mainWindow === undefined || mainWindow.isDestroyed()) {
    mainWindow = createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

/**
 * 本地模型设置窗口：只读写 `<userData>/local-model.json`，保存后重启生效。
 * 用独立窗口而不是 dsh 设置页，是因为同一服务行的 settings 写入会被 overlay
 * 覆盖并硬拒（`Configuration for "<id>" is overridden by …`）。
 */
function openLocalModelSettings(): void {
  if (settingsWindow !== undefined && !settingsWindow.isDestroyed()) {
    settingsWindow.focus()
    return
  }
  settingsWindow = new BrowserWindow({
    width: 700,
    height: 780,
    minWidth: 560,
    minHeight: 520,
    title: '本地模型设置',
    parent: mainWindow === undefined || mainWindow.isDestroyed() ? undefined : mainWindow,
    modal: false,
    show: false,
    backgroundColor: COLORS.background,
    icon: existsSync(windowIconPath()) ? windowIconPath() : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadFile(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  settingsWindow.once('ready-to-show', () => settingsWindow?.show())
  settingsWindow.on('closed', () => { settingsWindow = undefined })
  void settingsWindow.loadFile(join(rendererDir(), 'local-model.html'))
}

function createTray(): void {
  const icon = trayIconPath()
  if (!existsSync(icon)) {
    logShell(`tray icon missing: ${icon}`)
    return
  }
  try {
    tray = new Tray(nativeImage.createFromPath(icon))
    tray.setToolTip(`${PRODUCT_NAME} · ${modelStatusLabel()}`)
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示主窗口', click: () => focusMainWindow() },
      { type: 'separator' },
      { label: '打开取证工作区', click: () => void shell.openPath(workspaceDir()) },
      { label: '打开日志目录', click: () => void shell.openPath(logDir()) },
      { label: '本地模型设置…', click: () => openLocalModelSettings() },
      { label: '本地模型状态…', click: () => showLocalModelStatus() },
      { label: '镜像挂载…', click: () => openMountsWindow() },
      { type: 'separator' },
      { label: '退出', click: () => void requestQuit() },
    ]))
    tray.on('click', () => focusMainWindow())
  } catch (error) {
    logShell(`tray create failed: ${String(error)}`)
  }
}

// ── 技能上传 / 管理 ─────────────────────────────────────────────────────────
//
// 入口：应用菜单「技能」与技能管理器窗口。导入的 ZIP/文件夹经 skill-upload.ts
// 校验（SKILL.md + frontmatter + 路径消毒）后写入 `<DSH_HOME>/skills/<name>`；
// dsh-skill-filesystem 默认 watch=true，写入即失效重扫，新会话立即可见。

function skillsImportOptions(overwrite?: boolean) {
  return {
    userSkillsDir: userSkillsDir(),
    bundledNames: bundledSkillNames(bundledSkillsDir()),
    ...(overwrite === undefined ? {} : { overwrite }),
  }
}

/** 菜单直导：选文件夹 → 安装 → 弹结果。 */
async function importSkillFromFolderDialog(): Promise<void> {
  const win = mainWindow !== undefined && !mainWindow.isDestroyed() ? mainWindow : undefined
  const picked = await dialog.showOpenDialog({
    ...(win === undefined ? {} : { parent: win }),
    title: '选择技能文件夹（含 SKILL.md）',
    properties: ['openDirectory'],
  })
  if (picked.canceled || picked.filePaths.length === 0) return
  const result = importSkillFolder(picked.filePaths[0], skillsImportOptions())
  await reportImportResult(result, async () => {
    // 同名用户技能：询问是否覆盖
    const answer = await dialog.showMessageBox({
      type: 'question',
      title: '覆盖技能',
      message: result.message ?? '同名技能已存在',
      buttons: ['覆盖', '取消'],
      defaultId: 0,
      cancelId: 1,
    })
    if (answer.response === 0) {
      const retry = importSkillFolder(picked.filePaths[0], skillsImportOptions(true))
      await reportImportResult(retry)
    }
  })
}

/** 菜单直导：选 ZIP → 安装 → 弹结果。 */
async function importSkillFromZipDialog(): Promise<void> {
  const win = mainWindow !== undefined && !mainWindow.isDestroyed() ? mainWindow : undefined
  const picked = await dialog.showOpenDialog({
    ...(win === undefined ? {} : { parent: win }),
    title: '选择技能 ZIP 包',
    filters: [{ name: '技能包', extensions: ['zip'] }],
    properties: ['openFile'],
  })
  if (picked.canceled || picked.filePaths.length === 0) return
  const result = importSkillZip(picked.filePaths[0], skillsImportOptions())
  await reportImportResult(result, async () => {
    const answer = await dialog.showMessageBox({
      type: 'question',
      title: '覆盖技能',
      message: result.message ?? '同名技能已存在',
      buttons: ['覆盖', '取消'],
      defaultId: 0,
      cancelId: 1,
    })
    if (answer.response === 0) {
      const retry = importSkillZip(picked.filePaths[0], skillsImportOptions(true))
      await reportImportResult(retry)
    }
  })
}

async function reportImportResult(result: ImportResult, onAlreadyExists?: () => Promise<void>): Promise<void> {
  if (result.ok && result.skill !== undefined) {
    logShell(`skill imported: ${result.skill.name} (${String(result.skill.files)} files)`)
    await dialog.showMessageBox({
      type: 'info',
      title: '技能已导入',
      message: `技能 "${result.skill.name}" 已安装`,
      detail: `共 ${String(result.skill.files)} 个文件。新会话立即可用；进行中的会话在下一次检索技能时也会发现它。`,
      buttons: ['确定'],
    })
    broadcastSkillsChanged()
    return
  }
  if (result.code === 'alreadyExists' && onAlreadyExists !== undefined) {
    await onAlreadyExists()
    return
  }
  logShell(`skill import failed: ${result.code ?? ''} ${result.message ?? ''}`)
  await dialog.showMessageBox({
    type: 'warning',
    title: '技能导入失败',
    message: result.message ?? '未知错误',
    buttons: ['确定'],
  })
}

/** 技能变化后通知管理器窗口刷新。 */
function broadcastSkillsChanged(): void {
  if (skillsWindow !== undefined && !skillsWindow.isDestroyed()) {
    skillsWindow.webContents.send('seeu:skills-changed')
  }
}

function openSkillsWindow(): void {
  if (skillsWindow !== undefined && !skillsWindow.isDestroyed()) {
    skillsWindow.focus()
    return
  }
  const win = new BrowserWindow({
    width: 820,
    height: 660,
    minWidth: 640,
    minHeight: 480,
    backgroundColor: COLORS.background,
    title: `${PRODUCT_NAME} — 技能管理器`,
    icon: existsSync(windowIconPath()) ? windowIconPath() : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadFile(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })
  skillsWindow = win
  win.on('closed', () => { skillsWindow = undefined })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  void win.loadFile(join(rendererDir(), 'skills.html'))
}

/**
 * 镜像挂载窗口：把取证镜像（E01/RAW/VMDK…）通过 LovelyCarve CLI 挂成只读盘符。
 * 挂载点只在 CLI 进程存活期间有效，所以窗口只负责“让用户操作”，
 * 常驻进程与清单都在主进程的 mountManager 里。
 */
function openMountsWindow(): void {
  if (mountsWindow !== undefined && !mountsWindow.isDestroyed()) {
    mountsWindow.focus()
    return
  }
  const win = new BrowserWindow({
    width: 820,
    height: 760,
    minWidth: 640,
    minHeight: 520,
    backgroundColor: COLORS.background,
    title: `${PRODUCT_NAME} — 镜像挂载`,
    icon: existsSync(windowIconPath()) ? windowIconPath() : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadFile(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })
  mountsWindow = win
  win.on('closed', () => { mountsWindow = undefined })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  void win.loadFile(join(rendererDir(), 'mounts.html'))
}

function showAbout(): void {  void dialog.showMessageBox({
    type: 'info',
    title: `关于 ${PRODUCT_NAME}`,
    message: `${PRODUCT_NAME}（${PRODUCT_DISPLAY_NAME}）`,
    detail: [
      `版本：${app.getVersion()}`,
      `应用 ID：${APP_ID}`,
      `Electron：${process.versions.electron}`,
      `Chromium：${process.versions.chrome}`,
      `Node：${process.versions.node}`,
      `运行时：@deepseek-ai/dsh（web profile + 取证 overlay）`,
      `本地模型：${modelStatusLabel()}`,
      `DSH_HOME：${dshHome()}`,
      `工作区：${workspaceDir()}`,
    ].join('\n'),
    buttons: ['确定'],
  })
}

function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        { label: '打开取证工作区', click: () => void shell.openPath(workspaceDir()) },
        { label: '打开日志目录', click: () => void shell.openPath(logDir()) },
        { type: 'separator' },
        { label: '退出', accelerator: 'Alt+F4', click: () => void requestQuit() },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载界面' },
        { role: 'forceReload', label: '强制重新加载' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'toggleDevTools', label: '开发者工具' },
      ],
    },
    {
      label: '技能',
      submenu: [
        { label: '技能管理器…', accelerator: 'Ctrl+Shift+S', click: () => openSkillsWindow() },
        { type: 'separator' },
        { label: '导入技能包（文件夹）…', click: () => void importSkillFromFolderDialog() },
        { label: '导入技能包（ZIP）…', click: () => void importSkillFromZipDialog() },
        { type: 'separator' },
        { label: '打开技能目录', click: () => void shell.openPath(userSkillsDir()) },
      ],
    },
    {
      label: '工具',
      submenu: [
        { label: '本地模型设置…', click: () => openLocalModelSettings() },
        { label: '本地模型状态…', click: () => showLocalModelStatus() },
        { label: '镜像挂载…', accelerator: 'Ctrl+Shift+M', click: () => openMountsWindow() },
        { label: '重新探测本地网关', click: () => { void probeLocalModelGateway('manual').then(() => { showLocalModelStatus() }) } },
        { type: 'separator' },
        { label: '打开配置文件目录', click: () => void shell.openPath(userDataDir()) },
      ],
    },
    {
      // 一级「设置」菜单：设置/镜像/技能都在这里，不用记快捷键。
      label: '设置',
      submenu: [
        { label: '本地模型与工具路径…', accelerator: 'Ctrl+,', click: () => openLocalModelSettings() },
        { label: '镜像挂载…', accelerator: 'Ctrl+Shift+M', click: () => openMountsWindow() },
        { label: '技能管理器…', accelerator: 'Ctrl+Shift+S', click: () => openSkillsWindow() },
        { type: 'separator' },
        { label: '本地模型状态…', click: () => showLocalModelStatus() },
        { label: '重新探测本地网关', click: () => { void probeLocalModelGateway('manual').then(() => { showLocalModelStatus() }) } },
        { type: 'separator' },
        { label: '打开配置文件目录', click: () => void shell.openPath(userDataDir()) },
        { label: '打开日志目录', click: () => void shell.openPath(logDir()) },
      ],
    },
    {
      label: '帮助',
      submenu: [
        { label: `关于 ${PRODUCT_NAME}`, click: () => showAbout() },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// ── IPC ────────────────────────────────────────────────────────────────────

function registerIpc(): void {
  ipcMain.handle('seeu:clipboard:write', (_event, text: unknown) => {
    clipboard.writeText(String(text ?? ''))
    return true
  })
  // 面板导出的落盘（CSV 等）：默认存到 <下载>/seeu-exports，SEEU_EXPORT_DIR 可覆盖（e2e 用）。
  ipcMain.handle('seeu:exports:dir', () => ({ dir: appExportDir() }))

  const exportsEnv = () => ({ ...process.env, SEEU_EXPORT_DIR: appExportDir() })

  ipcMain.handle('seeu:exports:open-file', async (_event, name: unknown) => {
    const hit = resolveExportFile(exportsEnv(), name)
    if (!hit.ok) return { ok: false, error: hit.error }
    try {
      const error = await shell.openPath(hit.path)
      return error ? { ok: false, path: hit.path, error } : { ok: true, path: hit.path }
    } catch (error) {
      return { ok: false, error: errorDetail(error) }
    }
  })

  ipcMain.handle('seeu:exports:remove', (_event, name: unknown) => {
    const result = removeExport(exportsEnv(), name)
    if (result.ok) logShell(`export removed: ${result.removed}`)
    return result
  })

  ipcMain.handle('seeu:exports:open', async () => {
    const dir = appExportDir()
    try {
      mkdirSync(dir, { recursive: true })
      const error = await shell.openPath(dir)
      return error ? { ok: false, path: dir, error } : { ok: true, path: dir }
    } catch (error) {
      return { ok: false, path: dir, error: errorDetail(error) }
    }
  })

  ipcMain.handle('seeu:file:save-export', (_event, input: unknown) => {
    const payload = input as { name?: unknown; text?: unknown } | null
    const text = typeof payload?.text === 'string' ? payload.text : ''
    if (!text) return { ok: false, error: '导出内容为空' }
    const dir = process.env.SEEU_EXPORT_DIR || join(app.getPath('downloads'), 'seeu-exports')
    const rawName = typeof payload?.name === 'string' && payload.name.trim() ? payload.name.trim() : 'seeu-export.csv'
    const safeName = rawName.replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 120) || 'seeu-export.csv'
    try {
      mkdirSync(dir, { recursive: true })
      const target = uniqueExportPath(dir, safeName)
      writeFileSync(target, text, 'utf8')
      return { ok: true, path: target, bytes: Buffer.byteLength(text, 'utf8') }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
  ipcMain.handle('seeu:info', () => ({
    productName: PRODUCT_NAME,
    displayName: PRODUCT_DISPLAY_NAME,
    appId: APP_ID,
    version: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    dshHome: dshHome(),
    workspace: workspaceDir(),
    logs: logDir(),
    patch: forensicsPatchPath(),
    hostLog: hostLogFile(),
  }))
  ipcMain.on('seeu:retry', () => { void retryHost() })
  ipcMain.on('seeu:open-logs', () => { void shell.openPath(logDir()) })
  ipcMain.on('seeu:open-workspace', () => { void shell.openPath(workspaceDir()) })
  ipcMain.on('seeu:quit', () => { void requestQuit() })

  // ── 技能管理 IPC（供技能管理器页面调用；文件选择仍在主进程弹原生对话框）──
  ipcMain.handle('seeu:skills:list', () => listInstalledSkills(userSkillsDir(), bundledSkillsDir()))
  ipcMain.handle('seeu:skills:import-folder', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const picked = await dialog.showOpenDialog({
      ...(win === null ? {} : { parent: win }),
      title: '选择技能文件夹（含 SKILL.md）',
      properties: ['openDirectory'],
    })
    if (picked.canceled || picked.filePaths.length === 0) return { ok: false, code: 'cancelled' } satisfies ImportResult
    const result = importSkillFolder(picked.filePaths[0], skillsImportOptions())
    if (result.ok) { logShell(`skill imported: ${result.skill?.name ?? ''}`); broadcastSkillsChanged() }
    return { ...result, sourcePath: picked.filePaths[0] }
  })
  ipcMain.handle('seeu:skills:import-zip', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const picked = await dialog.showOpenDialog({
      ...(win === null ? {} : { parent: win }),
      title: '选择技能 ZIP 包',
      filters: [{ name: '技能包', extensions: ['zip'] }],
      properties: ['openFile'],
    })
    if (picked.canceled || picked.filePaths.length === 0) return { ok: false, code: 'cancelled' } satisfies ImportResult
    const result = importSkillZip(picked.filePaths[0], skillsImportOptions())
    if (result.ok) { logShell(`skill imported: ${result.skill?.name ?? ''}`); broadcastSkillsChanged() }
    return { ...result, sourcePath: picked.filePaths[0] }
  })
  // 管理器确认覆盖后走这里。
  ipcMain.handle('seeu:skills:import-folder-overwrite', async (_event, folder: string) => {
    if (typeof folder !== 'string' || folder === '') return { ok: false, code: 'notFound' } satisfies ImportResult
    const result = importSkillFolder(folder, skillsImportOptions(true))
    if (result.ok) { logShell(`skill imported(overwrite): ${result.skill?.name ?? ''}`); broadcastSkillsChanged() }
    return result
  })
  ipcMain.handle('seeu:skills:import-zip-overwrite', async (_event, zipPath: string) => {
    if (typeof zipPath !== 'string' || zipPath === '') return { ok: false, code: 'notFound' } satisfies ImportResult
    const result = importSkillZip(zipPath, skillsImportOptions(true))
    if (result.ok) { logShell(`skill imported(overwrite): ${result.skill?.name ?? ''}`); broadcastSkillsChanged() }
    return result
  })
  ipcMain.handle('seeu:skills:remove', (_event, name: string) => {
    const result = removeInstalledSkill(userSkillsDir(), String(name), bundledSkillNames(bundledSkillsDir()))
    if (result.ok) { logShell(`skill removed: ${name}`); broadcastSkillsChanged() }
    return result
  })
  ipcMain.on('seeu:skills:open-dir', () => { void shell.openPath(userSkillsDir()) })

  ipcMain.on('seeu:open-settings', () => { openLocalModelSettings() })
  ipcMain.on('seeu:open-mounts', () => { openMountsWindow() })
  ipcMain.on('seeu:open-skills', () => { openSkillsWindow() })


// P1-4：IPC 调用方校验。页面（含任何被加载进窗口的远端内容）都能调用 preload 暴露的 IPC，
// 而模型配置里含 apiKey、挂载/工具路径能读写本机文件，因此必须先确认调用窗口是外壳自己的窗口。
// 除了窗口 ID，还要校验「发起调用的页面」是本机外壳页面：file://（内置设置/加载页）或回环 http。
// 这样可以挡住被加载进窗口的远端页面/iframe 借 preload 调用敏感 IPC。
function isTrustedPageUrl(raw: string): boolean {
  if (!raw) return false
  try {
    const url = new URL(raw)
    if (url.protocol === 'file:') return true
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '::1' || url.hostname === '[::1]'
  } catch { return false }
}
function senderPageUrl(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): string {
  try { return event.senderFrame?.url ?? event.sender.getURL() ?? '' } catch { return '' }
}
function assertWindowSender(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent, win: BrowserWindow | undefined, label: string): void {
  if (win === undefined || win.isDestroyed() || event.sender.id !== win.webContents.id) {
    throw new Error(`${label}：调用方不是外壳窗口，已拒绝`)
  }
  if (!isTrustedPageUrl(senderPageUrl(event))) {
    throw new Error(`${label}：调用页面不是本机外壳页面，已拒绝`)
  }
}
function assertShellSender(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): void {
  const trusted = [mainWindow, settingsWindow].filter((w): w is BrowserWindow => w !== undefined && !w.isDestroyed())
  if (!trusted.some((w) => w.webContents.id === event.sender.id)) {
    throw new Error('该操作只允许在外壳主窗口/设置窗口执行，已拒绝')
  }
  if (!isTrustedPageUrl(senderPageUrl(event))) {
    throw new Error('调用页面不是本机外壳页面，已拒绝')
  }
}

  // 本地模型设置窗口。配置文件存在时以文件为准（生产路径）；
  // 只在 SEEU_LOCAL_MODEL_JSON 注入、没有文件时（开发/联调）也返回生效配置，
  // 否则欢迎页的「本地模型」chip 会看不到当前正在跑的路由。
  ipcMain.handle('seeu:local-model:get', (event) => {
    assertShellSender(event)
    const view = describeLocalModelConfig()
    const probe = localModelProbeState ?? null
    // 只有设置窗口需要编辑 apiKey；主窗口（甚至渲染页里的任何脚本）拿到的配置一律去掉密钥。
    const isSettings = settingsWindow !== undefined && !settingsWindow.isDestroyed() && event.sender.id === settingsWindow.webContents.id
    const redactConfig = (config: Record<string, unknown> | undefined) => {
      if (!config) return config
      const { apiKey, ...rest } = config
      return { ...rest, hasApiKey: Boolean(apiKey) }
    }
    const redact = (v: typeof view) => {
      if (isSettings || !v.config) return v
      return { ...v, config: redactConfig(v.config as Record<string, unknown>) }
    }
    if (view.exists) return { ...redact(view), probe }
    try {
      const inline = readLocalModelConfig()
      if (inline === undefined) return { ...view, probe }
      // P1-4：SEEU_LOCAL_MODEL_JSON 注入分支同样会带 apiKey，主窗口只能拿到剥离后的副本。
      return { ...view, config: isSettings ? inline : redactConfig(inline as Record<string, unknown>), probe }
    } catch {
      return { ...view, probe }
    }
  })
  ipcMain.handle('seeu:local-model:probe', async () => (await probeLocalModelGateway('manual')) ?? null)
  ipcMain.handle('seeu:local-model:save', (event, input: unknown) => { assertShellSender(event); return writeLocalModelConfig(input) })
  ipcMain.handle('seeu:local-model:preview', (event, input: unknown) => { assertShellSender(event); return previewLocalModelPatch(input) })
  ipcMain.handle(
    'seeu:local-model:test',
    (event, probe: { baseURL?: string; apiKey?: string; model?: string; thinkingFormat?: string }) => {
      assertShellSender(event)
      return testLocalGateway(probe ?? {})
    },
  )
  ipcMain.handle('seeu:local-model:warmup', async (event, probe: { baseURL?: string; apiKey?: string; model?: string } | undefined) => {
    assertShellSender(event)
    const input = probe ?? {}
    if (input.baseURL !== undefined && input.baseURL !== '') return warmupLocalGateway(input)
    const target = probeableLocalModel()
    if (target === undefined) {
      return { ok: false, elapsedMs: 0, error: '未配置本地模型', hint: '先在设置页填网关地址与模型，保存后再预热。' }
    }
    return warmupLocalGateway({ baseURL: target.baseURL, apiKey: target.apiKey, model: target.models[0] })
  })
  ipcMain.handle('seeu:local-model:diagnose', (event, probe: { baseURL?: string; apiKey?: string; model?: string }) => {
    assertShellSender(event)
    return diagnoseLocalGateway(probe ?? {})
  })
  ipcMain.handle('seeu:local-model:disable', (event) => {
    assertShellSender(event)
    const res = disableLocalModel()
    logShell(res.ok ? `local model: 已禁用（${res.path}）` : `local model: 禁用失败（${res.error}）`)
    return res
  })
  ipcMain.handle('seeu:local-model:disable-restart', (event) => {
    assertShellSender(event)
    const res = disableLocalModel()
    logShell(res.ok
      ? `local model: 启动失败兜底，已禁用本地模型并重启（${res.path}）`
      : `local model: 启动失败兜底，禁用本地模型失败（${res.error}）`)
    if (res.ok) setTimeout(() => { app.relaunch(); void requestQuit() }, 250)
    return res
  })
  ipcMain.on('seeu:local-model:restart', (event) => {
    assertShellSender(event)
    logShell('local model: 用户从设置页请求重启')
    app.relaunch()
    void requestQuit()
  })
  ipcMain.on('seeu:local-model:open-file', () => {
    const file = localModelConfigFile()
    if (existsSync(file)) shell.showItemInFolder(file)
    else void shell.openPath(userDataDir())
  })

  // 本机取证工具路径：不自动发现，路径只来自设置窗口（写 <DSH_HOME>/lovely-cli.json）。
  ipcMain.handle('seeu:lovely-tools:get', () => lovelyToolsView(process.env))
  ipcMain.handle('seeu:lovely-tools:pick', async (_event, tool: unknown) => {
    const id = LOVELY_TOOL_SPECS.some((spec) => spec.id === tool) ? String(tool) : 'lovelymem'
    const label = LOVELY_TOOL_SPECS.find((spec) => spec.id === id)?.label ?? '取证工具'
    const result = await dialog.showOpenDialog({
      title: `选择 ${label} 的 exe`,
      properties: ['openFile'],
      filters: [{ name: '可执行文件', extensions: ['exe'] }],
    })
    if (result.canceled || result.filePaths.length === 0) return { ok: false, canceled: true }
    return { ok: true, path: result.filePaths[0] }
  })
  ipcMain.handle('seeu:lovely-tools:save', (_event, input: unknown) => {
    try {
      const res = saveLovelyToolPaths(input, process.env)
      logShell(`lovely tools: 已保存工具路径（${res.saved.map((item) => `${item.id}:${item.action}`).join(', ')}）`)
      return res
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  // ── 外部取证工具路径（Ghidra/IDA/tshark/jadx/python/7z/sqlite3…）：设置窗口里改 ──
  ipcMain.handle('seeu:tool-paths:get', () => toolPathsView(process.env))
  ipcMain.handle('seeu:tool-paths:pick', async (_event, tool: unknown) => {
    const spec = TOOL_PATH_SPECS.find((item) => item.id === tool)
    if (spec === undefined) return { ok: false, error: '未知工具：' + String(tool) }
    const result = await dialog.showOpenDialog({
      title: `选择 ${spec.label}${spec.kind === 'dir' ? ' 目录' : ''}`,
      properties: spec.kind === 'dir' ? ['openDirectory'] : ['openFile'],
      ...(spec.kind === 'dir'
        ? {}
        : { filters: [{ name: '可执行/脚本文件', extensions: ['exe', 'bat', 'cmd', 'jar'] }, { name: '全部文件', extensions: ['*'] }] }),
    })
    if (result.canceled || result.filePaths.length === 0) return { ok: false, canceled: true }
    return { ok: true, path: result.filePaths[0] }
  })
  ipcMain.handle('seeu:tool-paths:save', (_event, input: unknown) => {
    const res = saveToolPaths(input as Record<string, unknown>, process.env)
    if (res.ok) logShell(`tool paths: 已保存外部工具路径（${(res.saved ?? []).join(', ') || '无'}）`)
    return res
  })

  // ── 运行环境体检：把插件/技能/工具/网关/挂载/索引目录汇总成一张清单 ──
  ipcMain.handle('seeu:mcp:info', async () => {
    try {
      return { ok: true, ...mcpFacts() }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('seeu:app:info', async () => {
    try {
      const info = collectAppInfo()
      return { ok: true, info, text: formatAppInfoText(info) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('seeu:env:report', async () => {
    try {
      const report = await collectEnvReport()
      logShell(`env report: ${report.summary.ok} 正常 / ${report.summary.warn} 注意 / ${report.summary.fail} 不可用`)
      return { ok: true, report, text: envReportText(report), markdown: envReportMarkdown(report) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  // 第 44 轮：体检「一键修复」——只处理可自动补齐的项（随包插件包 / 随包技能）。
  ipcMain.handle('seeu:env:fix', async () => {
    try {
      const targets = envFixTargets(await collectEnvReport())
      const repaired: string[] = []
      if (targets.includes('plugins') && process.env.SEEU_DISABLE_DSH_PLUGINS !== '1') {
        installBundledPluginBundles()
        const packages = ensureBundledPluginPackages(app.getVersion())
        logShell(`env fix: 插件包 ${packages.packages.length} 个（复制 ${packages.copied} 个）`)
        repaired.push('插件包')
      }
      if (targets.includes('skills')) {
        const skills = installBundledSkills(app.getVersion())
        logShell(`env fix: 技能 ${skills.skills.length} 个，技能组 ${skills.sets?.length ?? 0} 组`)
        repaired.push('技能')
      }
      const report = await collectEnvReport()
      logShell(`env fix: 目标 ${targets.join(',') || '无'}；已处理 ${repaired.join(',') || '无'}`)
      return {
        ok: true,
        repaired,
        targets,
        report,
        text: envReportText(report),
        markdown: envReportMarkdown(report),
        error: undefined,
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  // ── 镜像挂载（LovelyCarve CLI 常驻进程；挂载点只在进程存活期间有效）──
  ipcMain.handle('seeu:mounts:get', () => mountManager.status())
  ipcMain.handle('seeu:mounts:pick-image', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择取证镜像',
      properties: ['openFile'],
      filters: [
        { name: '取证镜像', extensions: ['e01', 'E01', 'ex01', 'dd', 'raw', 'img', 'vmdk', 'vhdx', 'qcow2', 'iso'] },
        { name: '全部文件', extensions: ['*'] },
      ],
    })
    if (result.canceled || result.filePaths.length === 0) return { ok: false, canceled: true }
    return { ok: true, path: result.filePaths[0] }
  })
  ipcMain.handle('seeu:mounts:inspect', (_event, imagePath: unknown) => mountManager.inspect(String(imagePath ?? '')))
  ipcMain.handle('seeu:mounts:mount', (_event, input: unknown) => {
    const payload = (input ?? {}) as { imagePath?: unknown; partition?: unknown; mountPoint?: unknown }
    return mountManager.mount({
      imagePath: payload.imagePath === undefined ? undefined : String(payload.imagePath),
      partition: payload.partition === undefined ? 0 : Number(payload.partition),
      mountPoint: payload.mountPoint === undefined ? undefined : String(payload.mountPoint),
    })
  })
  ipcMain.handle('seeu:mounts:unmount', (_event, id: unknown) => mountManager.unmount(String(id ?? '')))
  ipcMain.handle('seeu:mounts:open', async (_event, mountPoint: unknown) => {
    const point = String(mountPoint ?? '').trim()
    if (!point) return { ok: false, error: '缺少挂载点' }
    const error = await shell.openPath(point.endsWith('\\') ? point : `${point}\\`)
    return error ? { ok: false, error } : { ok: true }
  })
}

// ── 启动 ────────────────────────────────────────────────────────────────────

// 开发/截图时允许并行实例（例如用户正开着安装版验收，开发态要另起一个窗口截图）。
// 仅当显式设置 SEEU_DEV_MULTI=1 时生效，装出来的桌面版不受影响。
const allowMultiInstance = process.env.SEEU_DEV_MULTI === '1'
const gotLock = allowMultiInstance ? true : app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => focusMainWindow())

  // 必须在 ready 之前设置：决定 userData 目录与任务栏归属。
  app.setName(PRODUCT_NAME)
  app.setPath('userData', join(app.getPath('appData'), PRODUCT_NAME))
  app.setAppUserModelId(APP_USER_MODEL_ID)

  app.on('window-all-closed', () => {
    // 有托盘时保留后台常驻；无托盘则按 Windows 习惯退出。
    if (tray === undefined) void requestQuit()
  })

  app.on('before-quit', (event) => {
    if (quitting) return
    event.preventDefault()
    void requestQuit()
  })

  void app.whenReady().then(async () => {
    logShell(`shell start: ${PRODUCT_NAME} ${app.getVersion()} packaged=${String(app.isPackaged)}`)
    logShell(`paths: runtime=${dshRuntimeDir()} patch=${forensicsPatchPath()} home=${dshHome()}`)

    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    session.defaultSession.setPermissionCheckHandler(() => false)

    registerIpc()
    buildMenu()
    createTray()
    mainWindow = createWindow()
    // 开发/自动化：SEEU_OPEN_SETTINGS=1 时启动即打开本地模型设置窗口（截图与 CDP 验收用）。
    if (process.env.SEEU_OPEN_SETTINGS === '1') openLocalModelSettings()
    if (process.env.SEEU_OPEN_MOUNTS === '1') openMountsWindow()
    await startHost()
  })
}

export { PRODUCT_NAME }
