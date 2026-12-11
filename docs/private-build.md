# 从干净快照构建（私有组件包）

公开仓库只包含 **外壳（`src/`、`renderer/`、`build/`、`package.json`、`electron-builder.yml`）与桌面插件（`plugins/`）**；
构建脚本、测试、索引/取证工具、技能与预设等属于私有组件，不随公开仓库发布。

这样做的后果是：直接 `git clone` 出来的快照**不能** `npm test` / `npm run build`。CI 与本地构建都必须先补上私有组件包。

## 组件包内容

用内部仓库的 `main` 分支打包，解压到仓库根目录后至少包含：

```
tools/                 # 索引、MCP、美亚导入、镜像挂载、lovely CLI…
scripts/               # build.mjs、e2e、verify-launch、run-tests…
tests/                 # *.test.mjs（run-tests.mjs 要求至少 1 项）
resources/forensics/   # cordis.patch.yml、skills/、skill-sets/
build/                 # 构建期脚本/资源（如需要）
```

不要覆盖 `src/`、`renderer/`、`plugins/`、`package.json`、`electron-builder.yml`——它们以公开仓库为准。

## 本地构建步骤

```bash
git clone <公开仓库> SeeU && cd SeeU
# 把私有组件包解压到仓库根（覆盖同名目录）
unzip seeu-private-components.zip -d .
npm ci
npm test            # 0 项测试会失败（scripts/run-tests.mjs）
npm run check:overlay
npm run build
npx electron-builder --win --x64
```

## CI（GitHub Actions）

`.github/workflows/ci.yml` 通过两个 Secret 取包：

| Secret | 含义 |
|---|---|
| `SEEU_PRIVATE_BUNDLE_URL` | 组件包下载地址（`https://…/seeu-private-components.zip`，或内网可访问的地址） |
| `SEEU_PRIVATE_BUNDLE_TOKEN` | 可选；带上时以 `Authorization: Bearer <token>` 请求 |

流程：checkout → 下载并解压组件包 → `npm ci` → 前置检查（`src/tools/scripts/tests/renderer/plugins/resources/build/electron-builder.yml` 缺一个即失败）→ `npm test`（0 项测试退出 2）→ `check:overlay` → `build`。

如果需要签名/发布，另行加 Secrets（证书、`GH_TOKEN`），不在本流程内。
