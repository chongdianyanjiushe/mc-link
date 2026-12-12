// 加载器版本解析（当实例只指定了加载器类型、没给版本时自动挑选最新版）
import { getJsonMirrored, getTextMirrored } from './http.js';

function cmpVersion(a, b) {
  const pa = String(a)
    .split(/[.\-+]/)
    .map((x) => (/^\d+$/.test(x) ? Number(x) : -1));
  const pb = String(b)
    .split(/[.\-+]/)
    .map((x) => (/^\d+$/.test(x) ? Number(x) : -1));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (d) return d;
  }
  return String(a).localeCompare(String(b));
}

function latest(list) {
  return [...list].sort(cmpVersion).pop() || null;
}

/** 优先稳定版，没有稳定版再退而求其次 */
function preferStable(versions) {
  const stable = versions.filter((v) => v && !/beta|alpha|pre|snapshot|rc/i.test(v));
  return latest(stable.length ? stable : versions.filter(Boolean));
}

async function resolveFabric(mcVersion) {
  const list = await getJsonMirrored(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`, 'fabricMeta');
  if (!Array.isArray(list) || !list.length) throw new Error(`Fabric 没有适用于 Minecraft ${mcVersion} 的加载器版本`);
  return preferStable(list.map((x) => x?.loader?.version));
}

async function resolveQuilt(mcVersion) {
  const list = await getJsonMirrored(`https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mcVersion)}`, 'quiltMeta');
  if (!Array.isArray(list) || !list.length) throw new Error(`Quilt 没有适用于 Minecraft ${mcVersion} 的加载器版本`);
  return preferStable(list.map((x) => x?.loader?.version));
}

async function resolveForge(mcVersion) {
  const xml = await getTextMirrored('https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml', 'forgeMaven');
  const versions = [...xml.matchAll(/<version>([^<]+)<\/version>/g)]
    .map((m) => m[1])
    .filter((v) => v.startsWith(`${mcVersion}-`))
    .map((v) => v.slice(mcVersion.length + 1))
    .filter((v) => !/beta|alpha/i.test(v));
  const best = latest(versions);
  if (!best) throw new Error(`Forge 没有适用于 Minecraft ${mcVersion} 的版本`);
  return best;
}

async function resolveNeoForge(mcVersion) {
  const xml = await getTextMirrored('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml', 'neoforgeMaven');
  const parts = String(mcVersion).split('.');
  const prefix = parts.slice(1).join('.') + '.';
  const versions = [...xml.matchAll(/<version>([^<]+)<\/version>/g)]
    .map((m) => m[1])
    .filter((v) => v.startsWith(prefix))
    .filter((v) => !/beta|alpha/i.test(v));
  const best = latest(versions);
  if (!best) throw new Error(`NeoForge 没有适用于 Minecraft ${mcVersion} 的版本（NeoForge 从 1.20.2 开始支持）`);
  return best;
}

/**
 * 解析加载器最新版本
 * @param {'fabric'|'quilt'|'forge'|'neoforge'} type
 * @param {string} mcVersion
 * @returns {Promise<string>}
 */
export async function resolveLatestLoader(type, mcVersion) {
  if (!type) return null;
  if (!mcVersion) throw new Error('自动选择加载器版本需要先指定 Minecraft 版本');
  if (type === 'fabric') return resolveFabric(mcVersion);
  if (type === 'quilt') return resolveQuilt(mcVersion);
  if (type === 'forge') return resolveForge(mcVersion);
  if (type === 'neoforge') return resolveNeoForge(mcVersion);
  throw new Error(`不支持的加载器类型: ${type}`);
}

/** 若实例指定了加载器但没版本，则补齐（返回新的 loader 对象） */
export async function ensureLoaderVersion(loader, mcVersion) {
  if (!loader || !loader.type) return loader || null;
  if (loader.version) return loader;
  const version = await resolveLatestLoader(loader.type, mcVersion);
  return { ...loader, version };
}

/** 列出某加载器在指定 MC 版本下可用的版本（新的在前，最多 60 个） */
export async function listLoaderVersions(type, mcVersion) {
  if (!type || !mcVersion) throw new Error('缺少加载器类型或 Minecraft 版本');
  if (type === 'fabric') {
    const list = await getJsonMirrored(
      `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`,
      'fabricMeta'
    );
    return (Array.isArray(list) ? list : [])
      .map((x) => x && x.loader && x.loader.version)
      .filter(Boolean)
      .slice(0, 60);
  }
  if (type === 'quilt') {
    const list = await getJsonMirrored(
      `https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mcVersion)}`,
      'quiltMeta'
    );
    return (Array.isArray(list) ? list : [])
      .map((x) => x && x.loader && x.loader.version)
      .filter(Boolean)
      .slice(0, 60);
  }
  if (type === 'forge') {
    const xml = await getTextMirrored('https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml', 'forgeMaven');
    return [...xml.matchAll(/<version>([^<]+)<\/version>/g)]
      .map((m) => m[1])
      .filter((v) => v.startsWith(`${mcVersion}-`))
      .map((v) => v.slice(mcVersion.length + 1))
      .filter((v) => !/beta|alpha/i.test(v))
      .sort((a, b) => cmpVersion(b, a))
      .slice(0, 60);
  }
  if (type === 'neoforge') {
    const xml = await getTextMirrored(
      'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml',
      'neoforgeMaven'
    );
    const parts = String(mcVersion).split('.');
    const prefix = parts.slice(1).join('.') + '.';
    return [...xml.matchAll(/<version>([^<]+)<\/version>/g)]
      .map((m) => m[1])
      .filter((v) => v.startsWith(prefix))
      .filter((v) => !/beta|alpha/i.test(v))
      .sort((a, b) => cmpVersion(b, a))
      .slice(0, 60);
  }
  throw new Error(`不支持的加载器类型: ${type}`);
}
