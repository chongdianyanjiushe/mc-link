# MCLink HTTP API 契约（前端对接用）

服务端默认监听 `http://127.0.0.1:23777`，所有接口均为 JSON（除图片代理与静态文件）。
错误统一返回：`{ "error": "错误信息" }`，HTTP 4xx/5xx。

## 通用

- `GET /api/health` → `{ ok: true, name: "MCLink", version: "1.0.0", uptime: 12345 }`
- `GET /api/tags` → 缓存后的标签（用于筛选下拉）：
```json
{
  "gameVersions": [{"version": "1.21.1", "type": "release", "major": true}, ...],
  "loaders": [{"name": "fabric", "supported": ["mod", "modpack"]}, ...],
  "categories": [{"name": "adventure", "projectType": "mod", "icon": "...", "header": "...", "displayName": "adventure"}, ...]
}
```
  - `categories` 为扁平数组，每项带 `projectType`（`mod` / `modpack` / `resourcepack` / `shader` / `datapack`）；前端按需过滤。


## 发现 / 搜索

- `GET /api/search?type=mod&q=&gameVersion=&loader=&category=&sort=relevance&limit=20&offset=0`
  - `type`: `mod | modpack | resourcepack | shader | datapack`（默认 `mod`）
  - `sort`: `relevance | downloads | follows | newest | updated`
  - `gameVersion`、`loader`、`category` 均可留空；`category` 传单个字符串
  - 返回：
```json
{
  "hits": [{
    "projectId": "P7dR8mSH", "slug": "fabric-api", "title": "Fabric API",
    "description": "...", "projectType": "mod", "iconUrl": "https://...",
    "downloads": 12345678, "follows": 12345, "categories": ["library"],
    "versions": ["1.21.1"], "loaders": ["fabric"], "dateModified": "2025-01-01T...",
    "license": "MIT", "clientSide": "required", "serverSide": "required"
  }],
  "offset": 0, "limit": 20, "total": 1234
}
```
- `GET /api/project/:idOrSlug` → 详情（`idOrSlug` 可为 project id 或 slug）：
```json
{
  "project": { "id": "...", "slug": "...", "title": "...", "description": "...", "body": "markdown 原文",
    "iconUrl": "...", "gallery": [{"url": "...", "featured": true, "title": "..."}],
    "downloads": 0, "followers": 0, "categories": [], "loaders": [], "gameVersions": [],
    "license": {"id": "MIT", "name": "MIT License"}, "sourceUrl": "", "issuesUrl": "",
    "projectType": "mod", "dateModified": "...", "datePublished": "...", "team": "..." },
  "members": [{"name": "作者名", "role": "owner", "avatarUrl": "..."}]
}
```
  - 注意：project 使用 **camelCase** 字段（与 `lib/modrinth.js` 的 `mapProject` 一致）。
- `GET /api/project/:idOrSlug/versions?gameVersion=&loader=` → 版本列表（按发布时间倒序）：
```json
[{
  "id": "verId", "name": "v1.0", "versionNumber": "1.0", "gameVersions": ["1.21.1"],
  "loaders": ["fabric"], "datePublished": "...", "downloads": 1234,
  "changelog": "markdown", "status": "listed",
  "files": [{"url": "https://cdn.modrinth.com/data/...", "filename": "x.jar", "size": 1234, "primary": true, "sha1": "..."}],
  "dependencies": [{"projectId": "...", "versionId": "...", "dependencyType": "required"}]
}]
```
- `GET /api/version/:versionId` → 单个版本（同上结构，额外含 `projectId`、`projectTitle`）

## 下载

- `POST /api/download/version` body：
```json
{ "versionId": "verId", "projectId": "projId", "target": "library" }
```
  - `target`: `library`（存到下载目录 `downloads/<类型>/`）或 `instance`（需要 `instanceId` 与 `subdir`）
  - 返回 `{ "jobId": "job_xxx" }`
- `POST /api/download/raw` body `{ "url": "...", "filename": "a.zip", "sha1": "...", "size": 0, "subdir": "maps" }` → `{ jobId }`
- `POST /api/modpacks/install` body `{ "versionId": "...", "projectId": "...", "name": "整合包名", "installDeps": true }` → `{ jobId }`（新建实例并安装整包）
- `POST /api/instances/:id/install-modpack` body `{ "versionId": "...", "projectId": "..." }` → `{ jobId }`
- `POST /api/instances/:id/install-mod` body `{ "versionId": "...", "projectId": "..." }` → `{ jobId }`（含必装前置依赖）
- `POST /api/instances/:id/install-content` body `{ "versionId": "...", "projectId": "...", "kind": "resourcepack|shader|datapack" }` → `{ jobId }`（装到实例对应目录）

## 任务

- `GET /api/jobs` → `{ "jobs": [Job] }`
- `GET /api/jobs/:id` → `{ "job": Job }`
- `POST /api/jobs/:id/cancel` → `{ ok: true }`
- `POST /api/jobs/clear` → `{ ok: true }`
- `GET /api/events` → SSE，事件名 `job`，data 为 Job JSON（前端可选，也可轮询 `/api/jobs` 每 800ms）

Job 结构：
```json
{ "id": "job_x", "type": "download|install|launch|prepare", "title": "...", "status": "queued|running|done|error|cancelled",
  "progress": 42.3, "totalBytes": 0, "doneBytes": 0, "totalBytesText": "1.2 MB", "doneBytesText": "512 KB",
  "totalFiles": 10, "doneFiles": 4, "speedText": "1.2 MB/s", "speed": 1200000,
  "message": "正在下载 fabric-api.jar", "error": null, "logs": ["[12:00:00] ..."],
  "createdAt": "...", "startedAt": "...", "finishedAt": null, "meta": { "instanceId": "..." } }
```

## 实例

- `GET /api/instances` → `{ "instances": [Instance] }`
- `POST /api/instances` body `{ "name": "我的整合包", "mcVersion": "1.21.1", "loader": { "type": "fabric", "version": "0.16.0" } }` → `{ instance }`（`loader` 可空；`loader.version` 留空/省略时服务端会自动解析该 MC 版本对应的最新加载器版本，支持 fabric / quilt / forge / neoforge）
- `GET /api/loaders/versions?type=fabric&mcVersion=1.20.1` → `{ type, mcVersion, versions: ["0.16.9", ...] }`（最多 60 个，新的在前）
- `GET /api/optifine/versions?mcVersion=1.20.1` → `{ mcVersion, versions: [{ type, patch, filename, forge, preview }] }`
- `POST /api/instances/:id/optifine` body `{ "type": "HD_U", "patch": "I6", "mcVersion": "1.20.1" }`（`type`/`patch` 可省略 = 自动最新稳定版；`mcVersion` 省略 = 实例版本）→ `{ jobId }`；要求实例基础加载器为 forge / fabric / quilt，Fabric/Quilt 会自动补装 OptiFabric + Fabric API
- `POST /api/instances/:id/prepare` body `{ "optifine": { "type": "HD_U", "patch": "I6" } }`（`optifine` 可省略）→ `{ jobId }`
  - **创建实例后立即调用**：该任务会一次性下载并安装全部文件——OptiFine（如指定）、Minecraft 客户端/库/natives/assets、所选加载器、以及缺失的 Java 运行时；
  - 期间实例 `installState` 为 `installing`，完成后为 `ready`，失败为 `error`；进度见 Job 的 bytes/files 字段
- `PATCH /api/instances/:id` body `{ "name": "新名字", "memoryMB": 4096 }` → `{ instance }`
- `DELETE /api/instances/:id` → `{ ok: true }`
- `POST /api/instances/:id/launch` body `{ "username": "Steve", "memoryMB": 4096 }` → `{ jobId }`（任务完成即代表游戏进程已启动，`meta.pid` 为进程号；首次启动会在该任务里下载版本文件/资源，进度见 Job 的 bytes/files 字段；游戏后续日志追加到 `data/logs/<instanceId>.log`）
- `GET /api/instances/:id/logs?offset=0` → `{ "logs": ["..."], "total": 123 }`（最近启动日志）
- `POST /api/instances/:id/open-folder` → `{ ok: true }`
- `GET /api/instances/:id/contents` → `{ "mods": [文件名], "resourcepacks": [...], "shaderpacks": [...], "datapacks": [...] }`
- `DELETE /api/instances/:id/contents/:kind/:name` → `{ ok: true }`

Instance：
```json
{ "id": "inst_x", "name": "...", "dir": "C:\\...\\instances\\inst_x",
  "mcVersion": "1.21.1", "loader": { "type": "fabric", "version": "0.16.0" } | null,
  "optifine": { "type": "HD_U", "patch": "I6", "filename": "OptiFine_1.20.1_HD_U_I6.jar",
                "mcVersion": "1.20.1", "preview": false, "mode": "mods|mods+optifabric",
                "installedAt": "..." } | null,
  "createdAt": "...", "lastPlayed": null, "sizeBytes": 123456789, "sizeText": "117 MB",
  "icon": null, "installState": "ready|installing|new", "source": { "projectId": "...", "title": "..." } | null }
```

## 设置 / 镜像

- `GET /api/settings` →
```json
{ "settings": {...}, "mirrors": { "modrinthApi": [{"name":"","base":"","enabled":true}], ... },
  "groups": ["modrinthApi","modrinthCdn","minecraft","fabricMeta","fabricMaven","quiltMeta","quiltMaven","forgeMaven","neoforgeMaven","forgeInstaller","adoptium"],
  "java": [{"path":"C:\\...\\java.exe","major":17,"version":"17.0.12","vendor":"..." }],
  "paths": { "root": "...", "data": "...", "instances": "...", "downloads": "..." } }
```
- `POST /api/settings` body 为 settings 的部分字段 → `{ settings }`
- `POST /api/settings/mirrors` body `{ "group": "modrinthApi", "mirrors": [{"name":"","base":"","enabled":true}] }` → `{ mirrors }`
- `POST /api/settings/mirrors/reset` → `{ mirrors }`
- `POST /api/mirrors/test` body `{ "group": "modrinthApi" }`（省略 group 测全部）→
```json
{ "results": { "modrinthApi": [{"name":"","base":"","ok":true,"ms":123,"error":null}] } }
```

## 下载库

- `GET /api/library` → `{ "items": [{"name":"x.jar","path":"...","size":123,"sizeText":"1 KB","type":"mod","mtime":"..."}] }`
- `DELETE /api/library` body `{ "path": "..." }` → `{ ok: true }`
- `POST /api/library/open` body `{ "path": "..." }` → `{ ok: true }`

## 其它

- `GET /api/news?limit=12` → `{ items: [{ id, title, tag, category, date, text, imageUrl, link, types }] }`（Minecraft 官方新闻，缓存 15 分钟）
- `GET /api/minecraft/versions?type=all|release|snapshot&limit=1000` → `{ type, total, versions: [{ id, type, releaseTime }] }`（Mojang 版本清单）
- `GET /api/image?src=<URL 编码的图片地址>&group=modrinthCdn` → 图片二进制（带缓存，失败返回 404）
- 静态资源：`/` → `web/index.html`，`/app.js`、`/style.css` 等直接映射 `web/` 目录。
