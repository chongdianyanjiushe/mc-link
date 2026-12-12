// HTTP API 路由
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { jsonResponse, readBody, humanBytes, safeName, ensureDir, dataDir, fileExists } from './util.js';
import { getConfig, getSettings, updateSettings, updateMirrors, resetMirrors, instancesDir, downloadsDir } from './config.js';
import { groups, testGroup, testAllGroups, candidates } from './mirrors.js';
import * as modrinth from './modrinth.js';
import * as store from './store.js';
import * as mrpack from './mrpack.js';
import * as cf from './curseforge.js';
import * as cfInstall from './curseforge-install.js';
import { runJob, listJobs, getJob, clearFinishedJobs, bus } from './jobs.js';
import { setConcurrency, setFileThreads } from './downloader.js';
import { getBufferMirrored, fetchWithTimeout } from './http.js';

const VERSION = '1.7.2';
const startedAt = Date.now();

/* ---------------- 小工具 ---------------- */
function getInstanceOrThrow(id) {
  const inst = store.getInstance(id);
  if (!inst) {
    const err = new Error('实例不存在');
    err.status = 404;
    throw err;
  }
  return inst;
}

function projectTypeFromKind(kind) {
  const map = {
    mod: 'mod',
    modpack: 'modpack',
    resourcepack: 'resourcepack',
    shader: 'shader',
    shaders: 'shader',
    datapack: 'datapack',
    plugin: 'mod',
  };
  return map[kind] || 'mod';
}

function validateInstancePath(instance, relative) {
  const root = path.resolve(instance.dir);
  const target = path.resolve(root, relative);
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error('非法路径');
  return target;
}

function openInExplorer(target) {
  if (process.platform === 'win32') {
    if (fileExists(target)) spawn('explorer.exe', ['/select,', target], { detached: true, stdio: 'ignore' }).unref();
    else spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [fileExists(target) ? path.dirname(target) : target], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [fileExists(target) ? path.dirname(target) : target], { detached: true, stdio: 'ignore' }).unref();
  }
}

function sniffImageExt(buf, url) {
  if (buf.length > 8) {
    if (buf[0] === 0x89 && buf[1] === 0x50) return 'png';
    if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
    if (buf.slice(0, 3).toString('ascii') === 'GIF') return 'gif';
    if (buf.slice(0, 4).toString('ascii') === 'RIFF') return 'webp';
  }
  const m = /\.(png|jpe?g|gif|webp)(?:\?|$)/i.exec(url || '');
  return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : 'png';
}

/** 校验是否为真实图片（避免镜像返回 HTML 错误页被当成图片） */
function isImageBuffer(buf) {
  if (!buf || buf.length < 16) return false;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true; // PNG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true; // JPEG
  if (buf.slice(0, 3).toString('ascii') === 'GIF') return true; // GIF
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return true; // WEBP
  if (buf.slice(0, 2).toString('ascii') === 'BM') return true; // BMP
  return false;
}

/** 按镜像顺序拉取图片，跳过返回 HTML/错误内容的镜像 */
async function fetchImageBuffer(src, group) {
  const urls = candidates(src, group);
  let lastErr = null;
  for (const u of urls) {
    try {
      const res = await fetchWithTimeout(u, { timeout: 20000 });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ct = String(res.headers.get('content-type') || '').toLowerCase();
      const buf = Buffer.from(await res.arrayBuffer());
      if (!isImageBuffer(buf)) throw new Error(`非图片内容 (${ct || 'unknown'}, ${buf.length}B)`);
      return buf;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('图片下载失败');
}

/* ---------------- 处理函数 ---------------- */

async function hHealth() {
  return { ok: true, name: 'MCLink', version: VERSION, uptime: Date.now() - startedAt };
}

async function hTags() {
  return await modrinth.getTags();
}

async function hSearch(ctx) {
  const q = ctx.url.searchParams;
  return await modrinth.search({
    type: q.get('type') || 'mod',
    q: q.get('q') || '',
    gameVersion: q.get('gameVersion') || '',
    loader: q.get('loader') || '',
    category: q.get('category') || '',
    sort: q.get('sort') || 'relevance',
    limit: Number(q.get('limit') || 20),
    offset: Number(q.get('offset') || 0),
  });
}

async function hProject(ctx) {
  const p = await modrinth.getProject(ctx.params.id);
  const [members] = await Promise.all([modrinth.getProjectMembers(p.id).catch(() => [])]);
  // 详情抽屉接下来必然会请求版本列表：后台预热缓存，别让用户等 7 秒
  modrinth.getVersions(p.id).catch(() => {});
  return {
    project: modrinth.mapProject(p),
    members: (members || []).map((m) => ({
      name: m.user?.name || m.user?.username || '未知',
      role: m.role || 'member',
      avatarUrl: m.user?.avatar_url || '',
    })),
  };
}

async function hProjectVersions(ctx) {
  const q = ctx.url.searchParams;
  const all = await modrinth.getVersions(ctx.params.id, {
    gameVersion: q.get('gameVersion') || '',
    loader: q.get('loader') || '',
  });
  // 支持分页：详情抽屉只要前 N 条，避免把上千个版本一次塞给界面
  const limit = Number(q.get('limit') || q.get('pageSize') || q.get('count') || 0);
  const offset = Number(q.get('offset') || 0);
  if (limit > 0) {
    const start = offset > 0 ? offset : 0;
    return { versions: all.slice(start, start + limit), total: all.length };
  }
  return all;
}

async function hVersion(ctx) {
  return await modrinth.getVersion(ctx.params.id);
}

async function hDownloadVersion(ctx) {
  const body = ctx.body || {};
  if (!body.versionId) throw new Error('缺少 versionId');
  const version = await modrinth.getVersion(body.versionId);
  const target = body.target || 'library';

  if (target === 'instance') {
    const inst = getInstanceOrThrow(body.instanceId);
    let projectType = projectTypeFromKind(body.kind || 'mod');
    if (body.projectId) {
      try {
        const proj = await modrinth.getProject(body.projectId);
        projectType = proj.project_type || projectType;
      } catch {}
    }
    const job = runJob('install', `安装 ${version.name} → ${inst.name}`, async (j) => {
      j.setMessage('解析依赖...');
      return await mrpack.installContent(inst, version, { projectType, job: j, withDependencies: body.withDependencies !== false });
    }, { instanceId: inst.id });
    return { jobId: job.id };
  }

  let projectType = 'mod';
  if (body.projectId) {
    try {
      const proj = await modrinth.getProject(body.projectId);
      projectType = proj.project_type || projectType;
    } catch {}
  } else {
    try {
      const proj = await modrinth.getProject(version.projectId);
      projectType = proj.project_type || projectType;
    } catch {}
  }
  const job = runJob('download', `下载 ${version.name}`, async (j) => {
    return await mrpack.downloadVersionToLibrary(version, projectType, j);
  }, { projectType });
  return { jobId: job.id };
}

async function hDownloadRaw(ctx) {
  const body = ctx.body || {};
  if (!body.url || !body.filename) throw new Error('缺少 url 或 filename');
  const subdir = safeName(body.subdir || 'other', 40);
  const dest = path.join(downloadsDir(), subdir, safeName(body.filename, 160));
  const job = runJob('download', `下载 ${body.filename}`, async (j) => {
    const { downloadFile } = await import('./downloader.js');
    if (body.size) j.addTotal(Number(body.size));
    await downloadFile({
      url: body.url,
      group: body.group || 'modrinthCdn',
      dest,
      sha1: body.sha1 || null,
      size: Number(body.size) || 0,
      job: j,
    });
    j.log(`已保存到：${dest}`);
    return { path: dest };
  });
  return { jobId: job.id };
}

async function hModpackInstall(ctx) {
  const body = ctx.body || {};
  if (!body.versionId) throw new Error('缺少 versionId');
  const job = runJob('install', `安装整合包 ${body.name || ''}`.trim(), async (j) => {
    const result = await mrpack.installModpackToNewInstance({
      versionId: body.versionId,
      projectId: body.projectId,
      name: body.name,
      job: j,
    });
    const created = result && result.instance ? store.getInstance(result.instance.id) : null;
    if (created) {
      j.log('整合包内容安装完成，继续下载 Minecraft 版本文件与加载器...');
      store.updateInstance(created.id, { installState: 'installing' });
      try {
        await downloadAllForInstance(created, { job: j });
      } catch (e) {
        // 后续下载失败时不能把实例留在 ready（否则界面显示就绪但启动不了）
        store.updateInstance(created.id, { installState: 'error' });
        throw e;
      }
    }
    return result;
  });
  return { jobId: job.id };
}

async function hModpackImport(ctx) {
  const body = ctx.body || {};
  const filePath = body.path ? String(body.path).replace(/^"|"$/g, '') : '';
  if (!filePath) throw new Error('缺少整合包文件路径（path）');
  const job = runJob('install', `导入整合包 ${path.basename(filePath)}`, async (j) => {
    const result = await mrpack.installModpackFromFile(filePath, { name: body.name, job: j });
    const created = result && result.instance ? store.getInstance(result.instance.id) : null;
    if (created) {
      j.log('整合包内容安装完成，继续下载 Minecraft 版本文件与加载器...');
      store.updateInstance(created.id, { installState: 'installing' });
      try {
        await downloadAllForInstance(created, { job: j });
      } catch (e) {
        // 后续下载失败时不能把实例留在 ready（否则界面显示就绪但启动不了）
        store.updateInstance(created.id, { installState: 'error' });
        throw e;
      }
    }
    return result;
  });
  return { jobId: job.id };
}

async function hListInstances() {
  store.scanInstances();
  return { instances: store.listInstances() };
}

async function hCreateInstance(ctx) {
  const body = ctx.body || {};
  if (!body.name || !String(body.name).trim()) throw new Error('实例名称不能为空');
  let loader = body.loader
    ? { type: String(body.loader.type || 'fabric'), version: body.loader.version ? String(body.loader.version) : null }
    : null;
  const mcVersion = body.mcVersion ? String(body.mcVersion) : null;
  if (loader && !loader.version && mcVersion) {
    try {
      const { ensureLoaderVersion } = await import('./loader-meta.js');
      loader = await ensureLoaderVersion(loader, mcVersion);
    } catch (e) {
      throw new Error(`自动选择加载器版本失败：${e.message}，请在新建实例时手动填写加载器版本`);
    }
  }
  const inst = store.createInstance({
    name: String(body.name).trim(),
    mcVersion,
    loader,
    icon: body.icon || null,
    source: body.source || null,
    installState: body.installState || 'new',
  });
  return { instance: inst };
}

async function hPatchInstance(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const body = ctx.body || {};
  const patch = {};
  for (const k of ['name', 'mcVersion', 'loader', 'icon', 'memoryMB', 'javaPath', 'installState']) {
    if (k in body) patch[k] = body[k];
  }
  if (patch.name !== undefined && !String(patch.name).trim()) throw new Error('实例名称不能为空');
  return { instance: store.updateInstance(inst.id, patch) };
}

async function hDeleteInstance(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  // 先取消这个实例上还在跑的任务，避免删除目录后下载流继续往不存在的路径写
  for (const item of listJobs()) {
    if (item.status !== 'running' && item.status !== 'queued') continue;
    if (!item.meta || item.meta.instanceId !== inst.id) continue;
    try {
      const job = getJob(item.id);
      if (job) job.cancel();
    } catch {}
  }
  store.deleteInstance(inst.id);
  // 删除时可能还有下载任务在写盘，会把目录重新创建出来：稍后补删几次
  const dir = inst.dir;
  if (dir) {
    (async () => {
      for (const delay of [4000, 15000, 45000]) {
        await new Promise((r) => setTimeout(r, delay));
        if (store.getInstance(inst.id)) return;
        try {
          await fs.promises.rm(dir, { recursive: true, force: true });
        } catch {}
      }
    })().catch(() => {});
  }
  return { ok: true };
}

async function hInstanceInstallModpack(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const body = ctx.body || {};
  if (!body.versionId) throw new Error('缺少 versionId');
  const version = await modrinth.getVersion(body.versionId);
  const file = modrinth.pickPrimaryFile(version);
  if (!file) throw new Error('该版本没有可下载文件');
  const job = runJob('install', `安装整合包 → ${inst.name}`, async (j) => {
    store.updateInstance(inst.id, { installState: 'installing' });
    const result = await mrpack.installMrpack(inst, { url: file.url, sha1: file.sha1, size: file.size, job: j });
    j.log('整合包内容安装完成，继续下载 Minecraft 版本文件与加载器...');
    const target = store.getInstance(inst.id) || inst;
    await downloadAllForInstance(target, { job: j });
    return result;
  }, { instanceId: inst.id });
  return { jobId: job.id };
}

async function hInstanceInstallMod(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const body = ctx.body || {};
  if (!body.versionId) throw new Error('缺少 versionId');
  const version = await modrinth.getVersion(body.versionId);
  let projectType = 'mod';
  const pid = body.projectId || version.projectId;
  if (pid) {
    try {
      const proj = await modrinth.getProject(pid);
      projectType = proj.project_type || 'mod';
    } catch {}
  }
  const job = runJob('install', `安装 ${version.name} → ${inst.name}`, async (j) => {
    return await mrpack.installContent(inst, version, { projectType, job: j, withDependencies: body.withDependencies !== false });
  }, { instanceId: inst.id });
  return { jobId: job.id };
}

async function hInstanceInstallContent(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const body = ctx.body || {};
  if (!body.versionId) throw new Error('缺少 versionId');
  const version = await modrinth.getVersion(body.versionId);
  const projectType = projectTypeFromKind(body.kind || 'resourcepack');
  const job = runJob('install', `安装 ${version.name} → ${inst.name}`, async (j) => {
    return await mrpack.installContent(inst, version, { projectType, job: j, withDependencies: false });
  }, { instanceId: inst.id });
  return { jobId: job.id };
}

/** 创建实例时一次性下载全部文件：OptiFine（可选）、MC 本体/库/资源、加载器、Java */
async function downloadAllForInstance(inst, { job, optifine = null } = {}) {
  // 实例可能在下载过程中被删除：每进入一个阶段前检查一次，避免往已删除的目录继续写
  const assertAlive = () => {
    if (!store.getInstance(inst.id)) {
      const err = new Error('实例已被删除，任务中止');
      err.status = 404;
      throw err;
    }
  };

  let target = inst;
  if (target.loader?.type && !target.loader?.version && target.mcVersion) {
    const { ensureLoaderVersion } = await import('./loader-meta.js');
    const loader = await ensureLoaderVersion(target.loader, target.mcVersion);
    if (loader?.version) target = store.updateInstance(target.id, { loader }) || target;
  }

  // 1) OptiFine（如勾选）
  assertAlive();
  if (optifine) {
    const { installOptifine } = await import('./optifine.js');
    job.setMessage('安装 OptiFine...');
    await installOptifine(target, {
      optifine: optifine.type || optifine.patch ? optifine : null,
      mcVersion: target.mcVersion,
      job,
    });
    target = store.getInstance(target.id) || target;
  } else if (target.optifine) {
    const { ensureOptifine } = await import('./optifine.js');
    await ensureOptifine(target, { job });
  }

  // 2) Minecraft 版本文件 + 加载器（client.jar / libraries / natives / assets）
  assertAlive();
  job.setMessage('下载 Minecraft 版本文件（首次需要下载数百 MB）...');
  const { prepareInstance } = await import('./mc/install.js');
  let prep;
  try {
    prep = await prepareInstance(target, { job });
  } catch (e) {
    // 目录被删导致的下载报错统一换成「实例已被删除」，避免把 ENOENT 噪声抛给用户
    assertAlive();
    throw e;
  }
  assertAlive();
  job.log(`游戏文件已就绪：${prep.versionId}（需要 Java ${prep.javaMajor}）`);

  // 3) 确保 Java 运行时可用（缺少时自动下载）
  assertAlive();
  try {
    job.setMessage(`检查 Java ${prep.javaMajor}...`);
    const { resolveJava } = await import('./java.js');
    const java = await resolveJava(prep.javaMajor, (msg) => {
      if (typeof msg === 'string') job.setMessage(msg);
    });
    if (java && java.path) job.log(`Java 就绪：${java.path}`);
  } catch (e) {
    job.log(`警告：Java 运行时未就绪（${e.message}），启动时可能失败`);
  }

  store.updateInstance(target.id, { installState: 'ready' });
  return prep;
}

async function hPrepareInstance(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const body = ctx.body || {};
  const job = runJob(
    'install',
    `下载并安装 ${inst.name}`,
    async (j) => {
      store.updateInstance(inst.id, { installState: 'installing' });
      try {
        const prep = await downloadAllForInstance(inst, { job: j, optifine: body.optifine || null });
        return `安装完成：${inst.mcVersion || ''}${inst.loader ? ` · ${inst.loader.type} ${inst.loader.version || ''}` : ''}（${prep.versionId}）`;
      } catch (e) {
        store.updateInstance(inst.id, { installState: 'error' });
        throw e;
      }
    },
    { instanceId: inst.id }
  );
  return { jobId: job.id };
}

async function hLaunch(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const body = ctx.body || {};
  const settings = getSettings();

  // 实例只指定了加载器类型时，自动补齐加载器版本
  if (inst.loader?.type && !inst.loader?.version && inst.mcVersion) {
    try {
      const { ensureLoaderVersion } = await import('./loader-meta.js');
      const loader = await ensureLoaderVersion(inst.loader, inst.mcVersion);
      if (loader?.version) store.updateInstance(inst.id, { loader });
    } catch (e) {
      throw new Error(`无法自动选择 ${inst.loader.type} 加载器版本：${e.message}`);
    }
  }

  let launchMod;
  try {
    launchMod = await import('./launch.js');
  } catch (e) {
    throw new Error(`启动引擎未就绪：${e.message}`);
  }

  const job = runJob('launch', `启动 ${inst.name}`, async (j) => {
    j.setMessage('准备游戏文件（首次启动需要下载版本、库和资源）...');
    if (inst.optifine) {
      const { ensureOptifine } = await import('./optifine.js');
      await ensureOptifine(inst, { job: j });
    }
    const result = await launchMod.launchInstance(inst, {
      username: body.username || settings.username || 'Steve',
      memoryMB: Number(body.memoryMB || inst.memoryMB || settings.memoryMB || 4096),
      javaPath: body.javaPath || inst.javaPath || settings.javaPath || '',
      jvmArgs: settings.javaArgs || '',
      authType: settings.authType || 'offline',
      yggdrasil: {
        url: settings.yggdrasilUrl || '',
        email: settings.yggdrasilEmail || '',
        password: settings.yggdrasilPassword || '',
      },
      job: j,
      onLog: (line) => j.log(line),
    });
    j.meta.pid = result.pid;
    j.meta.versionId = result.versionId;
    store.touchInstance(inst.id);
    j.log(`游戏进程已启动，PID=${result.pid}`);
    return '已启动';
  }, { instanceId: inst.id });

  return { jobId: job.id };
}

async function hInstanceLogs(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const file = path.join(dataDir(), 'logs', `${inst.id}.log`);
  try {
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    const limit = Math.min(2000, Number(ctx.url.searchParams.get('limit') || 500));
    return { logs: lines.slice(-limit), total: lines.length };
  } catch {
    return { logs: [], total: 0 };
  }
}

/** 错误分析：立即分析实例最新启动日志 */
async function hAnalyzeInstance(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const body = ctx.body || {};
  const crash = await import('./crash.js');
  const exitCode =
    body.exitCode === undefined || body.exitCode === null || body.exitCode === '' ? undefined : Number(body.exitCode);
  const analysis = crash.analyzeInstance(inst, { exitCode });
  if (analysis?.available && (analysis.crashed || analysis.causes?.length)) {
    const at = new Date().toISOString();
    const lastExit = {
      code: Number.isFinite(analysis.exitCode) ? analysis.exitCode : inst.lastExit?.code ?? null,
      at,
      headline: analysis.headline,
    };
    analysis.exitAt = at;
    crash.saveCrash(inst.id, analysis);
    store.updateInstance(inst.id, { lastExit });
    analysis.lastExit = lastExit;
  }
  return analysis;
}

/** 读取上次保存的崩溃分析（启动失败后自动生成） */
async function hInstanceCrash(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const crash = await import('./crash.js');
  const saved = crash.readCrash(inst.id);
  if (saved) return saved;
  return {
    available: false,
    instanceId: inst.id,
    headline: '还没有错误分析记录',
    lastExit: inst.lastExit || null,
    causes: [],
    suggestions: [],
    excerpt: { startLine: 0, endLine: 0, lines: [] },
  };
}

/** 分析任意日志：body { text } 或 { path } */
async function hCrashAnalyze(ctx) {
  const body = ctx.body || {};
  const crash = await import('./crash.js');
  if (body.path) {
    const file = path.resolve(String(body.path));
    if (!fileExists(file)) throw new Error('日志文件不存在：' + file);
    return crash.analyzeFile(file);
  }
  if (typeof body.text === 'string' && body.text.trim()) {
    return crash.analyzeText(body.text, {});
  }
  throw new Error('缺少日志内容：请传 text（日志文本）或 path（日志文件路径）');
}
async function hOpenFolder(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  ensureDir(inst.dir);
  openInExplorer(inst.dir);
  return { ok: true };
}

async function hInstanceContents(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  return store.instanceContents(inst);
}

async function hDeleteContent(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const { kind, name } = ctx.params;
  if (!['mods', 'resourcepacks', 'shaderpacks', 'datapacks'].includes(kind)) throw new Error('目录类型无效');
  if (!name || name.includes('/') || name.includes('\\')) throw new Error('文件名无效');
  const target = validateInstancePath(inst, path.join(kind, name));
  fs.rmSync(target, { force: true });
  return { ok: true };
}

async function hJobs() {
  return { jobs: listJobs() };
}

async function hJob(ctx) {
  const job = getJob(ctx.params.id);
  if (!job) throw Object.assign(new Error('任务不存在'), { status: 404 });
  return { job: job.toJSON() };
}

/** 单任务 SSE：先推一次当前状态，之后订阅 bus */
function hJobStream(ctx) {
  const job = getJob(ctx.params.id);
  if (!job) throw Object.assign(new Error('任务不存在'), { status: 404 });
  const { req, res } = ctx;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`event: job\ndata: ${JSON.stringify(job.toJSON())}\n\n`);
  const onJob = (j) => {
    if (j.id !== job.id) return;
    try {
      res.write(`event: job\ndata: ${JSON.stringify(j)}\n\n`);
    } catch {}
  };
  bus.on('job', onJob);
  const ping = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {}
  }, 20000);
  const cleanup = () => {
    clearInterval(ping);
    bus.off('job', onJob);
  };
  req.on('close', cleanup);
  req.on('error', cleanup);
  return null;
}

async function hCancelJob(ctx) {  const job = getJob(ctx.params.id);
  if (!job) throw Object.assign(new Error('任务不存在'), { status: 404 });
  job.cancel();
  return { ok: true };
}

async function hClearJobs() {
  return clearFinishedJobs();
}

async function hSettings() {
  const cfg = getConfig();
  let java = [];
  try {
    const mod = await import('./java.js');
    java = await mod.detectJava();
  } catch {}
  return {
    settings: cfg.settings,
    mirrors: cfg.mirrors,
    groups: groups(),
    java,
    paths: {
      root: process.cwd(),
      data: dataDir(),
      instances: instancesDir(),
      downloads: downloadsDir(),
    },
    version: VERSION,
    versionInfo: { version: VERSION, fork: 'mclink' },
    cf: (await import('./curseforge.js')).cfStatus(),
  };
}

async function hUpdateSettings(ctx) {
  const body = ctx.body || {};
  const allowed = [
    'memoryMB',
    'maxConcurrent',
    'downloadThreads',
    'javaPath',
    'javaArgs',
    'username',
    'authType',
    'yggdrasilUrl',
    'yggdrasilEmail',
    'yggdrasilPassword',
    'mirrorMode',
    'instancesDir',
    'downloadsDir',
    'autoJava',
    'cfApiKey',
    'offlineName',
    'fileThreads',
    'theme',
  ];
  const patch = {};
  for (const k of allowed) if (k in body) patch[k] = body[k];
  if (patch.maxConcurrent) setConcurrency(Number(patch.maxConcurrent));
  if (patch.downloadThreads) setFileThreads(Number(patch.downloadThreads));
  if (patch.fileThreads) setFileThreads(Number(patch.fileThreads));
  if (patch.memoryMB) patch.memoryMB = Math.max(512, Math.min(65536, Number(patch.memoryMB)));
  if ('cfApiKey' in patch) {
    patch.cfApiKey = String(patch.cfApiKey || '').trim();
    const mod = await import('./curseforge.js');
    mod.clearCache();
  }
  if ('theme' in patch) {
    const t = patch.theme && typeof patch.theme === 'object' ? patch.theme : {};
    const presets = ['green', 'blue', 'purple', 'amber', 'light', 'custom'];
    const keep = getSettings().theme || {};
    const hex = (v, fallback) => (/^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v).toUpperCase() : fallback);
    patch.theme = {
      preset: presets.includes(String(t.preset || '')) ? String(t.preset) : 'green',
      accent: hex(t.accent, keep.accent || '#1BD96A'),
      background: hex(t.background, keep.background || '#0B0E12'),
      surface: hex(t.surface, keep.surface || '#12171E'),
    };
  }
  if ('username' in patch && !('offlineName' in patch)) patch.offlineName = String(patch.username || '');
  const settings = updateSettings(patch);
  return { settings };
}

async function hUpdateMirrors(ctx) {
  const body = ctx.body || {};
  if (!body.group) throw new Error('缺少 group');
  if (!groups().includes(body.group)) throw new Error(`未知镜像分组: ${body.group}`);
  const mirrors = updateMirrors(body.group, body.mirrors || []);
  return { group: body.group, mirrors };
}

async function hResetMirrors() {
  return { mirrors: resetMirrors() };
}

async function hTestMirrors(ctx) {
  const body = ctx.body || {};
  const group = body.group;
  if (group) {
    if (!groups().includes(group)) throw new Error(`未知镜像分组: ${group}`);
    return { results: { [group]: await testGroup(group) } };
  }
  return { results: await testAllGroups() };
}

async function hLibrary() {
  const root = downloadsDir();
  ensureDir(root);
  const items = [];
  const walk = (dir, depth, type) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 2) walk(full, depth + 1, depth === 0 ? e.name : type);
      } else {
        try {
          const st = fs.statSync(full);
          items.push({
            name: e.name,
            path: full,
            type: type || 'other',
            size: st.size,
            sizeText: humanBytes(st.size),
            mtime: st.mtime.toISOString(),
          });
        } catch {}
      }
    }
  };
  walk(root, 0, null);
  items.sort((a, b) => (b.mtime > a.mtime ? 1 : -1));
  return { items, root };
}

function assertInsideDownloads(p) {
  const root = path.resolve(downloadsDir());
  const target = path.resolve(p);
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error('非法路径');
  return target;
}

/** 允许打开下载目录、实例目录、数据目录及其子路径 */
function assertOpenable(p) {
  const roots = [downloadsDir(), instancesDir(), dataDir()].map((r) => path.resolve(r));
  const target = path.resolve(p);
  const ok = roots.some((r) => target === r || target.startsWith(r + path.sep));
  if (!ok) throw new Error('不允许打开该路径');
  return target;
}

async function hDeleteLibrary(ctx) {
  const body = ctx.body || {};
  if (!body.path) throw new Error('缺少 path');
  const target = assertInsideDownloads(body.path);
  fs.rmSync(target, { force: true });
  return { ok: true };
}

async function hOpenLibrary(ctx) {
  const body = ctx.body || {};
  const target = body.path ? assertOpenable(body.path) : downloadsDir();
  openInExplorer(target);
  return { ok: true };
}

/** 根据 URL 猜测图片所属镜像分组 */
function guessImageGroup(src) {
  const s = String(src || '');
  if (/forgecdn\.net/i.test(s)) return 'curseforgeMedia';
  if (/curseforge/i.test(s)) return 'curseforgeMedia';
  return 'modrinthCdn';
}

async function hImage(ctx) {
  const q = ctx.url.searchParams;
  const src = q.get('src') || q.get('url');
  if (!src) throw Object.assign(new Error('缺少 src'), { status: 400 });
  const group = q.get('group') || guessImageGroup(src);
  const wantFormat = String(q.get('format') || '').toLowerCase();
  const dir = path.join(dataDir(), 'cache', 'images');
  ensureDir(dir);
  const key = crypto.createHash('sha1').update(src).digest('hex');
  const extKey = wantFormat ? `${key}.${wantFormat}` : key;
  let file = null;
  for (const ext of wantFormat ? [wantFormat] : ['png', 'jpg', 'gif', 'webp']) {
    const f = path.join(dir, `${extKey}.${ext}`);
    if (fs.existsSync(f)) {
      file = f;
      break;
    }
  }
  let buf;
  if (file) {
    buf = fs.readFileSync(file);
    if (!isImageBuffer(buf)) {
      // 历史缓存可能存入了 HTML 错误页，删掉重下
      try {
        fs.rmSync(file, { force: true });
      } catch {}
      file = null;
      buf = null;
    }
  }
  let ext;
  if (!buf) {
    buf = await fetchImageBuffer(src, group);
    ext = sniffImageExt(buf, src);
    file = path.join(dir, `${extKey}.${ext}`);
    fs.writeFileSync(file, buf);
  } else {
    ext = path.extname(file).slice(1) || 'png';
  }

  // format=png|jpg：转码（WPF 等原生客户端不支持 webp）
  if (wantFormat === 'png' || wantFormat === 'jpg') {
    const converted = await transcodeImage(buf, wantFormat);
    if (converted) {
      buf = converted;
      ext = wantFormat;
      file = path.join(dir, `${key}.${wantFormat}`);
      try {
        fs.writeFileSync(file, buf);
      } catch {}
    }
  }

  const mime = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }[ext] || 'application/octet-stream';
  ctx.res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': 'public, max-age=604800',
    'Content-Length': buf.length,
  });
  ctx.res.end(buf);
  return null; // 已直接响应
}

/** 把图片转成 png/jpg；失败返回 null（调用方按原图输出） */
let transcodeWarned = false;
async function transcodeImage(buf, format) {
  const ext = sniffImageExt(buf, '');
  if ((format === 'png' && ext === 'png') || (format === 'jpg' && ext === 'jpg')) return null;
  // 1) sharp（如果装了）
  try {
    const sharp = (await import('sharp')).default;
    const mime = format === 'jpg' ? 'jpeg' : 'png';
    return await sharp(buf).flatten({ background: '#ffffff' }).toFormat(mime).toBuffer();
  } catch {}
  // 2) Python + Pillow（Node 镜像自带；webp 也能解）
  const py = findPython();
  if (py) {
    const res = await transcodeWithPython(py, buf, format);
    if (res) return res;
  }
  if (!transcodeWarned) {
    transcodeWarned = true;
    console.warn('[MCLink] 图片转码不可用（未找到 sharp / Python-Pillow），format=png 将返回原图');
  }
  return null;
}

function findPython() {
  if (findPython.cached !== undefined) return findPython.cached;
  const candidates = [process.env.MCLINK_PYTHON, process.env.PYTHON, path.join(process.cwd(), 'runtime', 'python.exe')];
  findPython.cached = candidates.find((p) => p && fs.existsSync(p)) || null;
  return findPython.cached;
}

async function transcodeWithPython(py, buf, format) {
  const script = path.join(process.cwd(), 'tools', 'imgconv.py');
  if (!fs.existsSync(script)) return null;
  const dir = path.join(dataDir(), 'cache', 'tmp');
  ensureDir(dir);
  const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const srcFile = path.join(dir, `${id}.in`);
  const outFile = path.join(dir, `${id}.${format}`);
  try {
    fs.writeFileSync(srcFile, buf);
    await new Promise((resolve, reject) => {
      const child = spawn(py, [script, srcFile, format, outFile], { windowsHide: true, stdio: 'ignore' });
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {}
        reject(new Error('转码超时'));
      }, 15000);
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`imgconv 退出码 ${code}`));
      });
    });
    if (!fs.existsSync(outFile)) return null;
    const out = fs.readFileSync(outFile);
    return isImageBuffer(out) ? out : null;
  } catch {
    return null;
  } finally {
    try {
      fs.rmSync(srcFile, { force: true });
    } catch {}
    try {
      fs.rmSync(outFile, { force: true });
    } catch {}
  }
}

async function hJava() {
  try {
    const mod = await import('./java.js');
    return { java: await mod.detectJava() };
  } catch {
    return { java: [] };
  }
}

async function hNews(ctx) {
  const limit = Math.min(20, Math.max(1, Number(ctx.url.searchParams.get('limit')) || 12));
  const mod = await import('./news.js');
  const wantPatch = ctx.url.searchParams.get('patchNotes') === '1';
  const [items, patchNotes] = await Promise.all([
    mod.getNews(limit).catch(() => []),
    wantPatch ? mod.getPatchNotes(4).catch(() => []) : Promise.resolve([]),
  ]);
  return { items, news: items, patchNotes, fetchedAt: new Date().toISOString() };
}

async function hMcVersions(ctx) {
  const type = ctx.url.searchParams.get('type') || 'release';
  const limit = Math.min(1000, Math.max(1, Number(ctx.url.searchParams.get('limit')) || 80));
  const mod = await import('./mc/manifest.js');
  const manifest = await mod.getVersionManifest();
  let versions = Array.isArray(manifest.versions) ? manifest.versions : [];
  if (type !== 'all') versions = versions.filter((v) => v.type === type);
  return {
    type,
    total: versions.length,
    versions: versions.slice(0, limit).map((v) => ({ id: v.id, type: v.type, releaseTime: v.releaseTime })),
  };
}

async function hLoaderVersions(ctx) {
  const q = ctx.url.searchParams;
  const type = q.get('type');
  const mcVersion = q.get('mcVersion');
  if (!type || !mcVersion) throw new Error('缺少 type 或 mcVersion 参数');
  const mod = await import('./loader-meta.js');
  return { type, mcVersion, versions: await mod.listLoaderVersions(type, mcVersion) };
}

async function hOptifineVersions(ctx) {
  const mcVersion = ctx.url.searchParams.get('mcVersion');
  if (!mcVersion) throw new Error('缺少 mcVersion 参数');
  const mod = await import('./optifine.js');
  const versions = await mod.listOptifineVersions(mcVersion);
  return {
    mcVersion,
    versions: versions.map((v) => ({
      type: v.type,
      patch: v.patch,
      filename: v.filename,
      forge: v.forge,
      preview: v.preview,
    })),
  };
}

async function hInstallOptifine(ctx) {
  const inst = getInstanceOrThrow(ctx.params.id);
  const body = ctx.body || {};
  const { installOptifine, supportsOptifine } = await import('./optifine.js');
  if (!supportsOptifine(inst.loader?.type)) {
    throw new Error(
      inst.loader?.type === 'neoforge'
        ? 'OptiFine 与 NeoForge 不兼容，请选择 Forge / Fabric / Quilt 之一'
        : '请先给实例安装基础加载器（Forge / Fabric / Quilt）后再安装 OptiFine'
    );
  }
  const job = runJob(
    'install',
    `安装 OptiFine → ${inst.name}`,
    async (j) => {
      const meta = await installOptifine(inst, {
        optifine: body.type || body.patch ? { type: body.type || null, patch: body.patch || null } : null,
        mcVersion: body.mcVersion || inst.mcVersion,
        job: j,
      });
      return `OptiFine ${meta.patch} 安装完成`;
    },
    { instanceId: inst.id }
  );
  return { jobId: job.id };
}

/* ---------------- CurseForge ---------------- */
const CF_TYPE_ALIAS = {
  mod: 'mod',
  mods: 'mod',
  modpack: 'modpack',
  modpacks: 'modpack',
  resourcepack: 'resourcepack',
  resourcepacks: 'resourcepack',
  texturepack: 'resourcepack',
  shader: 'shader',
  shaders: 'shader',
  datapack: 'datapack',
  datapacks: 'datapack',
  world: 'world',
};

function cfType(v) {
  return CF_TYPE_ALIAS[String(v || 'mod').toLowerCase()] || 'mod';
}

/** 合并搜索：Modrinth + CurseForge，按来源交替穿插 */
async function hSearchAll(ctx) {
  const q = ctx.url.searchParams;
  const source = (q.get('source') || 'all').toLowerCase();
  const params = {
    type: q.get('type') || 'mod',
    q: q.get('q') || '',
    gameVersion: q.get('gameVersion') || '',
    loader: q.get('loader') || '',
    category: q.get('category') || '',
    sort: q.get('sort') || 'relevance',
    limit: Math.min(50, Math.max(1, Number(q.get('limit') || 24))),
    offset: Math.max(0, Number(q.get('offset') || 0)),
  };

  // Modrinth 没有「世界」这个项目类型，世界的合并搜索只走 CurseForge
  const onlyCurseforge = cfType(params.type) === 'world';
  const wantM = !onlyCurseforge && (source === 'all' || source === 'modrinth');
  const wantC = source === 'all' || source === 'curseforge';
  const errors = {};
  const wantBoth = wantM && wantC;
  // 合并展示时两个来源各取一半，保证交替后两边都有内容
  const perSource = wantBoth ? Math.max(1, Math.ceil(params.limit / 2)) : params.limit;
  const subLimit = wantBoth ? Math.min(50, perSource) : params.limit;
  const [mres, cres] = await Promise.all([
    wantM
      ? modrinth.search({ ...params, limit: subLimit }).catch((e) => {
          errors.modrinth = e.message;
          return null;
        })
      : null,
    wantC
      ? cf.search({ ...params, limit: subLimit, type: cfType(params.type) }).catch((e) => {
          errors.curseforge = e.message;
          return null;
        })
      : null,
  ]);

  const mHits = (mres?.hits || []).map((h) => ({ ...h, source: 'modrinth' }));
  const cHits = cres?.hits || [];
  let hits;
  if (wantM && wantC) {
    // 两个来源均匀交替，保持各自的排序
    hits = [];
    let mi = 0;
    let ci = 0;
    while (mi < mHits.length || ci < cHits.length) {
      const takeM = ci >= cHits.length || (mi < mHits.length && mi <= ci);
      hits.push(takeM ? mHits[mi++] : cHits[ci++]);
    }
  } else if (wantC) hits = cHits;
  else hits = mHits;

  if (!wantM && !wantC) hits = [];

  return {
    source,
    hits: hits.slice(0, params.limit),
    offset: params.offset,
    limit: params.limit,
    total: (mres?.total || 0) + (cres?.total || 0),
    totalModrinth: mres?.total || 0,
    totalCurseforge: cres?.total || 0,
    hasMoreModrinth: mres ? (mres.offset || 0) + mHits.length < (mres.total || 0) : false,
    hasMoreCurseforge: cres ? cres.offset + cHits.length < cres.total : false,
    ...(Object.keys(errors).length ? { errors } : {}),
  };
}

/** 仅 Modrinth（保留旧接口形状，供网页版继续使用） */
async function hModrinthSearch(ctx) {
  const q = ctx.url.searchParams;
  return await modrinth.search({
    type: q.get('type') || 'mod',
    q: q.get('q') || '',
    gameVersion: q.get('gameVersion') || '',
    loader: q.get('loader') || '',
    category: q.get('category') || '',
    sort: q.get('sort') || 'relevance',
    limit: Number(q.get('limit') || 20),
    offset: Number(q.get('offset') || 0),
  });
}

async function hCfStatus() {
  return cf.cfStatus();
}

async function hCfSearch(ctx) {
  const q = ctx.url.searchParams;
  return await cf.search({
    type: cfType(q.get('type')),
    q: q.get('q') || '',
    gameVersion: q.get('gameVersion') || '',
    loader: q.get('loader') || '',
    category: q.get('category') || '',
    sort: q.get('sort') || 'relevance',
    limit: Math.min(50, Math.max(1, Number(q.get('limit') || 24))),
    offset: Math.max(0, Number(q.get('offset') || 0)),
  });
}

async function hCfCategories(ctx) {
  const type = cfType(ctx.url.searchParams.get('type'));
  return await cf.getCategories(type);
}

async function hCfProject(ctx) {
  const project = await cf.getMod(ctx.params.id);
  return { project: { ...project, bodyText: cf.bodyToText(project.bodyHtml) } };
}

async function hCfFiles(ctx) {
  const q = ctx.url.searchParams;
  return await cf.getFiles(ctx.params.id, {
    gameVersion: q.get('gameVersion') || '',
    loader: q.get('loader') || '',
    index: Number(q.get('index') || 0),
    pageSize: Number(q.get('pageSize') || 30),
  });
}

/** 选文件：显式 fileId > 按实例 mcVersion/loader 挑 > 最新正式版 */
async function cfResolveFile(projectId, { fileId = null, gameVersion = '', loader = '' } = {}) {
  if (fileId) return await cf.getFile(projectId, fileId);
  const file = await cf.pickFile(projectId, { gameVersion: gameVersion || undefined, loader: loader || undefined });
  if (!file) throw new Error('该项目没有可安装的文件');
  return file;
}

/** 装进已有实例（模组/资源包/光影/数据包） */
async function hCfInstall(ctx) {
  const body = ctx.body || {};
  const inst = getInstanceOrThrow(body.instanceId || body.instance);
  const project = await cf.getMod(ctx.params.id);
  const file = await cfResolveFile(project.id, {
    fileId: body.fileId ? Number(body.fileId) : null,
    gameVersion: body.gameVersion || inst.mcVersion,
    loader: body.loader || inst.loader?.type || '',
  });
  const type = cfType(body.type || project.projectType);
  if (type === 'modpack') throw new Error('整合包请使用 /api/cf/modpack/:id/install');

  const job = runJob(
    'install',
    `安装 ${project.title} → ${inst.name}`,
    async (j) => {
      if (type === 'world') {
        const res = await cfInstall.installWorld(inst, {
          file,
          name: body.name || project.title,
          job: j,
        });
        return `已安装世界「${res.name}」（${res.files} 个文件 → saves/${res.name}/）`;
      }
      const res = await cfInstall.installFile(inst, {
        file,
        projectType: type,
        job: j,
        withDependencies: body.withDependencies !== false,
      });
      return `已安装 ${project.title}（${res.count} 个文件 → ${res.subdir}/）`;
    },
    { instanceId: inst.id, instanceName: inst.name }
  );
  return { jobId: job.id, type, file: { id: file.id, name: file.fileName, version: file.gameVersions.join(',') } };
}

/** 整合包：装进已有实例，或新建实例（会自动下载游戏文件） */
async function hCfInstallModpack(ctx) {
  const body = ctx.body || {};
  const project = await cf.getMod(ctx.params.id);
  const existing = body.instanceId || body.instance;
  const modpack = await import('./curseforge-install.js');
  const file = await cfResolveFile(project.id, {
    fileId: body.fileId ? Number(body.fileId) : null,
    gameVersion: existing ? getInstanceOrThrow(existing).mcVersion : body.gameVersion || '',
    loader: existing ? getInstanceOrThrow(existing).loader?.type || '' : body.loader || '',
  });

  if (existing) {
    const inst = getInstanceOrThrow(existing);
    const job = runJob(
      'install',
      `安装整合包 ${project.title} → ${inst.name}`,
      async (j) => {
        store.updateInstance(inst.id, { installState: 'installing' });
        try {
          const res = await modpack.installModpack(inst, { file, modId: project.id, job: j });
          await downloadAllForInstance(store.getInstance(inst.id) || inst, { job: j });
          return `整合包安装完成（${res.fileCount} 个文件）`;
        } catch (e) {
          store.updateInstance(inst.id, { installState: 'error' });
          throw e;
        }
      },
      { instanceId: inst.id, instanceName: inst.name }
    );
    return { jobId: job.id, instanceId: inst.id };
  }

  const job = runJob('install', `安装整合包 ${project.title}`, async (j) => {
    const res = await modpack.installModpackToNewInstance({
      modId: project.id,
      fileId: file.id,
      name: body.name || project.title,
      gameVersion: body.gameVersion || null,
      job: j,
    });
    j.meta.instanceId = res.instance.id;
    j.meta.instanceName = res.instance.name;
    await downloadAllForInstance(store.getInstance(res.instance.id) || res.instance, { job: j });
    return `整合包安装完成：${res.instance.name}（${res.fileCount} 个文件）`;
  });
  return { jobId: job.id };
}

/** 只下载进下载库 */
async function hCfDownload(ctx) {
  const body = ctx.body || {};
  const projectId = body.projectId;
  if (!projectId) throw new Error('缺少 projectId');
  const project = await cf.getMod(projectId);
  const file = await cfResolveFile(project.id, { fileId: body.fileId ? Number(body.fileId) : null });
  const type = cfType(body.type || project.projectType);
  const modpack = await import('./curseforge-install.js');
  const job = runJob('download', `下载 ${project.title} ${file.displayName}`, async (j) =>
    modpack.downloadFileToLibrary(file, type, j)
  );
  return { jobId: job.id, fileId: file.id };
}

/* ---------------- SSE ---------------- */
function hEvents(ctx) {
  const { req, res } = ctx;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  const onJob = (job) => {
    try {
      res.write(`event: job\ndata: ${JSON.stringify(job)}\n\n`);
    } catch {}
  };
  bus.on('job', onJob);
  const ping = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {}
  }, 20000);
  const cleanup = () => {
    clearInterval(ping);
    bus.off('job', onJob);
  };
  req.on('close', cleanup);
  req.on('error', cleanup);
  return null;
}

/* ---------------- 路由表 ---------------- */
const ROUTES = [
  ['GET', ['api', 'health'], hHealth],
  ['GET', ['api', 'tags'], hTags],
  ['GET', ['api', 'project', ':id'], hProject],
  ['GET', ['api', 'project', ':id', 'versions'], hProjectVersions],
  ['GET', ['api', 'version', ':id'], hVersion],
  ['POST', ['api', 'download', 'version'], hDownloadVersion],
  ['POST', ['api', 'download', 'raw'], hDownloadRaw],
  ['POST', ['api', 'modpacks', 'install'], hModpackInstall],
  ['POST', ['api', 'modpacks', 'import'], hModpackImport],
  ['GET', ['api', 'instances'], hListInstances],
  ['POST', ['api', 'instances'], hCreateInstance],
  ['PATCH', ['api', 'instances', ':id'], hPatchInstance],
  ['DELETE', ['api', 'instances', ':id'], hDeleteInstance],
  ['POST', ['api', 'instances', ':id', 'install-modpack'], hInstanceInstallModpack],
  ['POST', ['api', 'instances', ':id', 'install-mod'], hInstanceInstallMod],
  ['POST', ['api', 'instances', ':id', 'install-content'], hInstanceInstallContent],
  ['POST', ['api', 'instances', ':id', 'prepare'], hPrepareInstance],
  ['POST', ['api', 'instances', ':id', 'launch'], hLaunch],
  ['GET', ['api', 'instances', ':id', 'logs'], hInstanceLogs],
  ['POST', ['api', 'instances', ':id', 'open-folder'], hOpenFolder],
  ['GET', ['api', 'instances', ':id', 'contents'], hInstanceContents],
  ['DELETE', ['api', 'instances', ':id', 'contents', ':kind', ':name'], hDeleteContent],
  ['GET', ['api', 'jobs'], hJobs],
  ['GET', ['api', 'jobs', ':id'], hJob],
  ['GET', ['api', 'jobs', ':id', 'stream'], hJobStream],
  ['POST', ['api', 'jobs', ':id', 'cancel'], hCancelJob],
  ['POST', ['api', 'jobs', 'clear'], hClearJobs],
  ['GET', ['api', 'settings'], hSettings],
  ['POST', ['api', 'settings'], hUpdateSettings],
  ['PUT', ['api', 'settings'], hUpdateSettings],
  ['POST', ['api', 'settings', 'mirrors'], hUpdateMirrors],
  ['POST', ['api', 'settings', 'mirrors', 'reset'], hResetMirrors],
  ['POST', ['api', 'mirrors', 'test'], hTestMirrors],
  ['GET', ['api', 'library'], hLibrary],
  ['DELETE', ['api', 'library'], hDeleteLibrary],
  ['POST', ['api', 'library', 'open'], hOpenLibrary],
  ['GET', ['api', 'image'], hImage],
  ['GET', ['api', 'java'], hJava],
  ['GET', ['api', 'news'], hNews],
  ['GET', ['api', 'minecraft', 'versions'], hMcVersions],
  ['GET', ['api', 'loaders', 'versions'], hLoaderVersions],
  ['GET', ['api', 'optifine', 'versions'], hOptifineVersions],
  ['POST', ['api', 'instances', ':id', 'analyze'], hAnalyzeInstance],
  ['GET', ['api', 'instances', ':id', 'crash'], hInstanceCrash],
  ['POST', ['api', 'crash', 'analyze'], hCrashAnalyze],
  ['POST', ['api', 'instances', ':id', 'optifine'], hInstallOptifine],
  ['GET', ['api', 'search'], hSearchAll],
  ['GET', ['api', 'modrinth', 'search'], hModrinthSearch],
  ['GET', ['api', 'cf', 'status'], hCfStatus],
  ['GET', ['api', 'cf', 'search'], hCfSearch],
  ['GET', ['api', 'cf', 'categories'], hCfCategories],
  ['GET', ['api', 'cf', 'mod', ':id'], hCfProject],
  ['GET', ['api', 'cf', 'modpack', ':id'], hCfProject],
  ['GET', ['api', 'cf', 'mod', ':id', 'files'], hCfFiles],
  ['POST', ['api', 'cf', 'mod', ':id', 'install'], hCfInstall],
  ['GET', ['api', 'cf', 'world', ':id'], hCfProject],
  ['GET', ['api', 'cf', 'world', ':id', 'files'], hCfFiles],
  ['POST', ['api', 'cf', 'world', ':id', 'install'], hCfInstall],
  ['POST', ['api', 'cf', 'modpack', ':id', 'install'], hCfInstallModpack],
  ['POST', ['api', 'cf', 'download'], hCfDownload],
  ['GET', ['api', 'events'], hEvents],
];

const BODY_METHODS = new Set(['POST', 'PATCH', 'PUT']);

function matchRoute(method, parts) {
  for (const [m, pattern, handler] of ROUTES) {
    if (m !== method) continue;
    if (pattern.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < pattern.length; i++) {
      const p = pattern[i];
      if (p.startsWith(':')) params[p.slice(1)] = decodeURIComponent(parts[i]);
      else if (p !== parts[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { handler, params };
  }
  return null;
}

/** 返回 true 表示该请求已由 API 处理 */
export async function handleApi(req, res, url) {
  if (!url.pathname.startsWith('/api/')) return false;
  const parts = url.pathname.split('/').filter(Boolean);
  const route = matchRoute(req.method, parts);
  if (!route) {
    jsonResponse(res, 404, { error: `接口不存在: ${req.method} ${url.pathname}` });
    return true;
  }

  let body = null;
  if (BODY_METHODS.has(req.method)) {
    try {
      body = await readBody(req);
    } catch (e) {
      jsonResponse(res, 400, { error: e.message });
      return true;
    }
  }

  const ctx = { req, res, url, params: route.params, body };
  try {
    const result = await route.handler(ctx);
    if (res.writableEnded) return true;
    if (result === null) return true;
    jsonResponse(res, 200, result);
  } catch (err) {
    const status = err?.status || (String(err?.message || '').includes('不存在') ? 404 : 500);
    if (!res.writableEnded) jsonResponse(res, status, { error: err?.message || String(err) });
  }
  return true;
}
