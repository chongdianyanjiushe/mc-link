// Modrinth API 客户端（多镜像、缓存、依赖解析）
import path from 'node:path';
import { dataDir, readJson, writeJson, ensureDir, sleep } from './util.js';
import { getJsonMirrored } from './http.js';
import { getSettings } from './config.js';

const API = 'https://api.modrinth.com/v2';
const TAG_CACHE = () => path.join(dataDir(), 'cache', 'modrinth-tags.json');
const TAG_TTL = 12 * 3600 * 1000;

// 常规接口响应缓存（搜索不缓存），减少大项目版本列表的重复请求
const API_CACHE_TTL = 180 * 1000;
const API_CACHE_MAX = 40;
const apiCache = new Map(); // pathname -> { at, data, size }

let memTags = null;

function cacheRead(pathname) {
  const hit = apiCache.get(pathname);
  if (!hit) return null;
  if (Date.now() - hit.at > API_CACHE_TTL) {
    apiCache.delete(pathname);
    return null;
  }
  return hit.data;
}

function cacheWrite(pathname, data) {
  if (pathname.startsWith('/search')) return;
  let size = 0;
  try {
    size = JSON.stringify(data).length;
  } catch {
    return;
  }
  if (size > 3 * 1024 * 1024) return; // 超大响应不缓存
  apiCache.set(pathname, { at: Date.now(), data, size });
  while (apiCache.size > API_CACHE_MAX) {
    const first = apiCache.keys().next().value;
    apiCache.delete(first);
  }
}

export function clearApiCache() {
  apiCache.clear();
}

function normalizeCategoryName(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, '-');
}

/** 带 429 重试的 API GET */
async function apiGet(pathname, opts = {}) {
  const cached = cacheRead(pathname);
  if (cached) return cached;
  const url = `${API}${pathname}`;
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const data = await getJsonMirrored(url, 'modrinthApi', opts);
      cacheWrite(pathname, data);
      return data;
    } catch (e) {
      lastErr = e;
      const msg = String(e?.message || '');
      if (msg.includes('429')) {
        await sleep(1200 * (attempt + 1));
        continue;
      }
      if (attempt < 2 && /网络|fetch|timeout|超时|ECONN|HTTP 5/i.test(msg)) {
        await sleep(600 * (attempt + 1));
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

/** 标签（游戏版本 / 加载器 / 分类），带文件缓存 */
export async function getTags(force = false) {
  if (!force && memTags) return memTags;
  if (!force) {
    const cached = readJson(TAG_CACHE(), null);
    if (cached && Date.now() - (cached.cachedAt || 0) < TAG_TTL) {
      memTags = cached;
      return memTags;
    }
  }
  try {
    const [gameVersions, loaders, categories] = await Promise.all([
      apiGet('/tag/game_version'),
      apiGet('/tag/loader'),
      apiGet('/tag/category'),
    ]);
    const data = {
      cachedAt: Date.now(),
      gameVersions: gameVersions.map((v) => ({ version: v.version, type: v.version_type, major: v.major })),
      loaders: loaders
        .filter((l) => l.name)
        .map((l) => ({ name: l.name, supported: l.supported_project_types || [] })),
      categories: categories.map((c) => ({
        name: c.name,
        projectType: c.project_type,
        icon: c.icon,
        header: c.header,
        displayName: c.name,
      })),
    };
    ensureDir(path.dirname(TAG_CACHE()));
    await writeJson(TAG_CACHE(), data);
    memTags = data;
    return data;
  } catch (e) {
    const cached = readJson(TAG_CACHE(), null);
    if (cached) {
      memTags = cached;
      return memTags;
    }
    throw e;
  }
}

function toArrayParam(arr) {
  return encodeURIComponent(JSON.stringify(arr));
}

/** 搜索结果标准化（与 CurseForge 的 mapHit 字段对齐，便于前端统一渲染） */
function mapHit(h) {
  return {
    source: 'modrinth',
    id: h.project_id,
    projectId: h.project_id,
    slug: h.slug,
    title: h.title,
    name: h.title,
    description: h.description,
    summary: h.description,
    projectType: h.project_type,
    iconUrl: h.icon_url || '',
    downloads: h.downloads ?? 0,
    follows: h.follows ?? 0,
    followers: h.follows ?? 0,
    categories: h.categories || [],
    versions: h.versions || [],
    supportedVersions: h.versions || [],
    gameVersions: h.versions || [],
    loaders: h.categories ? (h.categories || []).filter((c) => ['fabric', 'forge', 'neoforge', 'quilt'].includes(c)) : [],
    dateModified: h.date_modified,
    updated: h.date_modified,
    license: h.license || null,
    clientSide: h.client_side,
    serverSide: h.server_side,
    author: h.author || '',
    authors: h.author ? [{ name: h.author, role: 'author', avatarUrl: '' }] : [],
    gallery: h.gallery || [],
    color: h.color || null,
    sourceUrl: `https://modrinth.com/${h.project_type}/${h.slug}`,
  };
}

/**
 * 搜索
 * @param {object} p { type, q, gameVersion, loader, category, sort, limit, offset }
 */
export async function search(p = {}) {
  const type = p.type || 'mod';
  const limit = Math.min(100, Math.max(1, Number(p.limit) || 20));
  const offset = Math.max(0, Number(p.offset) || 0);
  const facets = [[`project_type:${type}`]];
  if (p.gameVersion) facets.push([`versions:${p.gameVersion}`]);
  if (p.loader) facets.push([`categories:${normalizeCategoryName(p.loader)}`]);
  if (p.category) facets.push([`categories:${normalizeCategoryName(p.category)}`]);
  if (p.openSource) facets.push(['open_source:true']);

  const sortMap = {
    relevance: 'relevance',
    downloads: 'downloads',
    follows: 'follows',
    newest: 'newest',
    updated: 'updated',
  };
  const index = sortMap[p.sort] || 'relevance';

  const params = new URLSearchParams();
  params.set('query', p.q || '');
  params.set('facets', JSON.stringify(facets));
  params.set('index', index);
  params.set('limit', String(limit));
  params.set('offset', String(offset));

  const res = await apiGet(`/search?${params.toString()}`);
  return {
    hits: (res.hits || []).map(mapHit),
    offset: res.offset ?? offset,
    limit: res.limit ?? limit,
    total: res.total_hits ?? (res.hits || []).length,
  };
}

/** 项目详情（id 或 slug） */
export async function getProject(idOrSlug) {
  const project = await apiGet(`/project/${encodeURIComponent(idOrSlug)}`);
  return project;
}

/** 项目成员 */
export async function getProjectMembers(projectId) {
  try {
    return await apiGet(`/project/${encodeURIComponent(projectId)}/members`);
  } catch {
    return [];
  }
}

function mapVersion(v) {
  const files = (v.files || []).map((f) => ({
    url: f.url,
    filename: f.filename,
    size: f.size || 0,
    primary: !!f.primary,
    sha1: f.hashes?.sha1 || '',
    sha512: f.hashes?.sha512 || '',
  }));
  return {
    id: v.id,
    projectId: v.project_id,
    name: v.name,
    versionNumber: v.version_number,
    gameVersions: v.game_versions || [],
    loaders: v.loaders || [],
    datePublished: v.date_published,
    downloads: v.downloads ?? 0,
    changelog: v.changelog || '',
    status: v.status,
    versionType: v.version_type,
    files,
    dependencies: (v.dependencies || []).map((d) => ({
      projectId: d.project_id || null,
      versionId: d.version_id || null,
      dependencyType: d.dependency_type,
      fileName: d.file_name || null,
    })),
    featured: !!v.featured,
  };
}

// 版本列表单独缓存：大项目（如 Fabric API 上千个版本）原始响应超过 apiCache 的体积上限，
// 精简后的结果单独存一份，避免每次都重新拉取（首次约 7 秒）
const VERSION_CACHE_TTL = 180 * 1000;
const VERSION_CACHE_MAX = 30;
const versionCache = new Map(); // `${projectId}|${gameVersion}|${loader}` -> { at, data }

/** 版本列表 */
export async function getVersions(projectId, { gameVersion, loader } = {}) {
  const key = `${projectId}|${gameVersion || ''}|${loader || ''}`;
  const hit = versionCache.get(key);
  if (hit && Date.now() - hit.at <= VERSION_CACHE_TTL) return hit.data;

  const params = [];
  if (gameVersion) params.push(`game_versions=${toArrayParam([gameVersion])}`);
  if (loader) params.push(`loaders=${toArrayParam([loader])}`);
  const qs = params.length ? `?${params.join('&')}` : '';
  const list = await apiGet(`/project/${encodeURIComponent(projectId)}/version${qs}`);
  const data = (Array.isArray(list) ? list : [])
    .map(mapVersion)
    .sort((a, b) => String(b.datePublished).localeCompare(String(a.datePublished)));

  versionCache.set(key, { at: Date.now(), data });
  while (versionCache.size > VERSION_CACHE_MAX) {
    const first = versionCache.keys().next().value;
    versionCache.delete(first);
  }
  return data;
}

/** 单个版本 */
export async function getVersion(versionId) {
  const v = await apiGet(`/version/${encodeURIComponent(versionId)}`);
  return mapVersion(v);
}

/** 选择主文件（没有 primary 时取第一个） */
export function pickPrimaryFile(version) {
  if (!version?.files?.length) return null;
  return version.files.find((f) => f.primary) || version.files[0];
}

/** 为某个项目挑一个适配当前实例的版本 */
export async function pickVersionFor(projectId, { gameVersion, loader } = {}) {
  const versions = await getVersions(projectId, { gameVersion, loader });
  if (versions.length) return versions[0];
  // 放宽加载器再试
  if (loader) {
    const v2 = await getVersions(projectId, { gameVersion });
    if (v2.length) return v2[0];
  }
  return null;
}

/**
 * 递归解析必装前置依赖
 * @returns {Promise<Array>} 版本对象数组（不含传入版本本身）
 */
export async function resolveRequiredDependencies(version, { gameVersion, loader, maxDepth = 3 } = {}) {
  const result = [];
  const seen = new Set([version?.projectId].filter(Boolean));

  async function walk(v, depth) {
    const deps = (v.dependencies || []).filter((d) => d.dependencyType === 'required' && d.projectId);
    for (const dep of deps) {
      if (seen.has(dep.projectId)) continue;
      seen.add(dep.projectId);
      let resolved = null;
      if (dep.versionId) {
        try {
          resolved = await getVersion(dep.versionId);
        } catch {
          resolved = null;
        }
      }
      if (!resolved) {
        try {
          resolved = await pickVersionFor(dep.projectId, { gameVersion, loader });
        } catch {
          resolved = null;
        }
      }
      if (!resolved) continue;
      result.push(resolved);
      if (depth < maxDepth) await walk(resolved, depth + 1);
    }
  }

  if (version) await walk(version, 1);
  return result;
}

/** 批量取项目信息 */
export async function getProjects(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return {};
  const res = await apiGet(`/projects?ids=${toArrayParam(unique)}`);
  const out = {};
  for (const p of res || []) out[p.id] = p;
  return out;
}

/** 标准化的项目结构（供 API 返回） */
export function mapProject(p) {
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    description: p.description,
    body: p.body || '',
    iconUrl: p.icon_url || '',
    gallery: (p.gallery || []).map((g) => ({ url: g.url, featured: !!g.featured, title: g.title || '' })),
    downloads: p.downloads ?? 0,
    followers: p.followers ?? 0,
    categories: p.categories || [],
    loaders: p.loaders || [],
    gameVersions: p.game_versions || [],
    license: p.license || null,
    sourceUrl: p.source_url || '',
    issuesUrl: p.issues_url || '',
    wikiUrl: p.wiki_url || '',
    discordUrl: p.discord_url || '',
    projectType: p.project_type,
    dateModified: p.updated || p.published || '',
    datePublished: p.published || '',
    status: p.status,
    team: p.team,
    threadId: p.thread_id,
    color: p.color ?? null,
    clientSide: p.client_side,
    serverSide: p.server_side,
    donationUrls: p.donation_urls || [],
    versions: p.versions || [],
    changelogUrl: p.changelog_url || '',
  };
}
