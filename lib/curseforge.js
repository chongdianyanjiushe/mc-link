// CurseForge API 客户端
//  - 有 API Key：走官方 api.curseforge.com（完整数据、下载地址、依赖关系）
//  - 没有 Key：走 MCIM 公开镜像（mod.mcimirror.top/curseforge/v1），官方站与 CDN 是本机不可达
//    （www.curseforge.com / api.curseforge.com / edge.forgecdn.net 均返回 403）
import path from 'node:path';
import { dataDir, readJson, writeJson, ensureDir, sleep } from './util.js';
import { fetchWithTimeout } from './http.js';
import { getSettings } from './config.js';

const OFFICIAL_API = 'https://api.curseforge.com/v1';
const MIRROR_API = 'https://mod.mcimirror.top/curseforge/v1';
// 直连 api.curseforge.com 在本机被 403（Cloudflare），镜像优先，官方直连兜底
const SITE = 'https://www.curseforge.com/minecraft';

const CACHE_TTL = 180 * 1000;
const CACHE_MAX = 60;
const cache = new Map();

/* ---------------- classId 映射 ---------------- */
// 6 模组 / 4471 整合包 / 12 资源包 / 6552 光影 / 6945 数据包 / 17 世界 / 4546 定制内容(Heropack 等)
export const CLASS_ID = {
  mod: 6,
  modpack: 4471,
  resourcepack: 12,
  shader: 6552,
  datapack: 6945,
  world: 17,
  customization: 4546,
};

export const CLASS_PATH = {
  6: 'mc-mods',
  4471: 'modpacks',
  12: 'texture-packs',
  6552: 'shaders',
  6945: 'data-packs',
  17: 'worlds',
  4546: 'customization',
};

/** classId → 项目类型（用于前端分类与安装目标） */
export const PROJECT_TYPE_BY_CLASS = {
  6: 'mod',
  4471: 'modpack',
  12: 'resourcepack',
  6552: 'shader',
  6945: 'datapack',
  17: 'world',
  4546: 'customization',
};

// ModLoaderType：1 Forge / 4 Fabric / 5 Quilt / 6 NeoForge
const LOADER_TYPE = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const LOADER_FROM_TYPE = { 1: 'forge', 4: 'fabric', 5: 'quilt', 6: 'neoforge' };

const SORT_FIELD = {
  relevance: 2, // Popularity
  downloads: 6, // TotalDownloads
  follows: 12, // Likes
  newest: 11, // ReleasedDate
  updated: 3, // LastUpdated
  name: 4, // Name
};

export function hasApiKey() {
  const key = String(getSettings().cfApiKey || '').trim();
  return key.length >= 20;
}

/** 依次尝试的 API 根地址：有 Key 也要走镜像（官方直连 403），镜像失败再直连兜底 */
function apiBases() {
  return [MIRROR_API, OFFICIAL_API];
}

export function cfStatus() {
  return {
    hasKey: hasApiKey(),
    viaKey: hasApiKey(),
    source: hasApiKey() ? 'key' : 'mirror',
    note: hasApiKey()
      ? '已配置 CurseForge API Key（自动补齐必需依赖、可查文件级依赖关系）'
      : '未配置 API Key：使用 MCIM 公开镜像，可搜索、查看与安装文件；依赖关系需 Key 才可读取。',
  };
}

async function apiGet(pathname, params = null, { useCache = true, timeout = 25000 } = {}) {
  const qs = params ? new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString() : '';
  const key = `${pathname}?${qs}`;
  if (useCache) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL) return hit.data;
  }
  const bases = apiBases();
  const headers = { Accept: 'application/json' };
  if (hasApiKey()) headers['x-api-key'] = String(getSettings().cfApiKey).trim();
  let lastErr;
  for (const base of bases) {
    const url = `${base}${pathname}${qs ? `?${qs}` : ''}`;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchWithTimeout(url, { timeout, headers });
        if (res.status === 403) throw new Error('CurseForge 拒绝访问（API Key 无效或网络受限）');
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          throw new Error(`HTTP ${res.status} ${pathname}${body ? ` :: ${body.slice(0, 160)}` : ''}`);
        }
        const data = await res.json();
        if (useCache) {
          cache.set(key, { at: Date.now(), data });
          while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        }
        return data;
      } catch (e) {
        lastErr = e;
        if (attempt < 1) await sleep(400);
      }
    }
  }
  throw lastErr;
}

export function clearCache() {
  cache.clear();
}

/* ---------------- 数据映射 ---------------- */
function sha1Of(file) {
  const h = (file?.hashes || []).find((x) => x.algo === 1);
  return h?.value || '';
}

function sourceUrlOf(mod) {
  const cls = CLASS_PATH[mod.classId] || 'mc-mods';
  return `${SITE}/${cls}/${mod.slug}`;
}

function authorsOf(mod) {
  return (mod.authors || []).map((a) => ({ name: a.name || '未知', role: 'author', avatarUrl: a.avatarUrl || '' }));
}

export function mapProject(mod) {
  return {
    source: 'curseforge',
    id: mod.id,
    slug: mod.slug,
    title: mod.name,
    description: mod.summary || '',
    bodyHtml: mod.body || '',
    iconUrl: mod.logo?.thumbnailUrl || mod.logo?.url || '',
    iconFullUrl: mod.logo?.url || '',
    downloads: mod.downloadCount ?? 0,
    followers: mod.thumbsUpCount ?? 0,
    categories: (mod.categories || []).map((c) => c.name),
    categoryIds: (mod.categories || []).map((c) => c.id),
    projectType: PROJECT_TYPE_BY_CLASS[mod.classId] || 'mod',
    classId: mod.classId,
    dateModified: mod.dateModified || '',
    dateCreated: mod.dateCreated || '',
    dateReleased: mod.dateReleased || '',
    license: mod.license || '',
    links: mod.links || {},
    sourceUrl: sourceUrlOf(mod),
    issuesUrl: mod.links?.issuesUrl || '',
    gitUrl: mod.links?.sourceUrl || '',
    wikiUrl: mod.links?.wikiUrl || '',
    authors: authorsOf(mod),
    screenshots: (mod.screenshots || []).map((s) => ({ url: s.url || s.thumbnailUrl, title: s.title || '' })),
    latestFiles: mod.latestFiles || [],
    latestFilesIndexes: mod.latestFilesIndexes || [],
    allowModDistribution: mod.allowModDistribution,
    status: hasApiKey() ? 'key' : 'mirror',
  };
}

/** 项目简介（HTML）→ 纯文本 */
export function bodyToText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function mapFile(file) {
  const gv = file.gameVersions || [];
  const mcVersions = gv.filter((v) => /^\d+\.\d+(\.\d+)?$/.test(String(v)));
  const loaders = gv
    .map((v) => String(v).toLowerCase())
    .filter((v) => ['forge', 'fabric', 'quilt', 'neoforge'].includes(v));
  return {
    source: 'curseforge',
    id: file.id,
    fileId: file.id,
    projectId: file.modId,
    displayName: file.displayName || file.fileName,
    fileName: file.fileName,
    name: file.displayName || file.fileName,
    releaseType: file.releaseType, // 1 release / 2 beta / 3 alpha
    releaseTypeText: { 1: '正式版', 2: 'Beta', 3: 'Alpha' }[file.releaseType] || '未知',
    fileLength: file.fileLength ?? 0,
    downloadCount: file.downloadCount ?? 0,
    datePublished: file.fileDate || '',
    fileDate: file.fileDate || '',
    gameVersions: mcVersions,
    mcVersions,
    loaders,
    dependencies: (file.dependencies || []).map((d) => ({
      projectId: d.modId,
      relationType: d.relationType, // 1 embedded / 2 optional / 3 required / 4 tool / 5 incompatible
      relationText: { 1: '内嵌', 2: '可选', 3: '必需', 4: '工具', 5: '不兼容' }[d.relationType] || '未知',
    })),
    sha1: sha1Of(file),
    md5: (file.hashes || []).find((x) => x.algo === 2)?.value || '',
    downloadUrl: file.downloadUrl || '',
    // 自行拼 CDN 地址：镜像数据里通常没有 downloadUrl，但官方 CDN 路径规则固定
    // 注意：本机 edge.forgecdn.net 与 www.curseforge.com 均 403，mediafilez 可用，所以 mediafilez 优先
    cdnUrl: `https://mediafilez.forgecdn.net/files/${Math.floor(file.id / 1000)}/${String(file.id % 1000).padStart(3, '0')}/${encodeURIComponent(file.fileName)}`,
    cdnFallbacks: [
      `https://edge.forgecdn.net/files/${Math.floor(file.id / 1000)}/${String(file.id % 1000).padStart(3, '0')}/${encodeURIComponent(file.fileName)}`,
    ],
    isAvailable: file.isAvailable !== false,
  };
}

/** 搜索结果的精简结构（合并到 Modrinth 结果时使用） */
export function mapHit(mod) {
  const p = mapProject(mod);
  const gvIdx = mod.latestFilesIndexes || [];
  return {
    source: 'curseforge',
    id: mod.id,
    projectId: mod.id,
    modId: mod.id,
    slug: mod.slug,
    title: p.title,
    name: p.title,
    description: p.description,
    summary: p.description,
    iconUrl: p.iconUrl,
    downloads: p.downloads,
    follows: p.followers,
    followers: p.followers,
    author: (p.authors[0] || {}).name || '',
    authors: p.authors,
    categories: p.categories,
    projectType: p.projectType,
    classId: p.classId,
    dateModified: p.dateModified,
    dateCreated: p.dateCreated,
    dateReleased: p.dateReleased,
    updated: p.dateModified,
    supportedVersions: [...new Set(gvIdx.map((i) => i.gameVersion))].slice(0, 20),
    gameVersions: [...new Set(gvIdx.map((i) => i.gameVersion))].slice(0, 20),
    loaders: [...new Set(gvIdx.map((i) => LOADER_FROM_TYPE[i.modLoader]).filter(Boolean))],
    sourceUrl: p.sourceUrl,
    license: p.license,
    color: null,
  };
}

/* ---------------- 对外 API ---------------- */

/**
 * 搜索
 * @param {object} p { type, q, gameVersion, loader, category, sort, limit, offset }
 */
export async function search(p = {}) {
  const type = p.type || 'mod';
  const classId = CLASS_ID[type] || CLASS_ID.mod;
  const limit = Math.min(50, Math.max(1, Number(p.limit) || 20));
  const offset = Math.max(0, Number(p.offset) || 0);
  const params = {
    gameId: 432,
    classId,
    searchFilter: p.q || '',
    sortField: SORT_FIELD[p.sort] || SORT_FIELD.relevance,
    sortOrder: 'desc',
    index: offset,
    pageSize: limit,
  };
  if (p.gameVersion) params.gameVersion = p.gameVersion;
  if (p.loader && LOADER_TYPE[String(p.loader).toLowerCase()]) params.modLoaderType = LOADER_TYPE[String(p.loader).toLowerCase()];
  if (p.category) {
    const catId = Number(p.category);
    if (Number.isFinite(catId) && catId > 0) params.categoryId = catId;
  }
  const res = await apiGet('/mods/search', params);
  return {
    hits: (res.data || []).map(mapHit),
    offset,
    limit,
    total: res.pagination?.totalCount ?? (res.data || []).length,
  };
}

/** 项目详情 */
export async function getMod(idOrSlug) {
  const id = String(idOrSlug);
  if (/^\d+$/.test(id)) {
    const res = await apiGet(`/mods/${id}`);
    return mapProject(res.data);
  }
  // 镜像不支持按 slug 查询：先搜一次
  const res = await search({ q: id, limit: 20 });
  const hit = res.hits.find((h) => h.slug === id);
  if (!hit) throw new Error(`找不到 CurseForge 项目: ${id}`);
  const detail = await apiGet(`/mods/${hit.id}`);
  return mapProject(detail.data);
}

/** 文件列表 */
export async function getFiles(modId, { gameVersion, loader, index = 0, pageSize = 30 } = {}) {
  const params = { index: Math.max(0, Number(index) || 0), pageSize: Math.min(50, Math.max(1, Number(pageSize) || 30)) };
  // 注意：镜像对 gameVersion / modLoaderType 过滤支持不稳定，先全量取回再本地过滤
  const res = await apiGet(`/mods/${modId}/files`, params);
  let files = (res.data || []).map(mapFile);
  if (gameVersion) files = files.filter((f) => !f.gameVersions.length || f.gameVersions.includes(gameVersion));
  if (loader) {
    const l = String(loader).toLowerCase();
    const filtered = files.filter((f) => !f.loaders.length || f.loaders.includes(l));
    if (filtered.length) files = filtered;
  }
  return {
    files,
    total: res.pagination?.totalCount ?? files.length,
    index: res.pagination?.index ?? (Number(index) || 0),
  };
}

/** 单个文件 */
export async function getFile(modId, fileId) {
  const res = await apiGet(`/mods/${modId}/files/${fileId}`);
  return mapFile(res.data);
}

/** 为目标实例挑文件：优先最新正式版，其次任意最新 */
export async function pickFile(modId, { gameVersion, loader } = {}) {
  const { files } = await getFiles(modId, { gameVersion, loader, pageSize: 50 });
  if (!files.length) return null;
  const release = files.find((f) => f.releaseType === 1);
  return release || files[0];
}

/** 解析必装依赖（需要 API Key，镜像数据不含依赖关系） */
export async function resolveRequiredDependencies(file, { gameVersion, loader, maxDepth = 3 } = {}) {
  const out = [];
  const seen = new Set([file?.projectId]);
  async function walk(f, depth) {
    const required = (f.dependencies || []).filter((d) => d.relationType === 3 && !seen.has(d.projectId));
    for (const dep of required) {
      seen.add(dep.projectId);
      let chosen = null;
      try {
        chosen = await pickFile(dep.projectId, { gameVersion, loader });
      } catch {
        chosen = null;
      }
      if (!chosen) continue;
      let meta = null;
      try {
        meta = await getMod(dep.projectId);
      } catch {}
      out.push({ file: chosen, project: meta });
      if (depth < maxDepth) await walk(chosen, depth + 1);
    }
  }
  if (file) await walk(file, 1);
  return out;
}

/** 文件的所有候选下载地址（官方 CDN + 备用域） */
export function fileUrls(file) {
  const urls = [];
  const push = (u) => {
    if (u && !urls.includes(u)) urls.push(u);
  };
  push(file.cdnUrl);
  for (const u of file.cdnFallbacks || []) push(u);
  push(file.downloadUrl);
  return urls;
}

/** 文件页面地址（浏览器打开） */
export function filePageUrl(file) {
  return `https://www.curseforge.com/projects/${file.projectId}/files/${file.id}`;
}

/* ---------------- 搜索分类（供 UI 下拉） ---------------- */
const CATEGORY_CACHE = () => path.join(dataDir(), 'cache', 'curseforge-categories.json');
const CATEGORY_TTL = 24 * 3600 * 1000;

export async function getCategories(type = 'mod') {
  const file = CATEGORY_CACHE();
  let all = readJson(file, null);
  if (!all || Date.now() - (all.cachedAt || 0) > CATEGORY_TTL) {
    try {
      const res = await apiGet('/categories', { gameId: 432 }, { timeout: 30000 });
      const data = (res.data || []).filter((c) => c.gameId === 432 || !c.gameId);
      all = { cachedAt: Date.now(), byClass: {} };
      for (const c of data) {
        const key = String(c.classId ?? 0);
        all.byClass[key] = all.byClass[key] || [];
        all.byClass[key].push({ id: c.id, name: c.name, slug: c.slug, iconUrl: c.iconUrl || '' });
      }
      ensureDir(path.dirname(file));
      await writeJson(file, all);
    } catch (e) {
      if (!all) throw e;
    }
  }
  const classId = CLASS_ID[type] || CLASS_ID.mod;
  return { categories: (all.byClass[String(classId)] || []).slice(0, 40) };
}

/** 文件下载完成后的本地文件名（避免非法字符） */
export function safeFileName(name) {
  return String(name || 'curseforge-file.jar').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 160);
}
