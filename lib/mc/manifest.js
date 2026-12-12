// Mojang 版本清单 / 单个版本 JSON（带磁盘缓存，多镜像）
import path from 'node:path';
import { getJsonMirrored } from '../http.js';
import { cacheDir } from '../config.js';
import { readJson, writeJson } from '../util.js';

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const MANIFEST_TTL = 60 * 60 * 1000; // 版本清单缓存 1 小时
const VERSION_TTL = 7 * 24 * 60 * 60 * 1000; // 单个版本 JSON 视为不变

let manifestMem = null;
const versionMem = new Map();

function manifestCacheFile() {
  return path.join(cacheDir(), 'version_manifest_v2.json');
}

function versionCacheFile(id) {
  return path.join(cacheDir(), 'versions', `${id}.json`);
}

/**
 * 获取 Mojang 版本清单。
 * @param {boolean} [force] 强制忽略本地缓存重新拉取
 */
export async function getVersionManifest(force = false) {
  const now = Date.now();
  if (!force && manifestMem && now - manifestMem.fetchedAt < MANIFEST_TTL) return manifestMem.data;

  const file = manifestCacheFile();
  const disk = readJson(file, null);
  if (!force && disk?.data && now - (disk.fetchedAt || 0) < MANIFEST_TTL) {
    manifestMem = { fetchedAt: disk.fetchedAt, data: disk.data };
    return disk.data;
  }

  try {
    const data = await getJsonMirrored(MANIFEST_URL, 'minecraft', { timeout: 30000 });
    if (!data || !Array.isArray(data.versions)) throw new Error('版本清单格式异常');
    manifestMem = { fetchedAt: now, data };
    await writeJson(file, { fetchedAt: now, data });
    return data;
  } catch (err) {
    if (disk?.data) {
      // 离线兜底：使用过期缓存
      manifestMem = { fetchedAt: disk.fetchedAt || 0, data: disk.data };
      return disk.data;
    }
    throw new Error(`无法获取 Minecraft 版本清单，请检查网络或镜像设置：${err.message}`);
  }
}

/**
 * 获取单个版本的完整 JSON。
 * @param {string} versionId 例如 "1.20.1"
 * @param {{force?: boolean}} [opts]
 */
export async function getVersionJson(versionId, opts = {}) {
  const force = Boolean(opts.force);
  const id = String(versionId || '').trim();
  if (!id) throw new Error('缺少版本号');

  const now = Date.now();
  const mem = versionMem.get(id);
  if (!force && mem && now - mem.fetchedAt < VERSION_TTL) return mem.data;

  const file = versionCacheFile(id);
  const disk = readJson(file, null);
  if (!force && disk?.data && now - (disk.fetchedAt || 0) < VERSION_TTL) {
    versionMem.set(id, { fetchedAt: disk.fetchedAt, data: disk.data });
    return disk.data;
  }

  const manifest = await getVersionManifest(force);
  const entry = (manifest.versions || []).find((v) => v.id === id);
  if (!entry) throw new Error(`版本清单中找不到 Minecraft ${id}`);

  try {
    const data = await getJsonMirrored(entry.url, 'minecraft', { timeout: 30000 });
    if (!data || !data.mainClass) throw new Error('版本 JSON 格式异常');
    data.id = data.id || id;
    versionMem.set(id, { fetchedAt: now, data });
    await writeJson(file, { fetchedAt: now, data });
    return data;
  } catch (err) {
    if (disk?.data) {
      versionMem.set(id, { fetchedAt: disk.fetchedAt || 0, data: disk.data });
      return disk.data;
    }
    throw new Error(`无法获取 Minecraft ${id} 的版本信息：${err.message}`);
  }
}

/** 简化版版本列表 */
export async function listVersions() {
  const manifest = await getVersionManifest();
  return (manifest.versions || []).map((v) => ({ id: v.id, type: v.type, releaseTime: v.releaseTime }));
}

/** 清空内存缓存（测试 / 设置页刷新用） */
export function clearManifestCache() {
  manifestMem = null;
  versionMem.clear();
}
