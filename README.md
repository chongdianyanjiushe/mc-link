# MCLink

> 一站式 Minecraft 内容下载器 + 启动器：从 **Modrinth** 与 **CurseForge** 抓取整合包 / 模组 / 资源包 / 光影 / 数据包 / 世界存档，一键安装到独立实例并直接启动游戏。
> 零第三方 npm 依赖，内置多镜像源自动回退与测速，自带完整的 Minecraft 安装与启动引擎。

![status](https://img.shields.io/badge/status-1.7.2-1bd96a) ![node](https://img.shields.io/badge/node-%3E%3D18-339933) ![platform](https://img.shields.io/badge/platform-Windows-0078d4) ![deps](https://img.shields.io/badge/npm%20dependencies-0-blue)

---

## 目录

- [1. 这是什么](#1-这是什么)
- [2. 功能总览](#2-功能总览)
- [3. 界面预览](#3-界面预览)
- [4. 快速开始](#4-快速开始)
- [5. 使用指南](#5-使用指南)
- [6. Windows 安装包与系统集成](#6-windows-安装包与系统集成)
- [7. 目录结构](#7-目录结构)
- [8. 工作原理（引擎细节）](#8-工作原理引擎细节)
- [9. 镜像源与网络](#9-镜像源与网络)
- [10. 配置说明](#10-配置说明)
- [11. HTTP API 摘要](#11-http-api-摘要)
- [12. 命令行参数](#12-命令行参数)
- [13. 从源码构建](#13-从源码构建)
- [14. 测试与验证](#14-测试与验证)
- [15. 常见问题与排障](#15-常见问题与排障)
- [16. 已知限制](#16-已知限制)
- [17. 版本历史](#17-版本历史)
- [18. 致谢](#18-致谢)
- [19. 上传到 GitHub](#19-上传到-github)

---

## 1. 这是什么

MCLink 是一个**本地单机**工具（默认只监听 `127.0.0.1`），由两部分组成：

| 组件 | 说明 |
| --- | --- |
| **后端服务** `server.js` | 零依赖 Node.js HTTP 服务。负责内容搜索、多镜像下载、`.mrpack` 解析、Minecraft 版本文件安装、加载器安装、Java 选择、启动游戏；同时提供静态网页版前端与 REST API |
| **原生桌面界面** `webui/`（WPF, .NET 8） | 目前默认的界面。左侧导航（发现 / 实例 / 下载 / 设置）+ 深色主题，通过上面的 REST API 与后端通信 |
| **网页界面** `web/` | 原生 HTML/CSS/JS 的备用界面，浏览器打开 `http://127.0.0.1:23777` 即可使用 |
| **Windows 安装包** `installer/` | 自研 C# 安装器 + 启动器（`MCLink.exe`），把后端（内含 Node 运行时）+ 原生界面 + 卸载器打包成一个约 90 MB 的单文件 exe |

一条命令即可跑起来：后端由启动器拉起，原生界面自动连上，不需要预装 Node.js 或 .NET。

---

## 2. 功能总览

### 2.1 内容发现与搜索

- **7 个内容标签**：模组 / 整合包 / 资源包 / 光影 / 数据包 / **世界** / **原版**。
- **双源合并搜索**：一次搜索同时查 Modrinth 与 CurseForge，结果按来源**交替合并**（不会一边倒），可以在「来源」里只看某一边；计数分别显示两源命中数。
- **筛选**：游戏版本、加载器、分类、排序（相关度 / 下载量 / 关注数 / 最近更新 / 名称）、重置。
- **无限滚动**：滚到底自动加载下一页（每页 24 条）。
- **新闻栏**：发现页顶部展示 Minecraft 官方新闻（Mojang 启动器内容接口，含缩略图、分类、日期、外链），可手动刷新。
- **原版列表**：直接浏览 Mojang 版本清单（正式版 103 个 / 快照，总 920+），一键用某版本创建实例。
- **世界（地图）**：CurseForge 的 `classId=17` 分类，6587+ 个冒险地图 / 空岛 / 跑酷 / 生存存档。

### 2.2 安装能力

| 内容 | 安装位置 | 说明 |
| --- | --- | --- |
| 模组 | `<实例>/mods/` | 自动递归补 `required` 前置依赖 |
| 资源包 | `<实例>/resourcepacks/` | |
| 光影 | `<实例>/shaderpacks/` | 需另装 Iris / OptiFine 类光影加载器 |
| 数据包 | `<实例>/datapacks/` | 注意：实际游玩通常要放到 `saves/<世界>/datapacks/` |
| 世界 | `<实例>/saves/<世界名>/` | 解压 zip、BFS 找最浅的 `level.dat` 作为世界根、重名自动 `-2/-3` |
| 整合包 `.mrpack` | 整个实例 | 解析 `modrinth.index.json` + `overrides/` + `client-overrides/`，自动推断 MC 版本与加载器 |
| 本地 `.mrpack` 文件 | 整个实例 | **双击 .mrpack 即可**（文件关联），或 `MCLink.exe --mrpack <文件>`，或 `POST /api/modpacks/import` |

### 2.3 启动器能力

- 自动下载 Minecraft 版本文件：`client.jar`、`libraries`（按 `rules` 过滤系统/特性）、`natives` 解压、`assets`（按哈希 objects + 虚拟映射）。
- 加载器安装：**Fabric / Quilt / Forge / NeoForge** 全部支持。
- **OptiFine 叠加（类 PCL）**：每个加载器一行单选 + OptiFine 独立一行，可「一个基础加载器 + OptiFine」同时装。Fabric / Quilt 会自动补装 OptiFabric + Fabric API，并读取 `fabric.mod.json` 的 `fabricloader` 依赖把 Loader 调到满足要求的最低版本；Forge 直接把 OptiFine jar 放进 `mods/`；NeoForge 与 OptiFine 不兼容，会直接拦截。
- **创建即下载**：点「创建实例」后立刻在后台下载全部文件（MC 本体 + 库 + natives + 全部资源 + 加载器 + OptiFine + 缺失的 Java），实例卡片与下载页实时显示阶段进度，完成后状态变「就绪」。
- 登录：**离线登录**（用户名即可）与**外置登录**（Yggdrasil / authlib-injector，支持 LittleSkin 等皮肤站）。暂不支持微软正版登录。
- Java：自动扫描本机所有 Java（4 个运行时实测可识别），按版本需求选择；缺失时可用 Adoptium（含 TUNA 镜像）自动下载对应大版本。

### 2.4 下载与任务

- 多文件并发（默认 4，可调），大文件（> 4 MB）自动 **Range 分片多线程**（默认 4 线程，可调）。
- 断点续传（`.segN` 分片 + 合并）、SHA1 校验、失败换源重试。
- 停滞看门狗：连接阶段 120 s 无响应、传输阶段 45 s 无数据即中断换源，避免任务永久卡住。
- 任务系统：进度（字节 / 文件数 / 阶段 / 消息）、SSE 实时推送、可取消、可清理已完成。
- 进度**单调不减**：整合包下完进入原版安装阶段时不会出现 99% → 13% 的回跳。

### 2.5 界面体验（原生界面）

- 深色主题（`#0B0E12` 底 + `#1BD96A` 主色），**深色系统标题栏**（DWM 沉浸式深色 + 自定义底色）。
- **主题系统**：5 套预设（绿色 / 蓝色 / 紫色 / 琥珀 / 浅色）+ **自定义三色组**（强调色 / 背景色 / 卡片色），12 色板 + Hex 输入 + HSV 取色器，切换即时生效并带 200 ms 颜色过渡，保存在后端设置里（换机器/重装仍在）。
- 视图切换淡入上移、卡片悬停抬升、详情抽屉右滑 + 遮罩淡入、对话框缩放淡入、Toast 滑入淡出、进度条平滑、导航与按钮颜色过渡；1.7.2 新增主题切换过渡、预设卡缩放、异常徽标脉冲、错误分析左右栏错开淡入、下载任务行淡入 + 完成闪光、侧栏图标悬停右移。
- 响应式网格：发现页 2–6 列、实例页 1–5 列，随窗口宽度自适应。
- 网页版与原生界面共享同一套后端与数据。

### 2.6 错误分析与崩溃诊断（类 PCL）

- **自动分析**：游戏进程以非 0 退出码结束（或崩溃）时，后端自动读取本次启动日志、识别崩溃原因，并把结论写进实例（`lastExit`）与 `data/crash/<实例>.json`；实例卡片上出现红色「异常」徽标与「错误分析」入口，可一键打开分析窗口。
- **分析窗口**：左栏是带行号的**日志原文**（自动滚动到第一条错误，`[x/ERROR]` 红色、堆栈灰色缩进、`[x/WARN]` 橙色），右栏是**一句话结论 + 可能的原因（含严重级别、详细说明、处理建议）+ 相关模组**；支持「重新分析 / 复制分析报告 / 打开日志文件夹 / 粘贴日志分析」。
- **规则库**（14 条）：Java 版本不符、内存不足、缺前置模组、重复模组、模组文件损坏、Mixin 失败、缺类（NoClassDefFound）、NeoForge 客户端 jar 缺失、显卡/驱动崩溃（EXCEPTION_ACCESS_VIOLATION）、模组解析失败（ModResolutionException）、Fabric Loader 版本不满足、OptiFine 与 NeoForge 冲突、库下载失败、登录失败，另有未知崩溃兜底。
- **防误报**：日志里出现过 `Sound engine started` / `Game took ... to start` 等启动成功标志、且其后没有致命特征时，判定为「正常退出」，不会把玩完关游戏当成崩溃。
- 大日志性能：4 MB 尾部读取 + 单次扫描，20 万行日志解析约 **25–40 ms**。

---

## 3. 界面预览

| 发现 / 搜索（含新闻栏、7 个内容标签） | 项目详情（版本列表 + 安装到实例） |
| --- | --- |
| ![发现](docs/screenshots/native-discover.png) | ![详情](docs/screenshots/native-detail.png) |

| 实例管理 | 设置 / 镜像源 |
| --- | --- |
| ![实例](docs/screenshots/native-instances.png) | ![设置](docs/screenshots/native-settings.png) |

| 新建实例（每个加载器一行，可叠加 OptiFine） | 下载任务 |
| --- | --- |
| ![新建实例](docs/screenshots/native-create.png) | ![下载](docs/screenshots/native-downloads.png) |

| CurseForge 世界（地图） | 世界已安装进实例 `saves/` |
| --- | --- |
| ![世界](docs/screenshots/native-world.png) | ![世界已安装](docs/screenshots/worlds-installed.png) |

| 错误分析（左：带行号的崩溃日志；右：结论 + 原因 + 相关模组） | 主题：浅色预设（同一页面即时切换） |
| --- | --- |
| ![错误分析](docs/screenshots/native-crash.png) | ![浅色主题](docs/screenshots/native-theme-light.png) |

| 设置 · 外观（5 套预设 + 自定义色板 + 取色器） | 设置 · 外观（浅色下同一分区） |
| --- | --- |
| ![外观](docs/screenshots/native-theme-settings.png) | ![设置](docs/screenshots/native-settings.png) |

| 网页界面：新闻栏 | 网页界面：原版版本列表 |
| --- | --- |
| ![新闻栏](docs/screenshots/discover-news.png) | ![原版](docs/screenshots/vanilla.png) |

深色标题栏与窗口图标：

![标题栏](docs/screenshots/titlebar-dark-icon.png)

---

## 4. 快速开始

### 4.1 方式 A：Windows 安装包（推荐普通用户）

下载 `dist/MCLink-Setup-1.7.2.exe`（约 90 MB）双击安装即可，**不需要管理员权限**，也不需要预装 Node.js / .NET。

安装向导里选择界面模式（**原生桌面界面** / **网页界面**），装完桌面快捷方式直接启动。

详见 [第 6 节](#6-windows-安装包与系统集成)。

### 4.2 方式 B：源码运行

环境要求：

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Windows 10/11 x64 为官方支持平台（原生界面与安装包是 Windows 专属）；后端 Node 代码本身跨平台 |
| Node.js | **≥ 18**（推荐 20 / 22 / 26），源码运行需要；安装包已内置 |
| Java | 自动检测；1.17+ 需要 Java 17、1.20.5+ 需要 Java 21，可在设置里指定或让工具自动下载 |
| 磁盘 | 单个版本的原版文件约 650–800 MB（3575+ 个资源），整合包另占几十 MB ~ 2 GB |

```bash
cd mclink
node server.js
```

也可以双击 `start.bat`（带控制台窗口）或 `启动MCLink.vbs`（后台静默运行）。

启动后访问 **<http://127.0.0.1:23777>**（端口被占用会自动顺延到 23778、23779…）。

> 源码运行只会启动后端 + 网页界面。要用原生界面，见 [13.1](#131-构建原生界面webui)。

---

## 5. 使用指南

### 5.1 发现页

1. 顶部搜索框输入关键词，回车或点「搜索」。
2. 上面一排是内容类型（模组 / 整合包 / 资源包 / 光影 / 数据包 / 世界 / 原版）。
3. 「来源」：全部 / Modrinth / CurseForge。未配置 CurseForge API Key 时标签旁会显示「无 Key」——仍可用公开镜像，但有速率限制。
4. 四个筛选下拉：游戏版本、加载器、分类、排序。世界与原版会自动禁用「加载器」筛选。
5. 点任意卡片打开右侧详情抽屉。

### 5.2 详情抽屉

- 展示图标、来源与类型标签、作者、下载量 / 关注数 / 游戏版本数 / 许可 / 更新时间、分类 chips、外链（Modrinth / CurseForge / 源码 / 问题反馈）。
- **版本列表**：按发布时间倒序，选中一行即可看到该版本的游戏版本与加载器。
- **安装到实例**：下拉选一个已有实例 → 点「安装到实例」；世界类型按钮会显示「安装到实例 saves」。
- **新建实例并安装**：整合包 / 模组等可以直接新建实例后安装（世界类型只能装进已有实例）。
- 版本列表有独立缓存（3 分钟 / 30 个 key），冷启动首次约 7 秒，之后再打开是毫秒级。

### 5.3 新建实例

| 字段 | 说明 |
| --- | --- |
| 实例名称 | 会作为游戏目录名（非法字符自动替换），重名自动加短 id 后缀 |
| 游戏版本 | 从 Mojang 版本清单加载，可搜索。也可从「原版」标签点「创建实例」预填 |
| 基础加载器 | Fabric / Forge / NeoForge / Quilt **四选一**，版本可留空表示自动最新 |
| OptiFine | 独立一行，可叠加；会按所配加载器走不同安装路径（见 [8.4](#84-optifine-叠加安装)） |

> Fabric / Quilt 的 Loader 版本会自动检查 OptiFabric 要求的范围，必要时从「最新」下调到「满足要求的最低版本」——这是刻意的，避免 OptiFabric 崩溃。

创建后立即在后台串行执行：`补加载器 → 装 OptiFine → 原版文件（jar/libraries/natives/assets）→ Java 检测/下载 → 置 ready`，全过程在下载页与实例卡片上可见。

### 5.4 实例管理

每个实例是一个**独立游戏目录**（`instances/<名称>-<短id>/`），互不干扰。

| 操作 | 说明 |
| --- | --- |
| 启动 | 校验文件 → 组装 JVM/游戏参数 → 启动，日志实时写入 `data/logs/<实例id>.log` |
| 停止 | 结束该实例的 Java 进程 |
| 准备文件 | 手动补装 / 修复缺失的 jar、libraries、assets |
| 文件夹 | 打开实例目录 |
| 重命名 | 只改显示名，目录不变 |
| 删除 | 先取消该实例所有运行中任务，再删目录（用户误删也不会把服务拖崩） |
| 日志 | 弹窗查看最近启动日志 |

实例卡片状态：`待安装` / `安装中 N%` / `安装完成` / `就绪` / `异常`。

实例目录内容：

```
instances/<名称>-<短id>/
├─ .mclink.json        # 实例元数据（名称/版本/加载器/OptiFine/状态…）
├─ mods/ resourcepacks/ shaderpacks/ datapacks/ saves/ config/ logs/
├─ versions/           # 原版与加载器版本 JSON、客户端 jar
├─ libraries/          # 全部库（含加载器库、processor 产物）
└─ assets/             # 资源（objects + indexes）
```

### 5.5 下载页

- 1.5 s 轮询任务列表：类型（下载 / 安装 / 启动）、状态、进度条、速度、当前文件、失败原因。
- 失败任务标红，可复制错误信息；已完成任务可一键清理。
- 大任务显示阶段：下载客户端 jar → 下载库文件 → 解压 natives → 下载资源文件 → 安装加载器 → 处理中（重映射）。

### 5.6 设置页

| 分区 | 字段 | 说明 |
| --- | --- | --- |
| 性能 | 游戏内存（MB） | 传给 `-Xmx`，默认 4096 |
| | 并发下载数 | 同时下载的文件数，默认 4 |
| | 单文件下载线程 | > 4 MB 文件的分片线程数，默认 4 |
| Java | Java 路径 | 留空自动选择；也可从下拉里选已检测到的运行时 |
| 账号 | 用户名 | 离线登录名 |
| | 外置登录 | 开启后填 Yggdrasil 地址 / 邮箱 / 密码，启动时注入 authlib-injector |
| 镜像 | 镜像模式 | `auto` / `official` / `mirror` |
| | 各分组镜像 | 增删、启停、改地址、分组测速 / 全部测速 / 重置 |
| CurseForge | API Key | 留空走 MCIM 公开镜像；填入后官方优先（本机网络下官方直连 403，仍会回退镜像） |
| 外观 | 预设主题 | 绿色（默认）/ 蓝色 / 紫色 / 琥珀 / 浅色，点一下立刻生效并保存 |
| | 自定义配色 | 强调色 / 背景色 / 卡片色：12 色板点选、手填 `#RRGGBB`、或拖动 HSV 取色器；自动派生边框/文字/软色，浅色主题保证对比度 |

### 5.7 本地整合包导入

三种等价入口：

1. **双击 `.mrpack` 文件**（安装包会注册文件关联，自动创建实例并安装，原有 `.mrpack` 关联会被备份、卸载时恢复）
2. `MCLink.exe --mrpack "D:\xxx.mrpack"`
3. `POST /api/modpacks/import`，body `{"path":"D:\\xxx.mrpack","name":"可选实例名"}`

导入后会连续完成：创建实例 → 下载 `modrinth.index.json` 里的全部文件 → 解压 `overrides/` 与 `client-overrides/` → 下载原版 + 加载器 → 准备 Java。

### 5.8 安装世界存档

1. 发现页选「世界」标签，选一个地图点开详情。
2. 选一个目标实例，点「安装到实例 saves」。
3. 后台下载 zip → 解压到临时目录 → 找最浅的 `level.dat` → 移动到 `saves/<世界名>/`（重名加 `-2`、`-3`）。
4. 启动实例后，单人游戏列表里就能看到这个世界。

### 5.9 错误分析（崩溃诊断）

**什么时候会出现**：游戏启动失败或运行中崩溃后，实例卡片的状态徽标变红「异常」并多出一个「错误分析」按钮（也只在异常时出现）；后台已经自动分析过一次，点开就是现成结果。

**窗口布局**：

- **左栏（约 58%）日志**：本次启动的完整日志，带行号；自动滚动到第一条 `[x/ERROR]`；错误行红字 + 淡红底，堆栈行灰色缩进，`[x/WARN]` 橙色；顶部显示日志路径与总行数，可「复制日志 / 打开日志文件夹 / 刷新」。
- **右栏（约 42%）结论**：一句话结论（如「缺少前置模组」「Java 版本不匹配」）+ 退出码 + 分析时间；下面「可能的原因」卡片（严重级别色条 + 标题 + 详细说明 + 处理建议）；再下面是「相关模组」（从日志里提取的 `Mod ID` / jar 名 + 缺失或不匹配的提示）。
- **底部**：重新分析 / 复制分析报告（纯文本，可直接贴给别人）/ 打开日志文件夹 / 关闭；左下有「粘贴日志分析」入口，可以把别人的 `latest.log` 贴进来分析。

**分析规则命中后给出的建议是什么**（举例）：

| 结论 | 建议 |
| --- | --- |
| 缺少前置模组 | 回发现页重装该模组（会自动补 required 依赖）；整合包则删实例重装最省事；也可在日志里搜 `Mod ID:` 找到缺哪个 |
| Java 版本不匹配 | 换用日志里要求的 Java 大版本（设置页可指定 java.exe 路径，引擎也会自动下载 Adoptium） |
| 内存不足（OutOfMemoryError） | 设置页把「游戏内存」调大；大型整合包建议 8 GB 以上 |
| 显卡 / 图形环境问题 | 更新显卡驱动；关掉光影；必要时换 LWJGL 版本或加 `-Dorg.lwjgl.util.NoChecks` 排查 |
| 模组解析失败 / 重复模组 / 模组文件损坏 | 按提示删掉冲突或重复的 jar，或用整合包自带版本 |
| Mixin 应用失败 | 通常是模组与游戏版本不匹配；升级/降级该模组 |
| 库下载失败 | 换镜像模式（设置页「镜像测速」挑最快的），重试安装 |

**误报保护**：如果日志里出现过 `Sound engine started`、`Game took ... to start`、`Setting user:` 这类启动成功标志，且其后没有致命特征，会判成「游戏启动成功过（进程已结束，未发现致命错误）」，不显示原因卡片——避免把「玩完正常关游戏」误判为崩溃。

### 5.10 主题与外观

1. 设置页 →「外观」分区。
2. 选预设（绿色 / 蓝色 / 紫色 / 琥珀 / 浅色）——**点一下立刻生效**，无需重启，同时自动保存到后端设置（`settings.theme`）。
3. 想要自己的配色就用「自定义配色」：
   - 三行色板分别对应 **强调色 / 背景色 / 卡片色**，每行 12 个颜色点；
   - 也可以直接手填 Hex（`#RRGGBB` 或 `#RGB`，非法值会被忽略）；
   - 右侧「取色器」用色相 / 饱和度 / 明度三个滑杆自己调，「应用到强调色」；
   - 选中自定义后预设自动切到 `custom`，边框、文字、软色（hover 底、进度条底）由这三个颜色自动派生。
4. 主题是**后端设置的一部分**：换机器、重装、网页版都会跟着变；启动时先用本地缓存上色、再从服务端校正，避免闪一下默认色。
5. 浅色主题专门做过对比度处理（文字、输入框、边框、进度条、Toast、右键菜单、详情抽屉都跟随主题）。

---

## 6. Windows 安装包与系统集成

### 6.1 安装

安装包：`dist/MCLink-Setup-1.7.2.exe`
SHA256：`60339C7E62A6730A996051D70EDA1D0453F2976D69761E9069D830C0AC29BB76`（94,222,848 字节 ≈ 89.9 MB）

安装向导：许可 → 目标目录 → 界面模式 → 开始菜单 → 完成。

- 默认安装位置：`%LOCALAPPDATA%\Programs\MCLink`（HKCU 按用户安装，**不需要管理员权限**）
- 安装包未做代码签名，SmartScreen 提示时选「更多信息 → 仍要运行」

安装目录结构：

```
%LOCALAPPDATA%\Programs\MCLink\
├─ MCLink.exe           # 启动器（快捷方式指向它）
├─ Uninstall.exe        # 卸载器（约 66 KB，独立编译，不内嵌 payload）
├─ mclink.ico           # 图标
├─ mode.txt             # 界面模式：app / web
├─ files.txt            # 文件清单（卸载用）
├─ app\                 # 后端 + 原生界面
│  ├─ MCLink.App.exe    # WPF 界面（.NET 8 self-contained 单文件，约 63 MB）
│  ├─ server.js  lib\  web\  tools\
│  ├─ app.ico
│  └─ data\ instances\ downloads\   # 用户数据（升级/卸载都保留）
└─ runtime\node.exe     # 内置 Node 运行时
```

### 6.2 界面模式

| 模式 | 行为 |
| --- | --- |
| **原生桌面界面** `app`（默认） | 启动器拉起后端 → 等 `/api/health` 就绪 → 用 `app\MCLink.App.exe --url http://127.0.0.1:<端口>` 打开原生窗口 |
| **网页界面** `web` | 启动器拉起后端 → 用默认浏览器打开 `http://127.0.0.1:<端口>` |

手动覆盖：`MCLink.exe --app` / `MCLink.exe --web`；也可以直接编辑 `mode.txt`。

同一个 `MCLink.exe` 在服务已启动时再次运行，只会打开界面，不会重复起进程。

### 6.3 快捷方式

- 桌面：`MCLink`
- 开始菜单：`MCLink`、`停止 MCLink`（`--stop`）、`卸载 MCLink`

### 6.4 写入的注册表（全部 HKCU，卸载时清理）

| 位置 | 作用 | 卸载行为 |
| --- | --- | --- |
| `HKCU\Software\Microsoft\Windows\CurrentVersion\App Paths\mclink.exe` | `Win+R` 输入 `mclink` 直接启动 | 删除整个键 |
| `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\MCLink` | 开机自启（可在「任务管理器 → 启动」里禁用） | 删除该值 |
| `HKCU\Software\Classes\.mrpack` | `.mrpack` 文件关联 → `MCLink.mrpack` | 恢复安装前备份的默认值（`MCLink_backup`）后删除备份值 |
| `HKCU\Software\Classes\MCLink.mrpack\shell\open\command` | `"...\MCLink.exe" --mrpack "%1"` | 删除整个键 |
| `HKCU\Software\Classes\MCLink.mrpack\DefaultIcon` | 关联图标 | 同上 |
| `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\MCLink` | 「应用和功能」里的条目（名称 / 版本 / 发布者 / 图标 / 安装位置 / 静默卸载串 / 估算大小） | 删除 |

### 6.5 静默安装 / 卸载

```powershell
# 静默安装：原生界面模式，装完不启动
MCLink-Setup-1.7.2.exe /S /MODE=app /NOLAUNCH

# 静默安装到自定义目录，网页模式
MCLink-Setup-1.7.2.exe /S /MODE=web /NOLAUNCH /DIR="D:\Apps\MCLink"

# 卸载（保留 instances/ downloads/ data/ 等用户数据）
"%LOCALAPPDATA%\Programs\MCLink\Uninstall.exe" --uninstall /S
```

安装器参数：`/S`（静默）、`/MODE=app|web`、`/NOLAUNCH`、`/DIR=<路径>`。

升级安装是"覆盖式"的：先停掉安装目录下的 node / MCLink.App / MCLink 进程，解包新 payload，再按 `files.txt` 清单删除本次不再提供的旧文件，但**保留** `app\data`、`app\instances`、`app\downloads`。

### 6.6 卸载

开始菜单「卸载 MCLink」或系统「应用和功能」。卸载会：

- 删除快捷方式、注册表三项（含 `.mrpack` 关联恢复）、`Uninstall.exe`
- 删除 `app\lib`、`app\web`、`app\runtime`、`app\tools`、`app\webui` 等可重建内容，以及 `app\data\cache`、`app\data\logs`
- **保留**用户数据：`app\data\config.json`、`app\data\instances.json`、`app\instances\*`、`app\downloads\*`

---

## 7. 目录结构

仓库根目录（GitHub 上的这个仓库本身就是 mclink/ 目录）：

```
mclink/
├─ server.js                 # 后端入口：静态页面 + REST API（默认 127.0.0.1:23777）
├─ package.json              # 无任何 dependencies
├─ start.bat / 启动MCLink.vbs # 源码运行的两种启动方式
├─ lib/
│  ├─ api.js                 # 全部 REST 路由与处理器（约 1600 行）
│  ├─ config.js              # 配置读写、镜像默认值、路径
│  ├─ mirrors.js             # 镜像分组、URL 重写、候选排序、测速、主机评分
│  ├─ http.js                # fetch 封装（超时、UA、缓冲下载、图片校验）
│  ├─ downloader.js          # 并发下载、Range 分片、断点续传、SHA1、看门狗
│  ├─ jobs.js                # 任务模型、进度（单调）、SSE 事件总线
│  ├─ store.js               # 实例管理（instances.json + .mclink.json）
│  ├─ modrinth.js            # Modrinth 搜索/项目/版本/依赖（含版本缓存）
│  ├─ curseforge.js          # CurseForge 镜像 API、项目/文件映射、CDN 选址
│  ├─ curseforge-install.js  # CF 模组/整合包/世界安装
│  ├─ mrpack.js              # .mrpack 解析、内容安装、本地文件导入
│  ├─ optifine.js            # OptiFine 版本列表、OptiFabric 解析、叠加安装
│  ├─ loader-meta.js         # Fabric/Forge/NeoForge/Quilt 加载器版本列表
│  ├─ news.js                # Mojang 启动器新闻接口
│  ├─ java.js                # Java 扫描、版本探测、Adoptium 自动下载
│  ├─ auth.js                # 离线 / Yggdrasil 外置登录
│  ├─ launch.js              # 启动参数组装、classpath/module path、进程；退出码非 0 时自动崩溃分析
│  ├─ crash.js               # 崩溃分析引擎：日志切片、14 条规则、误报保护、结果落盘
│  ├─ zip.js                 # zip 读取/解压（含 maven 清单读取）
│  ├─ util.js                # 路径、JSON、大小、id、目录大小等工具
│  └─ mc/
│     ├─ manifest.js         # 版本清单（走镜像）
│     ├─ rules.js            # libraries rules 求值、URL→分组映射
│     ├─ version.js          # 版本 JSON 合并（inheritsFrom）、占位符
│     ├─ install.js          # 原版文件安装 + 各加载器安装入口
│     └─ processors.js       # NeoForge/Forge install_profile processor 链
├─ web/                      # 网页版界面（原生 HTML/CSS/JS，无构建）
├─ webui/                    # 原生界面（WPF / .NET 8）
│  ├─ MCLink.App.csproj  App.xaml  Program.cs  Boot.cs  CommandLine.cs
│  ├─ Screenshot.cs  app.manifest  build.ps1
│  ├─ Views/                 # 主窗口、侧栏、发现、详情抽屉、实例、下载、设置、错误分析、各对话框
│  ├─ Services/              # ApiClient、AppState、ImageCache、Fmt、Toast、StartupOptions、ThemeService、CrashService
│  ├─ Controls/              # RemoteImage、SmoothProgressBar、转换器
│  ├─ Themes/                # Tokens/Theme/Controls/RemoteImage 样式
│  ├─ Models/Models.cs       # 所有 DTO（含实例状态、任务进度）
│  ├─ Models/CrashModels.cs  # 崩溃分析 DTO（CrashResult / CrashCause / CrashLine / LastExitInfo）
│  └─ Assets/app.ico, app-dark.ico
├─ installer/
│  ├─ setup.cs               # 安装器 + 卸载器（WinForms 向导，内嵌 payload.zip）
│  ├─ launcher.cs            # MCLink.exe 启动器（模式、端口探测、--stop、--mrpack）
│  ├─ build.ps1              # 一键构建安装包
│  ├─ icon.html / icon-dark.html, mclink.ico, icon-*.png
├─ scripts/
│  ├─ e2e.mjs                # 冒烟测试（16 项，SLOW=1 追加整合包）
│  ├─ dev-shot.mjs           # 无头 Chrome 截图
│  ├─ diag-asset.mjs         # 资源下载诊断
│  ├─ diag-batch.mjs         # 小文件并发吞吐诊断
│  ├─ check-sha1-speed.mjs   # SHA1 计算速度
│  ├─ test-crash.mjs         # 崩溃分析引擎单元样例
│  ├─ test-crash2.mjs        # 崩溃分析引擎边界样例（正常退出 / 显卡崩溃）
│  └─ seed-crash-demo.mjs    # 造一个「缺前置崩溃」的演示实例，方便看错误分析界面
├─ tools/imgconv.py          # Pillow 图片转码（webp→png，给 WPF 用）
├─ docs/API.md               # HTTP 接口契约（详细）
├─ docs/ENGINE.md            # 引擎模块契约（详细）
├─ docs/screenshots/         # README 用截图
├─ dist/                     # 构建产物 MCLink-Setup-x.y.z.exe（.gitignore 已排除）
├─ data/                     # 运行时数据：config.json、instances.json、cache/、java/、logs/（自动生成，已排除）
├─ instances/                # 游戏实例（自动生成，已排除）
└─ downloads/                # 本地下载库（mods / resourcepacks / shaderpacks / datapacks / worlds，已排除）
```

> `data/`、`instances/`、`downloads/`、`dist/`、`webui/bin`、`webui/obj`、`installer/build`、
> `webui/.tools` 都是运行时或构建时生成的，已在 `.gitignore` 里排除，**克隆后不需要它们**。

### 模块职责速查

| 模块 | 关键导出 | 职责 |
| --- | --- | --- |
| `mirrors.js` | `candidates(url, group)`、`testGroup`、`recordHostResult` | 把官方 URL 重写成镜像 URL，按延迟/吞吐排序，失败回退 |
| `downloader.js` | `downloadFile`、`downloadMany` | 单文件分片下载 / 多文件并发；SHA1；alternates 换源 |
| `store.js` | `createInstance`、`updateInstance`、`deleteInstance`、`scanInstances` | 实例 CRUD 与元数据恢复 |
| `jobs.js` | `runJob`、`getJob`、`listJobs`、`bus` | 长任务、进度、SSE |
| `mc/install.js` | `prepareInstance`、`installVersionFiles`、`ensureLoaderVersion` | 原版 + 加载器安装主流程 |
| `mc/processors.js` | `runInstallProcessors` | 解出 install_profile 并本地跑 Java processor 链（重映射客户端） |
| `launch.js` | `buildLaunchCommand`、`buildClasspath` | 组装 JVM 参数与游戏参数并启动 |
| `mrpack.js` | `installMrpack`、`installModpackFromFile`、`installContent` | `.mrpack` / 单文件内容安装 |
| `curseforge.js` | `search`、`getProject`、`getFiles`、`fileUrls` | CF 数据与 CDN 地址 |
| `optifine.js` | `listOptifineVersions`、`installOptifine`、`ensureOptifine` | OptiFine 叠加 |
| `crash.js` | `analyzeInstance`、`analyzeText`、`analyzeFile`、`saveCrash`、`readCrash` | 崩溃日志分析、规则匹配、结果落盘 |

---

## 8. 工作原理（引擎细节）

### 8.1 内容源

| 来源 | 接口 | 说明 |
| --- | --- | --- |
| Modrinth | `https://api.modrinth.com/v2`（默认走 MCIM 镜像 `mod.mcimirror.top/modrinth/v2`） | 搜索、项目、版本、依赖；文件 CDN `cdn.modrinth.com`（镜像 `mod.mcimirror.top`） |
| CurseForge | `https://api.curseforge.com/v1`（默认走 MCIM 镜像 `mod.mcimirror.top/curseforge/v1`） | 搜索、项目、文件列表；图标/截图 `media.forgecdn.net`，文件 `mediafilez.forgecdn.net` |

CurseForge `classId` 映射（曾经把世界错写成 4546，实际是 17）：

| classId | 类型 | classId | 类型 |
| --- | --- | --- | --- |
| 6 | 模组 `mod` | 12 | 资源包 `resourcepack` |
| 4471 | 整合包 `modpack` | 6552 | 光影 `shader` |
| 6945 | 数据包 `datapack` | **17** | **世界 `world`** |
| 4546 | 定制内容 `customization` | | |

合并搜索算法：两源各取 `ceil(limit/2)`，交替插入；世界类型只查 CurseForge（Modrinth 没有该类型）。响应里带 `totalModrinth` / `totalCurseforge`。

### 8.2 原版 Minecraft 安装

`prepareInstance()` 顺序执行，每个阶段更新任务阶段名：

1. **版本清单**：`version_manifest_v2.json` → 目标版本 JSON。
2. **客户端 jar**：`<版本>.jar`，> 4 MB 走分片多线程 + SHA1 校验。
3. **库文件**：按 `libraries[].rules` 过滤当前系统/特性，下载到 `<实例>/libraries/<maven 路径>`，natives 单独解压到 `versions/<版本>/natives/`。
4. **资源文件**：`assets/indexes/<id>.json` → 按对象哈希下载到 `assets/objects/<前2位>/<哈希>`，并生成虚拟映射。
5. 写入 `versions/<版本>/<版本>.json`，置实例 `installState=ready`。

实测：1.21.1 原版 3888 个资源对象 / 788 MB + 54 个库 / 59 MB，约 8 分 46 秒（官方源 + 并发 8）；1.20.1 约 703 MB / 3 分 42 秒。

### 8.3 加载器安装

| 加载器 | 做法 |
| --- | --- |
| **Fabric / Quilt** | 取 meta（`meta.fabricmc.net` / BMCLAPI 镜像）中的 loader 版本 → 生成 `inheritsFrom` 原版 的 profile JSON → 补 maven 库 |
| **Forge** | 下载 `forge-<mc>-<ver>-installer.jar` → 本地 `java -jar ... --installClient <实例>`，启动前自动写 `launcher_profiles.json`（否则报 "There is no minecraft launcher profile"）并用 `@argfile` 传 `-Dmaven.repo.local=<实例>\libraries` |
| **NeoForge** | 不跑外部安装器。直接读安装包内 `version.json`（含 `inheritsFrom` 与 47 条库）→ 写版本 JSON → 补库；额外补 `net.neoforged:neoforge:<ver>:universal`（NeoForge 本体；安装器正常流程是从 install_profile 的 libraries 取的） |

### 8.4 OptiFine 叠加安装

| 基础加载器 | 安装方式 |
| --- | --- |
| 无（纯原版） | OptiFine jar 直接放 `mods/`（原版不支持 mods 目录，实际等效于仅解压安装——建议搭配加载器使用） |
| **Forge** | OptiFine jar → `mods/` |
| **Fabric / Quilt** | OptiFine jar + **OptiFabric**（CurseForge 项目 322385，走 cfwidget 取文件）+ **Fabric API**（`P7dR8mSH`）；读取 OptiFabric 的 `fabric.mod.json` 中 `depends.fabricloader` 版本范围，把 Loader 调到满足要求的**最低**版本（例：0.16.9 → 0.16.10） |
| **NeoForge** | 不支持，创建时直接拦截 |

启动前 `ensureOptifine()` 会检查缺失文件并补装。

### 8.5 启动

1. `getMergedVersion()` 按 `inheritsFrom` 递归合并原版与加载器版本 JSON（later wins）。
2. `buildClasspath()` 生成类路径：
   - Fabric / Quilt / 原版：原版 jar + 库
   - 旧 Forge：合并后的 `versions/<loaderId>/<loaderId>.jar` + 库
   - **现代 NeoForge（mainClass 含 `bootstraplauncher`）**：不放任何客户端 jar 到 `-cp`（原版 jar 会变成自动模块 `_1._21._1` 与 `minecraft` 模块冲突），也**不放 universal jar**（它带 `FML-System-Mods: neoforge`，放 classpath 会被当成 MC-BOOTSTRAP 自动模块，读不到游戏层类 → `NoClassDefFoundError: LoadingOverlay`）。universal jar 只作为 mods 扫描路径里的文件被 FML 发现。
3. 占位符替换：`${classpath}`、`${classpath_separator}`、`${library_directory}`、`${version_name}`、`${launcher_name}`、`${launcher_version}`、`${game_directory}`、`${assets_root}`、`${assets_index_name}`、`${auth_player_name}`、`${auth_uuid}`、`${auth_access_token}`、`${user_type}`、`${version_type}`、`${resolution_*}` 等。
4. JVM 参数来自版本 JSON 的 `arguments.jvm`（含 `-DignoreList`、`-DlibraryDirectory`、`-p <module path>`、`--add-modules ALL-MODULE-PATH`），追加设置里的 `javaArgs`、`-Xmx<memoryMB>M`。
5. 外置登录时自动注入 authlib-injector（`-javaagent` + `-Dauthlibinjector.yggdrasil.prefetched`）。
6. 进程输出写入 `data/logs/<实例id>.log`，运行中可在界面查看。

### 8.6 NeoForge processor 链（自动完成）

NeoForge / 现代 Forge 的安装器不是"解压"，而是跑一串 Java processor 把混淆的 client.jar 拆分、重映射、打补丁。MCLink 自己实现了这套链路（`lib/mc/processors.js`），因为官方安装器把库地址写死在 `maven.neoforged.net`（国内不可达）。

步骤（从安装包 `install_profile.json` 读取，按序执行）：

1. `installertools EXTRACT_FILES`（取出 `data/*.lzma`、`win_args.txt` 等）
2. `installertools BUNDLER_EXTRACT`（拆 client.jar / 输出库）
3. `installertools MCP_DATA`（neoform mappings）
4. `installertools DOWNLOAD_MOJMAPS`
5. `installertools MERGE_MAPPING`
6. `jarsplitter` ×2（拆 slim / extra）
7. `AutoRenamingTool`（SRG 重命名）
8. `binarypatcher`（应用 `client.lzma` 补丁）

产出 `libraries/net/neoforged/neoforge/<ver>/neoforge-<ver>-client.jar`（以及进程需要的全部库）。所有 processor 依赖都通过 MCLink 的 mavenCentral 镜像组下载（BMCLAPI / 阿里云 / 腾讯云 / repo1），不需要官方 maven 可达。

### 8.7 Java 检测与下载

- `probeJava()` 解析 `java -version`，取 major 版本与供应商。
- 扫描顺序：`JAVA_HOME`、PATH、Program Files 下常见厂商目录、MCLink 自己的 `data/java`。过滤 `javapath` 转发器。
- 按版本 JSON 的 `javaVersion.majorVersion` 选择；没有匹配时（开启 `autoJava`）用 Adoptium API（含 TUNA 镜像）下载对应大版本到 `data/java/<major>/`。
- 1.16 及以下通常 Java 8，1.17–1.20.4 通常 17，1.20.5+ 需要 21（以版本 JSON 为准）。

### 8.8 下载器

- 多文件并发（`maxConcurrent`，默认 4）；单文件 > 4 MB 自动 Range 分片（`downloadThreads`，默认 4）。
- 分片按 Range 独立下载到 `.segN`，合并后统一计算并校验整文件 SHA1（期望值来自 Modrinth / Mojang / CurseForge 元数据）。
- 镜像候选顺序由 `mirrors.js` 决定：启用的镜像按主机评分排序，官方源永远垫底兜底。
- `downloadFile` 支持 `alternates`（多个 URL 轮流试）与 `tolerateErrors`（批量下载允许部分失败，返回失败清单）。
- 连接看门狗 120 s（等响应头），传输看门狗 45 s（无数据）→ 中断换源，避免任务永久挂起拖死服务。
- 实测：4 线程分片下载 23 MB `client.jar` 约 3.5–4.8 s；并发过高会被 CDN 限速（实测 40 并发比 8 并发慢并大量超时），所以小文件并发默认仍是 4–8。

### 8.9 任务系统

- `runJob(type, title, fn, meta)` → `type` 为 `install` / `download` / `launch`。
- 任务对象含 `status`（queued/running/done/error/cancelled）、`progress`、`progressInfo{bytes,totalBytes,files,totalFiles,percent,message}`、`logs[]`、`meta`。
- 进度百分比**单调不减**（内部 `_percentFloor`，上限 99.5%），阶段切换不会回跳。
- `GET /api/jobs/:id/stream` 是单任务 SSE；`GET /api/events` 是全局 SSE；也支持轮询 `GET /api/jobs`。
- 删除实例时会自动取消该实例的运行中任务，并异步补删目录（防止下载流写坏已删目录导致未捕获异常）。

### 8.10 崩溃分析引擎（`lib/crash.js`）

**触发**：`launch.js` 里游戏进程 `exit` 事件中，若退出码非 0 则延迟 600 ms（等日志刷盘）后调用 `analyzeInstance`，结果写入 `data/crash/<实例>.json`，并把 `{code, at, headline}` 写进实例的 `lastExit`；退出码为 0 时清空 `lastExit`。

**处理流程**：

1. 日志路径：`data/logs/<实例 id>.log`（追加式，每次启动写一行 `===== <ISO时间> 启动实例 <id>（版本 <ver>） =====` 作为分节）。
2. 只读日志**尾部 4 MB**，从换行处截断，再按启动分节正则找到**最后一次启动**，`sessionStartLine` 记录它在完整日志里的行号。
3. 在本次会话内扫描：错误行（`[x/ERROR]`）、警告行（`[x/WARN]`）、堆栈行（`^\s+at `、`Caused by:`、`Suppressed:`），`blockEnd()` 会把一条错误的整段堆栈一起吃掉。
4. **摘录窗口**：取错误块的「前 40 行 + 错误块 + 后 12 行」（`PRE_CONTEXT` / `POST_CONTEXT`），每行标注 `level = normal | error | warn | stack` 与 `highlight`，前端据此上色并自动滚到第一条 error。
5. **规则匹配**：14 条规则（见 2.6）按正则命中，产出 `causes[]`（severity / title / detail / suggestion），用 `supersedes` 去重（例如命中「缺前置模组」就不再多报「模组解析失败」「Fabric 版本不满足」），最多 6 条。
6. **模组提取**：从 `Mod ID: 'x'`、`Found mod file "x.jar"`、`Mixin apply failed ... (modid)`、`Skipping ... "x.jar"` 里抽出最多 12 个相关模组。
7. **误报保护**：先找日志里最后的「启动成功标志」（`Backend library: LWJGL`、`Sound engine started`、`Game took`、`Setting user:`、`OpenAL initialized`）；若存在且其后没有致命特征（`EXCEPTION_ACCESS_VIOLATION`、`OutOfMemoryError`、`The game crashed whilst`、`Minecraft Crash Report`、`ModResolutionException`、`Missing or unsupported mandatory dependencies`、`UnsupportedClassVersionError` 等），则判定 `crashed=false`、`headline=游戏启动成功过（进程已结束，未发现致命错误）`，并清空原因列表 —— 这样「玩完正常关游戏」不会被误判成崩溃（实测 ATM10 正常游玩后退出，日志末尾仍有可忽略的 NoClassDefFoundError，正是这条保护救了它）。
8. 输出还包含 `rawTail`（最后 60 行原文，供报告复制）与 `truncated`（是否因 4 MB 上限截断）。

**性能**：4 MB 上限 + 单趟扫描，20 万行日志解析实测 25–40 ms，不会卡住服务。

**对外接口**：`POST /api/instances/:id/analyze`（重新分析）、`GET /api/instances/:id/crash`（读最近一次结果）、`POST /api/crash/analyze`（`{text}` 或 `{path}`，用于「粘贴日志分析」）。

---

## 9. 镜像源与网络

### 9.1 分组与默认值

| 分组 | 默认镜像（按顺序） | 用于 |
| --- | --- | --- |
| `modrinthApi` | MCIM 镜像 `mod.mcimirror.top/modrinth/v2`、官方 `api.modrinth.com/v2` | 搜索 / 项目 / 版本 |
| `modrinthCdn` | `mod.mcimirror.top`、`cdn.modrinth.com` | 模组 / 整合包文件 |
| `minecraft` | BMCLAPI `bmclapi2.bangbang93.com`、Mojang `piston-meta.mojang.com` | 版本清单 / jar / 库 / 资源 |
| `fabricMeta` | BMCLAPI `.../fabric-meta`、官方 `meta.fabricmc.net` | Fabric 元数据 |
| `fabricMaven` | BMCLAPI Maven、`maven.fabricmc.net`（默认关） | Fabric 库 |
| `quiltMeta` | `meta.quiltmc.org` | Quilt 元数据 |
| `forgeMaven` | BMCLAPI Maven、`maven.minecraftforge.net`（默认关） | Forge 库 |
| `neoforgeMaven` | BMCLAPI Maven、`maven.neoforged.net/releases`（默认关） | NeoForge 库 |
| `mavenCentral` | BMCLAPI `/maven`、阿里云、腾讯云、`repo1.maven.org/maven2` | Forge/NeoForge processor 与通用库 |
| `adoptium` | `api.adoptium.net`、TUNA `mirrors.tuna.tsinghua.edu.cn/Adoptium` | 自动下载 Java |
| `curseforgeApi` | MCIM `mod.mcimirror.top/curseforge/v1` | CF 搜索 / 项目 / 文件 |
| `curseforgeCdn` | `mediafilez.forgecdn.net`、`edge.forgecdn.net` | CF 文件下载 |
| `curseforgeMedia` | `media.forgecdn.net` | CF 图标 / 截图 |

`quiltMaven`、`forgeInstaller` 是历史遗留的空分组，保留兼容。

### 9.2 三种模式

| 模式 | 行为 |
| --- | --- |
| `auto`（默认） | **镜像优先**：已启用镜像按实测延迟/吞吐排序，失败或超时自动回退官方；官方永远排在镜像之后 |
| `official` | 只走官方地址 |
| `mirror` | 只走镜像（全部失败时仍允许官方兜底） |

特例：`mavenCentral` 分组**忽略模式**始终镜像优先，因为 `maven.neoforged.net` 在部分网络下完全不可达（连接超时），直连官方必然失败。

### 9.3 URL 重写规则

镜像不是简单替换域名，而是按分组规则把官方 URL 换成镜像 base：

- Modrinth：`api.modrinth.com/v2` ↔ `mod.mcimirror.top/modrinth/v2`；文件 `cdn.modrinth.com` ↔ `mod.mcimirror.top`
- Minecraft：`piston-meta.mojang.com`、`piston-data.mojang.com`、`libraries.minecraft.net`、`resources.download.minecraft.net` → BMCLAPI
- Fabric：`meta.fabricmc.net` → `bmclapi2.bangbang93.com/fabric-meta`；`maven.fabricmc.net` → BMCLAPI Maven
- Forge / NeoForge：`maven.minecraftforge.net`、`maven.neoforged.net/releases` → BMCLAPI `/maven`（或阿里云 / 腾讯云 / repo1）
- CurseForge：固定走 MCIM 与 `mediafilez` / `media.forgecdn.net`

### 9.4 CurseForge 网络实况

在本机网络实测：

| 地址 | 结果 |
| --- | --- |
| `curseforge.com`、`api.curseforge.com`、`edge.forgecdn.net` | 403（直连不可用） |
| `mod.mcimirror.top/curseforge/v1` | 可用（默认源） |
| `media.forgecdn.net`（图标/截图） | 可用 |
| `mediafilez.forgecdn.net`（文件） | 可用 |

因此即使填了 CurseForge API Key，也仍然先走镜像，失败再试官方。

---

## 10. 配置说明

### 10.1 数据目录

默认 `mclink/data/`（可用 `MCLINK_DATA` 覆盖）：

```
data/
├─ config.json       # 镜像 + 设置
├─ instances.json    # 实例索引
├─ cache/
│  ├─ installers/    # Forge / NeoForge 安装器 jar
│  ├─ processors/    # processor 库与工作目录
│  ├─ images/        # /api/image 图片缓存（转码后按 format 存）
│  └─ tmp/           # 图片转码临时文件
├─ java/             # 自动下载的 Java 运行时
└─ logs/             # 每个实例一份启动日志 <实例id>.log
```

### 10.2 `config.json` 结构

```jsonc
{
  "mirrors": {
    "minecraft": [
      { "name": "BMCLAPI（国内加速）", "base": "https://bmclapi2.bangbang93.com", "enabled": true }
    ]
    // …其它分组
  },
  "settings": {
    "memoryMB": 4096,
    "maxConcurrent": 4,
    "downloadThreads": 4,
    "javaPath": "",
    "javaArgs": "",
    "username": "Steve",
    "authType": "offline",
    "yggdrasilUrl": "",
    "yggdrasilEmail": "",
    "yggdrasilPassword": "",
    "mirrorMode": "auto",
    "instancesDir": "<项目>/instances",
    "downloadsDir": "<项目>/downloads",
    "autoJava": true,
    "closeOnLaunch": false,
    "language": "zh-CN",
    "cfApiKey": ""
  }
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `memoryMB` | number | 游戏内存（`-Xmx`），默认 4096 |
| `maxConcurrent` | number | 同时下载文件数 |
| `downloadThreads` | number | 单文件分片线程数 |
| `javaPath` | string | 指定 `java.exe`；空 = 自动 |
| `javaArgs` | string | 额外 JVM 参数 |
| `username` | string | 离线用户名 |
| `authType` | `offline` \| `yggdrasil` | 登录方式 |
| `yggdrasilUrl` / `yggdrasilEmail` / `yggdrasilPassword` | string | 外置登录凭据 |
| `mirrorMode` | `auto` \| `official` \| `mirror` | 镜像策略 |
| `instancesDir` / `downloadsDir` | string | 实例 / 下载库根目录 |
| `autoJava` | boolean | 缺失 Java 时自动下载 |
| `closeOnLaunch` | boolean | 启动游戏后是否关闭启动器界面 |
| `cfApiKey` | string | CurseForge API Key（可空） |

> 修改 `mirrors` 里的分组时注意：`deepFill` **不会覆盖** `config.json` 中已存在的分组，新增的默认分组要手动补或者点「重置镜像源」。

### 10.3 环境变量

| 变量 | 作用 |
| --- | --- |
| `MCLINK_NO_OPEN=1` | 启动后不自动打开浏览器（启动器与测试用） |
| `MCLINK_PORT=30000` | 指定监听端口（默认 23777，占用则 +1 顺延） |
| `MCLINK_DATA=/path` | 指定数据目录（便于隔离测试） |
| `MCLINK_PYTHON=<python.exe>` | 指定 Pillow 转码用的 Python（`/api/image?format=png` 需要） |
| `DOTNET_BUNDLE_EXTRACT_BASE_DIR` | .NET 单文件解包目录；启动器会自动设为 `%LOCALAPPDATA%\MCLink\bundle` |

---

## 11. HTTP API 摘要

完整契约见 [docs/API.md](docs/API.md)。服务地址 `http://127.0.0.1:23777`，全部返回 JSON。

| 分组 | 端点 |
| --- | --- |
| 基础 | `GET /api/health`、`GET /api/tags`、`GET /api/events`（全局 SSE） |
| Modrinth | `GET /api/project/:id`、`GET /api/project/:id/versions`、`GET /api/version/:id`、`GET /api/modrinth/search` |
| 合并搜索 | `GET /api/search?type=&q=&source=all&limit=&offset=` |
| CurseForge | `GET /api/cf/status`、`GET /api/cf/search`、`GET /api/cf/categories`、`GET /api/cf/mod/:id`、`GET /api/cf/mod/:id/files`、`POST /api/cf/mod/:id/install`、`POST /api/cf/modpack/:id/install`、`GET /api/cf/world/:id`、`GET /api/cf/world/:id/files`、`POST /api/cf/world/:id/install` |
| 下载 | `POST /api/download/version`、`POST /api/download/raw`、`POST /api/cf/download`、`GET /api/library`、`DELETE /api/library`、`POST /api/library/open` |
| 整合包 | `POST /api/modpacks/install`、`POST /api/modpacks/import`、`POST /api/instances/:id/install-modpack` |
| 实例 | `GET/POST /api/instances`、`PATCH/DELETE /api/instances/:id`、`POST /api/instances/:id/prepare`、`/launch`、`/install-mod`、`/install-content`、`/optifine`、`GET /api/instances/:id/logs`、`/contents`、`POST /api/instances/:id/open-folder`、`DELETE /api/instances/:id/contents/:kind/:name` |
| 错误分析 | `POST /api/instances/:id/analyze`（重新分析，body `{exitCode}`）、`GET /api/instances/:id/crash`（最近一次结果）、`POST /api/crash/analyze`（body `{text}` 或 `{path}`） |
| 任务 | `GET /api/jobs`、`GET /api/jobs/:id`、`GET /api/jobs/:id/stream`（SSE）、`POST /api/jobs/:id/cancel`、`POST /api/jobs/clear` |
| 设置 | `GET/POST/PUT /api/settings`（含 `theme`）、`POST /api/settings/mirrors`、`POST /api/settings/mirrors/reset`、`POST /api/mirrors/test` |
| 其他 | `GET /api/image?src=&format=png`、`GET /api/java`、`GET /api/news`、`GET /api/minecraft/versions`、`GET /api/loaders/versions`、`GET /api/optifine/versions` |

示例：

```powershell
# 健康检查
Invoke-RestMethod http://127.0.0.1:23777/api/health

# 合并搜索（Modrinth + CurseForge 交替）
Invoke-RestMethod 'http://127.0.0.1:23777/api/search?type=mod&q=sodium&source=all&limit=10'

# 世界（CurseForge classId=17）
Invoke-RestMethod 'http://127.0.0.1:23777/api/cf/search?type=world&sort=downloads&limit=6'

# 发一个下载任务
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:23777/api/download/version `
  -ContentType 'application/json; charset=utf-8' `
  -Body ([Text.Encoding]::UTF8.GetBytes('{"versionId":"<versionId>"}'))

# 导入本地整合包
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:23777/api/modpacks/import `
  -ContentType 'application/json; charset=utf-8' `
  -Body ([Text.Encoding]::UTF8.GetBytes('{"path":"D:\\packs\\pack.mrpack"}'))

# 重新分析某个实例的崩溃（读它最新的启动日志）
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:23777/api/instances/<id>/analyze `
  -ContentType 'application/json; charset=utf-8' -Body '{"exitCode":1}'

# 分析任意日志文本
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:23777/api/crash/analyze `
  -ContentType 'application/json; charset=utf-8' `
  -Body ([Text.Encoding]::UTF8.GetBytes('{"text":"[main/ERROR] OutOfMemoryError: Java heap space"}'))

# 保存主题（自定义强调色）
Invoke-RestMethod -Method Put -Uri http://127.0.0.1:23777/api/settings `
  -ContentType 'application/json; charset=utf-8' `
  -Body '{"theme":{"preset":"custom","accent":"#66CCFF","background":"#101418","surface":"#181F27"}}'
```

> 注意：`/api/jobs/:id` 与 `/api/project/:id`、`/api/cf/mod/:id` 的响应是**包装对象**（`{ job }`、`{ project }`、`{ versions, total }` 等），取字段前先取 `.job` / `.project`。

---

## 12. 命令行参数

### 12.1 `MCLink.exe`（安装目录下的启动器）

| 参数 | 说明 |
| --- | --- |
| 无参数 | 读 `mode.txt`（缺省 `app`）：拉起后端 → 等健康检查 → 打开原生界面或默认浏览器 |
| `--app` | 强制原生桌面界面 |
| `--web` | 强制网页界面（默认浏览器） |
| `--stop` | 结束本安装目录的 node 与 MCLink.App 进程 |
| `--mrpack <文件>` / `--import <文件>` | 服务就绪后先提交本地整合包导入任务，再打开界面 |

日志：`<安装根>\app\data\logs\launcher.log`；端口探测范围 23777–23797。

### 12.2 `MCLink.App.exe`（原生界面）

| 参数 | 说明 |
| --- | --- |
| `--url <http://…>` / `--base-url` | 后端地址（优先于 `MCLINK_URL` 环境变量） |
| `--view discover\|instances\|downloads\|settings` / `--page` | 启动后打开哪个页面 |
| `--discover-type mod\|modpack\|resourcepack\|shader\|datapack\|world\|vanilla` | 发现页默认标签 |
| `--dialog create\|detail\|logs\|crash\|crash-paste` | 启动后自动打开对应对话框（`crash` 打开崩溃分析、`crash-paste` 打开粘贴日志分析；调试 / 截图用） |
| `--window-width` / `--window-height`（`--width` / `--height`） | 初始窗口尺寸（默认 1440×920，最小 1100×700） |
| `--screenshot <png>` | 启动后截图并退出（配合 `--screenshot-delay <ms>`、`--view-y <px>`） |
| `--web` / `--browser` | 不开窗口，直接用默认浏览器打开后端地址后退出 |
| `--log-dir <目录>` | 指定日志目录 |
| `--diag` / `--debug` / `--verbose` | 输出诊断日志 |

### 12.3 安装器 `MCLink-Setup-x.y.z.exe`

| 参数 | 说明 |
| --- | --- |
| `/S` 或 `/silent` / `--silent` | 静默安装 |
| `/MODE=app` / `/MODE=web` | 界面模式 |
| `/NOLAUNCH` | 装完不启动 |
| `/DIR=<路径>` | 自定义安装目录 |

卸载器：`Uninstall.exe --uninstall /S`。

### 12.4 后端 `server.js`

```bash
node server.js                    # 默认
MCLINK_NO_OPEN=1 node server.js   # 不打开浏览器
MCLINK_PORT=30000 node server.js  # 指定端口
MCLINK_DATA=/tmp/mclink node server.js  # 指定数据目录
```

---

## 13. 从源码构建

### 13.1 构建原生界面（webui）

前置：本机 .NET SDK 8。构建脚本会优先用项目内的 `webui/.tools/dotnet`（首次会自动下载 8.0.404 SDK 到该目录），并把 `DOTNET_CLI_HOME` / `NUGET_PACKAGES` / `TEMP` / `APPDATA` 重定向到项目内，避免污染用户目录。

```powershell
# framework-dependent（开发迭代用，体积小，需目标机装 .NET 8 Desktop Runtime）
powershell -ExecutionPolicy Bypass -File webui\build.ps1

# self-contained 单文件（安装包用，目标机无需 .NET）
powershell -ExecutionPolicy Bypass -File webui\build.ps1 -SelfContained -Version 1.7.2

# 只输出一行 JSON（给 build.ps1 串联用）
powershell -ExecutionPolicy Bypass -File webui\build.ps1 -SelfContained -Json
```

| 参数 | 说明 |
| --- | --- |
| `-Version x.y.z` | 传给 MSBuild 的 `Version`/`FileVersion`/`AssemblyVersion` |
| `-Configuration Release\|Debug` | 默认 Release |
| `-SelfContained` | 单文件自包含发布 |
| `-Clean` | 先清理 |
| `-Json` | 最后一行输出 `{version, configuration, selfContained, exePath, builtAt}` |

产物：

- framework-dependent：`webui\bin\Release\net8.0-windows\MCLink.App.exe`（+ dll / deps.json / runtimeconfig.json 共 4 个文件）
- self-contained：`webui\bin\Release\net8.0-windows\win-x64\publish\MCLink.App.exe`（单文件约 63 MB）
- 元数据：`webui\bin\last-build.json`

> 重编译前先 `Stop-Process -Name MCLink.App`，否则 MSB3027（文件被占用）。

### 13.2 一键构建安装包

只需要 .NET Framework 自带的 `csc.exe`（无需 Visual Studio）。有 7-Zip 时压缩更快。

```powershell
powershell -ExecutionPolicy Bypass -File installer\build.ps1                 # 版本号默认取 installer\build.ps1 顶部的 $Version（当前 1.7.2）
powershell -ExecutionPolicy Bypass -File installer\build.ps1 -Version 1.7.2
powershell -ExecutionPolicy Bypass -File installer\build.ps1 -SkipUi         # 跳过界面构建（复用已有 publish）
```

`build.ps1` 做的事：

1. 用 `webui\build.ps1 -SelfContained` 构建原生界面，产物复制进 `payload\app\`
2. 收集后端：`server.js`、`package.json`、`README.md`、`lib/`、`web/`、`tools/` + `runtime\node.exe`
3. 编译 `launcher.cs` → `MCLink.exe`（约 53 KB）
4. 同一份 `setup.cs` 不带 payload 再编一份 → `Uninstall.exe`（约 67 KB，卸载器瘦身）
5. 打包 `payload.zip`（约 89 MB）
6. 编译 `setup.cs` 并把 `payload.zip` 内嵌为资源 → `dist\MCLink-Setup-<版本>.exe`
7. 最后 `icacls <安装包> /setintegritylevel Medium`

产物：`dist\MCLink-Setup-1.7.2.exe`，约 90 MB。

### 13.3 图标

- 侧栏 / exe 图标：`installer/icon.html`（绿色渐变圆角方块 + 深色 M 折线）
- 标题栏 / 任务栏图标：`installer/icon-dark.html`（深色圆角方块 + 绿色 M，无描边）

改完 HTML 后用 headless Chrome 渲染 512 px PNG，再用 Pillow 打包成多尺寸 ico：

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --disable-gpu `
  --hide-scrollbars --default-background-color=00000000 --window-size=512,512 `
  --screenshot=installer\icon-dark-512.png "file:///<项目>/installer/icon-dark.html"

& <python> -c "from PIL import Image; im=Image.open(r'installer/icon-dark-512.png').convert('RGBA'); im.save(r'webui/Assets/app-dark.ico', format='ICO', sizes=[(s,s) for s in [16,20,24,32,40,48,64,128,256]])"
```

### 13.4 构建时的坑（都已踩过）

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 安装包双击无反应 / 静默安装 exit=1 | 工作区目录带 Windows **低完整性（Low IL）** 标签，编译产物继承后无法写用户目录 | `build.ps1` 末尾已自动 `icacls /setintegritylevel Medium`；手动编译时也要做 |
| `The term 'pwsh' is not recognized` | 本机只有 Windows PowerShell 5.1 | 构建脚本已改为用当前 `powershell.exe` 的绝对路径调子脚本 |
| `error CS1567` | `build\` 目录不存在 | 先 `New-Item -ItemType Directory -Force build` |
| `CS0006: 未能找到元数据文件 Microsoft.Win32.Registry.dll` | .NET Framework 没有该程序集 | `csc` 参数里不要加它（HKCU 写入用 `Microsoft.Win32.Registry` 的 `Registry.CurrentUser`，随 mscorlib 提供） |
| 源码文件出现 BOM 导致 Node/JSON 报错 | PowerShell 5.1 的 `Set-Content -Encoding utf8` 默认写 BOM | 用 `[IO.File]::WriteAllText($p, $t, (New-Object Text.UTF8Encoding($false)))` |
| .NET 单文件 exe 启动报 `Failed to create directory %TEMP%\.net\...` | 单文件默认解包到受限临时目录 | 启动器已自动设 `DOTNET_BUNDLE_EXTRACT_BASE_DIR=%LOCALAPPDATA%\MCLink\bundle` |
| 点快捷方式后界面显示"服务离线" | 快捷方式曾指向 `app\MCLink.App.exe`（界面自己不起后端） | 快捷方式已改为指向安装根的 `MCLink.exe` 启动器 |

---

## 14. 测试与验证

### 14.1 冒烟测试

先启动服务，然后：

```bash
node scripts/e2e.mjs            # 16 项检查（快速）
SLOW=1 node scripts/e2e.mjs     # 追加 1 项：真实安装一个整合包（Fabulously Optimized，约 30 MB）
```

覆盖：健康检查 / 标签 / 搜索 / 项目详情+版本列表 / 下载到本地库 / 创建实例 / 列实例 / 装模组含依赖 / 读实例文件 / **错误分析（实例日志，含真实落盘断言）** / 删除实例 / 设置与镜像 / `.mrpack` 导入参数校验 / 错误分析（任意日志文本）/ **主题设置持久化** / 静态页面。

最近一次实测输出（节选）：

```
✓ 健康检查 — v1.7.2
✓ 标签接口 — 925 个版本 / 29 个加载器 / 126 个分类
✓ 搜索 Sodium — 278 条结果
✓ 项目详情 + 版本列表 — Sodium / mc1.20.1-0.5.13-fabric
✓ 下载单个版本到本地库 — 949 KB / 1 个文件
✓ 安装模组（含依赖）到实例 — 3 个模组
✓ 错误分析：实例日志 — 缺少前置模组 / 1 条原因 / 摘录 14 行
✓ 设置 / 镜像源 — 15 个镜像分组 / Java 5 个
✓ 本地 .mrpack 导入接口（参数校验） — 缺少路径时正确报错
✓ 错误分析：任意日志文本 — 2 条原因 / 摘录 8 行
✓ 主题设置持久化 — preset=custom accent=#66CCFF
✓ 静态页面 — 5.6 KB
结果：16 通过，0 失败
```

### 14.2 其他脚本

| 脚本 | 用途 |
| --- | --- |
| `scripts/dev-shot.mjs` | 无头 Chrome 截网页版界面：`node scripts/dev-shot.mjs "/" docs/screenshots/discover.png 6000` |
| `scripts/diag-asset.mjs` | 逐个资源探测镜像下载速度 |
| `scripts/diag-batch.mjs [N] [轮数]` | 小文件并发吞吐诊断（曾用它发现"并发太高反而更慢"） |
| `scripts/check-sha1-speed.mjs` | SHA1 计算速度基准 |

### 14.3 已完成的关键真实验证

- **Modrinth**：搜索 / 项目 / 版本 / 依赖 / SHA1 下载；MCIM 镜像 76 ms vs 官方 220 ms。
- **整合包**：Fabulously Optimized 1.20.1（51 个文件 / 26.6 MB）安装成功并自动识别为 Fabric 0.14.23。
- **CurseForge 整合包**：All the Mods 10（1.21.1 NeoForge 21.1.265）完整安装 1.6 GB → 补齐 universal jar → 自动跑 processor 链生成重映射客户端 → **成功进入游戏**（窗口标题 `All The Mods 10 v8.5`，499 个模组，启动耗时约 96–114 秒）。
- **CurseForge 世界**：Oneblock 安装到 `saves/`（1444 个文件），`level.dat` 校验通过。
- **OptiFine 叠加**：Fabric 1.20.1 + OptiFine I6 → 自动装 OptiFabric 1.14.3 + Fabric API，并把 Loader 从 0.16.9 上调到 0.16.10。
- **下载器**：4 线程分片 23 MB client.jar 3.5–4.8 s；1.4.0 起"创建即下载"实测 1.20.1 约 703 MB / 3 分 42 秒。
- **安装包**：1.6.2 ~ 1.7.2 全部做过静默安装 → 快捷方式 → 启动 → `--stop` → 卸载 → 注册表回滚的完整回归；`.mrpack` 双击关联实测可自动创建实例并导入。
- **错误分析**：NeoForge 缺前置样本 → 结论「缺少前置模组」+ 相关模组（indium / fabric-rendering-fluids-v1）；OOM 样本 → 「内存不足」；正常退出与「启动成功后关游戏」→ 正确判定为非崩溃；20 万行日志解析 24–37 ms；WPF 分析窗口实测自动滚到第一条 error、堆栈灰、error 红。
- **主题**：5 套预设 + 自定义 `#66CCFF` 实测可保存并重启后保持（后端 `settings.theme` 为权威来源）；浅色主题下侧栏、输入框、Toast、右键菜单均验证可读。

---

## 15. 常见问题与排障

| 现象 | 可能原因 | 处理 |
| --- | --- | --- |
| 浏览器/界面提示"服务离线" | 后端没起来，或端口被另一个版本占用 | 看 `app\data\logs\launcher.log`；`MCLink.exe --stop` 后重开；源码运行时确认 `node server.js` 没退出 |
| 端口 23777 被占用 | 同时跑了安装版与源码版 | 杀掉占用进程（`Get-NetTCPConnection -LocalPort 23777 -State Listen`），或直接用 `MCLINK_PORT` 换端口 |
| 下载很慢 | 镜像被限速 / 并发过高 | 设置里降并发到 2–4；分组测速挑快的镜像；`mirrorMode` 试 `auto` |
| 大量 `TimeoutError` / 任务卡住不动 | 旧版本看门狗缺陷（已修） | 升级到 1.6.x；任务可取消后重试 |
| NeoForge 安装报 `These libraries failed to download` | 官方 maven 不可达 | 已是历史问题：1.5+ 走 mavenCentral 镜像组 + 本地 processor 链，不再依赖官方 maven |
| 启动报 `NoClassDefFoundError: LoadingOverlay` | universal jar 被错误放进 classpath（1.6.0 及以前） | 升级到 1.6.1+（现代 NeoForge 不再把 universal jar 与客户端 jar 放进 `-cp`） |
| Forge 安装报 `There is no minecraft launcher profile` | 缺 `launcher_profiles.json` | 1.5+ 会自动写入，无需手动处理 |
| 游戏启动报 Java 版本不符 | 本机没有对应大版本 Java | 设置里开启自动 Java，或手动指定 `java.exe` |
| 资源包 / 光影图标不显示 | 源站给的是 webp，WPF 不支持 | 图片统一走 `/api/image?src=…&format=png`（需要 Pillow，缺失时返回原图） |
| CurseForge 搜索报 403 / 限速 | 未配 API Key，走公开镜像 | 设置里填 API Key（仍需镜像中转），或降低请求频率 |
| 双击 `.mrpack` 没反应 | 关联被其他启动器抢占 | 重新运行安装包；或 `MCLink.exe --mrpack <文件>` 手动导入 |
| 卸载后 `.mrpack` 打不开 | 卸载恢复了原有关联 | 属预期行为（安装时会备份原关联） |
| 安装包被杀软/SmartScreen 拦 | 未做代码签名 | 选「更多信息 → 仍要运行」 |

---

## 16. 已知限制

- **微软正版登录未支持**：目前只有离线登录与外置 Yggdrasil 登录。
- **Windows 为主**：原生界面（WPF）与安装包仅 Windows；后端 Node 服务理论可跨平台运行（网页版可用），但未在 Linux/macOS 上做完整回归。
- **数据包目录**：安装到实例的 `datapacks/`，实际游玩通常需要移动到 `saves/<世界>/datapacks/`。
- **世界（地图）只有 CurseForge 有**：Modrinth 没有该内容类型。
- **单机工具**：默认只监听 `127.0.0.1`，请勿直接暴露到公网（没有鉴权）。
- **磁盘占用**：每个实例都会各自保存 `libraries/` 与 `assets/`（约 700 MB–1 GB/实例），多实例会重复占用；`data/cache` 与 `downloads/` 也会累积。
- **安装包体积**：约 90 MB（内含 Node 运行时 60 MB + 原生界面 63 MB 压缩后）。
- **CurseForge 依赖关系**需要 API Key 才能读取，无 Key 时依赖需手动补。
- **错误分析只覆盖 MCLink 启动的实例**：日志来自 `data/logs/<实例>.log`，用官方启动器或别的启动器玩的崩溃不在分析范围内（可用「粘贴日志分析」手动贴）。
- **主题只作用于原生界面（WPF）**：网页版 `web/` 目前固定深色，不跟随 `settings.theme`。
- **误报保护是启发式的**：极端情况下（例如日志被模组刷屏、崩溃发生在启动成功标志之后但特征不在规则库里）可能给出「未发现致命错误」，此时点「复制分析报告」把原文贴给作者最快。

---

## 17. 版本历史

| 版本 | 主要变化 |
| --- | --- |
| 1.0.0 | 首个可用版本：Modrinth 搜索 / 整合包安装 / MC 安装 / 启动，多镜像 + 断点续传 |
| 1.1.0 | 自研 C# 安装器（Inno Setup 因工作区 Low IL 问题无法使用）；卸载器、快捷方式、模式选择 |
| 1.2.0 | OptiFine 叠加安装（类 PCL）：每加载器一行 + OptiFine 独立行，自动补 OptiFabric / Fabric API |
| 1.3.0 | 发现页新闻栏（Mojang 官方新闻）+「原版」标签 |
| 1.4.0 | 创建实例即下载全部文件（MC 本体 / 库 / 资源 / 加载器 / OptiFine / Java） |
| 1.5.0 | 接入 CurseForge（镜像 + 合并搜索）；全新的 WPF 原生界面替代网页前端；图片 webp→png 转码；版本列表缓存 |
| 1.6.0 | CurseForge 世界（地图）下载安装到 `saves/`；本地 `.mrpack` 导入（双击关联 / `--mrpack` / API） |
| 1.6.1 | 修复 NeoForge 整合包启动崩溃（universal jar 与客户端 jar 不再进 classpath）；ATM10 实测进入游戏 |
| 1.6.2 | 界面 bug 修复 + 全套动画；补齐注册表：App Paths、开机自启、`.mrpack` 文件关联 |
| 1.6.3 | 深色系统标题栏；修复搜索框左侧内嵌边框 bug；侧栏改为开发人员信息；品牌图标改为网页同款 |
| 1.6.4 | 窗口标题栏图标改为深色版 |
| 1.6.5 | 去掉深色图标外圈的绿边 |
| 1.7.0 | 错误分析与崩溃诊断（PCL 式左右分栏日志窗口、14 条规则、误报保护、自动落盘）；主题系统（5 套预设 + 自定义三色组 + HSV 取色器，后端持久化）；一批新动画 |
| 1.7.1 | 修复窗口图标丢失（深色图标全窗口覆盖）；次级按钮底色改深色；修复换主题后动态生成元素不跟随配色的问题 |
| 1.7.2 | 次级按钮底色统一为 `#0B0E13`；徽标 / 提示条圆角与按钮统一（10 / 12），不再用全圆胶囊；当前版本 |

---

## 18. 致谢

- [Modrinth](https://modrinth.com/)：内容与 API
- [CurseForge](https://www.curseforge.com/)：内容（经 MCIM 镜像访问）
- [MCIM](https://github.com/mcmod-info-mirror/mcim-api)：Modrinth / CurseForge 国内镜像
- [BMCLAPI](https://bmclapi2.bangbang93.com/)：Minecraft 资源与加载器镜像
- [Fabric](https://fabricmc.net/) / [Quilt](https://quiltmc.org/) / [Forge](https://minecraftforge.net/) / [NeoForge](https://neoforged.net/)：加载器生态
- [Adoptium](https://adoptium.net/)：Java 运行时
- 界面用 WPF（.NET 8）+ 原生 HTML/CSS/JS，无前端框架、无 npm 依赖

---

## 开发人员

- **@bilibili 充电研究社**（写代码）
- **他的蓝色大肥鱼**（修 bug）

问题反馈与功能建议欢迎提 issue。

---

## 19. 上传到 GitHub

这个文件夹已经是「可直接上传」的完整仓库内容（源码 + README + 截图 + 构建脚本 + `.gitignore`），
**不含**运行时数据（`data/`、`instances/`、`downloads/`）、构建产物（`dist/`、`bin/`、`obj/`）
和体积很大的工具链缓存。

```powershell
cd <这个文件夹>
git init
git add .
git commit -m "MCLink 1.7.2"
git branch -M main
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

几点说明：

- README 顶部的徽章、目录锚点、截图路径都是相对路径，上传后可直接显示。
- `installer/build.ps1` 会自动下载 .NET SDK 8 到 `webui/.tools/`（已在 `.gitignore` 里排除），
  也可以用 `MCLINK_NODE` 环境变量指定 `node.exe` 路径。
- 仓库里没有 `dist/MCLink-Setup-*.exe`（90 MB 的安装包）；需要发布二进制时，
  建议用 GitHub Releases 上传，而不是提交进仓库。

