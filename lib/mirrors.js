// 镜像源：官方 URL -> 镜像 URL 重写、候选列表、测速
import { getConfig } from './config.js';
import { sleep } from './util.js';

/** 每个分组里已知的官方域名规则（origin + 镜像上对应的路径前缀 + 官方自身 base） */
const ORIGIN_RULES = {
  modrinthApi: [{ origin: 'https://api.modrinth.com/v2', officialBase: 'https://api.modrinth.com/v2' }],
  modrinthCdn: [{ origin: 'https://cdn.modrinth.com', officialBase: 'https://cdn.modrinth.com' }],
  minecraft: [
    { origin: 'https://piston-meta.mojang.com', officialBase: 'https://piston-meta.mojang.com' },
    { origin: 'https://piston-data.mojang.com', officialBase: 'https://piston-data.mojang.com' },
    { origin: 'https://launchermeta.mojang.com', officialBase: 'https://launchermeta.mojang.com' },
    { origin: 'https://launcher.mojang.com', officialBase: 'https://launcher.mojang.com' },
    { origin: 'https://resources.download.minecraft.net', prefix: '/assets', officialBase: 'https://resources.download.minecraft.net' },
    { origin: 'https://libraries.minecraft.net', prefix: '/maven', officialBase: 'https://libraries.minecraft.net' },
  ],
  fabricMeta: [{ origin: 'https://meta.fabricmc.net', officialBase: 'https://meta.fabricmc.net' }],
  fabricMaven: [{ origin: 'https://maven.fabricmc.net', prefix: '/maven', officialBase: 'https://maven.fabricmc.net' }],
  quiltMeta: [{ origin: 'https://meta.quiltmc.org', officialBase: 'https://meta.quiltmc.org' }],
  quiltMaven: [{ origin: 'https://maven.quiltmc.org/repository/release', prefix: '/maven', officialBase: 'https://maven.quiltmc.org/repository/release' }],
  forgeMaven: [{ origin: 'https://maven.minecraftforge.net', prefix: '/maven', officialBase: 'https://maven.minecraftforge.net' }],
  neoforgeMaven: [{ origin: 'https://maven.neoforged.net/releases', prefix: '/maven', officialBase: 'https://maven.neoforged.net/releases' }],
  forgeInstaller: [{ origin: 'https://maven.minecraftforge.net', prefix: '/maven', officialBase: 'https://maven.minecraftforge.net' }],
  // 通用的 Maven 依赖（Forge/NeoForge 安装器运行时要用的库）：官方、libraries.minecraft.net、central 都归到这一组
  mavenCentral: [
    { origin: 'https://maven.neoforged.net/releases', base: 'https://bmclapi2.bangbang93.com/maven', officialBase: 'https://maven.neoforged.net/releases' },
    { origin: 'https://maven.minecraftforge.net', base: 'https://bmclapi2.bangbang93.com/maven', officialBase: 'https://maven.minecraftforge.net' },
    { origin: 'https://libraries.minecraft.net', base: 'https://bmclapi2.bangbang93.com/maven', officialBase: 'https://libraries.minecraft.net' },
    { origin: 'https://repo1.maven.org/maven2', officialBase: 'https://repo1.maven.org/maven2' },
    { origin: 'https://repo.maven.apache.org/maven2', officialBase: 'https://repo.maven.apache.org/maven2' },
  ],
  adoptium: [{ origin: 'https://api.adoptium.net', officialBase: 'https://api.adoptium.net' }],
  curseforgeApi: [{ origin: 'https://api.curseforge.com/v1', officialBase: 'https://api.curseforge.com/v1' }],
  curseforgeCdn: [
    { origin: 'https://edge.forgecdn.net', officialBase: 'https://edge.forgecdn.net' },
    { origin: 'https://mediafilez.forgecdn.net', officialBase: 'https://mediafilez.forgecdn.net' },
  ],
  curseforgeMedia: [
    { origin: 'https://media.forgecdn.net', officialBase: 'https://media.forgecdn.net' },
    { origin: 'https://edge.forgecdn.net', officialBase: 'https://edge.forgecdn.net' },
  ],
};

/** 用于测速的健康检查 URL（会被同样重写到各镜像） */
const HEALTH_URL = {
  modrinthApi: 'https://api.modrinth.com/v2/tag/game_version',
  modrinthCdn: 'https://cdn.modrinth.com/data/P7dR8mSH/icon.png',
  minecraft: 'https://launchermeta.mojang.com/mc/game/version_manifest_v2.json',
  fabricMeta: 'https://meta.fabricmc.net/v2/versions/loader',
  fabricMaven: 'https://maven.fabricmc.net/net/fabricmc/fabric-loader/maven-metadata.xml',
  quiltMeta: 'https://meta.quiltmc.org/v3/versions/loader',
  quiltMaven: 'https://maven.quiltmc.org/repository/release/org/quiltmc/quilt-loader/maven-metadata.xml',
  forgeMaven: 'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml',
  neoforgeMaven: 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml',
  forgeInstaller: 'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml',
  mavenCentral: 'https://libraries.minecraft.net/org/ow2/asm/asm/9.3/asm-9.3.jar',
  adoptium: 'https://api.adoptium.net/v3/info/available_releases',
  curseforgeApi: 'https://api.curseforge.com/v1/mods/238222',
  curseforgeCdn: 'https://edge.forgecdn.net/files/4760/732/jei-1.20.1-forge-15.2.0.27.jar',
  curseforgeMedia: 'https://media.forgecdn.net/avatars/1182/438/638755918649288941.png',
};

export function groups() {
  return Object.keys(ORIGIN_RULES);
}

export function mirrorList(group) {
  const cfg = getConfig();
  const list = (cfg.mirrors && cfg.mirrors[group]) || [];
  const enabled = list.filter((m) => m && m.enabled !== false && m.base);
  return enabled.length ? enabled : list.filter((m) => m && m.base);
}

/* ---------------- 延迟测速缓存：auto 模式按实测延迟排序 ---------------- */
const LATENCY_TTL = 10 * 60 * 1000;
const latencyCache = new Map(); // group -> { at, map: Map<base, ms> }

export function getLatencyCache(group) {
  const c = latencyCache.get(group);
  if (!c || Date.now() - c.at > LATENCY_TTL) return null;
  return c.map;
}

/** 某分组的官方镜像 base 集合 */
function officialBaseSet(group) {
  const rules = ORIGIN_RULES[group] || [];
  return new Set(rules.map((r) => r.officialBase).filter(Boolean));
}

/**
 * 镜像排序：
 *  - 镜像源永远排在官方源之前（官方只作为兜底，避免"看起来只用官方"）；
 *  - 镜像之间按实测延迟排序，未测速的保持配置顺序；
 *  - 官方内部保持配置顺序。
 */
export function orderedMirrors(group) {
  const list = mirrorList(group);
  const officials = officialBaseSet(group);
  const mirrorEntries = list.filter((m) => !officials.has(m.base));
  const officialEntries = list.filter((m) => officials.has(m.base));
  const lat = getLatencyCache(group);
  const speed = getSpeedCache(group);
  let sortedMirrors = mirrorEntries;
  if (speed && speed.size) {
    // 有实测下载速度时按速度从高到低（镜像优先，官方仍然兜底）
    const order = new Map(mirrorEntries.map((m, i) => [m.base, i]));
    sortedMirrors = [...mirrorEntries].sort((a, b) => {
      const sa = speed.get(a.base) ?? -1;
      const sb = speed.get(b.base) ?? -1;
      return sb - sa || (order.get(a.base) ?? 0) - (order.get(b.base) ?? 0);
    });
  } else if (lat && lat.size) {
    const order = new Map(mirrorEntries.map((m, i) => [m.base, i]));
    sortedMirrors = [...mirrorEntries].sort((a, b) => {
      const la = lat.get(a.base) ?? Number.POSITIVE_INFINITY;
      const lb = lat.get(b.base) ?? Number.POSITIVE_INFINITY;
      return la - lb || (order.get(a.base) ?? 0) - (order.get(b.base) ?? 0);
    });
  }
  return [...sortedMirrors, ...officialEntries];
}

/* ---------------- 自适应选源（文件级） ----------------
 * 固定的「镜像优先」顺序对海量小文件不成立：
 * 国内镜像对高并发小文件会限速（实测 resources 官方单文件 400ms，镜像 800ms；
 * 并发 40 时镜像有 40% 请求超时），所以按域名累计成功/失败/耗时，动态调整候选顺序。
 */
const HOST_STATS = new Map(); // host -> { ok, fail, slow, ms }
const HOST_STATS_MAX = 500;

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

function hostScore(host) {
  const s = HOST_STATS.get(host);
  if (!s || s.ok + s.fail === 0) return 0;
  const failRate = s.fail / (s.ok + s.fail);
  const avgMs = s.ok ? s.ms / s.ok : 30000;
  // 低分优先：失败率与平均耗时共同决定；成功越多越可信
  return failRate * 10 + avgMs / 1000;
}

export function recordHostResult(url, { ok, ms = 0, slow = false }) {
  const host = hostOf(url);
  if (!host) return;
  let s = HOST_STATS.get(host);
  if (!s) {
    if (HOST_STATS.size > HOST_STATS_MAX) HOST_STATS.clear();
    s = { ok: 0, fail: 0, slow: 0, ms: 0 };
    HOST_STATS.set(host, s);
  }
  if (ok) {
    s.ok++;
    s.ms += Math.min(ms, 60000);
    if (slow) s.slow++;
    // 老数据缓慢衰减，避免一次网络抖动永久影响排序
    if (s.ok % 200 === 0) {
      s.ok = Math.round(s.ok * 0.75);
      s.fail = Math.round(s.fail * 0.75);
      s.ms = Math.round(s.ms * 0.75);
    }
  } else {
    s.fail++;
  }
}

export function hostStatsSnapshot() {
  return [...HOST_STATS.entries()].map(([host, s]) => ({
    host,
    ok: s.ok,
    fail: s.fail,
    avgMs: s.ok ? Math.round(s.ms / s.ok) : null,
    score: Math.round(hostScore(host) * 100) / 100,
  }));
}

/* ---------------- 下载速度实测（用于 minecraft 分组选源） ---------------- */
const SPEED_PROBE_URL = 'https://resources.download.minecraft.net/5b/5bd51a8e59e32da3ef6c0b1209f785d98f6cab72';
const speedCache = new Map(); // group -> { at, map: Map<base, bytesPerSec> }

function getSpeedCache(group) {
  const c = speedCache.get(group);
  if (!c || Date.now() - c.at > LATENCY_TTL) return null;
  return c.map;
}

async function measureMirrorSpeed(group, base) {
  const url = rewriteWithBase(base, group, SPEED_PROBE_URL) || SPEED_PROBE_URL;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const t0 = Date.now();
    const res = await fetch(url, {
      headers: { Range: 'bytes=0-524287', 'User-Agent': 'MCLink/1.1.0' },
      signal: ctrl.signal,
    });
    if (res.status !== 206 && !res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const ms = Math.max(Date.now() - t0, 1);
    if (!buf.length) return null;
    return Math.round((buf.length * 1000) / ms);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 对一个分组的所有镜像做延迟测速并缓存 */
export async function warmGroupLatency(group) {
  if (!HEALTH_URL[group]) return null;
  const results = await testGroup(group);
  const map = new Map(results.filter((r) => r.ok).map((r) => [r.base, r.ms]));
  latencyCache.set(group, { at: Date.now(), map });
  // Minecraft 资源以吞吐量为主：额外实测 512KB 下载速度，避免高延迟/低带宽镜像排前面
  if (group === 'minecraft') {
    const speeds = new Map();
    await Promise.all(
      results
        .filter((r) => r.ok)
        .map(async (r) => {
          const speed = await measureMirrorSpeed(group, r.base).catch(() => null);
          if (speed) speeds.set(r.base, speed);
        })
    );
    if (speeds.size) speedCache.set(group, { at: Date.now(), map: speeds });
  }
  return results;
}

/** 后台预热所有分组的镜像延迟（不阻塞启动） */
export async function warmAllLatency() {
  const skip = new Set(['adoptium', 'curseforgeCdn', 'curseforgeMedia', 'curseforgeApi']);
  const gs = groups().filter((g) => HEALTH_URL[g] && !skip.has(g));
  await Promise.all(gs.map((g) => warmGroupLatency(g).catch(() => null)));
  return true;
}

/** 把官方 URL 按某个镜像 base 重写；不匹配返回 null */
export function rewriteWithBase(base, group, url) {
  const rules = ORIGIN_RULES[group];
  if (!rules) return null;
  const withPath = (prefix, rest) => base.replace(/\/+$/, '') + (prefix || '') + rest;
  // 非 mavenCentral 组：官方各域名本身都是正确的，保持原 URL 不动
  if (group !== 'mavenCentral') {
    const officialBases = new Set(rules.map((r) => r.officialBase).filter(Boolean));
    if (officialBases.has(base)) return url;
  }
  // mavenCentral：镜像 base 已包含仓库路径（BMCLAPI 需要 /maven，阿里云/腾讯云不需要），
  // 规则里的 base 字段指定每个官方域名对应的镜像路径；没写则直接拼在 base 后。
  if (group === 'mavenCentral') {
    const hit = rules.find((r) => url.startsWith(r.origin + '/') || url === r.origin);
    if (!hit) return null;
    // 官方 base：原 URL 不动
    if (hit.officialBase && base.replace(/\/+$/, '') === hit.officialBase) return url;
    // 镜像 base：阿里云/腾讯云/Maven Central 仓库根已经包含（或不需要）路径，只有 BMCLAPI 必须带 /maven
    if (base.includes('/maven')) return url.replace(hit.origin, base.replace(/\/+$/, ''));
    return withPath('', url.slice(hit.origin.length));
  }
  for (const rule of rules) {
    if (url.startsWith(rule.origin + '/') || url === rule.origin) {
      return withPath(rule.prefix, url.slice(rule.origin.length));
    }
  }
  return null;
}

/**
 * 返回该 URL 的候选地址（按镜像优先级）。
 * mode: auto（镜像优先 + 官方兜底）| official（仅官方）| mirror（仅镜像，不兜底官方）
 */
export function candidates(url, group) {
  const cfg = getConfig();
  const mode = cfg.settings?.mirrorMode || 'auto';
  if (!url) return [];
  if (!ORIGIN_RULES[group]) return [url];
  if (mode === 'official' && group !== 'mavenCentral') return [url];
  // mavenCentral（Forge/NeoForge/通用 Maven 依赖）：官方 maven 域名直连经常超时，
  // 无论 mirrorMode 如何都优先走国内镜像，原 URL 仅作最后兜底。
  if (group === 'mavenCentral') {
    const rawM = [];
    for (const m of orderedMirrors(group)) {
      const r = rewriteWithBase(m.base, group, url);
      if (r && !rawM.includes(r)) rawM.push(r);
    }
    if (!rawM.includes(url)) rawM.push(url);
    return rawM
      .map((u, i) => ({ u, i, s: hostScore(hostOf(u)) }))
      .sort((a, b) => a.s - b.s || a.i - b.i)
      .map((x) => x.u);
  }

  const raw = [];
  for (const m of orderedMirrors(group)) {
    const r = rewriteWithBase(m.base, group, url);
    if (r && !raw.includes(r)) raw.push(r);
  }
  if (!raw.includes(url)) raw.push(url); // 镜像全部失败时仍允许官方兜底，避免完全不可用
  // 按域名实测表现重排（失败率高/慢的域名往后排），同分保持配置顺序
  const out = raw
    .map((u, i) => ({ u, i, s: hostScore(hostOf(u)) }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .map((x) => x.u);
  return out;
}

/** 该分组下所有镜像（含禁用的也会返回，方便设置页展示） */export function allMirrors(group) {
  return (getConfig().mirrors && getConfig().mirrors[group]) || [];
}

/** 测速：返回 [{name, base, ok, ms, error}] */
export async function testGroup(group) {
  const cfg = getConfig();
  const list = (cfg.mirrors && cfg.mirrors[group]) || [];
  const health = HEALTH_URL[group];
  const results = await Promise.all(
    list.map(async (m) => {
      if (!m.base) return { name: m.name, base: m.base, ok: false, ms: null, error: '空地址' };
      const target = health ? rewriteWithBase(m.base, group, health) || health : m.base;
      const t0 = Date.now();
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 8000);
        await fetch(target, { method: 'HEAD', signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': 'MCLink/1.0' } });
        clearTimeout(timer);
        return { name: m.name, base: m.base, ok: true, ms: Date.now() - t0, error: null };
      } catch (e) {
        // HEAD 被拒但服务器可达时，再试 GET（部分镜像不支持 HEAD）
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 8000);
          await fetch(target, { method: 'GET', signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': 'MCLink/1.0' } });
          clearTimeout(timer);
          return { name: m.name, base: m.base, ok: true, ms: Date.now() - t0, error: null };
        } catch (e2) {
          return { name: m.name, base: m.base, ok: false, ms: Date.now() - t0, error: String(e2.message || e2) };
        }
      }
    })
  );
  return results.sort((a, b) => Number(b.ok) - Number(a.ok) || (a.ms ?? 1e9) - (b.ms ?? 1e9));
}

export async function testAllGroups() {
  const tg = groups().filter((g) => g !== 'forgeInstaller' && g !== 'curseforgeCdn' && g !== 'curseforgeMedia' && g !== 'curseforgeApi');
  const entries = await Promise.all(tg.map(async (g) => [g, await testGroup(g)]));
  return Object.fromEntries(entries);
}
