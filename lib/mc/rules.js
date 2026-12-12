// 版本 JSON 的 rules 过滤 / 平台判断 / Maven 坐标工具
import process from 'node:process';

/** 当前系统在 Minecraft 版本 JSON 中的名字 */
export function osName() {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'osx';
  return 'linux';
}

/** 当前进程架构的 MC 表示（x64 / ia32 / arm64 / arm） */
export function osArch() {
  const a = process.arch;
  if (a === 'x64') return 'x64';
  if (a === 'ia32') return 'x86';
  if (a === 'arm64') return 'arm64';
  if (a === 'arm') return 'arm32';
  return a;
}

function archMatches(expected) {
  if (!expected) return true;
  const cur = process.arch;
  const e = String(expected).toLowerCase();
  if (e === 'x86' || e === '32' || e === 'i386') return cur === 'ia32' || cur === 'x86';
  if (e === 'x86_64' || e === 'x64' || e === 'amd64') return cur === 'x64';
  if (e === 'arm64' || e === 'aarch64') return cur === 'arm64';
  if (e === 'arm' || e === 'arm32') return cur === 'arm';
  return true;
}

function testOsRule(ruleOs) {
  if (!ruleOs) return true;
  if (ruleOs.name && ruleOs.name !== osName()) return false;
  if (ruleOs.arch && !archMatches(ruleOs.arch)) return false;
  if (ruleOs.version) {
    const v = String(ruleOs.version);
    try {
      return new RegExp(v).test(process.getSystemVersion ? process.getSystemVersion() : '');
    } catch {
      // 系统版本正则不可解析时不做限制
      return true;
    }
  }
  return true;
}

function testFeatures(want, features) {
  if (!want) return true;
  for (const [key, expected] of Object.entries(want)) {
    if (Boolean(features?.[key]) !== Boolean(expected)) return false;
  }
  return true;
}

function testRule(rule, features) {
  if (rule.os && !testOsRule(rule.os)) return false;
  if (rule.features && !testFeatures(rule.features, features)) return false;
  return true;
}

/**
 * 按 Minecraft 启动器的规则算法判断某条目是否生效。
 * 默认允许；按顺序遍历匹配到的规则，最后一次匹配的 action 决定结果。
 * @param {Array} rules
 * @param {Record<string, boolean>} [features]
 */
export function matchRules(rules, features = {}) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    if (!rule || typeof rule !== 'object') continue;
    if (!testRule(rule, features)) continue;
    allowed = rule.action !== 'disallow';
  }
  return allowed;
}

/** 版本 JSON 的 libraries 条目是否是现代格式的 natives 分类器（name 第 4 段以 natives- 开头） */
export function nativeClassifierOf(library) {
  if (!library || !library.name) return null;
  const parts = String(library.name).split(':');
  if (parts.length < 4) return null;
  const cls = parts.slice(3).join(':');
  return /^natives-/.test(cls) ? cls : null;
}

/** natives 分类器是否与当前 CPU 架构匹配（Windows x64 用 natives-windows / natives-windows-64） */
export function nativeMatchesArch(classifier) {
  const c = String(classifier || '').toLowerCase();
  const arch = process.arch;
  if (c.endsWith('-arm64') || c.endsWith('-aarch64')) return arch === 'arm64';
  if (c.endsWith('-x86') || c.endsWith('-32')) return arch === 'ia32';
  if (c.endsWith('-arm32') || c.endsWith('-arm')) return arch === 'arm';
  // 无架构后缀的默认是 64 位（x64）
  return arch === 'x64';
}

/** 旧格式 library（含 natives 映射）在 Windows 上要使用的分类器名 */
export function legacyNativesClassifier(library) {
  const natives = library?.natives;
  if (!natives) return null;
  let key = natives[osName()];
  if (!key) return null;
  key = String(key).replace('${arch}', process.arch === 'x64' ? '64' : '32');
  const classifiers = library?.downloads?.classifiers || {};
  if (classifiers[key]) return key;
  // 某些版本写成 natives-windows-${arch}，但实际分类器只有 natives-windows
  const fallback = key.replace(/-\d+$/, '');
  if (classifiers[fallback]) return fallback;
  return key;
}

/** Maven 坐标 "group:artifact:version[:classifier]" → libraries 下的相对路径 */
export function mavenToPath(name, ext = 'jar') {
  const parts = String(name || '').split(':');
  if (parts.length < 3) return null;
  const [group, artifact, version] = parts;
  const classifier = parts[3] ? `-${parts[3]}` : '';
  const file = `${artifact}-${version}${classifier}.${ext}`;
  return pathJoinMaven(group, artifact, version, file);
}

function pathJoinMaven(group, artifact, version, file) {
  // 不引入 node:path 以减少循环依赖；Maven 路径固定用 '/'
  return `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
}

const URL_GROUP_RULES = [
  [/maven\.fabricmc\.net/i, 'fabricMaven'],
  [/meta\.fabricmc\.net/i, 'fabricMeta'],
  [/maven\.quiltmc\.org/i, 'quiltMaven'],
  [/meta\.quiltmc\.org/i, 'quiltMeta'],
  // NeoForge 的 maven 直连超时，必须走 mavenCentral（BMCLAPI / 阿里云 / 腾讯云）
  [/maven\.neoforged\.net|maven\.neoforged\.org|net\.neoforged/i, 'mavenCentral'],
  [/maven\.minecraftforge\.net|files\.minecraftforge\.net|cpw\.mods|net\.minecraftforge/i, 'mavenCentral'],
  [/repo1\.maven\.org|repo\.maven\.apache\.org/i, 'mavenCentral'],
  [
    /piston-meta\.mojang\.com|piston-data\.mojang\.com|launchermeta\.mojang\.com|launcher\.mojang\.com|resources\.download\.minecraft\.net|libraries\.minecraft\.net|\.mojang\.com/i,
    'minecraft',
  ],
];

/** 根据下载 URL 推断应该使用的镜像分组 */
export function pickGroupForUrl(url) {
  if (!url) return 'minecraft';
  for (const [re, group] of URL_GROUP_RULES) {
    if (re.test(url)) return group;
  }
  return null;
}

/** 拆分字符串参数，尊重引号（旧版本 minecraftArguments） */
export function splitArgs(text) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  const s = String(text || '');
  while ((m = re.exec(s))) {
    out.push(m[1] ?? m[2] ?? m[3]);
  }
  return out;
}
