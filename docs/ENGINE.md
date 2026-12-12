# MCLink 引擎模块契约（MC 安装 / 加载器 / 启动 / 登录）

引擎由以下几部分组成，全部为 **ESM、零第三方依赖、Node 18+**，只能使用 Node 内置模块与项目内已有工具模块。
**不要修改** `lib/util.js`、`lib/config.js`、`lib/mirrors.js`、`lib/http.js`、`lib/downloader.js`、`lib/jobs.js`、`lib/zip.js`、`lib/modrinth.js`、`lib/store.js`、`lib/mrpack.js`、`server.js`、`lib/api.js`、`web/` 下的文件。

## 需要创建的模块（全部位于 `lib/` 下）

### `lib/java.js`
- `export async function detectJava()` → `[{ path, major, version, vendor }]`
  - 扫描 `${JAVA_HOME}`、PATH、`C:\Program Files\Java\*\bin\java.exe`、`C:\Program Files\Eclipse Adoptium\*\bin\java.exe`、`C:\Program Files\Microsoft\jdk*\bin\java.exe`、`C:\Program Files\BellSoft\*\bin\java.exe`、`C:\Program Files\Zulu\*\bin\java.exe`、`%LOCALAPPDATA%\Programs\*` 等常见目录；
  - 通过 `java -version` 解析大版本号（如 `17.0.12`→17，`1.8.0_501`→8）。
- `export async function resolveJava(major, onProgress?)` → `{ path, major }`
  - 优先已安装的对应大版本；没有时若 `settings.autoJava` 为真，尝试从 Adoptium 下载 JRE 到 `data/java/<major>/`（使用 `lib/http.js` 的 `getJson` + `lib/downloader.js` 的 `downloadFile`，镜像分组 `adoptium`；下载链接来自 `https://api.adoptium.net/v3/assets/latest/{major}/hotspot?architecture=x64&image_type=jre&os=windows` 的 `binary.package.link`，若该外链不可达则回退到 `https://mirrors.tuna.tsinghua.edu.cn/Adoptium/{major}/jre/x64/windows/` 目录列表解析）；
  - 自动下载失败要抛出可读错误（包含手动指定 Java 的提示）。

### `lib/mc/manifest.js`
- `export async function getVersionManifest(force?)` → Mojang `version_manifest_v2.json`（用 `getJsonMirrored(url, 'minecraft')`，缓存 1 小时到 `data/cache/`）。
- `export async function getVersionJson(versionId)` → 解析后的版本 JSON（含 `id`、`type`、`mainClass`、`libraries`、`arguments`/`minecraftArguments`、`assetIndex`、`downloads`、`javaVersion`、`complianceLevel`）。
- `export async function listVersions()` → 简化的版本列表 `[{ id, type, releaseTime }]`。

### `lib/mc/install.js`
- `export async function installVersionFiles(instance, { onProgress, job } = {})`
  - `instance`：`{ id, name, dir, mcVersion, loader: {type, version} | null }`；`dir` 即游戏目录（含 `versions/`、`libraries/`、`assets/`、`mods/` 等）。
  - 下载：版本 JSON → `versions/<id>/<id>.json`；客户端 jar → `versions/<id>/<id>.jar`；libraries（按 rules 过滤 windows/x86_64）到 `libraries/<path>`；natives 解压到 `versions/<id>/natives/`；assets index → `assets/indexes/<index>.json`，objects → `assets/objects/<前两位>/<hash>`（按 `assetIndex.url` 用 `minecraft` 分组镜像下载）。
  - 使用 `lib/downloader.js` 的 `downloadMany` 并发下载并汇报进度（`job.setTotal/addBytes/setFileProgress`）。
  - 已存在且 SHA1/大小正确的文件跳过。
- `export async function installLoader(instance, { onProgress, job } = {})`
  - Fabric：`GET https://meta.fabricmc.net/v2/versions/loader/{mcVersion}/{loaderVersion}/profile/json`（镜像分组 `fabricMeta`），得到 profile JSON，写入 `versions/<versionId>/<versionId>.json`（`versionId` 形如 `fabric-loader-{loaderVersion}-{mcVersion}`）；其 libraries 的 maven 地址用 `fabricMaven` 分组下载到 `libraries/`。
  - Quilt：`https://meta.quiltmc.org/v3/versions/loader/{mcVersion}/{loaderVersion}/profile/json`（分组 `quiltMeta`），库用 `quiltMaven`。
  - Forge：先用 BMCLAPI forge 下载接口拿到 installer jar：
    `https://bmclapi2.bangbang93.com/forge/download?mcversion=<mc>&version=<forge>&category=installer&format=jar`
    （失败则用 `https://maven.minecraftforge.net/net/minecraftforge/forge/<mc>-<forge>/forge-<mc>-<forge>-installer.jar`），
    然后在临时目录执行 `java -jar installer.jar --installClient <instance.dir>`（工作目录设为 `instance.dir`）；安装完成后到 `versions/` 中找到 forge 版本目录，读取其 JSON 并补齐缺失库文件（下载 `minecraft` 分组）。
  - NeoForge：installer 来自 `https://bmclapi2.bangbang93.com/maven/net/neoforged/neoforge/<version>/neoforge-<version>-installer.jar`（分组 `neoforgeMaven`），执行 `--installClient`，流程同 Forge。
  - loader 安装是幂等的：若目标版本 JSON 与库文件已齐全则直接返回。
- `export async function prepareInstance(instance, { onProgress, job } = {})`
  - 依次：`installVersionFiles`（原版）→ `installLoader`（若有）→ 返回 `{ versionId, javaMajor }`（`javaMajor` 取自版本 JSON 的 `javaVersion.majorVersion`，没有则按 MC 版本推断：≥1.20.5→21，≥1.18→17，≥1.17→16，≥1.16→8，更早→8）。

### `lib/launch.js`
- `export async function launchInstance(instance, options = {})`
  - `options`: `{ username, memoryMB, javaPath, jvmArgs, authType, yggdrasil, onLog }`
  - 先调用 `prepareInstance` 确保文件齐全（若 `options.skipPrepare` 为真则跳过）；再 `resolveJava(javaMajor)`；然后 `resolveAuth`（`lib/auth.js`）。
  - 组装 JVM 参数：版本 JSON 的 `arguments.jvm`（按 rules 过滤，替换 `${natives_directory}`、`${launcher_name}`、`${launcher_version}`、`${classpath}`、`${classpath_separator}` 等占位符）+ `-Xmx{memory}M -Xms{memory/2}M` + 用户自定义 `jvmArgs`；老版本没有 `arguments` 时用 `-Djava.library.path=...` 等默认组合。
  - 游戏参数：`arguments.game`（替换 `${auth_player_name}`、`${version_name}`、`${game_directory}`、`${assets_root}`、`${assets_index_name}`、`${auth_uuid}`、`${auth_access_token}`、`${user_type}`、`${version_type}`、`${clientid}`、`${auth_xuid}`、`${resolution_width|height}` 等）。
  - classpath = 客户端 jar + 所有 libraries 中按 rules 生效的 jar（Windows 用 `;` 分隔）。
  - 用 `spawn(javaPath, args, { cwd: instance.dir, windowsHide: false, stdio: ['ignore','pipe','pipe'] })`，把 stdout/stderr 通过 `onLog(text)` 输出，同时追加到 `data/logs/<instanceId>.log`；进程 `exit` 时记录退出码。
  - 返回 `{ pid, process }`（不要 await 进程退出）。
- `export async function buildLaunchCommand(instance, options)` → `{ java, args, cwd }`（便于测试，不启动进程）。

### `lib/auth.js`
- `export async function resolveAuth(options)` → `{ name, uuid, accessToken, userType, clientId, xuid }`
  - `authType === 'offline'`：`name=username`，`uuid` 为 `offline` 玩家 UUID（对 `OfflinePlayer:<name>` 做 MD5 并格式化为带版本位的 UUID），`accessToken='0'`，`userType='legacy'`；缺失时用 `settings.username` 或 `Steve`。
  - `authType === 'yggdrasil'`（外置登录，如 LittleSkin / Blessing Skin）：
    1. `POST {yggdrasilUrl}/authserver/authenticate`，body `{ username, password, clientToken, agent: { name: 'Minecraft', version: 1 } }`；
    2. 取 `accessToken`、`selectedProfile.name`、`selectedProfile.id`；
    3. 返回 `{ name, uuid: profile.id, accessToken, userType: 'mojang' }`（authlib-injector 由启动参数注入 `-javaagent:<authlib-injector.jar>=<yggdrasilUrl>`；authlib-injector jar 下载地址 `https://bmclapi2.bangbang93.com/maven/org/glavo/authlib-injector/...`，找不到时用 `https://authlib-injector.yushi.moe/artifact/latest.json`，下载到 `data/cache/authlib-injector.jar`）。
  - 失败抛可读中文错误。
- `export async function refreshYggdrasil(...)` 可选，不强制。

## 硬性要求
1. 只能使用 Node 内置模块 + 现有工具模块；禁止 npm install。
2. 所有下载必须走 `lib/downloader.js` / `lib/http.js`（自动使用多镜像），不要直接 `fetch` 下载大文件。
3. 进度通过传入的 `job` 或 `onProgress` 上报；日志用 `job.log(...)`。
4. 错误信息用中文、可定位（例如缺 Java 时提示“未找到 Java 21，请在设置中指定 java.exe”）。
5. Windows 路径统一用 `node:path` 处理；注意 ESM 下 `import.meta.url` 用法。
6. 每个文件写完后用 `node --check <file>` 或 `node -e "import('./lib/xxx.js')"` 验证语法与可导入性。

## 测试要求
- 在 `mclink/.test/engine/` 下创建临时实例目录做真实安装测试（gameDir 指向该目录，mcVersion `1.20.1`，loader `{type:'fabric', version:'0.16.9'}`），验证：
  - 版本 JSON、client.jar、libraries、assets 下载完整；
  - Fabric 版本 JSON 生成且 libraries 齐全；
  - `buildLaunchCommand` 的参数结构合理；
  - 用离线登录真实启动一次：进程能拉起（出现 `[main/INFO]` 之类的日志），然后结束进程；
  - 清理测试目录（保留 1 份日志摘要即可）。
- 测试时可用 `MCLINK_DATA=<临时目录>` 环境变量隔离配置。
