// .mrpack 整合包安装 / 模组、资源包、光影、数据包安装
import path from 'node:path';
import fsp from 'node:fs/promises';
import { downloadFile, downloadMany } from './downloader.js';
import { extractZip, readZipJson, listZip } from './zip.js';
import { cacheDir, downloadsDir } from './config.js';
import { ensureDirAsync, safeName } from './util.js';
import * as store from './store.js';
import { getVersion, getProject, resolveRequiredDependencies, pickPrimaryFile } from './modrinth.js';

const LOADER_KEYS = {
  'fabric-loader': 'fabric',
  'quilt-loader': 'quilt',
  forge: 'forge',
  neoforge: 'neoforge',
};

export const CONTENT_SUBDIR = {
  mod: 'mods',
  modpack: 'modpacks',
  resourcepack: 'resourcepacks',
  shader: 'shaderpacks',
  datapack: 'datapacks',
  world: 'saves',
};

export function loaderFromDependencies(deps = {}) {
  for (const [key, type] of Object.entries(LOADER_KEYS)) {
    if (deps[key]) return { type, version: String(deps[key]) };
  }
  return null;
}

function isSafeRelative(p) {
  const norm = path.posix.normalize(String(p || '').replace(/\\/g, '/'));
  return norm && !norm.startsWith('../') && !norm.startsWith('/') && !norm.includes('\u0000');
}

/** 从 .mrpack 的 index 应用实例的 MC 版本与加载器信息 */
async function applyIndexToInstance(instance, index) {
  const deps = index.dependencies || {};
  const mcVersion = deps.minecraft || instance.mcVersion;
  const loader = loaderFromDependencies(deps) || instance.loader || null;
  return store.updateInstance(instance.id, { mcVersion, loader });
}

/** 读取 .mrpack 里的 modrinth.index.json（供本地导入预览/命名使用） */
export function readMrpackIndex(filePath) {
  return readZipJson(filePath, 'modrinth.index.json');
}

/**
 * 安装整包到已有实例
 * @param {object} instance
 * @param {object} opts { url, sha1, size, job, filePath }
 *   filePath：本地 .mrpack 文件路径（双击关联导入时用），与 url 二选一
 */
export async function installMrpack(instance, { url, sha1, size, job, filePath = null }) {
  if (!url && !filePath) throw new Error('整合包文件地址为空');
  const tmp = path.join(cacheDir(), `pack-${instance.id}-${Date.now()}.mrpack`);
  const localCopy = Boolean(filePath);
  if (localCopy) {
    job?.setMessage('读取本地整合包文件...');
    await ensureDirAsync(cacheDir());
    await fsp.copyFile(filePath, tmp);
  } else {
    job?.setMessage('下载整合包文件...');
    if (job && size) job.addTotal(size);
    const fileSize = size || 0;
    await downloadFile({ url, group: 'modrinthCdn', dest: tmp, sha1, size: fileSize, job });
  }

  try {
    return await installFromArchive(instance, tmp, job);
  } finally {
    if (localCopy) {
      try {
        await fsp.unlink(tmp);
      } catch {}
    }
  }
}

/** 从已落地的 .mrpack 文件安装到实例 */
async function installFromArchive(instance, tmp, job) {
  job?.setMessage('解析整合包...');
  const index = readZipJson(tmp, 'modrinth.index.json');
  if (!index) throw new Error('无效的整合包：缺少 modrinth.index.json');
  const format = Number(index.formatVersion || 1);
  if (format < 1) throw new Error(`不支持的整合包格式: ${index.formatVersion}`);

  const updated = await applyIndexToInstance(instance, index);
  const target = store.getInstance(instance.id) || updated;

  // 下载 index 中列出的所有文件
  const files = (index.files || []).filter((f) => isSafeRelative(f.path) && f.env?.client !== 'unsupported');
  job?.setMessage(`准备下载 ${files.length} 个文件...`);
  const tasks = [];
  const warnings = [];
  for (const f of files) {
    const downloadUrl = (f.downloads || [])[0];
    if (!downloadUrl) {
      warnings.push(`缺少下载地址: ${f.path}`);
      continue;
    }
    tasks.push({
      url: downloadUrl,
      group: 'modrinthCdn',
      dest: path.join(target.dir, f.path),
      sha1: f.hashes?.sha1 || '',
      size: Number(f.fileSize) || 0,
    });
  }
  if (warnings.length) job?.log(`跳过 ${warnings.length} 个无效条目`);
  if (tasks.length) {
    job?.setMessage(`下载整合包内容（${tasks.length} 个文件）...`);
    await downloadMany(tasks, { job });
  }

  // 解压 overrides / client-overrides
  // 注意：.mrpack 里不一定有单独的 "overrides/" 目录条目，用前缀匹配判断更可靠
  const names = listZip(tmp);
  const hasOverrides = names.some((n) => n.startsWith('overrides/'));
  const hasClientOverrides = names.some((n) => n.startsWith('client-overrides/'));
  if (hasOverrides) {
    job?.setMessage('解压 overrides ...');
    await extractZip(tmp, target.dir, { prefix: 'overrides/' });
  }
  if (hasClientOverrides) {
    job?.setMessage('解压 client-overrides ...');
    await extractZip(tmp, target.dir, { prefix: 'client-overrides/' });
  }

  // 记录整合包元信息，便于后续启动/更新
  await ensureDirAsync(instance.dir);
  await fsp.writeFile(path.join(instance.dir, 'modrinth.index.json'), JSON.stringify(index, null, 2), 'utf8');

  store.updateInstance(instance.id, { installState: 'ready' });
  job?.log(`整合包安装完成：${tasks.length} 个文件，overrides ${hasOverrides ? '已解压' : '无'}`);

  return {
    mcVersion: target.mcVersion,
    loader: target.loader,
    fileCount: tasks.length,
    warnings,
  };
}

/**
 * 从本地 .mrpack 文件一键安装：创建实例并安装
 * @param {string} filePath 本地 .mrpack 路径
 * @param {object} opts { name, job }
 */
export async function installModpackFromFile(filePath, { name = '', job } = {}) {
  if (!filePath) throw new Error('缺少整合包文件路径');
  const stat = await fsp.stat(filePath);
  if (!stat.isFile()) throw new Error('不是一个文件：' + filePath);
  if (stat.size <= 0) throw new Error('整合包文件是空的：' + filePath);

  const index = readMrpackIndex(filePath);
  if (!index) throw new Error('无效的整合包：缺少 modrinth.index.json');
  const deps = index.dependencies || {};
  const mcVersion = deps.minecraft ? String(deps.minecraft) : null;
  const loader = loaderFromDependencies(deps);
  const title =
    (name || '').trim() ||
    String(index.name || '').trim() ||
    path.basename(filePath).replace(/\.mrpack$/i, '').trim() ||
    '整合包实例';

  const inst = store.createInstance({
    name: title,
    mcVersion,
    loader,
    icon: null,
    source: null,
    installState: 'installing',
  });
  job?.log(`已创建实例「${inst.name}」`);
  job?.setMessage('开始安装整合包...');

  try {
    const result = await installMrpack(inst, { filePath, job });
    job?.log(
      `目标版本：${result.mcVersion || '未知'} ${result.loader ? `· ${result.loader.type} ${result.loader.version || ''}` : ''}`,
    );
    return { instance: store.getInstance(inst.id), ...result };
  } catch (e) {
    store.updateInstance(inst.id, { installState: 'error' });
    throw e;
  }
}

/**
 * 一键安装整合包：创建实例并安装
 * @param {object} opts { versionId, projectId, name, job }
 */
export async function installModpackToNewInstance({ versionId, projectId, name, job }) {
  const version = await getVersion(versionId);
  const pid = projectId || version.projectId;
  let project = null;
  try {
    project = await getProject(pid);
  } catch {}
  const title = name?.trim() || project?.title || version.name || '整合包实例';
  const file = pickPrimaryFile(version);
  if (!file) throw new Error('该版本没有可下载文件');

  const mcVersion = (version.gameVersions || [])[0] || null;
  const loader = version.loaders?.find((l) => LOADER_KEYS[`${l}-loader`] || ['forge', 'neoforge'].includes(l));
  const loaderObj = loader ? { type: loader.replace('-loader', ''), version: null } : null;

  const inst = store.createInstance({
    name: title,
    mcVersion,
    loader: loaderObj,
    icon: project?.icon_url || null,
    source: pid ? { projectId: pid, title: project?.title || title, slug: project?.slug || null } : null,
    installState: 'installing',
  });
  job?.log(`已创建实例「${inst.name}」`);
  job?.setMessage('开始安装整合包...');

  try {
    const result = await installMrpack(inst, {
      url: file.url,
      sha1: file.sha1,
      size: file.size,
      job,
    });
    job?.log(`目标版本：${result.mcVersion || '未知'} ${result.loader ? `· ${result.loader.type} ${result.loader.version || ''}` : ''}`);
    return { instance: store.getInstance(inst.id), ...result };
  } catch (e) {
    store.updateInstance(inst.id, { installState: 'error' });
    throw e;
  }
}

/**
 * 把某个版本安装到实例（模组/资源包/光影/数据包），自动补齐必装前置
 * @param {object} instance
 * @param {object} version Modrinth 版本对象
 * @param {object} opts { projectType, job, withDependencies }
 */
export async function installContent(instance, version, { projectType = 'mod', job, withDependencies = true } = {}) {
  const subdir = CONTENT_SUBDIR[projectType] || 'mods';
  const versions = [version];
  if (withDependencies) {
    try {
      const deps = await resolveRequiredDependencies(version, {
        gameVersion: instance.mcVersion,
        loader: instance.loader?.type,
      });
      for (const d of deps) {
        versions.push(d);
        job?.log(`补装前置依赖：${d.name} (${d.id})`);
      }
    } catch (e) {
      job?.log(`依赖解析失败（忽略）：${e.message}`);
    }
  }

  const tasks = [];
  for (const v of versions) {
    const f = pickPrimaryFile(v);
    if (!f) continue;
    tasks.push({
      url: f.url,
      group: 'modrinthCdn',
      dest: path.join(instance.dir, subdir, safeName(f.filename, 120)),
      sha1: f.sha1,
      size: f.size,
    });
  }
  if (!tasks.length) throw new Error('没有可下载的文件');

  await downloadMany(tasks, { job });
  job?.log(`已安装 ${tasks.length} 个文件到 ${subdir}/`);
  return { count: tasks.length, subdir };
}

/** 下载单个版本文件到本地下载库（不装进实例） */
export async function downloadVersionToLibrary(version, projectType = 'mod', job) {
  const file = pickPrimaryFile(version);
  if (!file) throw new Error('该版本没有可下载文件');
  const typeDir = CONTENT_SUBDIR[projectType] || 'mods';
  const dest = path.join(downloadsDir(), typeDir, safeName(file.filename, 160));
  await downloadMany([{ url: file.url, group: 'modrinthCdn', dest, sha1: file.sha1, size: file.size }], { job });
  job?.log(`已保存到：${dest}`);
  return { path: dest };
}
