// Minecraft 原版文件安装 / Fabric、Quilt、Forge、NeoForge 加载器安装
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { downloadFile, downloadMany } from '../downloader.js';
import { getJsonMirrored } from '../http.js';
import { candidates, mirrorList } from '../mirrors.js';
import { cacheDir, getSettings } from '../config.js';
import {
  ensureDirAsync,
  fileExists,
  dirExists,
  writeJson,
  humanBytes,
  formatDuration,
} from '../util.js';
import { extractZip, readAllZipJson } from '../zip.js';
import { runInstallProcessors } from './processors.js';
import { getVersionJson } from './manifest.js';
import {
  versionJsonPath,
  clientJarPath,
  readInstalledVersion,
  getMergedVersion,
  javaMajorOf,
  inferJavaMajor,
} from './version.js';
import {
  matchRules,
  nativeClassifierOf,
  nativeMatchesArch,
  legacyNativesClassifier,
  mavenToPath,
  pickGroupForUrl,
} from './rules.js';
import { resolveJava, detectJava } from '../java.js';

const INSTALLER_TIMEOUT_MS = 15 * 60 * 1000;

function log(job, message) {
  if (job && typeof job.log === 'function') job.log(message);
  else if (typeof console !== 'undefined') console.log(`[mc] ${message}`);
}

function setMessage(job, message) {
  if (job && typeof job.setMessage === 'function') job.setMessage(message);
}

/** 切换安装阶段（原版安装共 5 段：客户端 jar → 库文件 → natives → 资源文件 → 完成） */
const STAGE_TOTAL = 5;
function setStage(job, index, name) {
  if (job && typeof job.setStage === 'function') job.setStage(index, STAGE_TOTAL, name);
}

function describeProgress(onProgress) {
  return typeof onProgress === 'function' ? onProgress : undefined;
}

/** 校验 instance 结构 */
export function validateInstance(instance) {
  if (!instance || typeof instance !== 'object') throw new Error('实例信息无效');
  if (!instance.dir) throw new Error('实例缺少游戏目录（dir）');
  if (!instance.mcVersion) throw new Error('实例缺少 Minecraft 版本（mcVersion）');
  if (!/^[\w.\-+ ]+$/.test(String(instance.mcVersion))) throw new Error(`Minecraft 版本号无效：${instance.mcVersion}`);
  if (instance.loader && !instance.loader.type) throw new Error('实例加载器缺少类型（loader.type）');
  return instance;
}

/* ------------------------------------------------------------------ */
/* libraries                                                          */
/* ------------------------------------------------------------------ */

/** 从 library 条目取主 artifact（下载信息） */
function libraryArtifact(library) {
  const artifact = library?.downloads?.artifact;
  if (artifact?.path) {
    return {
      url: artifact.url,
      path: artifact.path,
      sha1: artifact.sha1 || null,
      size: Number(artifact.size) || 0,
    };
  }
  // Fabric / Quilt profile 格式：{ name: 'group:artifact:version', url: 'https://maven...' }
  if (library?.name) {
    const rel = mavenToPath(library.name);
    if (!rel) return null;
    const base = String(library.url || 'https://libraries.minecraft.net/').replace(/\/+$/, '');
    return {
      url: `${base}/${rel}`,
      path: rel,
      sha1: library.sha1 || null,
      size: Number(library.size) || 0,
    };
  }
  return null;
}

/**
 * 根据版本 JSON 的 libraries 生成下载任务（含 natives），按当前平台 rules 过滤。
 * @returns {{tasks:Array, natives:string[]}}
 */
export function buildLibraryTasks(instance, libraries) {
  const libDir = path.join(instance.dir, 'libraries');
  const tasks = new Map();
  const natives = new Set();

  const addTask = (info) => {
    if (!info?.url || !info.path) return;
    const dest = path.join(libDir, info.path);
    if (tasks.has(dest)) return;
    tasks.set(dest, {
      url: info.url,
      group: pickGroupForUrl(info.url) || 'minecraft',
      dest,
      sha1: info.sha1 || undefined,
      size: info.size || 0,
    });
  };

  for (const library of libraries || []) {
    if (!library || !library.name) continue;
    if (!matchRules(library.rules)) continue;

    const classifier = nativeClassifierOf(library);
    if (classifier) {
      // 现代格式：natives 作为独立 library 条目（org.lwjgl:lwjgl:3.3.1:natives-windows）
      if (!nativeMatchesArch(classifier)) continue;
      const art = libraryArtifact(library);
      if (!art) continue;
      addTask(art);
      natives.add(path.join(libDir, art.path));
      continue;
    }

    const art = libraryArtifact(library);
    // 旧版（≤1.5）native 库只发布 classifier（如 lwjgl-platform:2.9.0），主体 jar 在仓库里不存在；
    // 这种条目直接不下载主体，否则会 404 把整个安装判失败
    const hasClassifiers = Boolean(
      library?.downloads?.classifiers && Object.keys(library.downloads.classifiers).length
    );
    const declaredArtifact = Boolean(library?.downloads?.artifact?.path);
    if (art && (!hasClassifiers || declaredArtifact)) addTask(art);

    // 旧格式：{ natives: { windows: 'natives-windows' }, downloads: { classifiers: {...} } }
    const nativeKey = legacyNativesClassifier(library);
    if (nativeKey) {
      const cls = library?.downloads?.classifiers?.[nativeKey];
      if (cls?.path) {
        addTask({ url: cls.url, path: cls.path, sha1: cls.sha1, size: cls.size });
        natives.add(path.join(libDir, cls.path));
      }
    }
  }

  return { tasks: [...tasks.values()], natives: [...natives] };
}

/** 版本 JSON 对应的 library 文件是否都已存在（用于加载器安装幂等判断） */
export function librariesPresent(instance, libraries) {
  const { tasks, natives } = buildLibraryTasks(instance, libraries);
  for (const task of tasks) if (!fileExists(task.dest)) return false;
  for (const nativeJar of natives) if (!fileExists(nativeJar)) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* 原版文件                                                            */
/* ------------------------------------------------------------------ */

/**
 * 下载客户端 jar。BMCLAPI 的 /version/<id>/client 接口最稳，其次按镜像候选。
 */
async function downloadClientJar(versionJson, dest, { job, onProgress } = {}) {
  const info = versionJson?.downloads?.client;
  if (!info?.url) throw new Error(`版本 ${versionJson?.id || ''} 缺少客户端 jar 下载信息`);
  if (fileExists(dest) && info.size && fs.statSync(dest).size === Number(info.size)) {
    if (job && typeof job.addBytes === 'function') job.addBytes(Number(info.size));
    return { skipped: true };
  }

  const urls = [];
  const mirrorUrls = [];
  for (const mirror of mirrorList('minecraft')) {
    const base = String(mirror?.base || '').replace(/\/+$/, '');
    if (!base) continue;
    mirrorUrls.push(`${base}/version/${encodeURIComponent(versionJson.id)}/client`);
  }
  const mode = getSettings().mirrorMode || 'auto';
  if (mode === 'official') {
    urls.push(info.url, ...mirrorUrls);
  } else {
    urls.push(...mirrorUrls);
    for (const url of candidates(info.url, 'minecraft')) {
      if (!urls.includes(url)) urls.push(url);
    }
  }

  const errors = [];
  for (const url of urls) {
    try {
      await downloadFile({
        url,
        dest,
        sha1: info.sha1,
        size: Number(info.size) || 0,
        job,
        onProgress: describeProgress(onProgress),
      });
      return { skipped: false, url };
    } catch (err) {
      errors.push(`${url} -> ${String(err.message).split('\n')[0]}`);
      await fsp.rm(`${dest}.part`, { force: true }).catch(() => {});
    }
  }
  throw new Error(`下载 Minecraft 客户端 jar 失败（已尝试 ${urls.length} 个源）:\n${errors.slice(-4).join('\n')}`);
}

/** 解压 natives 到 versions/<rootVersionId>/natives */
async function extractNatives(instance, rootVersionId, nativeJars, job) {
  if (!nativeJars.length) return 0;
  const nativesDir = path.join(instance.dir, 'versions', rootVersionId, 'natives');
  await ensureDirAsync(nativesDir);
  let extracted = 0;
  for (const jar of nativeJars) {
    if (!fileExists(jar)) continue;
    try {
      const result = await extractZip(jar, nativesDir, {
        filter: (name) => !name.endsWith('/') && !name.startsWith('META-INF/'),
      });
      extracted += result.extracted;
    } catch (err) {
      log(job, `解压 natives 失败（${path.basename(jar)}）：${err.message}`);
    }
  }
  log(job, `已解压 natives：${extracted} 个文件 → versions/${rootVersionId}/natives`);
  return extracted;
}

/** 下载 assets 索引与全部对象 */
async function installAssets(instance, versionJson, { job, onProgress } = {}) {
  const indexMeta = versionJson?.assetIndex;
  if (!indexMeta?.url) {
    log(job, '该版本没有 assetIndex，跳过资源文件下载');
    return { index: null, objects: 0, bytes: 0, downloaded: 0 };
  }
  const indexId = indexMeta.id || versionJson.assets || versionJson.id;
  const indexFile = path.join(instance.dir, 'assets', 'indexes', `${indexId}.json`);
  log(job, `下载资源索引 ${indexId}.json（${humanBytes(Number(indexMeta.size) || 0)}）`);
  if (job && typeof job.addTotal === 'function' && Number(indexMeta.size) > 0) job.addTotal(Number(indexMeta.size));
  await downloadFile({
    url: indexMeta.url,
    group: 'minecraft',
    dest: indexFile,
    sha1: indexMeta.sha1,
    size: Number(indexMeta.size) || 0,
    job,
  });

  let index;
  try {
    index = JSON.parse(await fsp.readFile(indexFile, 'utf8'));
  } catch (err) {
    throw new Error(`资源索引 ${indexId}.json 解析失败：${err.message}`);
  }
  const objects = index.objects || {};
  const tasks = new Map(); // 按 hash 去重（不同文件名可能指向同一对象）
  let bytes = 0;
  for (const [, obj] of Object.entries(objects)) {
    if (!obj?.hash) continue;
    const hash = String(obj.hash);
    if (tasks.has(hash)) continue;
    const sub = hash.slice(0, 2);
    const size = Number(obj.size) || 0;
    bytes += size;
    tasks.set(hash, {
      url: `https://resources.download.minecraft.net/${sub}/${hash}`,
      group: 'minecraft',
      dest: path.join(instance.dir, 'assets', 'objects', sub, hash),
      sha1: hash,
      size,
    });
  }
  const taskList = [...tasks.values()];

  log(job, `下载资源文件 ${taskList.length} 个，共 ${humanBytes(bytes)}`);
  setMessage(job, `下载资源文件（${taskList.length} 个 / ${humanBytes(bytes)}）`);
  const result = await downloadMany(taskList, { job, warm: true, onProgress: describeProgress(onProgress) });
  return {
    index: indexId,
    objects: taskList.length,
    bytes,
    downloaded: Math.max(0, result.total - result.skipped),
  };
}

/**
 * 安装原版版本文件：版本 JSON、客户端 jar、libraries、natives、assets。
 * @param {object} instance { id, name, dir, mcVersion, loader }
 * @param {{onProgress?:Function, job?:object}} [opts]
 */
export async function installVersionFiles(instance, { onProgress, job } = {}) {
  validateInstance(instance);
  await ensureDirAsync(instance.dir);
  const startedAt = Date.now();
  const mcVersion = instance.mcVersion;
  log(job, `开始安装 Minecraft ${mcVersion} → ${instance.dir}`);

  const versionJson = await getVersionJson(mcVersion);
  versionJson.id = versionJson.id || mcVersion;
  const jsonPath = versionJsonPath(instance, mcVersion);
  await writeJson(jsonPath, versionJson);
  log(job, `已写入版本 JSON：versions/${mcVersion}/${mcVersion}.json`);

  setStage(job, 1, '下载客户端 jar');
  setMessage(job, '下载客户端 jar');
  const clientJar = clientJarPath(instance, mcVersion);
  const clientSize = Number(versionJson.downloads?.client?.size) || 0;
  if (job && typeof job.addTotal === 'function' && clientSize) job.addTotal(clientSize);
  const clientResult = await downloadClientJar(versionJson, clientJar, { job, onProgress });
  log(job, clientResult.skipped ? '客户端 jar 已存在，跳过' : '客户端 jar 下载完成');

  const { tasks: libTasks, natives } = buildLibraryTasks(instance, versionJson.libraries);
  log(job, `准备下载库文件 ${libTasks.length} 个（natives ${natives.length} 个）`);
  setStage(job, 2, '下载库文件');
  setMessage(job, `下载库文件（${libTasks.length} 个）`);
  const libResult = await downloadMany(libTasks, { job, warm: true, onProgress: describeProgress(onProgress) });

  setStage(job, 3, '解压 natives');
  const nativeFiles = await extractNatives(instance, mcVersion, natives, job);

  setStage(job, 4, '下载资源文件');
  const assets = await installAssets(instance, versionJson, { job, onProgress });

  const stats = {
    versionId: mcVersion,
    versionJson: jsonPath,
    clientJar: clientJarPath(instance, mcVersion),
    libraries: libTasks.length,
    librariesDownloaded: Math.max(0, libResult.total - libResult.skipped),
    natives: nativeFiles,
    assets: assets.objects,
    assetsBytes: assets.bytes,
    assetsDownloaded: assets.downloaded,
    elapsedMs: Date.now() - startedAt,
  };
  log(
    job,
    `原版 ${mcVersion} 安装完成：库 ${stats.libraries} 个，资源 ${stats.assets} 个（${humanBytes(stats.assetsBytes)}），耗时 ${formatDuration(stats.elapsedMs)}`
  );
  return stats;
}

/* ------------------------------------------------------------------ */
/* 加载器                                                              */
/* ------------------------------------------------------------------ */

function expectedLoaderVersionId(instance) {
  const loader = instance.loader;
  if (!loader?.type) return instance.mcVersion;
  const type = String(loader.type).toLowerCase();
  const mc = instance.mcVersion;
  const ver = String(loader.version || '');
  if (type === 'fabric') return `fabric-loader-${ver}-${mc}`;
  if (type === 'quilt') return `quilt-loader-${ver}-${mc}`;
  if (type === 'forge') return `${mc}-forge-${ver}`;
  if (type === 'neoforge') return `neoforge-${ver}`;
  return `${type}-${ver}-${mc}`;
}

/** 扫描 gameDir/versions 下已安装的版本 JSON */
function scanInstalledVersions(instance) {
  const dir = path.join(instance.dir, 'versions');
  if (!dirExists(dir)) return [];
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const json = readInstalledVersion(instance, entry.name);
    if (json) out.push({ id: entry.name, json });
  }
  return out;
}

/** 找到 Forge/NeoForge 安装器实际生成的版本目录 */
function findForgeVersionId(instance, type, mcVersion, loaderVersion) {
  const installed = scanInstalledVersions(instance);
  const t = String(type).toLowerCase();
  const exact = expectedLoaderVersionId(instance);
  if (installed.some((v) => v.id === exact)) return exact;

  if (t === 'forge') {
    const candidatesList = installed.filter(
      (v) => /forge/i.test(v.id) && !/neoforge/i.test(v.id) && (!mcVersion || v.json.inheritsFrom === mcVersion)
    );
    if (!candidatesList.length) return null;
    if (loaderVersion) {
      const withVersion = candidatesList.find((v) => v.id.includes(String(loaderVersion)));
      if (withVersion) return withVersion.id;
    }
    return candidatesList[candidatesList.length - 1].id;
  }
  if (t === 'neoforge') {
    const list = installed.filter((v) => /^neoforge-/i.test(v.id));
    if (!list.length) return null;
    if (loaderVersion) {
      const withVersion = list.find((v) => v.id.includes(String(loaderVersion)));
      if (withVersion) return withVersion.id;
    }
    return list[list.length - 1].id;
  }
  return null;
}

async function installFabric(instance, { onProgress, job } = {}) {
  const mc = instance.mcVersion;
  const loaderVersion = String(instance.loader.version);
  const versionId = `fabric-loader-${loaderVersion}-${mc}`;
  const jsonFile = versionJsonPath(instance, versionId);

  let profile = readInstalledVersion(instance, versionId);
  if (!profile) {
    const url = `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(loaderVersion)}/profile/json`;
    log(job, `获取 Fabric ${loaderVersion}（MC ${mc}）安装配置…`);
    try {
      profile = await getJsonMirrored(url, 'fabricMeta', { timeout: 30000 });
    } catch (err) {
      throw new Error(`获取 Fabric ${loaderVersion} 配置失败，请检查版本组合与镜像设置：${err.message}`);
    }
    if (!Array.isArray(profile?.libraries) || !profile.libraries.length) {
      throw new Error(`Fabric ${loaderVersion} 的配置异常（缺少 libraries），请确认该加载器支持 MC ${mc}`);
    }
    profile.id = profile.id || versionId;
    profile.inheritsFrom = profile.inheritsFrom || mc;
    await writeJson(jsonFile, profile);
    log(job, `已写入 Fabric 版本 JSON：versions/${versionId}/${versionId}.json`);
  } else {
    log(job, `Fabric 版本 JSON 已存在：${versionId}`);
  }

  const tasks = [];
  for (const lib of profile.libraries || []) {
    const rel = mavenToPath(lib.name);
    if (!rel) continue;
    const base = String(lib.url || 'https://maven.fabricmc.net/').replace(/\/+$/, '');
    const url = `${base}/${rel}`;
    tasks.push({
      url,
      group: pickGroupForUrl(url) || 'fabricMaven',
      dest: path.join(instance.dir, 'libraries', rel),
      sha1: lib.sha1 || undefined,
      size: Number(lib.size) || 0,
    });
  }
  const allPresent = tasks.every((task) => fileExists(task.dest));
  if (allPresent) {
    log(job, `Fabric 库文件已齐全（${tasks.length} 个），跳过下载`);
    return { versionId, libraries: tasks.length, downloaded: 0, skipped: true };
  }
  setMessage(job, `下载 Fabric 库文件（${tasks.length} 个）`);
  const result = await downloadMany(tasks, { job, onProgress: describeProgress(onProgress) });
  log(job, `Fabric 安装完成：${versionId}，库 ${tasks.length} 个`);
  return { versionId, libraries: tasks.length, downloaded: Math.max(0, result.total - result.skipped) };
}

async function installQuilt(instance, { onProgress, job } = {}) {
  const mc = instance.mcVersion;
  const loaderVersion = String(instance.loader.version);
  const versionId = `quilt-loader-${loaderVersion}-${mc}`;
  const jsonFile = versionJsonPath(instance, versionId);

  let profile = readInstalledVersion(instance, versionId);
  if (!profile) {
    const url = `https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mc)}/${encodeURIComponent(loaderVersion)}/profile/json`;
    log(job, `获取 Quilt ${loaderVersion}（MC ${mc}）安装配置…`);
    try {
      profile = await getJsonMirrored(url, 'quiltMeta', { timeout: 30000 });
    } catch (err) {
      throw new Error(`获取 Quilt ${loaderVersion} 配置失败，请检查版本组合与网络：${err.message}`);
    }
    if (!Array.isArray(profile?.libraries) || !profile.libraries.length) {
      throw new Error(`Quilt ${loaderVersion} 的配置异常（缺少 libraries）`);
    }
    profile.id = profile.id || versionId;
    profile.inheritsFrom = profile.inheritsFrom || mc;
    await writeJson(jsonFile, profile);
    log(job, `已写入 Quilt 版本 JSON：versions/${versionId}/${versionId}.json`);
  }

  const tasks = [];
  for (const lib of profile.libraries || []) {
    const rel = mavenToPath(lib.name);
    if (!rel) continue;
    const base = String(lib.url || 'https://maven.quiltmc.org/repository/release/').replace(/\/+$/, '');
    const url = `${base}/${rel}`;
    tasks.push({
      url,
      group: pickGroupForUrl(url) || 'quiltMaven',
      dest: path.join(instance.dir, 'libraries', rel),
      sha1: lib.sha1 || undefined,
      size: Number(lib.size) || 0,
    });
  }
  const allPresent = tasks.every((task) => fileExists(task.dest));
  if (allPresent) {
    log(job, `Quilt 库文件已齐全（${tasks.length} 个），跳过下载`);
    return { versionId, libraries: tasks.length, downloaded: 0, skipped: true };
  }
  setMessage(job, `下载 Quilt 库文件（${tasks.length} 个）`);
  const result = await downloadMany(tasks, { job, onProgress: describeProgress(onProgress) });
  log(job, `Quilt 安装完成：${versionId}，库 ${tasks.length} 个`);
  return { versionId, libraries: tasks.length, downloaded: Math.max(0, result.total - result.skipped) };
}

/** 选择运行加载器安装器的 Java */
async function pickInstallerJava(mcVersion, job) {
  const preferred = inferJavaMajor(mcVersion);
  try {
    return await resolveJava(preferred);
  } catch (err) {
    const list = await detectJava();
    if (!list.length) throw new Error(`运行加载器安装器需要 Java：${err.message}`);
    list.sort((a, b) => b.major - a.major);
    log(job, `未找到 Java ${preferred}，改用已安装的 Java ${list[0].major}（${list[0].path}）运行安装器`);
    return { path: list[0].path, major: list[0].major };
  }
}

function runInstaller(installerPath, gameDir, javaPath, job, jvmArgs = []) {
  return new Promise((resolve, reject) => {
    // Forge / NeoForge 安装器要求目标目录里存在 launcher_profiles.json，否则直接报
    // "There is no minecraft launcher profile in ..., you need to run the launcher first!" 后退出 1
    const profilePath = path.join(gameDir, 'launcher_profiles.json');
    if (!fs.existsSync(profilePath)) {
      const profiles = {
        profiles: {
          MCLink: {
            name: path.basename(gameDir),
            type: 'custom',
            created: new Date().toISOString(),
            lastUsed: new Date().toISOString(),
            icon: 'Furnace',
            lastVersionId: 'latest-release',
            gameDir,
          },
        },
        selectedProfile: 'MCLink',
        clientToken: 'mclink',
        launcherVersion: { name: 'MCLink', format: 21, profilesFormat: 1 },
      };
      try {
        fs.writeFileSync(profilePath, JSON.stringify(profiles, null, 2), 'utf8');
      } catch {}
    }
    log(job, `运行加载器安装器：${path.basename(installerPath)} --installClient ${gameDir}`);
    const child = spawn(javaPath, [...jvmArgs, '-jar', installerPath, '--installClient', gameDir], {
      cwd: gameDir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };
    const onData = (chunk) => {
      const text = String(chunk);
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) log(job, `[installer] ${line.trim()}`);
      }
    };
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      finish(new Error('加载器安装器执行超时（15 分钟），请检查网络后重试'));
    }, INSTALLER_TIMEOUT_MS);
    child.on('error', (err) => finish(new Error(`无法启动安装器进程：${err.message}`)));
    child.on('exit', (code) => {
      if (code === 0) finish();
      else finish(new Error(`加载器安装器失败（退出码 ${code}），请查看日志中的 [installer] 输出`));
    });
  });
}

async function downloadLoaderInstaller(instance, { onProgress, job } = {}) {
  const type = String(instance.loader.type).toLowerCase();
  const mc = instance.mcVersion;
  const ver = String(instance.loader.version);
  let dest;
  let sources;

  if (type === 'forge') {
    dest = path.join(cacheDir(), 'installers', `forge-${mc}-${ver}-installer.jar`);
    sources = [
      {
        url: `https://bmclapi2.bangbang93.com/forge/download?mcversion=${encodeURIComponent(mc)}&version=${encodeURIComponent(ver)}&category=installer&format=jar`,
        group: null,
      },
      {
        url: `https://maven.minecraftforge.net/net/minecraftforge/forge/${mc}-${ver}/forge-${mc}-${ver}-installer.jar`,
        group: 'forgeMaven',
      },
    ];
  } else {
    dest = path.join(cacheDir(), 'installers', `neoforge-${ver}-installer.jar`);
    sources = [
      {
        url: `https://bmclapi2.bangbang93.com/maven/net/neoforged/neoforge/${ver}/neoforge-${ver}-installer.jar`,
        group: null,
      },
      {
        url: `https://maven.neoforged.net/releases/net/neoforged/neoforge/${ver}/neoforge-${ver}-installer.jar`,
        group: 'neoforgeMaven',
      },
    ];
  }

  if (fileExists(dest) && fs.statSync(dest).size > 1024) {
    log(job, `使用已缓存的加载器安装器：${path.basename(dest)}`);
    return dest;
  }

  const errors = [];
  for (const source of sources) {
    try {
      await downloadFile({
        url: source.url,
        group: source.group || undefined,
        dest,
        job,
        onProgress: describeProgress(onProgress),
      });
      return dest;
    } catch (err) {
      errors.push(`${source.url} -> ${String(err.message).split('\n')[0]}`);
      log(job, `安装器下载源不可用：${source.url}`);
      await fsp.rm(`${dest}.part`, { force: true }).catch(() => {});
    }
  }
  throw new Error(`下载 ${type} ${ver} 安装器失败（已尝试 ${sources.length} 个源）：\n${errors.join('\n')}`);
}

/**
 * 直接用官方安装器 jar 自带的 version.json 装 NeoForge，不依赖安装器的网络下载。
 * 原因：NeoForge 安装器把库地址写死为 maven.neoforged.net，国内直连必然超时；
 * 而该 jar 内的 version.json 是完整可用的，库文件由 MCLink 自己的多镜像下载器补齐。
 */
async function installNeoForgeFromJar(instance, jarPath, { onProgress, job } = {}) {
  const type = String(instance.loader.type).toLowerCase();
  const mc = instance.mcVersion;
  const ver = String(instance.loader.version);
  const versionId = expectedLoaderVersionId(instance);

  setMessage(job, '解析 NeoForge 安装包…');
  const found = readAllZipJson(jarPath);
  const hit = found.find((it) => it.json && typeof it.json === 'object' && it.json.inheritsFrom && it.json.libraries);
  const json = hit?.json || null;
  if (!json) throw new Error('NeoForge 安装包里没有找到 version.json');

  // 规范化：NeoForge/Forge 的 version.json 里 ${library_directory} 等变量由启动器替换，保持原样即可。
  json.id = versionId;
  delete json._comment_;
  delete json.jar;
  delete json.processors;
  delete json.data;

  // 关键补充：version.json 的 47 个库里【没有】neoforge 本体（universal jar）。
  // 官方安装器是通过 install_profile.json 的 libraries 条目下载它并放进 classpath 的，
  // 缺了它 FML 会认为 neoforge / minecraft 两个系统 mod 都不存在，报
  // "Missing or unsupported mandatory dependencies ... Actual version: '[MISSING]'" 后崩溃。
  // 这里直接把它作为普通库补进 libraries，走下载器多镜像拉取。
  json.libraries = Array.isArray(json.libraries) ? json.libraries.slice() : [];
  const universalName = `net.neoforged:neoforge:${ver}:universal`;
  if (!json.libraries.some((l) => l && l.name === universalName)) {
    const universalRel = mavenToPath(universalName);
    if (universalRel) {
      json.libraries.push({
        name: universalName,
        downloads: {
          artifact: {
            path: universalRel,
            url: `https://maven.neoforged.net/releases/${universalRel}`,
            size: 0,
          },
        },
      });
      log(job, `补充 NeoForge 本体库：${universalName}`);
    }
  }

  const dir = path.join(instance.dir, 'versions', versionId);
  await fsp.mkdir(dir, { recursive: true });
  const dest = path.join(dir, `${versionId}.json`);
  await fsp.writeFile(dest, JSON.stringify(json, null, 2), 'utf8');
  log(job, `已写入版本 JSON：versions/${versionId}/${versionId}.json（继承 ${json.inheritsFrom}）`);

  const { tasks } = buildLibraryTasks(instance, json.libraries || []);
  log(job, `下载 ${versionId} 的库文件 ${tasks.length} 个`);
  setMessage(job, `下载加载器库文件（${tasks.length} 个）`);
  const result = await downloadMany(tasks, { job, onProgress: describeProgress(onProgress) });

  // 关键：跑安装器处理器链，生成合并/重映射后的客户端 jar。
  // 不做这一步，FML 找不到 net.minecraft.client.gui.screens.LoadingOverlay，
  // 启动时报 NoClassDefFoundError。
  const mergedJar = path.join(dir, `${versionId}.jar`);
  let processorsRan = false;
  if (!fileExists(mergedJar) || (await fsp.stat(mergedJar)).size < 1e5) {
    const javaInfo = await pickInstallerJava(mc, job);
    setMessage(job, '生成合并客户端 jar（安装器处理链）…');
    log(job, '开始执行安装器处理链（重映射客户端）');
    await runInstallProcessors(instance, jarPath, javaInfo.path, { onProgress, job });
    processorsRan = true;
  } else {
    log(job, '合并客户端 jar 已存在，跳过处理链');
  }

  log(
    job,
    `NeoForge 安装完成：${versionId}（库 ${tasks.length} 个，新下载 ${Math.max(0, result.total - result.skipped)} 个${processorsRan ? '，已重映射客户端' : ''}）`
  );

  return {
    versionId,
    libraries: tasks.length,
    downloaded: Math.max(0, result.total - result.skipped),
  };
}

async function installForgeLike(instance, { onProgress, job } = {}) {
  const type = String(instance.loader.type).toLowerCase();
  const mc = instance.mcVersion;
  const ver = String(instance.loader.version);

  const installedId = findForgeVersionId(instance, type, mc, ver);
  if (installedId) {
    const json = readInstalledVersion(instance, installedId);
    if (json && librariesPresent(instance, json.libraries || [])) {
      log(job, `${type === 'forge' ? 'Forge' : 'NeoForge'} 已安装（${installedId}），跳过`);
      return { versionId: installedId, libraries: (json.libraries || []).length, skipped: true };
    }
  }

  const installerPath = await downloadLoaderInstaller(instance, { onProgress, job });
  if (type === 'neoforge') {
    // 不走外部安装器：其库地址写死 maven.neoforged.net（国内不可达），直接用 jar 内 version.json
    return installNeoForgeFromJar(instance, installerPath, { onProgress, job });
  }
  const javaInfo = await pickInstallerJava(mc, job);
  setMessage(job, `运行 ${type} 安装器…`);
  const args = [];
  // 安装器会把自身的依赖（installertools / binarypatcher / neoform 等）下载到 maven.repo.local。
  // 改成实例自己的 libraries 目录，既与最终游戏库统一，也避免写用户 Maven 仓库。
  const localRepo = path.join(instance.dir, 'libraries');
  try {
    await fsp.mkdir(localRepo, { recursive: true });
    const argFile = path.join(instance.dir, `.mclink-installer-args.txt`);
    await fsp.writeFile(
      argFile,
      [`-Dmaven.repo.local=${localRepo}`, '-Xmx1G'].join('\n'),
      'utf8'
    );
    args.push(`@${argFile}`);
  } catch {}
  await runInstaller(installerPath, instance.dir, javaInfo.path, job, args);

  const versionId = findForgeVersionId(instance, type, mc, ver) || expectedLoaderVersionId(instance);
  const versionJson = readInstalledVersion(instance, versionId);
  if (!versionJson) {
    throw new Error(
      `${type === 'forge' ? 'Forge' : 'NeoForge'} 安装器执行完毕，但未找到版本 JSON（versions/${versionId}/${versionId}.json），请查看安装器日志`
    );
  }

  const { tasks } = buildLibraryTasks(instance, versionJson.libraries || []);
  log(job, `补齐 ${versionId} 的库文件 ${tasks.length} 个`);
  setMessage(job, `补齐加载器库文件（${tasks.length} 个）`);
  const result = await downloadMany(tasks, { job, onProgress: describeProgress(onProgress) });
  log(job, `${type === 'forge' ? 'Forge' : 'NeoForge'} 安装完成：${versionId}`);
  return {
    versionId,
    libraries: tasks.length,
    downloaded: Math.max(0, result.total - result.skipped),
  };
}

/**
 * 安装实例的加载器（幂等）。
 * @param {object} instance
 * @param {{onProgress?:Function, job?:object}} [opts]
 * @returns {Promise<{versionId:string}>}
 */
export async function installLoader(instance, { onProgress, job } = {}) {
  validateInstance(instance);
  const loader = instance.loader;
  if (!loader || !loader.type) {
    return { versionId: instance.mcVersion, skipped: true };
  }
  const type = String(loader.type).toLowerCase();
  const ver = String(loader.version || '').trim();
  if (!ver) throw new Error(`加载器 ${loader.type} 缺少版本号`);
  instance.loader.version = ver;

  await ensureDirAsync(instance.dir);
  if (type === 'fabric') return installFabric(instance, { onProgress, job });
  if (type === 'quilt') return installQuilt(instance, { onProgress, job });
  if (type === 'forge' || type === 'neoforge') return installForgeLike(instance, { onProgress, job });
  throw new Error(`不支持的加载器类型：${loader.type}（支持 fabric / quilt / forge / neoforge）`);
}

/** 当前实例最终应启动的版本号（加载器版本优先） */
export async function loaderVersionId(instance) {
  const loader = instance.loader;
  if (!loader?.type) return instance.mcVersion;
  const type = String(loader.type).toLowerCase();
  if (type === 'forge' || type === 'neoforge') {
    return findForgeVersionId(instance, type, instance.mcVersion, String(loader.version || '')) || expectedLoaderVersionId(instance);
  }
  return expectedLoaderVersionId(instance);
}

/**
 * 准备实例：原版文件 → 加载器 → 返回 { versionId, javaMajor }
 * @param {object} instance
 * @param {{onProgress?:Function, job?:object}} [opts]
 */
export async function prepareInstance(instance, { onProgress, job } = {}) {
  validateInstance(instance);
  await ensureDirAsync(instance.dir);

  await installVersionFiles(instance, { onProgress, job });
  if (instance.loader?.type) await installLoader(instance, { onProgress, job });

  const versionId = await loaderVersionId(instance);
  const merged = await getMergedVersion(instance, versionId);
  const javaMajor = javaMajorOf(merged, instance.mcVersion);
  log(job, `实例准备完成：启动版本 ${versionId}，需要 Java ${javaMajor}`);
  return { versionId, javaMajor };
}

/** 工具：清空某个实例的 versions/libraries/assets（测试清理用，不在正常流程中使用） */
export async function cleanInstanceFiles(instance, { assets = true, libraries = true, versions = false } = {}) {
  if (!instance?.dir) throw new Error('实例缺少游戏目录');
  if (assets) await fsp.rm(path.join(instance.dir, 'assets'), { recursive: true, force: true }).catch(() => {});
  if (libraries) await fsp.rm(path.join(instance.dir, 'libraries'), { recursive: true, force: true }).catch(() => {});
  if (versions) await fsp.rm(path.join(instance.dir, 'versions'), { recursive: true, force: true }).catch(() => {});
}
