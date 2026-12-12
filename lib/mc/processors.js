// NeoForge / Forge 安装器 processors 执行器
//
// 背景：现代 Forge / NeoForge 的安装器不是简单解压，而是运行一串 Java "processor"
// （installertools / jarsplitter / AutoRenamingTool / binarypatcher），把官方混淆的
// client.jar 拆分、重映射、打补丁，最终生成 <version>/<version>.jar（合并客户端 jar）。
// 不跑这一步，FML 找不到 net.minecraft.client.gui.screens.LoadingOverlay 等类，
// 启动时抛 NoClassDefFoundError。
//
// 官方安装器的致命问题：所有库地址写死 maven.neoforged.net，国内不可达。
// 这里改为由 MCLink 自己的多镜像下载器（mavenCentral 分组强制走镜像）拉取，
// 然后本地 spawn java 依次执行，产物落回实例目录。
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { downloadMany } from '../downloader.js';
import { cacheDir } from '../config.js';
import { readAllZipJson, extractZip, readZipFile } from '../zip.js';
import { fileExists, ensureDirAsync, rimraf } from '../util.js';

const PROCESSOR_TIMEOUT_MS = 15 * 60 * 1000;

function log(job, message) {
  if (job && typeof job.log === 'function') job.log(message);
  else if (process.env.MCLINK_DEBUG) console.log(message);
}

function setMessage(job, message) {
  if (job && typeof job.setMessage === 'function') job.setMessage(message);
}

/** 解析 maven 坐标 group:artifact:version[:classifier][@ext] */
export function parseMavenRef(ref) {
  if (typeof ref !== 'string') return null;
  const text = ref.trim();
  if (!text) return null;
  const at = text.lastIndexOf('@');
  const ext = at >= 0 ? text.slice(at + 1) : '';
  const body = at >= 0 ? text.slice(0, at) : text;
  const parts = body.split(':');
  if (parts.length < 3) return null;
  return {
    group: parts[0],
    artifact: parts[1],
    version: parts[2],
    classifier: parts[3] || '',
    ext: ext || 'jar',
    raw: text,
  };
}

/** maven 坐标 → 相对路径（与 lib/mc/rules.js 的 mavenToPath 规则一致） */
export function mavenRelPath(ref) {
  const p = typeof ref === 'string' ? parseMavenRef(ref) : ref;
  if (!p) return null;
  const file = `${p.artifact}-${p.version}${p.classifier ? '-' + p.classifier : ''}.${p.ext}`;
  return [p.group.replace(/\./g, '/'), p.artifact, p.version, file].join('/');
}

/** processor 组件缓存目录 */
function processorCacheDir() {
  return path.join(cacheDir(), 'processors');
}

/** 读取安装器 jar 里的 install_profile.json */
export function readInstallProfile(jarPath) {
  const all = readAllZipJson(jarPath);
  return all.find((it) => /(^|\/)install_profile\.json$/i.test(it.name))?.json || null;
}

/** 读取安装器 jar 里的 version.json */
export function readInstallerVersionJson(jarPath) {
  const all = readAllZipJson(jarPath);
  return all.find((it) => /(^|\/)version\.json$/i.test(it.name))?.json || null;
}

/** 从 jar 的 MANIFEST.MF 读取 Main-Class */
function readMainClass(jarPath) {
  try {
    const data = readZipFile(jarPath, 'META-INF/MANIFEST.MF');
    if (!data) return null;
    const text = data.toString('utf8').replace(/\r\n/g, '\n');
    // MANIFEST 支持行续接（以空格开头）
    const joined = text.replace(/\n /g, '');
    const m = /^Main-Class:\s*(\S+)\s*$/im.exec(joined);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

/**
 * 下载 processor 需要的所有 jar（含 classpath）
 * @returns {Promise<{libsDir:string}>}
 */
async function downloadProcessorLibs(profile, { job, root } = {}) {
  const libsDir = path.join(processorCacheDir(), 'libs');
  const rootLibrariesDir = path.join(root, 'libraries');
  await ensureDirAsync(libsDir);
  await ensureDirAsync(rootLibrariesDir);

  const needed = new Map(); // relPath -> { dest, url, sha1, size }
  const addRef = (ref, dest, url, sha1, size) => {
    const rel = mavenRelPath(ref);
    if (!rel || needed.has(rel)) return;
    needed.set(rel, {
      dest,
      url: url || `https://maven.neoforged.net/releases/${rel}`,
      sha1: sha1 || '',
      size: Number(size) || 0,
    });
  };

  // 1) processor 组件（jar + classpath）放缓存目录
  for (const p of profile.processors || []) {
    if (p.jar) {
      const rel = mavenRelPath(p.jar);
      if (rel) addRef(p.jar, path.join(libsDir, rel));
    }
    for (const c of p.classpath || []) {
      const rel = mavenRelPath(c);
      if (rel) addRef(c, path.join(libsDir, rel));
    }
  }

  // 2) install_profile.libraries：processor 的输入数据（neoform zip、universal jar 等）
  //    必须落进实例的 libraries/，因为 {MAPPINGS} 等变量解析成 <ROOT>/libraries/<path>
  for (const lib of profile.libraries || []) {
    if (!lib || !lib.name) continue;
    const artifact = lib.downloads?.artifact;
    const rel = artifact?.path || mavenRelPath(lib.name);
    if (!rel) continue;
    const dest = path.join(rootLibrariesDir, rel);
    const baseUrl = (artifact?.url || '').replace(/[^/]+$/, '');
    const url = baseUrl ? `${baseUrl}${path.basename(rel)}` : `https://maven.neoforged.net/releases/${rel}`;
    addRef(lib.name, dest, url, artifact?.sha1, artifact?.size);
  }

  const tasks = [];
  for (const [rel, entry] of needed) {
    if (fileExists(entry.dest) && (await fsp.stat(entry.dest)).size > 0) continue;
    tasks.push({
      url: entry.url,
      dest: entry.dest,
      size: entry.size,
      sha1: entry.sha1,
      group: 'mavenCentral',
    });
  }
  if (tasks.length) {
    log(job, `下载安装器处理组件 ${tasks.length} 个（走镜像）`);
    setMessage(job, `下载安装器处理组件（${tasks.length} 个）`);
    await downloadMany(tasks, { job });
  }
  return { libsDir };
}

function runJava({ javaPath, args, cwd, job, label }) {
  return new Promise((resolve, reject) => {
    const child = spawn(javaPath, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    let stdout = '';
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(val);
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      finish(reject, new Error(`${label} 超时（${Math.round(PROCESSOR_TIMEOUT_MS / 60000)} 分钟）`));
    }, PROCESSOR_TIMEOUT_MS);
    child.stdout.on('data', (d) => {
      stdout += String(d);
      if (stdout.length > 400000) stdout = stdout.slice(-200000);
    });
    child.stderr.on('data', (d) => {
      stderr += String(d);
      if (stderr.length > 400000) stderr = stderr.slice(-200000);
    });
    child.on('error', (err) => finish(reject, err));
    child.on('close', (code) => {
      if (code === 0) return finish(resolve);
      const detail = (stderr || stdout).trim().split('\n').slice(-15).join('\n');
      finish(reject, new Error(`${label} 失败（退出码 ${code}）\n${detail}`));
    });
  });
}

/** 把 data 变量值解析成实际路径（客户端侧） */
function resolveDataValue(raw, ctx) {
  if (typeof raw !== 'string') return '';
  let text = raw.trim();
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) {
    return text.slice(1, -1);
  }
  const braced = /^\[([\w.\-]+:[\w.\-]+:[\w.\-]+(?::[\w.\-]+)?(?:@\w+)?)\]$/.exec(text);
  if (braced) {
    const rel = mavenRelPath(braced[1]);
    return rel ? path.join(ctx.root, 'libraries', rel) : '';
  }
  return text;
}

/** 替换 processor 参数里的占位符 */
function substituteArgs(args, ctx, dataVars) {
  return (args || []).map((raw) => {
    let text = String(raw);
    // {KEY} 形式的 data 变量 / 内置变量
    text = text.replace(/\{([A-Z_]+)\}/g, (whole, key) => {
      if (key === 'ROOT') return ctx.root;
      if (key === 'MINECRAFT_JAR') return ctx.minecraftJar;
      if (key === 'INSTALLER') return ctx.installer;
      if (key === 'LIBRARY_DIR') return ctx.libraryDir;
      if (key === 'SIDE') return ctx.side;
      if (key === 'MINECRAFT_VERSION') return ctx.mcVersion;
      if (Object.prototype.hasOwnProperty.call(dataVars, key)) return resolveDataValue(dataVars[key], ctx);
      return whole;
    });
    // 直接内联的 [maven:coord@ext]（无 {KEY} 包裹）
    text = text.replace(/\[([\w.\-]+:[\w.\-]+:[\w.\-]+(?::[\w.\-]+)?(?:@\w+)?)\]/g, (whole, ref) => {
      const rel = mavenRelPath(ref);
      return rel ? path.join(ctx.root, 'libraries', rel) : whole;
    });
    return text;
  });
}

/**
 * 执行安装器的完整 processors 链（客户端），产出打了补丁的客户端 jar：
 *   libraries/net/neoforged/neoforge/<ver>/neoforge-<ver>-client.jar
 * （FML 启动时把它作为 minecraft 模块的附加内容，不写进 versions/ 目录）
 *
 * @param {object} instance 实例（需要 dir / mcVersion / loader）
 * @param {string} jarPath  安装器 jar
 * @param {string} javaPath Java 可执行文件
 * @param {{onProgress?:Function, job?:object}} [opts]
 */
export async function runInstallProcessors(instance, jarPath, javaPath, { onProgress, job } = {}) {
  const profile = readInstallProfile(jarPath);
  if (!profile) throw new Error('安装器 jar 里没有 install_profile.json');
  const versionJson = readInstallerVersionJson(jarPath);
  if (!versionJson) throw new Error('安装器 jar 里没有 version.json');

  const root = instance.dir;
  const libraryDir = path.join(root, 'libraries');
  const mcVersion = profile.minecraft || instance.mcVersion;
  const side = 'client';

  // data 变量（客户端优先）
  const dataVars = {};
  for (const [key, value] of Object.entries(profile.data || {})) {
    dataVars[key] = String(value?.[side] ?? value?.client ?? value?.server ?? '');
  }

  // MC 客户端 jar（官方混淆版本）
  const minecraftJar = path.join(root, 'versions', mcVersion, `${mcVersion}.jar`);
  if (!fileExists(minecraftJar)) {
    throw new Error(`找不到 Minecraft 客户端 jar：${minecraftJar}\n请先完成原版安装`);
  }

  // 解出 data/（client.lzma 等）到 processor 工作目录
  const workDir = path.join(processorCacheDir(), 'work', `${versionJson.id || 'x'}-${process.pid}`);
  await rimraf(workDir);
  await ensureDirAsync(workDir);
  await extractZip(jarPath, workDir, { prefix: 'data/', filter: () => true });
  log(job, '已解出安装器 data 文件');

  // 下载 processor 组件（走 mavenCentral 镜像）
  const { libsDir } = await downloadProcessorLibs(profile, { job, root });

  // data 里 BINPATCH 这类相对路径（/data/client.lzma）指向解出的工作目录
  for (const [key, raw] of Object.entries(dataVars)) {
    if (typeof raw === 'string' && raw.startsWith('/data/')) {
      dataVars[key] = path.join(workDir, raw.replace(/^\/data\//, ''));
    }
  }

  const ctx = {
    root,
    libraryDir,
    minecraftJar,
    installer: jarPath,
    mcVersion,
    side,
  };

  const clientProcessors = (profile.processors || []).filter((p) => !p.sides || p.sides.includes(side));
  log(job, `执行安装器处理链（${clientProcessors.length} 步）`);

  const sep = process.platform === 'win32' ? ';' : ':';
  const total = clientProcessors.length;

  for (let i = 0; i < clientProcessors.length; i += 1) {
    const proc = clientProcessors[i];
    const jarRel = mavenRelPath(proc.jar);
    const jarAbs = jarRel ? path.join(libsDir, jarRel) : null;
    if (!jarAbs || !fileExists(jarAbs)) throw new Error(`缺少 processor 组件：${proc.jar}`);
    const mainClass = readMainClass(jarAbs);
    if (!mainClass) throw new Error(`无法确定 processor 主类（jar 缺 Main-Class）：${proc.jar}`);

    const cpEntries = [jarAbs];
    for (const c of proc.classpath || []) {
      const rel = mavenRelPath(c);
      if (!rel) continue;
      const abs = path.join(libsDir, rel);
      if (!fileExists(abs)) throw new Error(`缺少 processor 依赖：${c}`);
      cpEntries.push(abs);
    }

    const args = substituteArgs(proc.args, ctx, dataVars);
    const label = `处理器 ${i + 1}/${total}（${mainClass.split('.').pop()}）`;
    setMessage(job, `执行安装器处理链 ${i + 1}/${total}`);
    await runJava({
      javaPath,
      args: ['-Xmx2G', '-cp', cpEntries.join(sep), mainClass, ...args],
      cwd: root,
      job,
      label,
    });
    log(job, `${label} 完成`);
  }

  // PATCHED 是合并后的客户端 jar
  const patchedValue = dataVars.PATCHED || '';
  const m = /\[([\w.\-]+:[\w.\-]+:[\w.\-]+(?::[\w.\-]+)?(?:@\w+)?)\]/.exec(patchedValue) || /\[([\w.\-]+:[\w.\-]+:[\w.\-]+(?::[\w.\-]+)?(?:@\w+)?)\]/.exec(
    Object.values(profile.data || {}).map((v) => String(v?.client ?? '')).join(' ')
  );
  let patchedJar = null;
  if (m) {
    const rel = mavenRelPath(m[1]);
    if (rel) patchedJar = path.join(libraryDir, rel);
  }
  if (!patchedJar || !fileExists(patchedJar)) {
    throw new Error('处理器链执行完毕，但没有生成合并客户端 jar（PATCHED）');
  }
  log(job, `合并客户端 jar 已生成：${path.relative(root, patchedJar)}`);

  // 注意：不要把它复制成 versions/<versionId>/<versionId>.jar。
  // NeoForge 1.20.5+ 的 minecraft 模块由 FML 自己从 libraries 里的
  // client-<ver>-srg.jar / -extra.jar / -client.jar 组装，类路径上若再多一个
  // 客户端 jar 会变成自动模块（`_1._21._1`）并与 minecraft 模块重复导出包，
  // 启动报 `java.lang.module.ResolutionException`。

  try {
    rimraf(workDir);
  } catch {}
  const versionId = versionJson.id || `neoforge-${instance.loader?.version}`;
  return { patchedJar, versionJson, versionId };
}
