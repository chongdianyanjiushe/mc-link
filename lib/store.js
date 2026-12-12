// 实例（游戏目录）管理与持久化
import path from 'node:path';
import fs from 'node:fs';
import { dataDir, readJson, writeJsonSync, ensureDir, safeName, newId, dirSize, humanBytes, rimraf } from './util.js';
import { instancesDir } from './config.js';

const FILE = () => path.join(dataDir(), 'instances.json');
const META_NAME = '.mclink.json';

let cache = null;

function hydrate(i) {
  let size = 0;
  try {
    size = dirSize(i.dir);
  } catch {}
  return { ...i, sizeBytes: size, sizeText: humanBytes(size) };
}

export function loadInstances() {
  const data = readJson(FILE(), { instances: [] });
  cache = data;
  return data;
}

function persist() {
  if (!cache) return;
  try {
    writeJsonSync(FILE(), cache);
  } catch (e) {
    console.error('[MCLink] 实例列表保存失败:', e.message);
  }
}

function writeInstanceMeta(inst) {
  try {
    fs.writeFileSync(path.join(inst.dir, META_NAME), JSON.stringify(inst, null, 2));
  } catch {}
}

export function listInstances() {
  const data = cache || loadInstances();
  return data.instances.map(hydrate);
}

export function getInstance(id) {
  const data = cache || loadInstances();
  return data.instances.find((i) => i.id === id) || null;
}

export function createInstance({ name, mcVersion = null, loader = null, icon = null, source = null, installState = 'new' }) {
  const data = cache || loadInstances();
  const id = newId('inst_');
  const short = id.slice(-6);
  const dirName = `${safeName(name, 48)}-${short}`;
  const dir = path.join(instancesDir(), dirName);
  ensureDir(dir);
  for (const sub of ['mods', 'resourcepacks', 'shaderpacks', 'datapacks', 'saves', 'config', 'logs', 'versions', 'libraries', 'assets']) {
    ensureDir(path.join(dir, sub));
  }
  const inst = {
    id,
    name: String(name || '新实例'),
    dir,
    mcVersion,
    loader: loader || null,
    icon: icon || null,
    source: source || null,
    installState,
    createdAt: new Date().toISOString(),
    lastPlayed: null,
  };
  data.instances.push(inst);
  persist();
  writeInstanceMeta(inst);
  return hydrate(inst);
}

export function updateInstance(id, patch = {}) {
  const data = cache || loadInstances();
  const idx = data.instances.findIndex((i) => i.id === id);
  if (idx < 0) return null;
  const allowed = ['name', 'mcVersion', 'loader', 'icon', 'source', 'installState', 'lastPlayed', 'memoryMB', 'javaPath', 'optifine', 'lastExit'];
  for (const k of allowed) {
    if (k in patch) data.instances[idx][k] = patch[k];
  }
  persist();
  writeInstanceMeta(data.instances[idx]);
  return hydrate(data.instances[idx]);
}

export function touchInstance(id) {
  return updateInstance(id, { lastPlayed: new Date().toISOString() });
}

export function deleteInstance(id, { deleteFiles = true } = {}) {
  const data = cache || loadInstances();
  const idx = data.instances.findIndex((i) => i.id === id);
  if (idx < 0) return false;
  const [inst] = data.instances.splice(idx, 1);
  persist();
  if (deleteFiles && inst.dir) {
    const root = path.resolve(instancesDir());
    const target = path.resolve(inst.dir);
    if (target.startsWith(root + path.sep)) rimraf(target);
  }
  return true;
}

/** 扫描实例目录，恢复丢失的元数据（.mclink.json） */
export function scanInstances() {
  const root = instancesDir();
  const data = cache || loadInstances();
  const known = new Set(data.instances.map((i) => path.resolve(i.dir)));
  let added = 0;
  let dirs = [];
  try {
    dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    return { added: 0 };
  }
  for (const d of dirs) {
    const dir = path.join(root, d.name);
    const resolved = path.resolve(dir);
    if (known.has(resolved)) continue;
    const metaFile = path.join(dir, META_NAME);
    if (fs.existsSync(metaFile)) {
      try {
        const meta = readJson(metaFile, null);
        if (meta && meta.id) {
          meta.dir = dir;
          data.instances.push(meta);
          added++;
        }
      } catch {}
    }
  }
  if (added) persist();
  return { added };
}

export function instanceContents(inst) {
  const kinds = {
    mods: 'mods',
    resourcepacks: 'resourcepacks',
    shaderpacks: 'shaderpacks',
    datapacks: 'datapacks',
  };
  const out = {};
  for (const [kind, sub] of Object.entries(kinds)) {
    const dir = path.join(inst.dir, sub);
    try {
      out[kind] = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isFile())
        .map((d) => ({ name: d.name, size: fs.statSync(path.join(dir, d.name)).size }));
    } catch {
      out[kind] = [];
    }
  }
  return out;
}
