// 已安装版本 JSON 的读取、inheritsFrom 链合并、Java 大版本推断
import path from 'node:path';
import { readJson, fileExists } from '../util.js';
import { getVersionJson } from './manifest.js';

/** 版本 JSON 在游戏目录中的位置 */
export function versionJsonPath(instance, versionId) {
  return path.join(instance.dir, 'versions', versionId, `${versionId}.json`);
}

/** 版本客户端 jar 的位置 */
export function clientJarPath(instance, versionId) {
  return path.join(instance.dir, 'versions', versionId, `${versionId}.jar`);
}

/** 读取游戏目录下已安装的版本 JSON（不访问网络）；不存在返回 null */
export function readInstalledVersion(instance, versionId) {
  if (!versionId) return null;
  const data = readJson(versionJsonPath(instance, versionId), null);
  if (!data || typeof data !== 'object') return null;
  data.id = data.id || versionId;
  return data;
}

/**
 * 读取一个版本 JSON：优先读游戏目录（离线可用），否则从网络/缓存获取。
 * @param {object} instance
 * @param {string} versionId
 */
export async function getVersionJsonAny(instance, versionId) {
  const local = readInstalledVersion(instance, versionId);
  if (local) return local;
  try {
    return await getVersionJson(versionId);
  } catch (err) {
    throw new Error(`找不到版本 ${versionId} 的版本信息（可能尚未安装）：${err.message}`);
  }
}

/** 沿 inheritsFrom 找到最底层的原版版本号 */
export async function resolveRootVersionId(instance, versionId) {
  let cur = versionId;
  const seen = new Set();
  for (let i = 0; i < 8; i++) {
    if (!cur || seen.has(cur)) break;
    seen.add(cur);
    const data = await getVersionJsonAny(instance, cur);
    if (!data.inheritsFrom) return data.id || cur;
    cur = data.inheritsFrom;
  }
  return cur || versionId;
}

/**
 * 合并版本 JSON 链（父 → 子）：libraries 追加、arguments 追加、其余字段子覆盖父。
 * 用于 Fabric/Quilt/Forge 等 inheritsFrom 版本。
 */
export async function getMergedVersion(instance, versionId) {
  const chain = [];
  const seen = new Set();
  let cur = versionId;
  while (cur && !seen.has(cur) && chain.length < 10) {
    seen.add(cur);
    const data = await getVersionJsonAny(instance, cur);
    chain.unshift(data); // 父版本在前
    cur = data.inheritsFrom || null;
  }
  if (!chain.length) throw new Error(`版本 ${versionId} 信息为空`);

  const merged = { arguments: { game: [], jvm: [] }, libraries: [] };
  for (const data of chain) {
    for (const [key, value] of Object.entries(data)) {
      if (key === 'libraries') {
        if (Array.isArray(value)) merged.libraries.push(...value);
      } else if (key === 'arguments') {
        if (Array.isArray(value?.game)) merged.arguments.game.push(...value.game);
        if (Array.isArray(value?.jvm)) merged.arguments.jvm.push(...value.jvm);
      } else if (key === 'inheritsFrom') {
        // 忽略
      } else if (key === 'id') {
        merged.id = value;
      } else if (key === 'mainClass') {
        if (value) merged.mainClass = value;
      } else {
        merged[key] = value;
      }
    }
  }
  if (!merged.mainClass) throw new Error(`版本 ${versionId} 缺少 mainClass，文件可能损坏`);
  return merged;
}

/** 把 "1.20.1" / "1.20.5-pre1" / "24w14a" 转成 [major, minor, patch]（无法解析返回 null） */
export function parseMcVersion(mcVersion) {
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(mcVersion || ''));
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), m[3] === undefined ? 0 : Number(m[3])];
}

function atLeast(v, [maj, min, patch = 0]) {
  if (v[0] !== maj) return v[0] > maj;
  if (v[1] !== min) return v[1] > min;
  return v[2] >= patch;
}

/**
 * 按 MC 版本推断需要的 Java 大版本（版本 JSON 没有 javaVersion 时使用）。
 * ≥1.20.5→21，≥1.18→17，≥1.17→16，其余→8
 */
export function inferJavaMajor(mcVersion) {
  const v = parseMcVersion(mcVersion);
  if (!v) return 8;
  if (atLeast(v, [1, 20, 5])) return 21;
  if (atLeast(v, [1, 18])) return 17;
  if (atLeast(v, [1, 17])) return 16;
  return 8;
}

/** 从（合并后的）版本 JSON 得到 Java 大版本 */
export function javaMajorOf(versionJson, mcVersion) {
  const major = versionJson?.javaVersion?.majorVersion;
  if (Number.isFinite(Number(major)) && Number(major) > 0) return Number(major);
  return inferJavaMajor(versionJson?.id || mcVersion);
}

/** 游戏目录内是否已有某版本的 JSON */
export function installedVersionExists(instance, versionId) {
  return fileExists(versionJsonPath(instance, versionId));
}
