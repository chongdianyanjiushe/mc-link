// 配置：镜像源、下载参数、路径等
import path from 'node:path';
import fs from 'node:fs';
import { ROOT, dataDir, readJson, writeJsonSync, ensureDir } from './util.js';

const CONFIG_FILE = () => path.join(dataDir(), 'config.json');

/**
 * 镜像源分组说明：
 *  - modrinthApi / modrinthCdn : Modrinth 接口与文件 CDN
 *  - minecraft                : Mojang 版本清单 / 客户端 / 库 / 资源
 *  - fabricMeta / fabricMaven : Fabric 加载器元数据与 Maven
 *  - quiltMeta                : Quilt 元数据
 *  - forgeMaven / neoforgeMaven : Forge / NeoForge Maven
 *  - adoptium                 : 自动下载 Java 时使用的 Adoptium 接口
 * 每个镜像条目 { name, base, enabled }，base 为可替换官方域名的根地址。
 */
export const DEFAULT_MIRRORS = {
  modrinthApi: [
    { name: 'MCIM 镜像（国内加速）', base: 'https://mod.mcimirror.top/modrinth/v2', enabled: true },
    { name: 'Modrinth 官方', base: 'https://api.modrinth.com/v2', enabled: true },
  ],
  modrinthCdn: [
    { name: 'MCIM 镜像（国内加速）', base: 'https://mod.mcimirror.top', enabled: true },
    { name: 'Modrinth 官方 CDN', base: 'https://cdn.modrinth.com', enabled: true },
  ],
  minecraft: [
    { name: 'BMCLAPI（国内加速）', base: 'https://bmclapi2.bangbang93.com', enabled: true },
    { name: 'Mojang 官方', base: 'https://piston-meta.mojang.com', enabled: true },
  ],
  fabricMeta: [
    { name: 'BMCLAPI 镜像', base: 'https://bmclapi2.bangbang93.com/fabric-meta', enabled: true },
    { name: 'Fabric 官方', base: 'https://meta.fabricmc.net', enabled: true },
  ],
  fabricMaven: [
    { name: 'BMCLAPI Maven', base: 'https://bmclapi2.bangbang93.com', enabled: true },
    { name: 'Fabric 官方 Maven', base: 'https://maven.fabricmc.net', enabled: false },
  ],
  quiltMeta: [{ name: 'Quilt 官方', base: 'https://meta.quiltmc.org', enabled: true }],
  forgeMaven: [
    { name: 'BMCLAPI Maven', base: 'https://bmclapi2.bangbang93.com', enabled: true },
    { name: 'Forge 官方 Maven', base: 'https://maven.minecraftforge.net', enabled: false },
  ],
  neoforgeMaven: [
    { name: 'BMCLAPI Maven', base: 'https://bmclapi2.bangbang93.com', enabled: true },
    { name: 'NeoForge 官方 Maven', base: 'https://maven.neoforged.net/releases', enabled: false },
  ],
  mavenCentral: [
    { name: 'BMCLAPI Maven', base: 'https://bmclapi2.bangbang93.com/maven', enabled: true },
    { name: '阿里云 Maven（国内加速）', base: 'https://maven.aliyun.com/repository/public', enabled: true },
    { name: '腾讯云 Maven 镜像', base: 'https://mirrors.cloud.tencent.com/nexus/repository/maven-public', enabled: true },
    { name: 'Maven Central 官方', base: 'https://repo1.maven.org/maven2', enabled: true },
  ],
  adoptium: [
    { name: 'Adoptium 官方', base: 'https://api.adoptium.net', enabled: true },
    { name: 'TUNA 镜像', base: 'https://mirrors.tuna.tsinghua.edu.cn/Adoptium', enabled: true },
  ],
  // CurseForge：本机测试表明 www.curseforge.com / api.curseforge.com / edge.forgecdn.net 直连 403，
  // 但 media.forgecdn.net（图标/截图）与 mod.mcimirror.top/curseforge/v1（API）可用。
  // 文件下载地址由 lib/curseforge.js 自行拼 mediafilez CDN，这里只列可达源供设置页测速。
  curseforgeApi: [{ name: 'MCIM 镜像（国内加速）', base: 'https://mod.mcimirror.top/curseforge/v1', enabled: true }],
  curseforgeCdn: [
    { name: 'ForgeCDN mediafilez', base: 'https://mediafilez.forgecdn.net', enabled: true },
    { name: 'ForgeCDN edge', base: 'https://edge.forgecdn.net', enabled: true },
  ],
  curseforgeMedia: [{ name: 'ForgeCDN 媒体（图标/截图）', base: 'https://media.forgecdn.net', enabled: true }],
};

export const DEFAULT_SETTINGS = {
  memoryMB: 4096,
  maxConcurrent: 4,
  downloadThreads: 4,
  javaPath: '',
  javaArgs: '',
  username: 'Steve',
  authType: 'offline', // offline | yggdrasil
  yggdrasilUrl: '',
  yggdrasilEmail: '',
  yggdrasilPassword: '',
  mirrorMode: 'auto', // auto | official | mirror
  instancesDir: path.join(ROOT, 'instances'),
  downloadsDir: path.join(ROOT, 'downloads'),
  autoJava: true,
  closeOnLaunch: false,
  language: 'zh-CN',
  cfApiKey: '', // CurseForge API Key（留空则走 MCIM 公开镜像）
  // 主题：preset 命中预设时用预设色；custom 时用 accent / background / surface
  theme: {
    preset: 'green', // green | blue | purple | amber | light | custom
    accent: '#1BD96A',
    background: '#0B0E12',
    surface: '#12171E',
  },
};

let cache = null;

function deepFill(target, defaults) {
  if (target === null || target === undefined) return structuredClone(defaults);
  if (typeof defaults !== 'object' || Array.isArray(defaults)) return target ?? defaults;
  const out = Array.isArray(target) ? target : { ...target };
  for (const [k, v] of Object.entries(defaults)) {
    if (!(k in out)) out[k] = structuredClone(v);
    else if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = deepFill(out[k], v);
  }
  return out;
}

export function loadConfig() {
  cache = deepFill(readJson(CONFIG_FILE(), null), {
    version: 1,
    settings: DEFAULT_SETTINGS,
    mirrors: DEFAULT_MIRRORS,
  });
  // 确保路径存在
  ensureDir(instancesDir());
  ensureDir(downloadsDir());
  return cache;
}

export function getConfig() {
  return cache || loadConfig();
}

export function saveConfig(next) {
  cache = next;
  ensureDir(dataDir());
  try {
    writeJsonSync(CONFIG_FILE(), cache);
  } catch (e) {
    console.error('[MCLink] 配置保存失败:', e.message);
  }
  return cache;
}

export function updateSettings(patch = {}) {
  const cfg = getConfig();
  cfg.settings = { ...cfg.settings, ...patch };
  saveConfig(cfg);
  ensureDir(instancesDir());
  ensureDir(downloadsDir());
  return cfg.settings;
}

export function getSettings() {
  return getConfig().settings;
}

export function updateMirrors(group, mirrors) {
  const cfg = getConfig();
  if (!Array.isArray(mirrors)) throw new Error('mirrors 必须是数组');
  cfg.mirrors[group] = mirrors.map((m) => ({
    name: String(m.name || '自定义镜像'),
    base: String(m.base || '').replace(/\/+$/, ''),
    enabled: m.enabled !== false,
  }));
  saveConfig(cfg);
  return cfg.mirrors[group];
}

export function resetMirrors() {
  const cfg = getConfig();
  cfg.mirrors = structuredClone(DEFAULT_MIRRORS);
  saveConfig(cfg);
  return cfg.mirrors;
}

export function instancesDir() {
  return path.resolve(getConfig().settings.instancesDir);
}

export function downloadsDir() {
  return path.resolve(getConfig().settings.downloadsDir);
}

export function resolvePath(p) {
  return path.isAbsolute(p) ? p : path.resolve(ROOT, p);
}

export function cacheDir() {
  const dir = path.join(dataDir(), 'cache');
  ensureDir(dir);
  return dir;
}

export function logsDir() {
  const dir = path.join(dataDir(), 'logs');
  ensureDir(dir);
  return dir;
}

export function isFirstRun() {
  return !fs.existsSync(CONFIG_FILE());
}
