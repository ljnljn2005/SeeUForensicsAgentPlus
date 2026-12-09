# 美亚（MeiYa）数据导入：与火眼结果同库

SeeU 的案件索引库（`case-index.db`）原本只吃火眼（Goldeneyes/ges）的 `data.csv` / `chat.txt`
解析结果。本模块把**美亚系取证软件**（DC、取证大师、手机取证、应用分析等）的案件数据
导入**同一个索引库**，于是「火眼 + 美亚」的内容可以一起检索、统计、导出，并被子面板与
内置 MCP 工具直接读取。

## 1. 支持的美亚案件结构

```
<案件目录>/
  <案件号>.ddb          DuckDB 业务库（messages_info / call_info / contacts_info /
                        sms_info / email_info / trade_info / trip_info / web_log_* /
                        person_info / virtual_id_info / relation / portrait_info …）
  <案件号>.taac         SQLite：APK 应用静态分析（app_info / apk_activity /
                        app_permission / malware_score / static_ana_res …）
  res/ upload/ datasource/   原始文件与解析产物（导入器不复制，只引用路径）
```

识别规则（`tools/meiya-index/detect.mjs`）：

| 特征 | 置信度 |
|---|---|
| 目录内有 `*.ddb` | high |
| 目录内有 `*.taac` 且存在 `res/` | medium |
| 目录名为 14 位案件号（`20261015141300O`） | 提示用 |

## 2. 依赖

- Python 3 + `duckdb` 模块（读 `.ddb`）：`pip install duckdb`
- 默认自动探测 `python` / `python3` / `py`；也可用 `SEEU_PYTHON` 或 `--python` 指定

## 3. 用法

```bash
# 扫描一个根目录下所有美亚案件（识别 .ddb / .taac）
npm run meiya:scan -- --scan "E:\forensics"

# 导入一个案件到指定索引库（与火眼索引库是同一个文件即可）
npm run meiya:import -- --case "E:\forensics\20261015141300O" --db "E:\forensics\案件\.seeu-index\case-index.db"

# 增量重跑（按 origin_record_id 去重，只补新数据）
npm run meiya:import -- --case "E:\forensics\20261015141300O" --db "...\case-index.db" --append

# 只导部分表 / 每表限量（调试）
npm run meiya:import -- --case ... --db ... --tables messages_info,call_info --max-rows 1000
```

导入成功会返回 JSON 摘要：`caseNumber`、`eid`、`tables`（每表行数）、`records`、`entities`、
`artifacts`、`elapsedMs`、`manifestPath`。

## 4. 落库规则

| 索引库对象 | 美亚来源 |
|---|---|
| `evidence` | 一个美亚案件 = 一条证据，`type='meiya'`，`source_path` 指向 `.ddb`，`storage_path` 指向案件目录 |
| `artifact` | 一张美亚业务表 = 一个检材文件，`virtual_path='meiya://<案件号>/<表名>'`，`kind='meiya'` |
| `record` | 一行美亚数据 = 一条记录；`app/account/ts/actor/text` 按语义列名自动挑选；`fields_json` 保留整行原始列 |
| `record_fts` | 记录的 `text` 与 `fields` 文本进 FTS5 trigram，与火眼记录同表 |
| `entity` | 记录正文里抽出的手机号/邮箱/网址/IP/身份证/银行卡等，与火眼实体同一张表 |
| `ingest_log` | 每张表一条导入日志（行数、耗时） |

`category` 保留业务语义（`即时通讯`/`通话`/`通讯录`/`网站日志`/`交易`/`人员`/`应用分析`…），
所以面板的「应用/类别」下拉、时间线、统计、CSV 导出、MCP `index_search`/`read_table`
对美亚数据与火眼数据一视同仁。

## 5. 效率设计

- `dump.py` 用 DuckDB 流式游标逐行写 NDJSON，内存占用与案件规模无关；
- 跳过空表（先 `count(*)`，`__stats__` 里记录行数），不产生空 artifact；
- `import.mjs` 用 `node:sqlite` 事务批量写入，每 5,000 行提交一次；
- `--append` 只对目标表已存在的 `origin_record_id` 去重，不重扫全库；
- 表级并发导出留作后续优化（见 §7）。

实测（本机，模板案件）：`.taac` 8 张非空表 14 行 → `records=14`、`entities=1`、
`artifacts=8`、耗时 2.85 s。

## 6. 测试

`tests/meiya-import.test.mjs`（9 例）：

1. 目录识别（`.ddb` high / `.taac`+`res` medium / 普通目录 null）
2. 递归扫描多个案件
3. 案件号解析
4. 业务表 → 分类映射
5. 语义列名挑选与时间归一（秒/毫秒/字符串）
6. 消息表行映射（时间/正文/账号/分类/原始字段）
7. 无正文列时的摘要拼接、taac 表归入「应用分析」
8. **真实 `.ddb` 端到端**：用 duckdb 现造 2 张表 3 行 → 导入 → 校验记录数；`--append` 去重后仍 3 条
9. **同库融合**：先造一条火眼记录，再导入美亚记录 → 两种来源都可被 `records({q})` 检索、
   `evidences()` 出现两条（`pf` + `meiya`）、`facets()` 里能看到「即时通讯」

```bash
node --test tests/meiya-import.test.mjs
```

## 7. 已知限制与后续

- 只识别标准 `.ddb` / `.taac`；美亚加密/自定义容器（如部分手机取证导出的 `.mfs` 变体）不支持；
- `.taac` 中非 UTF-8 的 `raw`/BLOB 列按 `utf-8, replace` 解码（会得到替换字符）；
- 记录的时间只有一个 `ts` 字段，多时间列（创建/修改/发生）暂以语义优先级取第一个；
- 后续优化：按表并行导出、按案件增量指纹（`manifest.sources[].fingerprint`）、
  面板「来源」筛选（ges / meiya / myos）与美亚专用统计卡片。

## 混合索引演示与打包态回归（开发用）

本机清理掉真实火眼案件后，用 `scripts/make-demo-index.mjs` 现造一个「火眼 + 美亚」混合案件，专门给面板/打包态 e2e 做回归：

```bash
node scripts/make-demo-index.mjs --dir "E:/forensics/seeu-demo" --records 40000 --meiya-case "E:/forensics/20261015141300O"
```

- 生成 4 万条火眼风格记录（微信/QQ/支付宝/电话/Safari，含会话/通话/浏览/联系人投影）、1.3 万个实体、`meta.stats_json` 与 `manifest.json`，再调 `importMeiyaCase` 把美亚案件并入**同一个** `case-index.db`；
- 面板「来源」KPI 显示 `火眼·手机全量 40000 · 美亚 14`，概览 Markdown 带「数据来源」行；
- 打包态回归（v0.3.50 实测，`release/win-unpacked` exe）：

```bash
SEEU_DEV_MULTI=1 SEEU_NO_KILL=1 SEEU_UI_EXE="D:/.../release/win-unpacked/SeeUForensicsAgentPlus.exe" SEEU_CASE_DIR="E:/forensics/seeu-demo" SEEU_DSH_HOME="D:/.../.dev/ui-home-demo" SEEU_USER_DATA="D:/.../.dev/ui-ud-demo" SEEU_M2_E2E_PORT=9585 node scripts/e2e/m2-ui-check.mjs
```

结果 `m2ok:true`：`kpiSources:true`、`entityTotal:120004`（分页正常）、`continueScanResumeHint:true`（4 万条 2 字词扫描触发预算截断、「继续扫描」有续扫提示）、`idxChainDeepOk:true`、`searchLongOk:true`、`recordsFilterOk:true`。

> 注意：`SEEU_DSH_HOME` / `SEEU_USER_DATA` 必须是**绝对路径**（m2 脚本要用它预置活动历史，相对路径会被插件按 dsh 进程 cwd 解析）。

## 增量导入（v0.3.51 起）

`--append` 重跑不再总是全量导出，而是先做两级判断：

1. **文件身份**：比较 `.ddb/.taac` 的 `size` + `mtimeMs` 与上次指纹（存在 `manifest.sources[].fingerprint.identity`）；
2. **表行数**：身份一致 → 直接跳过（`skipped:true`）；身份变化但仍需要确认时，用 `dump.py --stats-only` 只读行数（不导数据），与上次 `fingerprint.tables` 对比。

只有行数变化的表才会被 `--tables` 导出并入库（`origin_record_id` 去重兜底）。实测模板案件：

| 场景 | 耗时 | 结果 |
|---|---|---|
| 首次导入 | 2,872 ms | 8 表 / 14 行 |
| `--append`（源库未变） | **212 ms** | `skipped:true`，0 次导出 |

用法不变：`npm run meiya:import -- --case <案件目录> --db <case-index.db> --append`。

## 面板入口「从美亚导入…」（v0.3.51 起）

索引面板工具栏「从 MYOS 导入…」右侧新增 **【从美亚导入…】**，流程：

1. 填目录（案件目录或其上级目录，如 `E:/forensics`）→【扫描美亚案件】，列出识别到的案件（案号 + confidence + 路径）；
2. 选中案件 →【预览表行数】，显示 `taac:/ddb` 各表行数（非空表数、合计行数）；
3. 勾选「增量导入」（默认）→【导入到当前索引库】：写入**当前选中的** `case-index.db`，与火眼数据同库；导入完成可【完成并查看索引】。

后端路由（插件 `plugins/seeu-case-index/index.js`）：

| 路由 | 作用 |
|---|---|
| `GET /meiya/scan?dir=` | 递归扫描美亚案件（`scanMeiyaCases`，最多 60 条） |
| `GET /meiya/preview?caseDir=` | 识别案件 + `--stats-only` 读各表行数（不导出数据） |
| `POST /meiya/import` | `importMeiyaCase`（`{caseDir, db, append}`），写活动记录并刷新会话概览 |

打包态回归：`m2-ui-check` 新增 `meiyaDialog`/`meiyaScanOk` 断言（打开对话框 → 填 `E:/forensics` → 扫描 → 必须出现真实案号），packaged 版验证通过。

## 跨来源重复检测（v0.3.52 起）

火眼与美亚解析同一份检材时，同一个事件（同时间 + 同应用 + 同正文）可能在**同一个** `case-index.db` 里出现两次。新模块 `tools/ges-index/dedup.mjs` 做只读配对：

- 以记录数**最少**的来源为驱动方（典型是美亚），按 `(app, ts, text)` 到其它来源里探测；
- 返回分组：`key{app,ts,snip}` + 各来源 `{type,label,count,members[{id,eid}]}`；
- **有预算**：`budgetMs`（默认 8000）内做不完返回 `partial:true` 与 `scanned`，调用方可调大；
- 单来源库直接说明「没有跨来源重复可比」。

接口与工具：

| 入口 | 用法 |
|---|---|
| 插件路由 | `GET /seeu-index/duplicates?db=…&limit=20&budgetMs=8000`（也可传 `caseNumber`） |
| MCP 工具 | `mcp__seeu__index_duplicates { caseNumber?, db?, limit?, budgetMs? }` |
| 技能提示 | `seeu-chain-check` 的工具表已加入该工具（「两份报告重叠多少」先问它） |

实测：4 万条火眼 + 14 条美亚的混合演示库 → 驱动方美亚、扫描 14 行、**219~534 ms**；注入 1 条与火眼完全相同的记录后立即报「发现 1 组跨来源重复」（火眼·手机全量 1 + 美亚 1）。

## 跨来源重复与冲突

面板「跨来源重复…」与 MCP `index_duplicates` 按「应用 + 时间 + 正文前 40 字」跨来源配对，并把结果分成两类：

- **重复**：正文、账号、类别都一致——同一份检材被两个工具各解析了一遍，统计时按一条算；
- **冲突**：前缀一致但正文尾部/账号/类别不一致——同一事件两份报告对不上，需要人工复核（面板显示「字段不一致：text」这类提示）。

返回里带 `duplicates` / `conflicts` 计数；`includeConflicts:false`（仅模块参数）可只看纯重复。扫描有预算（默认 8 秒，面板可加大到 20 秒），大库上会返回 `partial`。

清单可导出：面板「跨来源重复…」底部【导出清单 CSV】会生成 UTF-8 BOM 的 CSV（列：类型/时间/应用/摘要/来源数/条数/差异字段/来源构成），可直接交给研判报告或 Excel；同一份清单也可用 `GET /export/duplicates.csv?db=<库路径>` 取。

### 配对精度与链路体检

- 跨来源配对在「前缀 40 字」之后还做一次正文相似度判定（Dice 系数 ≥ 0.8 或短文本是长文本前缀），避免模板化消息（同一个开头、不同编号/链接）被误报成冲突；
- 链路体检「跨来源融合」段会给出 `来源 N 种 · 重复 X 组 · 冲突 Y 组`，面板链路卡同样显示一行，打包态 m2 断言 `chainFusionOk`。

### 导入吞吐（v0.3.54）

- `tuneForBulkImport(db)`：导入期间 `journal_mode=MEMORY`、`synchronous=OFF`、`temp_store=MEMORY`、`cache_size=-80000`，收尾恢复 `synchronous=NORMAL / journal_mode=DELETE`；`SEEU_MEIYA_SAFE_WRITE=1` 可强制回到安全写入（调试/断电风险场景）。
- `SEEU_MEIYA_BATCH_ROWS` 可调批量提交行数（默认 5000，最小 500，上限 200000）；批量提交越频繁（如 1000），关闭 fsync 的收益越大。
- 每次 flush 只更新**本轮写过的表**的 artifact 计数（原先遍历整张 table 清单）。
- 基准命令：`node scripts/bench-meiya-import.mjs --rows 100000 --batch 5000`（合成数据，只测写入路径）。
  实测（本机 Windows 11 / node:sqlite）：plain 14,056 行/秒 → tuned **21,166 行/秒（1.51×）**；batch=1000 时 9,457 → 18,528（1.96×）；batch=20000 时 14,736 → 22,350（1.52×）。
