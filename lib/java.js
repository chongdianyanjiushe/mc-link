// Java 检测 / 解析 / 自动下载（Adoptium + TUNA 回退）
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { getSettings } from './config.js';
import { ensureDirAsync, fileExists, humanBytes, dataDir } from './util.js';
import { getJsonMirrored, getTextMirrored } from './http.js';
import { downloadFile } from './downloader.js';
import { extractZip } from './zip.js';

const WIN = process.platform === 'win32';
const JAVA_EXE = WIN ? 'java.exe' : 'java';
const CACHE_TTL = 30 * 1000;

let detectCache = null; // { at:number, list:[] }
let detectFlight = null;
const versionProbeCache = new Map();

function log(onProgress, message) {
  if (typeof onProgress === 'function') {
    try {
      onProgress(message);
    } catch {}
  }
}

/** 运行 java -version，解析版本与供应商信息 */
export function probeJava(exePath) {
  const key = process.platform === 'win32' ? exePath.toLowerCase() : exePath;
  if (versionProbeCache.has(key)) return versionProbeCache.get(key);
  const promise = new Promise((resolve) => {
    let out = '';
    let child;
    try {
      child = spawn(exePath, ['-version'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      resolve(null);
    }, 8000);
    const collect = (chunk) => {
      out += String(chunk);
    };
    child.stdout?.on('data', collect);
    child.stderr?.on('data', collect);
    child.on('error', () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return resolve(null);
      const m = /version\s+"([^"]+)"/i.exec(out);
      if (!m) return resolve(null);
      const version = m[1];
      let major;
      const m1 = /^1\.(\d+)/.exec(version);
      if (m1) major = Number(m1[1]);
      else major = Number((/^(\d+)/.exec(version) || [])[1]);
      if (!Number.isFinite(major)) return resolve(null);
      const lower = out.toLowerCase();
      let vendor = '未知';
      if (lower.includes('temurin') || lower.includes('adoptopenjdk')) vendor = 'Eclipse Adoptium';
      else if (lower.includes('microsoft')) vendor = 'Microsoft';
      else if (lower.includes('zulu')) vendor = 'Azul Zulu';
      else if (lower.includes('corretto')) vendor = 'Amazon Corretto';
      else if (lower.includes('semeru')) vendor = 'IBM Semeru';
      else if (lower.includes('graalvm')) vendor = 'GraalVM';
      else if (lower.includes('oracle') || lower.includes('java(tm)')) vendor = 'Oracle';
      else if (lower.includes('openjdk')) vendor = 'OpenJDK';
      resolve({ path: exePath, version, major, vendor });
    });
  });
  versionProbeCache.set(key, promise);
  return promise;
}

/** 列出某个 Java 根目录下的 bin/java.exe（支持 root/bin 与 root/<sub>/bin 两层） */
async function findJavaExes(root) {
  const found = [];
  const addIfJava = async (dir) => {
    const exe = path.join(dir, 'bin', JAVA_EXE);
    try {
      const st = await fsp.stat(exe);
      if (st.isFile()) found.push(exe);
    } catch {}
  };
  await addIfJava(root);
  let entries = [];
  try {
    entries = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const sub = path.join(root, entry.name);
    await addIfJava(sub);
    // 有些发行版多一层：Adoptium\jdk-17.0.12+7\bin
    let children = [];
    try {
      children = await fsp.readdir(sub, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const child of children) {
      if (child.isDirectory()) await addIfJava(path.join(sub, child.name));
    }
  }
  return found;
}

function javaSearchRoots() {
  const roots = [];
  const settings = (() => {
    try {
      return getSettings();
    } catch {
      return {};
    }
  })();
  if (settings.javaPath) roots.push(path.dirname(path.dirname(settings.javaPath)));
  if (process.env.JAVA_HOME) roots.push(process.env.JAVA_HOME);
  if (process.env.JRE_HOME) roots.push(process.env.JRE_HOME);

  if (WIN) {
    const programFiles = [process.env['ProgramFiles'], process.env['ProgramFiles(x86)']].filter(Boolean);
    const vendors = [
      'Java',
      'Eclipse Adoptium',
      'Eclipse Foundation',
      'Microsoft',
      'BellSoft',
      'Zulu',
      'Amazon Corretto',
      'Semeru',
      'GraalVM',
    ];
    for (const pf of programFiles) {
      for (const vendor of vendors) roots.push(path.join(pf, vendor));
    }
    if (process.env.LOCALAPPDATA) {
      roots.push(path.join(process.env.LOCALAPPDATA, 'Programs'));
      roots.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Eclipse Adoptium'));
      roots.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft'));
    }
  } else {
    roots.push('/usr/lib/jvm', '/Library/Java/JavaVirtualMachines', '/opt/java');
  }
  return roots;
}

/** 扫描 PATH 中的 java */
async function javaFromPath() {
  const exe = WIN ? 'java.exe' : 'java';
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const found = [];
  for (const dir of dirs) {
    const candidate = path.join(dir, exe);
    try {
      const st = await fsp.stat(candidate);
      if (st.isFile()) found.push(candidate);
    } catch {}
  }
  return found;
}

/**
 * 检测系统中可用的 Java。
 * @returns {Promise<Array<{path:string, major:number, version:string, vendor:string}>>}
 */
export async function detectJava() {
  if (detectCache && Date.now() - detectCache.at < CACHE_TTL) return detectCache.list;
  if (detectFlight) return detectFlight;

  detectFlight = (async () => {
    const paths = new Set();
    // 1. 设置中手动指定的 Java 优先
    try {
      const settings = getSettings();
      if (settings.javaPath && fileExists(settings.javaPath)) paths.add(path.resolve(settings.javaPath));
    } catch {}
    // 2. JAVA_HOME
    if (process.env.JAVA_HOME) {
      const exe = path.join(process.env.JAVA_HOME, 'bin', JAVA_EXE);
      if (fileExists(exe)) paths.add(exe);
    }
    // 3. PATH
    for (const p of await javaFromPath()) paths.add(path.resolve(p));
    // 4. 常见安装目录
    for (const root of javaSearchRoots()) {
      if (!root) continue;
      for (const exe of await findJavaExes(root)) paths.add(path.resolve(exe));
    }
    // 5. 自动下载目录
    const downloaded = path.join(dataDir(), 'java');
    try {
      for (const entry of await fsp.readdir(downloaded, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const exe = path.join(downloaded, entry.name, 'bin', JAVA_EXE);
        if (fileExists(exe)) paths.add(exe);
        const nested = await findJavaExes(path.join(downloaded, entry.name));
        for (const p of nested) paths.add(p);
      }
    } catch {}

    const probed = await Promise.all([...paths].map((p) => probeJava(p)));
    const seen = new Set();
    const list = [];
    for (const item of probed) {
      if (!item) continue;
      const key = WIN ? item.path.toLowerCase() : item.path;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(item);
    }
    // javapath / java8path 之类是 Oracle 的转发器，真实安装目录优先
    const shimScore = (p) => (/common files[\\/]+oracle/i.test(p) ? 1 : 0);
    list.sort(
      (a, b) =>
        b.major - a.major ||
        shimScore(a.path) - shimScore(b.path) ||
        a.path.localeCompare(b.path)
    );
    detectCache = { at: Date.now(), list };
    return list;
  })().finally(() => {
    detectFlight = null;
  });

  return detectFlight;
}

/** 手动指定路径是否为可用 Java */
export async function checkJavaPath(exePath) {
  if (!exePath || !fileExists(exePath)) return null;
  return probeJava(path.resolve(exePath));
}

function adoptiumApiUrl(major) {
  return `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=x64&image_type=jre&os=windows`;
}

function tunaListingUrl(major) {
  return `https://mirrors.tuna.tsinghua.edu.cn/Adoptium/${major}/jre/x64/windows/`;
}

/** 解析 TUNA Adoptium 目录列表，返回 zip 下载地址 */
async function resolveTunaJreZip(major, onProgress) {
  log(onProgress, `尝试从 TUNA 镜像获取 Java ${major}…`);
  const listingUrl = tunaListingUrl(major);
  const html = await getTextMirrored(listingUrl, 'adoptium', { timeout: 30000 });
  const re = /href="([^"]*OpenJDK\d+U-jre_x64_windows_hotspot_[^"]+\.zip)"/g;
  let m;
  const files = [];
  while ((m = re.exec(html))) files.push(m[1]);
  if (!files.length) throw new Error('TUNA 镜像目录中未找到 JRE 压缩包');
  const href = files[files.length - 1];
  const url = new URL(href, listingUrl).toString();
  return { url, file: path.basename(new URL(url).pathname) };
}

/** 递归查找 java.exe */
async function findJavaExeRecursive(dir, depth = 0) {
  if (depth > 4) return null;
  const direct = path.join(dir, 'bin', JAVA_EXE);
  if (fileExists(direct)) return direct;
  let entries = [];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = await findJavaExeRecursive(path.join(dir, entry.name), depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * 自动下载 JRE 到 data/java/<major>/。
 * 先走 Adoptium API，外链不可达时回退 TUNA 镜像目录。
 */
async function downloadJavaRuntime(major, onProgress) {
  const root = path.join(dataDir(), 'java', String(major));
  const existing = await findJavaExeRecursive(root);
  if (existing) {
    const probed = await probeJava(existing);
    if (probed) {
      log(onProgress, `已存在自动下载的 Java ${probed.major}：${existing}`);
      return probed;
    }
  }

  const downloadsDir = path.join(dataDir(), 'java', 'downloads');
  await ensureDirAsync(downloadsDir);
  await ensureDirAsync(root);

  const failures = [];
  let zipPath = null;

  // 1. Adoptium 官方 API
  try {
    log(onProgress, `正在查询 Adoptium Java ${major} 下载地址…`);
    const assets = await getJsonMirrored(adoptiumApiUrl(major), 'adoptium', { timeout: 30000 });
    const pkg = Array.isArray(assets) ? assets[0]?.binary?.package : null;
    if (pkg?.link) {
      zipPath = path.join(downloadsDir, pkg.name || path.basename(new URL(pkg.link).pathname) || `jre-${major}.zip`);
      log(onProgress, `正在下载 Java ${major}（${humanBytes(Number(pkg.size) || 0)}）…`);
      await downloadFile({
        url: pkg.link,
        dest: zipPath,
        size: Number(pkg.size) || 0,
      });
      log(onProgress, 'Java 下载完成');
    }
  } catch (err) {
    failures.push(`Adoptium API：${String(err.message).split('\n')[0]}`);
    log(onProgress, `Adoptium 官方源不可用，改用 TUNA 镜像：${String(err.message).split('\n')[0]}`);
  }

  // 2. TUNA 镜像目录回退
  if (!zipPath) {
    try {
      const resolved = await resolveTunaJreZip(major, onProgress);
      zipPath = path.join(downloadsDir, resolved.file);
      log(onProgress, `正在从 TUNA 下载 ${resolved.file}…`);
      await downloadFile({ url: resolved.url, dest: zipPath });
    } catch (err) {
      failures.push(`TUNA 镜像：${String(err.message).split('\n')[0]}`);
      zipPath = null;
    }
  }

  if (!zipPath) {
    throw new Error(
      `自动下载 Java ${major} 失败（${failures.join('；')}）。` +
        `请手动安装 Java ${major} 后，在“设置 → 游戏 → Java 路径”中指定 java.exe`
    );
  }

  log(onProgress, '正在解压 Java 运行时…');
  await extractZip(zipPath, root);
  const javaExe = await findJavaExeRecursive(root);
  if (!javaExe) {
    throw new Error(`Java ${major} 已下载解压，但未找到 bin/${JAVA_EXE}，请手动指定 Java 路径`);
  }
  await fsp.rm(zipPath, { force: true }).catch(() => {});
  const probed = await probeJava(javaExe);
  if (!probed) {
    throw new Error(`自动下载的 Java 无法运行（${javaExe}），请手动安装 Java ${major}`);
  }
  log(onProgress, `Java ${probed.major} 安装完成：${javaExe}`);
  versionProbeCache.delete(WIN ? javaExe.toLowerCase() : javaExe);
  detectCache = null;
  return probed;
}

/**
 * 解析指定大版本的 Java。
 * 优先返回已安装的对应版本；没有时若 settings.autoJava 为真则自动下载。
 * @param {number} major 例如 17
 * @param {(message:string)=>void} [onProgress]
 * @returns {Promise<{path:string, major:number}>}
 */
export async function resolveJava(major, onProgress) {
  const want = Number(major);
  const list = await detectJava();

  if (!Number.isFinite(want) || want <= 0) {
    if (!list.length) {
      throw new Error('未检测到任何 Java，请安装 Java（推荐 Java 17）或在设置中手动指定 java.exe');
    }
    return { path: list[0].path, major: list[0].major };
  }

  const exact = list.find((j) => j.major === want);
  if (exact) return { path: exact.path, major: exact.major };

  let settings = {};
  try {
    settings = getSettings();
  } catch {}
  if (settings.autoJava) {
    try {
      const downloaded = await downloadJavaRuntime(want, onProgress);
      if (downloaded.major === want) return { path: downloaded.path, major: downloaded.major };
    } catch (err) {
      throw new Error(`未找到 Java ${want}：${err.message}`);
    }
  }

  const installed = list.map((j) => `Java ${j.major}（${j.path}）`).join('、') || '无';
  throw new Error(
    `未找到 Java ${want}，请在设置中手动指定 java.exe 或开启“自动下载 Java”。当前已检测到：${installed}`
  );
}

/** 清除检测缓存（安装 Java 或修改设置后可调用） */
export function clearJavaCache() {
  detectCache = null;
  versionProbeCache.clear();
}
