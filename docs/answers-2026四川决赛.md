# 2026 四川决赛（检材 W 盘）答案与过程记录

> 检材根目录：`W:\`（PC逆向 / 数据分析 / APK / 手机 / 计算机 / 服务器 / 路由器日志）。
> 工作目录：`D:\sc2026-work`。题目原文：`D:\知识库\取证\比赛WriteUp\2026\2026四川决赛.md`。

## 一、PC 逆向（8 题 / 92 分）

| 题 | 答案 | 依据 |
|---|---|---|
| Q1 可执行文件 SHA256 前 8 位 | **BD0DBC02** | `W:\PC逆向\环球财源用户管理中心v2（建议在安全环境下进行分析）\环球财源用户管理中心v2.exe`，sha256=`bd0dbc02534708af030949edd568f4625262255d4e1f9a53256fc3be71008bd8`（8,068,096 B，Delphi MZP 头，含 OpenSSL/SQLite 字符串） |
| Q2~Q8 | 待解 | exe 为 Delphi 程序（`MZP` 头），需静态逆向解密逻辑（本地用户信息文件密钥、解密工具 MD5/密钥、密码校验文件前 8 字节、姓名字段密钥、周林邀请人身份证、数据同步地址文件密钥） |

## 二、数据分析（8 题 / 90 分）

脚本：`D:\sc2026-work\analyze.py`（openpyxl；读表需 `data_only=True` 且 **不能用 read_only**，否则部分表只出表头）。

| 题 | 答案 | 要点 |
|---|---|---|
| Q9 5/1 与 5/3 都出现在案发地周边的人数 | **3** | 01 表按日期切集合取交集（5/1 共 119 个号码、5/3 共 171 个） |
| Q10 疑似偷渡回国人数 | **5** | 02 出入境按人排序取最后一条=出境(2)，之后无入境，且之后有住宿（住宿表 925 行；4 条非法日期 `2022-02-29/30` 已跳过） |
| Q11 2026 年乘车到昆明站的涉诈前科人数 | **3** | 2024+2025 前科表清洗证件号（去汉字）去重后 208 人；03 铁路表按 2026 年 + 到站含「昆明」过滤 |
| Q12 与涉诈前科同车次/同站/同车厢/同排且座位相邻的非涉诈人数 | **9** | 座位号正则 `^(\d+)([A-Za-z])$` → 排+字母；同排字母差 1 为相邻（C 邻 B、D）；11 名前科人员命中后对非涉诈证件号去重 |
| Q13 涉诈卖淫女性特征人群数 | **200** | 两表先去重（各 29 行完全重复）；特征1 女且 20≤年龄≤45；特征2 按时间排序配成（入,出），最后一次取最后两笔，逗留=差值+1≥3；特征3 窗口 `[最后入境,最后出境]` 与住宿记录求交累计，无住宿或占比≤40% |
| Q14 往返≥5 次且每次逗留≥30 天的疑似金主 | **182** | 06 表 800 人；出境(2)→入境(1) 配对；最后只出境未归不参与；369 人往返≥5 次，其中 182 人每次逗留≥30 天 |
| Q15 至少报警 3 次且前三次相邻间隔≤24h 的人数 | **7** | 07 表按报警人证件号分组排序，前两段间隔均 ≤86400 s |
| Q16 连续至少 5 天访问境外网站的用户数 | **64** | 08 表按用户取日期集合，相邻差 1 天累计最长连续段 ≥5 |

## 三、APK（8 题 / 82 分）

检材：`W:\apk分析\模拟器检材.7z`（395 MB）与已解压 `模拟器检材/模拟器检材.ldbk`（978 MB，雷电模拟器备份）。待解包分析。

## 四、网络流量（10 题 / 109 分）

W 盘未直接看到 pcap 目录，需在服务器/计算机检材内定位（或另附）。待查。

## 五、手机（14 题 / 146 分）

检材：`W:\手机\检材-手机.rar`（4.9 GB）。待解包（预计为 iOS/Android 备份或镜像）。

## 六、计算机（25 题 / 269 分）

检材：`W:\计算机\检材-计算机.E01`（19.2 GB）+ `FNOS/FNOS-0~3.E01`（各 ~56 MB）。待用 pyewf/镜像挂载分析。

## 七、服务器（20 题 / 212 分）

检材：`W:\服务器\检材一.E01`（6.9 GB）、`检材二.E01`（10.2 GB）。待分析。

## 八、路由器日志（附加线索）

`W:\路由器\路由器日志.rar` → 已解压 `路由器日志/2026-*.txt`（2026-05~09 多天 RouteSyslog，各约 120 KB）。可作为外网访问/攻击时间线旁证。

## 九、手机检材（第 106 轮过程记录）

- 解包：`W:\手机\检材-手机.rar`（4.9 GB）→ `D:\sc2026-work\phone`（7.8 GB，Android `/data` 级提取：`data/data/*` 应用私有数据 + `media/0` 用户文件）。
- 用户文件：`media/0/files/important1.xlsx`（CDFV2 Encrypted，12,288 B）、`media/0/files/备忘录`（WPS 生成的 docx，正文只有「助记词3」三字，`app.xml` Words=4，不含助记词单词）。
- 关键发现：应用 `com.yiqiang.xmaster` 是虚拟空间/双开类应用，内部 `vprom/sys/sys01/data/data/` 下嵌套了另一套 `com.tencent.mobileqq`、`com.tencent.mm` 数据 —— Q43~Q45、Q48 的重点区域。
- Q38（已解）：`media/0/DCIM/imtoken助记词1.PNG` 被改坏 —— IHDR 宽高被改成 899x222 且 CRC 错（zlib 解压 IDAT 得 1,606,614 B，按行宽反推真实尺寸 **1809x222 RGBA**）；改回宽高并重算 CRC 后可正常解码，图上文字 `助记词1: movie unlock boost segment` ⇒ **第三个单词 = boost**。
- 待解：Q35（微信 ID `wxid_f4s0jmpvrc522` → 手机号）、Q36（华为应用市场首装日期）、Q37（钱包 APP 的 ETH 地址后八位）、Q39（显示「助记词2」的 PNG）、Q40（显示「助记词3」的文档）、Q41（助记词正确顺序最后单词）、Q42（QQ 邮箱 850563586 姓名）、Q43~Q45（发送应用包名 / 聊天库密码 / 加密文档密码）、Q46（厉明门牌号）、Q47~Q48（important1.xlsx 银行卡 + 打开该文件应用的启动密码）。
- 工具：本机 `python 3.13.14`（openpyxl/Pillow/pyewf/pytsk3 可用）；已新增随包技能 `table-forensics-quick`（表格题标准解法与坑）。

## 十、第 107 轮进展（手机 Q36/Q37 + 微信库线索）

| 题 | 答案 | 依据 |
|---|---|---|
| Q36 华为应用市场首次安装时间 | **2025-09-24 19:37:42**（UTC+8） | `data/system/packages.xml` 中 `com.huawei.appmarket` 的 `it="1997b83daa0"`（十六进制毫秒时间戳，0x1997b83daa0 = 2025-09-24 19:37:42.816 +08:00） |
| Q37 钱包 APP 中 ETH 地址后八位 | **503FE61F** | `data/data/im.token.app/databases/RKStorage`（Realm）的 `Wallet.items` = `ETHEREUM-0x304fEd2927f47692E50158A1148a1B65503FE61F-…`，完整地址末八位 503FE61F |

- 微信（com.tencent.mm）关键参数：`shared_prefs/auth_info_key_prefs.xml` 的 `_auth_uin = 1311515847`（`system_config_prefs.xml` 的 `default_uin` 同值）；`shared_prefs/WLOGIN_DEVICE_INFO.xml` 的 `imei = 41666338313331373236623161616432`（十六进制 ASCII → `Afc8131726b1aad2`）。
- 微信库：`data/data/com.tencent.mm/MicroMsg/6e30ed974586ce4cd765cebcdcdb7edb/EnMicroMsg.db`（1,331,200 B，SQLCipher 加密；同目录 `-wal`/`-shm`/`.ini`）。密码公式候选 `md5(imei+uin)[:7]` 得到 `524b79d`（imei 用 ASCII）或 `2842cb2`（imei 用原始 hex 串）；已尝试 SQLCipher v2/v3/v4 参数（sha1-4000 / sha512-64000 / sha512-256000、48/64 字节派生、1024/4096 页、多种 IV 与 AES-128/256 组合）均未解出头部 —— 说明该库可能是 **SQLCipher 4 + HMAC-SHA512（256000 次）且仍需正确 IV 派生**，或设备 IMEI 并非上述值。下一步：从 `EnMicroMsg.db.sm`/`.auth_cache`/`account.bin` 或虚拟空间内的微信副本交叉验证 uin/imei，并尝试开源脚本（wechat-dump-rs 算法）逐参数爆破。
- 待解（手机）：Q35（wxid→手机号）、Q39（助记词2 PNG）、Q40（助记词3 文档）、Q41（助记词第 12 词）、Q42（QQ 邮箱 850563586 姓名）、Q43~Q45（发送应用/DB 密码/文档密码）、Q46（厉明门牌号）、Q47~Q48（important1.xlsx 与启动密码）。

## 十一、第 108 轮进展（Q42 + 微信库/QQ 邮箱深挖）

| 题 | 答案 | 依据 |
|---|---|---|
| Q42 邮箱收件人 QQ「850563586」的姓名 | **天天开心** | `com.tencent.androidqqmail/databases/QMMailDB` 的 `QM_CONTACT`（address=`850563586@qq.com`, name=`天天开心`, pinyin=TTKX）与 `QM_REF_MAIL_ADDR`（addrName=天天开心） |

- QQ 邮箱附件证据：`QM_MAIL_ATTACH` 表明 `important1.xlsx`（12,288 B, md5 记录在库）由 `2407562378@qq.com`（昵称「领家女孩」）发给 `850563586@qq.com`，邮件正文「你这文档密码这么复杂怎么记的啊」→ 说明文档密码与 **助记词** 有关（Q45 很可能是助记词某几个词/顺序），与 Q39~Q41 强耦合。
- 微信库解密进展（仍未解出）：确认 `MicroMsg/6e30ed…` 目录名 = `md5("mm"+uin)`（uin=1311515847），即 uin 正确；已安装 `sqlcipher3-wheels` 并逐项试过：
  - 设备标识候选：`WLOGIN_DEVICE_INFO.imei` 十六进制串及其 ASCII 解码 `Afc8131726b1aad2`、`settings_secure.android_id=9b70401cb21c84a3`、`settings_ssaid` 中 com.tencent.mm 的 `5a7b46421cfb2e0c`、`1234567890ABCDEF`；
  - 密码公式：`md5(imei+uin)[:7]`、`md5(imei)[:7]`、`md5(imei+uin)` 全 32 位；
  - SQLCipher 参数：compatibility 1/2/3/4、page 1024/4096、kdf_iter 4000(SHA1)/64000(SHA512)/256000(SHA512)；
  - 全部 HMAC 校验失败 → 说明设备 IMEI 另有来源（可能是 MuMu 模拟器的伪造值，需从 `data/misc`/build.prop 或虚拟空间内的微信副本取），下一步用 `settings_system.xml`/`com.microvirt.*` 的 prefs 找 15 位 IMEI 或直接爆破常见模拟器 IMEI 表。

## 十二、第 109 轮进展（Q39 = delay；虚拟空间/传输记录突破）

| 题 | 答案 | 依据 |
|---|---|---|
| Q39「助记词2」PNG 上的第二个单词 | **delay** | 图片位于**双开/虚拟空间**：`com.yiqiang.xmaster/vprom/sys/sys01/storage/emulated/0/importFile/sdcard/importFile/imtoken助记词2_2.PNG`（1557x205，14,016 B）；图面 `助记词2: foil delay paddle obtain` |

- 定位思路（可复用）：① 全盘扫 PNG 文件头但**按宽高筛选**（文本条图 700–2400 宽、高度 <500）→ 立即命中；② `com.excelliance.transfile/databases/records`（互传/快传 App）记录原路径 `imtoken助记词2.PNG` → `/sdcard/importFile/...`，说明该图是从主空间传到虚拟空间，主空间原文件已删除；③ 该传输记录里还有一条 `银行卡信息.png`（已删除，可能对应 Q47 的银行卡照片，可从 media 库缩略图恢复）。
- 助记词进度：**1 = movie unlock boost segment**，**2 = foil delay paddle obtain**，3 = 文档「备忘录」只写标题（4 字符），单词尚未找到 —— 继续在虚拟空间/微信接收文件里找「助记词3」文档；也可以结合 BIP39 词表校验（12 词助记词，尾词为校验位）反推缺失词。
- 微信库：从 MT 管理器 `.imprint` 拿到真实 IMEI **866718242903169**（同样含 mac `8c:fd:f0:d4:19:59`，MT 安装时间 2025-09-24 20:01:06），但 `md5(imei+uin)[:7]` 仍未解开 EnMicroMsg.db（各种 SQLCipher 参数），怀疑微信 8.x 用了不同的 KDF/iv 实现，下一步用 `wechat-dump-rs` 算法逐步对齐或替换 sqlcipher 版本。

## 十三、第 110 轮进展（银行卡信息图片恢复；xlsx 密码仍缺）

- **银行卡信息.png 已从 QQ 缩略图恢复**：虚拟空间 `.../Android/data/com.tencent.mobileqq/Tencent/QQfile_recv/.thumbnails/银行卡信息_1.png.JPG`（24,138 B，JPEG 1227x185）；原图 `/storage/emulated/0/importFile/sdcard/importFile/银行卡信息_1.png` 已被删除，但 virtual media 库（external.db files _id=971）与 WAL 都保留了记录 → 属「已删除文件靠缩略图/媒体库恢复」套路。
- 图内容（三行「姓名 / 手机 / 身份证 / 银行卡(借记卡)」）：
  1. 王盈一 · 13907693639 · 210101199405245076 · 6216118726401213441
  2. 陶诗青 · 15850090977 · 220101196307250400 · 6258598737741887364
  3. 方茜莹 · 13950963312 · 310101198007285485 · 6214767220113807414
  （三人均不在 Q47 的「金达欣」行，说明 Q47 仍必须打开 important1.xlsx；此图更像另一题的涉案人员银行卡清单，先留档。）
- **important1.xlsx 打开密码尝试**：`msoffcrypto-tool` 可用；以 8 个已知助记词单词、12 词拼接、单字等候选均失败 ⇒ 密码应是 12 词助记词的派生串或第 3 组词，仍缺「助记词3」。
- 助记词3 排查：`备忘录` docx 全量解析（document.xml 仅 4 字符；core/app/custom 元数据无隐藏文本；无 media/无批注/无修订）⇒ 该 docx 只是「占位标题」，真实 12 词可能来自微信接收文件（需解 EnMicroMsg.db）或虚拟空间已删文件。QQ 主空间 `databases/*` 为加密命名库、虚拟空间 `2407562378.db`（领家女孩 QQ）无聊天记录（recent=0），QQ 侧暂无线索。

## PC 逆向 Q2–Q8 静态勘察记录（未解）

检材：`W:/PC逆向/环球财源用户管理中心v2（建议在安全环境下进行分析）/环球财源用户管理中心v2.exe`，8,068,096 B，时间戳 2022-04-19 10:06:40，sha256 `bd0dbc02…8bd8`（Q1=BD0DBC02）。

- 类型判定：`MZP` 头 + Delphi 特征；只找到 1 个真实 PE（offset 0），**没有内嵌 PE/子文件**，rar 内也只有这一个 exe ⇒ Q3 的「解密工具」不是随包文件，要么由程序运行时生成/下载（Q8 的同步地址），要么是公开工具（需按程序写出的文件格式反推）。
- 字符串面：ASCII 串 98,058 条、UTF-16 串很少；`密钥/邀请/同步/用户信息` 无明文命中；`密码/姓名/身份证/地址/电话/出生` 均为 UTF-16LE，位于 DFM 界面资源（人员信息表单字段），不含密钥。
- 密码学痕迹：`EVP_PKEY`、`AES:ALL:!aNULL`、`MD5`、`RegEnumKeyW`、`Hotkey` ⇒ Delphi 通过 OpenSSL（libeay32/libeay32.dll）做 AES/MD5，密钥是代码里的常量或由固定串派生，**不在明文字符串里**。
- 结论与下一步：Q2/Q4/Q6/Q8 的 4 个密钥必须静态反汇编定位（IDA `D:/Programs/IDA Professional 9.4/idat.exe` 批处理出 .lst，或在 Ghidra 里找 `AES_set_encrypt_key`/`EVP_EncryptInit_ex` 调用点，回溯第二个参数即 16 字节 key 常量）；Q5 可在定位「密码校验文件」的读入+解密路径后取解密结果前 8 字节；Q7 需要找到邀请人字段的解密/解析逻辑（或从本地用户信息文件里解出周林的记录）。

## Q55–Q58 虚拟磁盘（MBR-VHD.vhd）结构解析记录

检材内文件：`/Users/Myuser/Documents/MBR-VHD.vhd`（899,346,432 B，**dynamic VHD，type 3，虚拟容量 3,221,225,472 B / 3 GiB**），已抽取到 `D:/sc2026-work/mbr-vhd.vhd`。

**动态 VHD 读取要点**：末尾 512 B 为 footer（`conectix`，磁盘类型 @60，虚拟大小 @48）；512 处为 dynamic header（`cxsparse`）：表偏移 @16、max entries @28、block size @32；BAT 每项 ×512 = 数据块偏移，块首有 `ceil(2MiB/512/8)→512 B` 位图，**块内数据要跳过位图**（首版漏跳导致 MBR 读出 `ffff`）。

**分区结构（共 5 个）**：
| # | 类型 | 起始 LBA | 扇区数 | 字节 |
|---|---|---|---|---|
| 1 | FAT32（0x0C，卷标 NO NAME） | 2048 | 1,024,000 | 524,288,000 |
| 2 | NTFS（0x07） | 1,026,048 | 1,433,600 | 734,003,200 |
| 3 | 扩展分区（0x05）容器 | 2,459,648 | 3,831,808 | — |
| 3a | FAT16（0x06，逻辑分区，含「哪吒2 书法作品纸」等） | 2,459,712 | 1,843,136 | 943,685,632 |
| 3b | NTFS（0x07，逻辑分区，含 `/importent/文件密码.png`） | 4,302,912 | 1,228,736 | 629,112,832 |

**已定位证据**：
- FAT32 主分区根目录：`PIC01…PIC09` 空目录 + **一个已删除目录（LFN=新建文件夹，短名 `~1`，簇 12 为空）** ⇒ Q57 要看该目录项被改成什么（需逐字节看 0xE5 后的短名/LFN 校验）。
- 逻辑 NTFS 分区：`/importent/文件密码.png`（236,173 B）⇒ Q58 的「原始文件大小」需与其它副本/`$MFT` 的 real size 对照。
- `钱包` 字符串命中：主 NTFS 分区数据区 1 处（GBK）、逻辑 NTFS 分区 2 处（UTF-16LE），但目录项名未直接命中「钱包.png」⇒ Q56 需按 FAT32 扩展分区（逻辑 FAT16 卷）的目录项/LFN 逐项找（LFN 条目数按 0x0F 连续条目计数）。

## 第 114 轮补充：Recent 快捷方式锁定原始路径（Q55–Q58 关键）

- OS 分区（disk.E01 GPT 第 7 分区 offset 649216×512）/Users/Myuser 的 `AppData/Roaming/Microsoft/Windows/Recent/`：
  - `文件密码.png.lnk`（582 B）目标 `I:\importent\文件密码.png` ⇒ 五分区 VHD 曾被挂载为 **I:**；
  - `钱包.png.lnk`（581 B）目标 `E:obo\<长文件名>.png` ⇒ VHD 的 FAT32 分区曾挂载为 **E:**，存在 `obo\` 目录与「…钱包.png」文件（bobo 当前不在根 ⇒ 已删除/改名，需 FAT 目录项恢复）。
- 结论调整：Q56 的「FAT32 扩展分区结构」= E:（524,288,000 B FAT32 主分区）；Q58 的「文件密码.PNG」= I: 上 `/importent/文件密码.png`（`$DATA 236,173 B`，`$FILE_NAME allocated=237,568 / real=0`）。
- 待补：Q55 格式化分区判定、Q56 LFN 名称字符数（恢复 bobo 目录项）、Q57 改名数值、Q58 原始大小。


## 第 115 轮：Q55–Q58 交叉验证

- Q55 候选：五分区 VHD 中「被格式化」的是扩展分区内的逻辑 NTFS 卷（当前只有 `$MFT`/`$LogFile` 等元文件 + `System Volume Information`，无任何用户文件 ⇒ 格式化痕迹），卷大小 `1228736 sectors × 512 = 629,112,832 B`（待与旧 FAT32 BPB 交叉核对）。
- Q56 线索：`钱包.png` 的 UTF-16 名称残留仅出现在该 NTFS 卷（原 FAT32）未分配区 `0x852f1afc` 与 `0x893df73e`（同一高熵块两处副本，非 32 字节对齐的 LFN 记录），说明旧 FAT32 目录簇已被部分覆盖；`钱包.png.lnk`（LNK ItemIDList）里名字就是 `钱包.png`（6 字符 ⇒ 长文件名 1 个目录项），但题面问「长文件名部分占用几个目录项」，需恢复旧 FAT32 的完整 LFN 链（可能含更长的前缀）后再定。
- Q58 证据：`文件密码.png.lnk` 头 `FileSize` 字段 = **236,189** B（当前 `$DATA` 236,173 B），差 16 B ⇒ 原始大小候选 236,189（待 `$LogFile` 复核）。
- Q57 线索：FAT32 主分区被删「新建文件夹」SFN 为 `D0 C2 BD A8 CE C4 7E 31`（GBK「新建文~1」），删除后首字节被写 `E5`（十进制 229）——题面「目录名被修改成了什么（十进制数）」候选 229（若题指 LFN 首字节/名字占位值则同值）。

## 第 116 轮：计算机类 Q49/Q51/Q53/Q54 证据

- 提取 OS 分区：`D:/sc2026-work/pc/os/{SAM,SYSTEM,SOFTWARE,SECURITY,NTUSER.DAT,Application.evtx,System.evtx,Security.evtx}`（pytsk3 + EWFImg 桥）。
- **Q51 = 00:0C:29:49:6B:DB**：SYSTEM 与 NTUSER.DAT（DeviceInfo 块）里唯一的 MAC 字面量 00-0C-29-49-6B-DB（VMware OUI）；对应 `SYSTEM\ControlSet001\Control\Class\{4d36e972-e325-11ce-bfc1-08002be10318}\0001` = Intel(R) 82574L Gigabit Network Connection（NetCfgInstanceId={DE486739-AF51-4550-A302-B856B4005DA8}），该接口 DHCP 192.168.186.134 / 网关 192.168.186.2 ⇒ 有线网卡。
- **Q53 = 2025-09-26 00:17:19**：Application.evtx 中 Level=3（警告）共 25 条，升序最后三条 00:17:11(Winlogon 6005)、00:17:19(6006)、00:17:47(6004) ⇒ 倒数第 2 条 = 2025-09-26 00:17:19。
- **Q54 候选**：System.evtx 的 Kernel-General ID=1 共 17 条（Reason=3 时区 2 条、Reason=2 硬件时钟同步 2 条、Reason=1 应用或系统更改时间 13 条）；Reason=1 中真正发生偏移 5 次：2025-09-25 14:53:18、2025-09-27 01:22:50(-95.1s)、2025-09-28 10:30:35(+1.79s)、2025-09-28 23:00:49(+4533s)、2025-09-29 19:43:44(+1.12s) ⇒ 按【用户实际改时间】记 5。
- **Q49 候选 = 2025-09-28 10:27:40**：Security.evtx 的 4624 中 Myuser 共 22 条，最早一条 LogonType=2；另 /Users/Myuser 目录 crtime=1758783517 = 2025-09-25 14:58:37（CST，OOBE 建 profile），需按题意二选一。
- Q50 线索：`Windows/Prefetch/MMC.EXE-8F0FB2DD.pf` 存在（组策略编辑器由 mmc.exe 启动），ProfileList 只有 S-1-5-21-...-1001 = C:\Users\Myuser（无 Administrator 配置文件）⇒ 账户候选 Myuser。
- Q52/Q59 未定：/Users/Myuser 下 1,264 文件、67 张图（几乎全为 OneDrive 图标），Pictures/逍遥安卓照片 为空；未见【张兴何】文件与洪崖洞照片 EXIF。
## 第 117 轮：Q61/Q62 定案、Q65 候选与照片线索

- **Q61 = IMG_0065.JPG**：`AppData/Roaming/Everything/Run History.csv`（Filename,Run Count,Last Run Date）三条记录，FILETIME 换算（东八区）：
  - `I:/哪吒-动态壁纸/iOS/IMG_0065.JPG` → **2025-10-04 15:47:58.385571**（与题面 15:47:58 精确吻合）
  - `C:/Users/Myuser/AppData/Local/Temp/2025爆款电影《哪吒之魔童闹海》作文素材…docx` → 15:47:27
  - `C:/文件加密精灵/便捷加密精灵.exe` → 15:46:05
- **Q62 = 51541**：`C:/Clash/clash.txt` 内容 `hysteria2://20050105zhu@204.44.110.129:51541?insecure=1&sni=www.bing.com#@FreakConfig` ⇒ Clash for Windows 代理节点端口 51541（另有 `AppData/Roaming/clash_win` 配置目录）。
- **Q65 候选 = 20050105zhu**：`Documents/work`（52,428,800 B）头部全随机 ⇒ VeraCrypt 加密容器；`AppData/Roaming/VeraCrypt/Configuration.xml` 关闭卷历史（SaveVolumeHistory=0），密码需按个人习惯推测——代理凭据 `20050105zhu`（生日 2005-01-05 + 姓名拼音）是最像样的候选。
- 照片线索：五分区 VHD 的 `I:/哪吒-动态壁纸/iOS/IMG_0056..0067.JPG` 全部 1080x1920；0065~0067 是真 JPEG、0056~0064 实为 HEIC（ftyp 头，扩展名改成 .JPG），解码后均无 EXIF（是模拟器 1080x1920 截图/壁纸，非拍摄照片）⇒ 洪崖洞照片（Q59）不在此目录，需从 `Pictures/逍遥安卓照片`（E01 中为空）的已删除文件或缩略图缓存恢复。
- Q60（文件粉碎工具）线索：`C:/文件加密精灵/便捷加密精灵.exe`（Everything 历史中运行过）与桌面 LNK；待查 Prefetch/注册表确认其粉碎记录。## 第 118 轮：Q63 NAS 阵列与线索

- **Q63 = raid-5**：`W:/计算机/FNOS/FNOS-0..3.E01` 每盘 10,737,418,240 B，GPT 单分区（type a19d880f、offset 1,048,576、长度 10,735,321,088）；每盘分区内 offset 4096 处为 mdadm 1.2 superblock（magic `fc 4e 2b a9`），`level=5`、`raid_disks=8`、`set_name=wangdlnas:0` ⇒ RAID 5（8 盘阵列，检材提供 4 盘）。
- Q52 线索：`张兴何` 的 UTF-16 名称出现在 NTFS 主分区（VHD 第二分区，未分配/残留区，绝对偏移 `0x1fec48c4`）的目录项残留中，为 `张兴何.jpg`（疑似身份证/证件照片，需恢复图片做 OCR 或看图取身份证前 6 位）。
- Q64 线索：`孙菊曹` 在五分区残留与本机 OS 卷的小文件中均未命中，待从 `liufang_20250929_183954.sql.tar.gz`、数据库备份或服务器检材中检索。
## 第 119 轮：Q52/Q60/Q64 排查记录

- Q52：NTFS 主分区未分配区 `0x1fec48c4` 的 `张兴何.jpg` 只是 WPS/Office 最近文件索引残留（±256 KB 内无任何图片数据）；该卷 45 个 JPEG 候选中可解码的 9 个都是网站/UI 图（1080x606、1280x720 等），无证件照 ⇒ 原图大概率随分区格式化丢失，证件号需另找来源（WPS 云缓存 / 加密容器 / 服务器检材）。
- Q60：`C:/文件加密精灵/` 为「便捷加密精灵」安装目录（`便捷加密精灵.exe` 3,650,860 B、`hy/bkbug/rw/thrj.exe` 等），`临时目录/提示.txt` 仅说明该目录用于临时存放且退出即清空；粉碎记录未落在该目录，需查 Prefetch/USN Journal/`$LogFile`。
- Q64：`Downloads/liufang_20250929_183954.sql.tar.gz`（1,053,232 B）头部为 `Salted__`（OpenSSL `enc` 加盐加密数据），不是 gzip/tar；需 Q68 的配置文档密码或脚本密钥才能解开，孙菊曹信息可能在解密后的 SQL 里。
- 后台「Windows 卷全量遍历找 张兴何/孙菊曹/洪崖」任务仍在跑（`bash-7908fbfb1bc74ef8`）。
## 第 121 轮：服务器检材定位

- 检材一 `W:/服务器/检材一.E01`（50 GiB）：MBR `Linux 0x83`（start 2048，1 GiB）+ `LVM 0x8e`（start 2,099,200）；LVM PV 内有**两份元数据**：当前 seqno=1 只有 `swap`（992 extents），但同一 1MB 元数据区里残留旧副本含 `root` LV（11550 extents，PE 起始 992）⇒ root 文件系统在 PV 偏移 `pe_start(2048)+992*8192` 扇区处，读出的 magic 为 `XFSB`（XFS），pytsk3 不支持 XFS ⇒ Q74–Q82 需自写 XFS 读取器或 Linux 环境。
- 检材二 `W:/服务器/检材二.E01`（200 GiB）：ext4 单分区（offset 1,048,576 可读）；`/etc/centos-release` = **CentOS Linux release 7.8.2003 (Core)**；`/etc/sysctl.conf` 含 `net.ipv4.tcp_max_syn_backlog = 1024`、`tcp_syncookies=1`、`tcp_max_tw_buckets=5000`。
- **Q83 候选 = `/etc/sysctl.conf`**：题面「基于系统日志片段，找出导致 TCP backlog 设置无法生效的系统配置文件完整路径」——journal 里典型告警是 `The TCP backlog setting of 511 cannot be enforced because /proc/sys/net/core/somaxconn is set to the lower value of 128`，本机 sysctl 配置即 `/etc/sysctl.conf`（待核对是否 somaxconn 在其中）。
- 检材二目录：`/home/CCY`（OIM 服务端，含 `lancher`、`nginx-admin`、`nginx-web`、`oim-server-*`、`jdk1.8.0_221`）、`/home/im/redis`（AOF 57 MB）、`/logger`、`/rw`、`/clear.sh`；`/etc/nginx/nginx.conf` 不存在（可能 nginx 在 `/home/CCY/nginx-admin/config` 或未装）。
- 下一步：① 读 `/home/CCY/oim-server-manage-server` 配置（反向代理端口 Q85）与 jar 的 DM JDBC 版本（Q86）；② 找 git 仓库 `.git/config`（Q84 邮箱用户名）；③ Elasticsearch 数据（Q89 群消息条数）；④ 上传图片目录算 sha256（Q87）；⑤ 数据库/业务表（Q88 翻译机器人 ID、Q90 小雨末好友手机号、Q91 利息、Q92 消息回收站、Q93 账号数）。
## 第 122 轮：服务器检材二（Q84/Q85）

- **Q84 = gitlab_admin_021e46**：`/root/.gitconfig` 为 `[user] email = gitlab_admin_021e46@example.com / name = Administrator` ⇒ 邮箱用户名部分 = `gitlab_admin_021e46`。
- **Q85 = 13000**：`/home/CCY/nginx-admin/config/conf.d/default.conf` 中 `location ~ /manage-server/* { proxy_pass http://127.23.194.157:13000; ... }` ⇒ 后端管理接口反向代理端口 13000。
- 旁证：仓库 remote `http://172.23.194.159:9999/first_dragon/ccy.git`（GitLab 端口 9999）；`/home/CCY/nginx-{admin,web}/config/nginx.conf` 里 `include /etc/nginx/conf.d/*.conf`、`client_max_body_size 500m`、`keepalive_timeout 70s`。
- 反取证痕迹：`/logger/clean_docker_log.sh`（清空 `/var/lib/docker/containers/*/*-json.log`）；`/clear.sh`、`/rw/store/user.dat.bak`（0 字节）。
- Q86 线索：后端管理 jar 在 `/home/CCY/oim-server-manage-server/*.jar`，需列 jar 内 `BOOT-INF/lib/DmJdbcDriver*.jar` 取版本。
## 第 124 轮：服务器二排查（Q86 未命中，改攻检材一 XFS）

- 检材二 `/home` 下 8,677 个文件里只有 5 个 OIM 服务 jar（110/66/66/65/62/61 MB）+ JDK，**没有任何达梦 JDBC 驱动**（im-server.jar 全文搜 `dm.jdbc`/`DmJdbcDriver`/`DmDriver` 均无；此前 manage-server.jar 也无）⇒ Q86 的驱动应在**检材一**（XFS 根卷）或外置 lib。
- 检材二也没有 MySQL 数据目录/ dump（业务库是远端 `172.23.194.157:3307/CCY`，root/123789）；OIM 各服务 logs 目录大量 0 字节 `.log.gz`（被清理）。
- 因此转向检材一：已确认其 LVM 旧元数据里 root LV = 11550 extents（45.1 GiB），起点 `5,236,588,544`，superblock magic `XFSB`；正在把该 LV 区域抽取成 `C:/sc2026-work/xfs-root.img`（约 23 MiB/s，ETA ~30 分钟），随后用 **WSL2 Kali（内核 6.18，已确认 loop + xfs 支持）** `losetup -r` + `mount -o ro,norecovery` 挂载，再拷出 `/etc`、`/var/opt/dmdbms`、`/var/opt/gitlab`、`/root` 攻 Q74–Q82。
## 第 125 轮：检材一（XFS 根卷）挂载成功，Q75/Q77/Q78/Q79

- 方法：E01 的 root LV（11550 extents）抽取为 45.1 GiB raw，在 WSL2 Kali 里 `losetup -r` + `mount -o ro,norecovery` 成功；直读 /etc、/dmdata、/home/dmdba、/var/opt/gitlab。
- **Q75 = UClQGh-cbAM-poRm-yng5-g2YI-TJyu-HeO7MP**：/etc/fstab 显示 /boot 是 sda1（FS UUID c86fedf4-6bab-41bf-a6d1-0acad20c9187），根在 LVM；/etc/lvm/backup/centos 中 `pv0 { device = "/dev/sda2" id = "UClQGh-cbAM-poRm-yng5-g2YI-TJyu-HeO7MP" }` ⇒ 第二分区（LVM PV）UUID。
- **Q76 候选 = 8.1.4.80**：/home/dmdba/dmdbms/bin/dmserver 内版本串 `V8.1.4.80-Build(2025.04.30-272000)ENT`（题面要前 11 位，若含 V 则为 V8.1.4.80-B，需按出题口径核对）。
- **Q77 = 2025-10-06 17:05:30**：/dmdata/data/DAMENG/dminit20251006170530.log 首行 `start init database: V8, 2025-10-06 17:05:30`。
- **Q78 = DmServiceDAMENG**：/usr/lib/systemd/system/DmServiceDAMENG.service（Description=DM Instance Service(DmServiceDAMENG).，ExecStart=/home/dmdba/dmdbms/bin/DmServiceDAMENG start）。
- **Q79 = NoaZULho4cmvDqtt70XuMtY2+tSMhc9gj6psqFVAhX4=**：/etc/gitlab/initial_root_password 的 `Password:` 行（GitLab 初始 root 密码）。
- **Q81 候选 = localhost.localdomain**：/etc/hostname 与 LVM backup 的 `creation_host` 均为 localhost.localdomain。
- Q74（POSIX 消息队列限制）：/etc/security/limits.conf 中 msgqueue 相关行被注释、/etc/systemd/system.conf 的 DefaultLimitMSGQUEUE 也被注释，需查 /proc 默认值或 systemd 覆盖文件。
- Q80/Q82：/var/opt/gitlab 下没有 git-data 目录（仓库可能在 /var/opt/gitlab/gitaly 或 /home/git），需继续找 ccy.git 与 GitLab 数据库。
## 第 127 轮：Q74 候选 + Q82 受阻

- Q82（GitLab 维护者成员姓名）：/var/opt/gitlab/postgresql/data 仅 112 MB，按字符串扫描未发现有效 users/members 记录（只有二进制噪声），仓库数据又已被删除 ⇒ 该题暂不可解。
- Q74 候选 = **16**（KB）：XFS 根卷内 /etc/sysctl.conf、/etc/sysctl.d/*.conf、/etc/security/limits.conf 均未显式设置 mqueue 限制（limits.conf 里 msgqueue 行被注释），因此 POSIX 消息队列使用内核默认 MSGMNB=16384 字节 = 16 KB。
- 另：/etc/sysctl.d/ 下只有 gitlab 生成的 kernel.sem/shmall/shmmax/somaxconn 空文件（无内容），可排除 Q83 指向它们。
## 第 131 轮：APK 检材（雷电模拟器 .ldbk）解包与 Q22/Q23/Q24

- `.ldbk` 实为 7z 容器，内含 `data.vmdk`（912 MB，MBR：p1 512 MB@1048576、p2 274 GB@537919488，ext4）、`sdcard.vmdk`（66 MB）、`leidian.config`（4009 B）。
- 自写 VMDK 稀疏盘读取器（KDMV：capacity@12、grainSize@20、numGTEsPerGT@44、gdOffset@56；每 grain 64 KB）并桥接 pytsk3.Img_Info，直接以 offset=537919488 打开 ext4，**无需解压 274 GB**。
- **Q22 = 3d167332f566586c7914333d486837f5**：涉案 APP「极客传媒」= `com.aepzvpgobsa.joksthtkug.eglyjdlct`（`resources.arsc` 内含「极客传媒」UTF-8），`/app/com.aepzvpgobsa.joksthtkug.eglyjdlct-1/base.apk` 52,799,382 B 的 MD5。
- **Q23 = 18012345678**：`leidian.config` 的 `propertySettings.phoneNumber`。
- **Q24 候选 = 154c78c17b7f9c18**：`leidian.config` 的 `propertySettings.phoneAndroidId`（运行时 `settings_secure.xml` 中 android_id = cf32cf64f8802bcd，按题面『模拟器检材设置的 AndroidID』取配置值）。
- 其他环境值：IMEI 353512029776322、IMSI 460003909841584、SIM 序列号 89860059484420893851、型号 SM-N9700、MAC 00DB43BC5547、模拟器名『模拟器检材』。
- 已装应用（/app）：`com.aepzvpgobsa.joksthtkug.eglyjdlct`（52.8 MB，极客传媒）、`com.android.flysilkworm`（27.9 MB）、`com.mlvvsv.auerdvlzgrmsqzbl.tgkowhtxa`（目录读取出错）。
## 第 132 轮：极客传媒 APK 加固结构（Q17-Q21 线索）

- `classes.dex` 只有 14,372 B（壳 stub），字符串仅 `.ccb`、`ccbjqshq`、`decrypt`、`getA`、`getAssets`、`setKey` ⇒ 真实代码在 assets 的 3 个 `.ccb` 文件里：
  - `snzktgvbpjnsk.ccb` 8,754,256 B md5 9e6f5c16dde417ad20d1157ae03a78f0
  - `ujzyqnth.ccb` 6,998,352 B md5 a64f6c24c82f169732f00464baf3803c
  - `qeaabfupyd.ccb` 3,679,888 B md5 a8da4409707964c49ef4d5603d710066
- 解密器 `lib/arm64-v8a/libccbjqshq.so`（1,527,768 B）：OpenSSL `EVP_aes_128_ecb`、`EVP_DecryptUpdate/Init/Final` ⇒ **AES 算法（128 位 ECB 模式）**；JNI 导出 `Java_com_aepzvpgobsa_joksthtkug_eglyjdlct_mudfamzbdnjzquApplication_{decrypt,getA,getB,getC,getD}`。
- 推断：getA~getD 返回密钥分片/参数，decrypt 用 AES 解 .ccb 得到真实 dex；Q18（调证值加密密钥）、Q20（核心代码解密密钥）需静态反汇编该 .so，Q21 为对应 .ccb 解密前 md5。
- IM 厂商线索：`libnrtc_sdk.so`、`libyxbase.so`、`libne_audio.so` ⇒ **网易云信 NIM**，调证值即 NIM AppKey（在解密后的业务 dex 里）。
### 第 132 轮补充：native 解壳器静态分析

- `libccbjqshq.so` 导出 6 个 JNI 函数：`decrypt`（0x5db4c）、`getA~getE`（0x5dcf0/0x5dd90/0x5de30/0x5ded0/0x5df70），每个 getter 160 B，直接返回 `.rodata` 里的混淆字符串：
  - getA @0x10eae4 `/2i3Vbhht94=abcdefghDB6XGe8eRYaePgidHcUe`
  - getB @0x10ebe3 `bQ6AD8bMupMKX+sd3USiUw==abcdefgh8csgigzt`
  - getC~getE @0x10ece2 `abcdefgh`（后接 0 填充）
  - decrypt 另引用 0x10ead0 `)#j#3n&q(cn:z$xh` 与 0x10eae1 `wb`
- `decrypt` 流程：GetStringUTFChars → GetByteArrayElements → GetArrayLength → 构造 string → `bl 0x5b520`(string 处理) → 分配/清零缓冲区 → `bl 0x5cd00`（含密钥/加密处理）→ 再 `bl 0x578c0`、`bl 0x5a440`、`bl 0x579f0`、`bl 0x5aef0`、`bl 0x59a60`（EVP 解密链）→ 用 `EVP_aes_128_ecb` 输出明文。
- 直接以 `DB6XGe8eRYaePgid` / `bQ6AD8bMupMKX+sd` / base64 解码等 5 个候选做 AES-128-ECB 解 `.ccb` 首块均非 dex/压缩特征 ⇒ 密钥不是明文常量，需按算法链（getA~getE 拼接后处理）或动态取。
- **Q19 候选 = AES**（算法 AES-128-ECB；若要求完整模式名则 `AES/ECB/PKCS5Padding`）。
- **Q21 候选**：三个 `.ccb` 解密前 MD5 —— snzktgvbpjnsk `9e6f5c16dde417ad20d1157ae03a78f0`（8.75 MB，最可能为主 dex）、ujzyqnth `a64f6c24c82f169732f00464baf3803c`（7.0 MB）、qeaabfupyd `a8da4409707964c49ef4d5603d710066`（3.68 MB）。

## 第 146~147 轮：PC 逆向——UPX 脱壳成功（关键突破）

- 检材 `环球财源用户管理中心v2.exe`（8,068,096 B）实际是 UPX 加壳的 x64 Delphi PE（节名 `UPX1`，导入表仅 19 项、API 全走 `LoadLibraryA`+`GetProcAddress` 动态解析）。
- WSL Kali 里 `upx -d` 脱壳成功 → `unpacked.exe` 22,542,336 B（压缩率 35.79%），导入表增至 1237 项（CreateFileW/ReadFile/WriteFile/RegOpenKeyExW/CryptEncrypt 等全部可见）。
- 脱壳后字符串命中与题目直接相关的证据：
  - `-k "pwd!@#qaz" -r mysecret.jpg addr.txt` —— 疑似解密工具命令行样例：密钥 `pwd!@#qaz`、输出 mysecret.jpg、输入 addr.txt；
  - `addr.txt` —— Q8「含数据同步网络地址的文件」，其密钥很可能就是 `pwd!@#qaz`；
  - `Database=D:/Work/UserCenter/org_info.db` —— 用户中心数据库路径；
  - `FDConnectionDefs.ini` / `FDDrivers.ini`（FireDAC 配置）；
  - 一批中文 UI 文案（请输入正确的用户名 / 用户密码不正确 / 该用户不允许登录 / 系统用户管理），证明 Delphi VCL 界面结构。
- 工具链结论：IDA 9.4 批处理与 IG5/Ghidra 均无法正确解析该样本（UPX+Delphi），radare2 6.2.1（WSL Kali）+ upx 脱壳是可用的静态路线。

## 第 148 轮：脱壳样本资源提取（内嵌解密工具 og.exe）

- `unpacked.exe` 的资源段里发现内嵌 ZIP（1,068,091 B，md5 cc5ee902a6b90c981148e1c8111f9178），含三个文件：
  - `og.exe` 128,000 B，md5 **88728d92254b93377dc01183e33951cb**（疑似 Q3 的“解密工具”；radare2 识别为 PE32，未加壳）；
  - `mysecret.jpg` 122,477 B，md5 7facc6351dc469ddbbac9e24604deb36（OpenPuff 隐写载体示例）；
  - `cygwin1.dll` 2,295,944 B。
- `og.exe` 的 usage 文本是 **OpenPuff** 风格（`-[sS] <n> iteration start`、`-[kK] <key> key`、`-r retrieve message from data`、`-x <n> key derivations`、`-F[+-] steganalysis foiling`），配合主程序里的示例 `-k "pwd!@#qaz" -r mysecret.jpg addr.txt` ⇒ 疑似：用 OpenPuff 从 `mysecret.jpg` 提取 `addr.txt`，密钥 `pwd!@#qaz`。
- 用户信息库为 **SQLCipher（加密 SQLite）**：字符串有 `Cipher: Password must be not empty`、`Cipher: sqlite3_key_v2 ...`、`DriverID=SQLite;Database=%s;Password=%s;CharacterSet=utf8`；另在 DataModule 资源中见 FireDAC 连接参数 `Password=abcd1234`、`Database=D:/Work/UserCenter/org_info.db`、`DriverID=SQLite`。
- 下一步：① Q3 用 og.exe 的 md5（如需排除外层 zip 可再核）；② Q8 用 `pwd!@#qaz` 解 `addr.txt`；③ Q2/Q6/Q7 用 SQLCipher key（候选 abcd1234 及 org_info.db 用户表里的姓名密钥字段）尝试解密 `org_info.db`/用户信息库。

## 第 153~154 轮：脱壳样本 DFM 字段与加密实现结论

- 导入表有 CreateFileW(0x12FE3D0)/ReadFile(0x12FE0A8)/WriteFile(0x12FE428)/RegOpenKeyExW(0x12FDE18)，**没有 CryptEncrypt/CryptDecrypt/CryptAcquireContext** ⇒ 加密为程序自实现（静态链接/手写），不走系统 CryptoAPI。
- 在 `.rdata/.data` 中搜索 DES S-box、DES PC-1、AES S-box 特征字节，**均无命中** ⇒ 主程序未内置标准 DES/AES 常量表（可能为 RC4/XOR 自定义，或加解密全部交给内嵌 og.exe）。
- 在含 `pwd!@#qaz` 的 DFM 附近，UTF-16 字符串依次为：`og.exe`、`-k "pwd!@#qaz" -r mysecret.jpg addr.txt`、`open`、`addr.txt`、`real_name`、`gender`、`phone`、`id_number`、`birthday`、`code`、`address`、`header` ⇒ 该窗体即『本地用户信息』编辑界面，字段为姓名/性别/电话/身份证/生日/编码/地址，Q6 的『姓名密钥』对应 `real_name` 字段。
- 结论：Q2/Q6 的密钥应在窗体逻辑或 SQLCipher 库参数中（候选 `abcd1234`）；Q4 的『解密工具加密密钥(0x 十六进制)』需深入 og.exe 或其调用参数（当前无 0x 字面量）；Q8 维持 `pwd!@#qaz` 候选。

## 第 156~160 轮补充（按用户指示：PC 逆向/APK 不再做，集中剩余方向）

### 计算机类新增候选
- **Q70（Python 转 exe 的工具）候选 = `pyinstaller`**：`/Users/Myuser/build/mysql_bk_w/` 是标准 PyInstaller 构建目录（`Analysis-00.toc`、`PYZ-00.pyz`、`base_library.zip`、`*.pkg`、`xref-*.html`、`warn-*.txt`）。
- **Q69 候选 = `c42755`**：`/Users/Myuser/build/mysql_bk_w/mysql_bk_w.exe`（1,659,768 B）MD5 = `da7e953a8d8596d4531763d27bc42755`（后 6 位）；注意题面要的是满足「刘方」需求的那个 exe，若全盘还有 `mysql_bk_L` 变体需另算（当前全盘检索只有 `mysql_bk_w`）。
- 全盘检索：镜像内**已无任何 `.py` 源文件**（脚本被删除或存放在 VeraCrypt 容器 `Documents/work` 中）；`liufang_20250929_183954.sql.tar.gz` 仍在 `Downloads`，OpenSSL `Salted__` 加密（Q73 需 Q68 的配置文档密码）。
- `/文件加密精灵/` 下所有 `*.ini`/`*.ipz` 均为加密内容（`sz.ini` 560 B、`zlpzx.ini` 92 B、`yjmdwj.ini` 32 B、`mmts.ipz` 88 B 全为密文）⇒ Q60（粉碎文件名）需解密该工具配置或分析其可执行文件。

### 已复核
- Q62 = `51541`（`/Clash/clash.txt` = `hysteria2://20050105zhu@204.44.110.129:51541?...`，端口 51541）确认。
- Q63 = `raid-5` 确认（mdadm level=5、raid_disks=8）。

### 第 161~162 轮：Q49/Q50/Q54 定案与候选

- **Q49 = `2025-09-28 10:27:40`**：`Security.evtx` 中目标用户 Myuser 的 4624 登录事件按时间排序，最早一条 LogonType=2（交互式），时间 2025-09-28 10:27:40（东八区）。
  - 对照：SAM `F` 值 lastLogon = 2025-10-04 14:31:39（+8），与此前 4624 最晚事件一致；`/Users/Myuser` 目录创建时间 2025-09-25 14:58:37（OOBE 建 profile，非"登录"）。
- **Q50 候选 = `Myuser`**：`Windows/Prefetch/MMC.EXE-8F0FB2DD.pf` 存在（组策略编辑器经 mmc.exe 启动），ProfileList 中仅 Myuser 一个真实用户配置。
- **Q54 候选（两个口径）**：
  - `Security.evtx` 的 **4616（系统时间被更改）共 12 条**，集中在 4 个时刻（2025-09-27 01:22:50、09-28 10:30:35、09-28 23:00:49、09-29 19:43:44），每时刻 3 条；
  - `System.evtx` 的 Kernel-General ID=1 且 Reason=1 共 **13 条**（含 09-25 14:53:18 一条），其中 4 组存在明显偏移（-95.1s / +1.79s / +4533s / +1.12s）；
  - 按"用户实际修改次数"= **4**，按"事件条数"= **12**（推荐优先 12，其次 4）。
- 复核：Q62=`51541`、Q63=`raid-5`。

### 第 163 轮补充（Q55 精确 BPB 复核）
- `mbr-vhd.raw` 各分区 BPB：FAT32 主分区 `bps=512 spc=2 total=1,024,000`（524,288,000 B）；**NTFS 主分区（被格式化、无用户文件）`total_sectors=1,433,599` → 734,002,688 B**（分区长度 1,433,600 扇区 = 734,003,200 B）；逻辑 FAT16 `1,843,136` → 943,685,632 B；逻辑 NTFS `1,228,735` → 629,112,320 B（分区长度 1,228,736 = 629,112,832 B）。
- 因此 **Q55 候选改为 `734002688`（BPB/文件系统口径）或 `734003200`（分区口径）**，此前记录的 629,112,832 对应的是「逻辑 NTFS（有文件）」，不是被格式化的那个。
- Q58 候选维持 `236189`（`文件密码.png.lnk` 的 ShellLinkHeader FileSize，当前 `$DATA` 236,173）。

### 第 164 轮修正（Q55 归属回改 + Q56 依据）
- Q55/Q56 是同一块盘的一对问题：Q56 明确说「恢复出该盘中 **FAT32 扩展分区结构**」，而五分区 VHD 中唯一「扩展分区内的逻辑卷 + 已被格式化、只剩 $ 元数据」的组合是 **逻辑 NTFS（start 4,302,912 扇区，长度 1,228,736 扇区）** ⇒ 该逻辑卷原先为 FAT32、后被格式化为 NTFS。
- 因此 **Q55 主候选恢复为 `629112832`（分区长度 1,228,736×512）/ `629112320`（BPB total_sectors 1,228,735×512）**；此前第 163 轮把它改成 734,002,688 是把「NTFS 主分区（本来就是 NTFS 且空）」误当成被格式化分区，此项作废。
- Q56 依据：该逻辑 NTFS 卷内检索 UTF-16「钱包」仅得 2 处高熵块残留（offset 31,365,884 / 99,448,638，非 32 字节对齐），说明旧 FAT32 目录扇区已被 NTFS 元数据覆盖；仍需在 `$LogFile`/未分配区找完整 LFN 链才能数出目录项数（候选 1）。

### 第 165 轮：Q72 定案（RayLink 日志里的文件传输时间）
- 关键目录：`/Users/Myuser/AppData/Roaming/RayLink/`（`raylink_client_2025-09-*.log`、`raylink_session_{7824,8824,9836}_2025-09-28.log`、`account_config.json` 等）；`/ProgramData/RayLink/`（`debug_0_2025-09-30.log` 1.06 MB、`debug_0_2025-10-04.log` 6.7 MB、`log/`、`SDN/`）。
- **Q72 = `2025-09-28 23:52:31`**：`raylink_session_7824_2025-09-28.log` 中
  `[2025-09-28 23:52:31.331] [debug] [6820] [DataClient.cpp:262] [DataClient::on_recv] open file: H:\代码\mysql_bk_L.py success`（同一毫秒 `close file`）⇒ 刘方的 `mysql_bk_L.py` 通过 RayLink 传到本机的时间。
- 这也解释了 Q69 要的「满足刘方需求」的 exe：源脚本名 `mysql_bk_L.py`（L = 刘方），本机只有 `mysql_bk_w` 的 PyInstaller 构建产物（w = 王？）。

### 第 170 轮：从 `E:\e6sichuanfinal\staging\e01epo_ccy` 恢复 ccy 仓库（Q80/Q82）

> 来源说明：该目录是 2026-11-21 的一次 Sichuan 取证 staging 产物（`/e/2026sichuanfinal` 被 Windows 程序解析成 `E:\e\...`），内含**裸 git 仓库** `repo_ccy`（7 个提交、packed-refs 完整）。

- **Q80 = `dm`**：仓库首次提交为 `7d6f4bb`「Initial commit」，作者 `Mariy <mariy@gmail.com>`，时间 `2025-10-07 19:06:51 +0800`；`git branch --contains 7d6f4bb` 只包含 **`dm`**。
- **Q82 候选 = `Mariy`**：两个分支共 7 个提交，作者分布 `Administrator <gitlab_admin_021e46@example.com>` ×2（分支 main：`ff1c2b4 fist ook`、`ff0a5c9 删除oim-server-manage-server-ok.jar`）、`Mariy` ×5（分支 dm，含 Initial commit 与 `ef91fb9 dm版`、`b9b1a9f Merge ... first_dragon/ccy`）。
- 分支共两个：`main`（ff0a5c9）、`dm`（49d58d5）。
