// OptiFine 安装：BMCLAPI 提供 OptiFine 本体；Fabric/Quilt 额外安装 OptiFabric + Fabric API
import path from 'node:path';
import fsp from 'node:fs/promises';
import { getJson } from './http.js';
import { downloadFile } from './downloader.js';
import { safeName, ensureDirAsync } from './util.js';
import * as store from './store.js';
import { getVersions, pickPrimaryFile } from './modrinth.js';
import { readZipJson } from './zip.js';
import { listLoaderVersions } from './loader-meta.js';

const BMCL = 'https://bmclapi2.bangbang93.com';
const CFWIDGET = 'https://api.cfwidget.com/322385'; // OptiFabric on CurseForge
const FABRIC_API_PROJECT = 'P7dR8mSH';
const TTL = 10 * 60 * 1000;
const cache = new Map();

function cmpPatch(a, b) {
  const pa = String(a).match(/^([A-Z]+)(\d+)$/i);
  const pb = String(b).match(/^([A-Z]+)(\d+)$/i);
  if (pa && pb) {
    const L = pa[1].localeCompare(pb[1]);
    return L || Number(pa[2]) - Number(pb[2]);
  }
  return String(a).localeCompare(String(b));
}

export function supportsOptifine(loaderType) {
  return loaderType === 'forge' || loaderType === 'fabric' || loaderType === 'quilt';
}

export async function listOptifineVersions(mcVersion) {
  if (!mcVersion) throw new Error('缺少 Minecraft 版本');
  const key = `of:${mcVersion}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.list;
  const raw = await getJson(`${BMCL}/optifine/${encodeURIComponent(mcVersion)}`, { timeout: 25000 });
  const list = (Array.isArray(raw) ? raw : [])
    .filter((x) => x && x.type && x.patch)
    .map((x) => {
      const patch = String(x.patch);
      const preview = /pre|preview|beta/i.test(patch) || !/^[A-Z]+\d+$/i.test(patch);
      return {
        mcVersion,
        type: String(x.type),
        patch,
        filename: String(x.filename || `OptiFine_${mcVersion}_${x.type}_${patch}.jar`),
        forge: String(x.forge || ''),
        preview,
        url: `${BMCL}/optifine/${encodeURIComponent(mcVersion)}/${encodeURIComponent(x.type)}/${encodeURIComponent(patch)}`,
      };
    })
    .sort((a, b) => Number(a.preview) - Number(b.preview) || (cmpPatch(a.patch, b.patch) > 0 ? -1 : 1));
  cache.set(key, { at: Date.now(), list });
  return list;
}

export function pickLatestOptifine(list) {
  const stable = list.filter((v) => !v.preview);
  return (stable.length ? stable : list)[0] || null;
}

async function downloadAny(urls, dest, opts = {}) {
  let lastErr;
  for (const url of urls) {
    try {
      return await downloadFile({ ...opts, url, dest });
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('下载失败');
}

/** 通过 CurseForge 公开镜像信息解析 OptiFabric jar */
async function resolveOptiFabric(mcVersion) {
  const w = await getJson(CFWIDGET, { timeout: 25000 });
  const files = Array.isArray(w.files) ? w.files : [];
  const candidates = files.filter(
    (f) =>
      f &&
      f.id &&
      /\.jar$/i.test(String(f.name || '')) &&
      Array.isArray(f.versions) &&
      f.versions.includes(mcVersion)
  );
  if (!candidates.length) {
    throw new Error(
      `没有适用于 Minecraft ${mcVersion} 的 OptiFabric（Fabric/Quilt 搭配 OptiFine 需要它），请改用 Forge 搭配 OptiFine`
    );
  }
  candidates.sort((a, b) => String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || '')));
  const f = candidates[0];
  const id = Number(f.id);
  const dir1 = Math.floor(id / 1000);
  const dir2 = String(id % 1000).padStart(3, '0');
  const name = String(f.name);
  const enc = encodeURIComponent(name);
  return {
    name,
    display: `${String(f.display || name)}（${String(f.uploaded_at || '').slice(0, 10)}）`,
    urls: [
      `https://edge.forgecdn.net/files/${dir1}/${dir2}/${enc}`,
      `https://mediafilez.forgecdn.net/files/${dir1}/${dir2}/${enc}`,
    ],
  };
}

async function installFabricHelper(instance, mcVersion, job) {
  job?.setMessage('下载 OptiFabric...');
  const ofab = await resolveOptiFabric(mcVersion);
  job?.log(`OptiFabric: ${ofab.display}`);
  const modsDir = path.join(instance.dir, 'mods');
  const ofabPath = path.join(modsDir, safeName(ofab.name));
  await downloadAny(ofab.urls, ofabPath, { job });

  job?.setMessage('下载 Fabric API...');
  let apiPath = null;
  try {
    const versions = await getVersions(FABRIC_API_PROJECT, { gameVersion: mcVersion, loader: 'fabric' });
    const file = versions.length ? pickPrimaryFile(versions[0]) : null;
    if (file) {
      apiPath = path.join(modsDir, safeName(file.filename));
      await downloadFile({
        url: file.url,
        group: 'modrinthCdn',
        dest: apiPath,
        sha1: file.sha1,
        size: file.size,
        job,
      });
    } else {
      job?.log('警告：未找到对应版本的 Fabric API，OptiFabric 可能无法加载');
    }
  } catch (e) {
    job?.log(`警告：Fabric API 安装失败（${e.message}），OptiFabric 可能无法加载`);
  }

  // 自动把 Fabric Loader 调整到同时满足 OptiFabric / Fabric API 要求的版本，
  // 避免用户默认选了过新的 Loader 导致 HARD_DEP 崩溃。
  if (instance.loader?.type === 'fabric') {
    try {
      const constraints = [];
      for (const jar of [ofabPath, apiPath].filter(Boolean)) {
        try {
          const meta = readZipJson(jar, 'fabric.mod.json');
          const dep = meta && meta.depends && meta.depends.fabricloader;
          if (typeof dep === 'string') constraints.push(...parseVersionRange(dep));
        } catch {}
      }
      if (constraints.length) {
        const current = String(instance.loader.version || '');
        if (!current || !satisfiesRange(current, constraints)) {
          const candidates = await listLoaderVersions('fabric', mcVersion);
          // 选择满足要求的最低版本，兼容性更稳（避免默认最新版与旧 OptiFabric 冲突）
          const best = candidates
            .filter((v) => satisfiesRange(v, constraints))
            .sort(cmpVer)[0];
          if (best) {
            store.updateInstance(instance.id, { loader: { ...instance.loader, version: best } });
            instance.loader = { ...instance.loader, version: best };
            job?.log(`已自动调整 Fabric Loader：${current || '未指定'} → ${best}（满足 OptiFabric/Fabric API 版本要求）`);
          } else {
            job?.log('警告：找不到满足 OptiFabric/Fabric API 要求的 Fabric Loader，启动时可能报错');
          }
        }
      }
    } catch (e) {
      job?.log(`警告：解析 Fabric Loader 版本要求失败（${e.message}）`);
    }
  }
}

/* ---------------- 简单的 semver 范围解析（Fabric Loader 依赖） ---------------- */
function parseVersionRange(range) {
  const out = [];
  const re = /([<>=~^]+)?\s*v?(\d+(?:\.\d+){0,3}(?:[-+][\w.-]+)?)/g;
  let m;
  while ((m = re.exec(String(range || '')))) {
    let op = m[1] || '=';
    if (op === '~') op = '>=';
    if (op === '^') op = '>=';
    out.push({ op, version: m[2] });
  }
  return out;
}

function cmpVer(a, b) {
  const pa = String(a).split(/[.+-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : 0));
  const pb = String(b).split(/[.+-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : 0));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

function satisfiesRange(version, constraints) {
  return constraints.every(({ op, version: target }) => {
    const c = cmpVer(version, target);
    if (op === '>=') return c >= 0;
    if (op === '>') return c > 0;
    if (op === '<=') return c <= 0;
    if (op === '<') return c < 0;
    return c === 0;
  });
}

/**
 * 安装 OptiFine 到实例（可与一个基础加载器共存）
 * @param {object} instance
 * @param {{optifine?: {type?:string, patch?:string}, mcVersion?: string, job?: object}} opts
 */
export async function installOptifine(instance, { optifine = null, mcVersion = null, job = null } = {}) {
  const loaderType = instance.loader?.type;
  if (!loaderType) throw new Error('OptiFine 需要搭配一个基础加载器（Forge / Fabric / Quilt）');
  if (!supportsOptifine(loaderType)) {
    throw new Error(
      loaderType === 'neoforge'
        ? 'OptiFine 与 NeoForge 不兼容，请选择 Forge / Fabric / Quilt 之一搭配 OptiFine'
        : `OptiFine 暂不支持搭配 ${loaderType}`
    );
  }
  const ver = mcVersion || instance.mcVersion;
  if (!ver) throw new Error('实例缺少 Minecraft 版本，无法安装 OptiFine');

  job?.setMessage('查询 OptiFine 版本...');
  const list = await listOptifineVersions(ver);
  let choice = null;
  if (optifine && (optifine.type || optifine.patch)) {
    choice = list.find(
      (v) => (!optifine.type || v.type === optifine.type) && (!optifine.patch || v.patch === optifine.patch)
    );
  }
  if (!choice) choice = pickLatestOptifine(list);
  if (!choice) throw new Error(`没有找到适用于 Minecraft ${ver} 的 OptiFine 版本`);

  const modsDir = path.join(instance.dir, 'mods');
  await ensureDirAsync(modsDir);

  job?.setMessage(`下载 OptiFine ${choice.patch}...`);
  job?.log(`OptiFine: ${choice.filename}（${choice.type} ${choice.patch}${choice.preview ? '，预览版' : ''}）`);
  const ofDest = path.join(modsDir, safeName(choice.filename));
  await downloadFile({ url: choice.url, dest: ofDest, job });

  if (loaderType === 'fabric' || loaderType === 'quilt') {
    await installFabricHelper(instance, ver, job);
  }

  const meta = {
    type: choice.type,
    patch: choice.patch,
    filename: choice.filename,
    mcVersion: ver,
    preview: choice.preview,
    installedAt: new Date().toISOString(),
    mode: loaderType === 'forge' ? 'mods' : 'mods+optifabric',
  };
  store.updateInstance(instance.id, { optifine: meta });
  job?.log(`OptiFine 安装完成（${loaderType}，文件已放入 mods/）`);
  return meta;
}

/** 启动前确保 OptiFine 文件仍然存在（用户可能手动删除） */
export async function ensureOptifine(instance, { job = null } = {}) {
  const meta = instance?.optifine;
  if (!meta) return null;
  const modsDir = path.join(instance.dir, 'mods');
  const missing = [];
  try {
    if (!meta.filename || !(await fsp.stat(path.join(modsDir, safeName(meta.filename)))).isFile()) missing.push('optifine');
  } catch {
    missing.push('optifine');
  }
  if (missing.length) {
    job?.log('检测到 OptiFine 文件缺失，正在重新安装...');
    return installOptifine(instance, { optifine: meta, mcVersion: meta.mcVersion, job });
  }
  return meta;
}
