// CurseForge 内容的安装：
//  - 整合包（zip：manifest.json + overrides/，或带 minecraftinstance.json 的格式）
//  - 模组 / 资源包 / 光影 / 数据包（直接放进实例对应目录）
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { downloadFile, downloadMany } from './downloader.js';
import { extractZip, readZipJson, listZip } from './zip.js';
import { cacheDir } from './config.js';
import { safeName } from './util.js';
import * as store from './store.js';
import { CONTENT_SUBDIR } from './mrpack.js';
import * as cf from './curseforge.js';

const LOADER_KEYS = { forge: 'forge', fabric: 'fabric', quilt: 'quilt', neoforge: 'neoforge' };

function isSafeRelative(p) {
  const norm = path.posix.normalize(String(p || '').replace(/\\/g, '/'));
  return norm && !norm.startsWith('../') && !norm.startsWith('/') && !norm.includes('\u0000');
}

/** 从 manifest 里推断 MC 版本与加载器 */
export function loaderFromManifest(manifest = {}) {
  const id = String(manifest.minecraft?.version || '').trim();
  // 1.20.1-forge-47.2.0 / 1.21.1-neoforge-21.1.0 / 1.20.1-fabric-0.15.0
  const m = /^([\d.]+)[-_](forge|neoforge|fabric|quilt)(?:[-_](.+))?$/i.exec(id);
  if (m) return { mcVersion: m[1], loader: { type: m[2].toLowerCase(), version: m[3] ? m[3].split('-')[0] : null } };
  const primary = manifest.minecraft?.modLoaders?.find((l) => l.primary) || manifest.minecraft?.modLoaders?.[0];
  if (primary?.id) {
    const pm = /^(forge|neoforge|fabric|quilt)-(.+)$/i.exec(String(primary.id));
    if (pm) return { mcVersion: id || null, loader: { type: pm[1].toLowerCase(), version: pm[2] } };
  }
  return { mcVersion: id || null, loader: null };
}

/** 下载整合包 zip */
async function downloadModpackZip(file, job) {
  const tmp = path.join(cacheDir(), `cf-pack-${file.id}-${Date.now()}.zip`);
  const urls = cf.fileUrls(file);
  let lastErr = null;
  for (const url of urls) {
    try {
      if (job) job.addTotal(file.fileLength || 0);
      await downloadFile({ url, group: 'curseforgeCdn', dest: tmp, sha1: file.sha1 || null, size: file.fileLength || 0, job });
      return tmp;
    } catch (e) {
      lastErr = e;
      job?.log(`下载源失败（${url.slice(0, 60)}...）：${e.message}，换下一个源`);
      try {
        fs.rmSync(tmp, { force: true });
      } catch {}
    }
  }
  throw lastErr || new Error('整合包下载失败');
}

/**
 * 安装 CurseForge 整合包到已有实例
 * @param {object} instance
 * @param {object} opts { file, modId, job }
 */
export async function installModpack(instance, { file, modId, job }) {
  const tmp = await downloadModpackZip(file, job);
  job?.setMessage('解析整合包...');
  let manifest = readZipJson(tmp, 'manifest.json');
  if (!manifest) {
    const inst2 = readZipJson(tmp, 'minecraftinstance.json');
    if (inst2) {
      manifest = { minecraft: { version: inst2.baseModLoader?.minecraftVersion || '', modLoaders: [] }, files: [] };
    } else {
      throw new Error('无效的 CurseForge 整合包：缺少 manifest.json');
    }
  }

  const { mcVersion, loader } = loaderFromManifest(manifest);
  const patch = {};
  if (mcVersion) patch.mcVersion = mcVersion;
  if (loader) patch.loader = loader;
  const updated = Object.keys(patch).length ? store.updateInstance(instance.id, patch) : instance;
  const target = store.getInstance(instance.id) || updated;

  const files = (manifest.files || []).filter((f) => f && f.projectID && f.fileID);
  job?.setMessage(`准备下载整合包内容（${files.length} 个文件）...`);

  // 拿到每个文件的下载地址：有 Key 时批量查，镜像只能逐个查（限制并发与数量）
  const concurrency = cf.hasApiKey() ? 12 : 4;
  const tasks = [];
  const failures = [];
  let firstErr = null;
  let cursor = 0;
  let resolved = 0;
  while (cursor < files.length) {
    const entry = files[cursor++];
    let meta = null;
    try {
      meta = await cf.getFile(entry.projectID, entry.fileID);
    } catch (e) {
      failures.push(`projectID ${entry.projectID} / fileID ${entry.fileID}：${e.message}`);
    }
    resolved++;
    if (resolved % 20 === 0) job?.setMessage(`解析下载地址 ${resolved}/${files.length}...`);
    if (!meta) continue;
    const urls = cf.fileUrls(meta);
    if (!urls.length) {
      failures.push(`fileID ${entry.fileID}：没有下载地址`);
      continue;
    }
    tasks.push({
      url: urls[0],
      alternates: urls.slice(1),
      group: 'curseforgeCdn',
      dest: path.join(target.dir, 'mods', cf.safeFileName(meta.fileName)),
      sha1: meta.sha1 || null,
      size: meta.fileLength || 0,
    });
  }

  if (failures.length) job?.log(`有 ${failures.length} 个文件无法获取下载地址：${failures.slice(0, 3).join('；')}`);

  if (tasks.length) {
    job?.setMessage(`下载整合包内容（${tasks.length} 个文件）...`);
    const dl = await downloadMany(tasks, { job, concurrency, tolerateErrors: true });
    if (dl.errorCount) {
      job?.log(`警告：${dl.errorCount} 个文件下载失败，最可能是该文件作者禁止第三方分发（可在 CurseForge 页面手动下载）`);
      for (const f of (dl.failures || []).slice(0, 3)) job?.log(`  · ${path.basename(f.task?.dest || '')} — ${f.error}`);
    }
  }

  job?.setMessage('解压整合包配置...');
  const names = listZip(tmp);
  if (names.includes('overrides/')) await extractZip(tmp, target.dir, { prefix: 'overrides/' });
  if (names.includes('client-overrides/')) await extractZip(tmp, target.dir, { prefix: 'client-overrides/' });

  // 保存 manifest 以便后续更新
  await fsp.writeFile(path.join(target.dir, 'curseforge-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  store.updateInstance(instance.id, { installState: 'ready' });
  job?.log(`整合包安装完成：内容 ${tasks.length} 个文件，覆盖文件 ${names.includes('overrides/') ? '已解压' : '无'}`);
  return {
    mcVersion: target.mcVersion,
    loader: target.loader,
    fileCount: tasks.length,
    failures,
  };
}

/**
 * 一键安装整合包：创建实例并安装
 */
export async function installModpackToNewInstance({ modId, fileId = null, name = null, gameVersion = null, job }) {
  const project = await cf.getMod(modId);
  let file = null;
  if (fileId) {
    file = await cf.getFile(modId, fileId);
  } else {
    file = await cf.pickFile(modId, { gameVersion: gameVersion || undefined });
  }
  if (!file) throw new Error('该整合包没有可下载的文件');

  // 从文件元数据推断 MC 版本与加载器（manifest 文件本身要下载后才知道精确版本）
  const loaders = file.loaders || [];
  const loaderType = loaders[0] === 'neo' ? 'neoforge' : loaders[0] === 'neoForge' ? 'neoforge' : loaders[0] || null;
  const mcVersion = gameVersion || (file.mcVersions || file.gameVersions || [])[0] || null;
  if (!mcVersion) throw new Error('无法从文件信息判断 Minecraft 版本，请指定 gameVersion');

  const inst = store.createInstance({
    name: String(name || project.title || '整合包实例').trim(),
    mcVersion,
    loader: loaderType ? { type: loaderType, version: null } : null,
    icon: project.iconUrl || null,
    source: { source: 'curseforge', projectId: project.id, title: project.title, slug: project.slug },
    installState: 'installing',
  });
  job?.log(`已创建实例「${inst.name}」（${mcVersion}${loaderType ? ` · ${loaderType}` : ''}）`);
  try {
    const result = await installModpack(inst, { file, modId, job });
    return { instance: store.getInstance(inst.id), ...result };
  } catch (e) {
    store.updateInstance(inst.id, { installState: 'error' });
    throw e;
  }
}

/**
 * 安装单个文件（模组 / 资源包 / 光影 / 数据包）到实例，可自动补齐必需依赖
 * @param {object} instance
 * @param {object} opts { file, projectType, job, withDependencies }
 */
export async function installFile(instance, { file, projectType = 'mod', job, withDependencies = true }) {
  const subdir = CONTENT_SUBDIR[projectType] || 'mods';
  const items = [{ file, label: file.displayName }];

  if (withDependencies && projectType === 'mod') {
    try {
      const deps = await cf.resolveRequiredDependencies(file, {
        gameVersion: instance.mcVersion,
        loader: instance.loader?.type,
      });
      for (const d of deps) {
        items.push({ file: d.file, label: d.project?.title || d.file.displayName });
        job?.log(`补装前置依赖：${d.project?.title || d.file.displayName}`);
      }
    } catch (e) {
      job?.log(`依赖解析失败（忽略）：${e.message}`);
    }
  }

  const tasks = items.map(({ file: f }) => {
    const urls = cf.fileUrls(f);
    if (!urls.length) throw new Error(`没有可用的下载地址：${f.fileName}`);
    return {
      url: urls[0],
      alternates: urls.slice(1),
      group: 'curseforgeCdn',
      dest: path.join(instance.dir, subdir, cf.safeFileName(f.fileName)),
      sha1: f.sha1 || null,
      size: f.fileLength || 0,
    };
  });

  await downloadMany(tasks, { job });
  job?.log(`已安装 ${tasks.length} 个文件到 ${subdir}/`);
  return { count: tasks.length, subdir };
}

/** 世界存档：下载 zip → 解压到 saves/<世界名>/（自动剥掉多余的单一顶层目录） */
export async function installWorld(instance, { file, name = '', job }) {
  const urls = cf.fileUrls(file);
  if (!urls.length) throw new Error(`没有可用的下载地址：${file.fileName}`);
  const savesDir = path.join(instance.dir, 'saves');
  const tmpRoot = path.join(instance.dir, '.mclink-tmp');
  await fsp.mkdir(savesDir, { recursive: true });
  await fsp.mkdir(tmpRoot, { recursive: true });

  const stamp = Date.now();
  const zipPath = path.join(tmpRoot, `${stamp}-${cf.safeFileName(file.fileName)}`);
  const sizeMB = file.fileLength ? `（${(file.fileLength / 1048576).toFixed(1)} MB）` : '';
  job?.log(`下载世界存档：${file.displayName || file.fileName}${sizeMB}`);
  await downloadMany(
    [
      {
        url: urls[0],
        alternates: urls.slice(1),
        group: 'curseforgeCdn',
        dest: zipPath,
        sha1: file.sha1 || null,
        size: file.fileLength || 0,
      },
    ],
    { job }
  );

  const extractDir = path.join(tmpRoot, `world-${stamp}`);
  await fsp.mkdir(extractDir, { recursive: true });
  job?.log('解压世界存档…');
  try {
    const all = listZip(zipPath).filter((n) => !n.endsWith('/'));
    let done = 0;
    await extractZip(zipPath, extractDir, {
      onProgress: (d) => {
        done = d;
        if (job && all.length) job.setFileProgress(d, all.length);
      },
    });
    if (job && all.length) job.setFileProgress(all.length, all.length);

    // 找到 level.dat 所在目录（世界根）；找不到时按「单一顶层目录 / 解压根」处理
    const root = await findWorldRoot(extractDir);
    if (!root) throw new Error('这个存档里没有找到 level.dat，可能不是有效的世界存档');

    const baseName = name || path.basename(root) || cleanWorldName(file.fileName);
    const finalName = await uniqueWorldName(savesDir, baseName);
    const dest = path.join(savesDir, finalName);
    job?.log(`安装世界：saves/${finalName}/`);
    await moveDir(root, dest);
    job?.log(`世界已安装到 saves/${finalName}/`);
    return { name: finalName, dir: dest, files: done };
  } finally {
    try {
      fs.rmSync(extractDir, { recursive: true, force: true });
    } catch {}
    try {
      fs.rmSync(zipPath, { force: true });
    } catch {}
  }
}

/** 递归找 level.dat，返回其所在目录（取层级最浅的） */
async function findWorldRoot(dir) {
  const queue = [{ dir, depth: 0 }];
  let best = null;
  while (queue.length) {
    const cur = queue.shift();
    if (best && cur.depth >= best.depth) continue;
    let entries = [];
    try {
      entries = await fsp.readdir(cur.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    if (entries.some((e) => e.isFile() && e.name.toLowerCase() === 'level.dat')) {
      best = { dir: cur.dir, depth: cur.depth };
      continue;
    }
    for (const e of entries) {
      if (e.isDirectory()) queue.push({ dir: path.join(cur.dir, e.name), depth: cur.depth + 1 });
    }
  }
  return best ? best.dir : null;
}

/** 用文件名兜底生成世界名（去掉扩展名与版本尾巴） */
function cleanWorldName(fileName) {
  const base = String(fileName || 'world')
    .replace(/\.(zip|mcworld|rar|7z)$/i, '')
    .replace(/[[(（].*?[)\]）]/g, '')
    .replace(/[-_ ]+v?\d+(\.\d+)*.*$/i, '')
    .trim();
  return base || 'world';
}

/** 避免覆盖已有存档：存在时追加 -2、-3… */
async function uniqueWorldName(savesDir, base) {
  const safe = safeName(base) || 'world';
  let candidate = safe;
  let n = 1;
  for (;;) {
    try {
      await fsp.access(path.join(savesDir, candidate));
      n += 1;
      candidate = `${safe}-${n}`;
    } catch {
      return candidate;
    }
  }
}

/** 移动目录（跨盘回退为复制） */
async function moveDir(src, dest) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  try {
    await fsp.rename(src, dest);
  } catch {
    await fsp.cp(src, dest, { recursive: true });
    await fsp.rm(src, { recursive: true, force: true });
  }
}

/** 下载单个文件到下载库（不装进实例） */
export async function downloadFileToLibrary(file, projectType = 'mod', job) {
  const typeDir = projectType === 'world' ? 'worlds' : CONTENT_SUBDIR[projectType] || 'mods';
  const urls = cf.fileUrls(file);
  if (!urls.length) throw new Error('没有可用的下载地址');
  const dest = path.join((await import('./config.js')).downloadsDir(), typeDir, cf.safeFileName(file.fileName));
  await downloadMany(
    [{ url: urls[0], alternates: urls.slice(1), group: 'curseforgeCdn', dest, sha1: file.sha1 || null, size: file.fileLength || 0 }],
    { job }
  );
  job?.log(`已保存到：${dest}`);
  return { path: dest };
}
