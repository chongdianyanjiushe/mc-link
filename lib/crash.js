// 崩溃 / 错误分析：解析启动日志，定位错误块，给出可能原因与修复建议
import fs from 'node:fs';
import path from 'node:path';
import { dataDir, ensureDir, safeName } from './util.js';

const MAX_LOG_BYTES = 4 * 1024 * 1024;
const PRE_CONTEXT = 40; // 错误块之前带上的日志行数（PCL 风格：能看到报错前的上下文）
const POST_CONTEXT = 12; // 错误块之后带上的行数
const RAW_TAIL_LINES = 60;

/** 实例启动日志路径（与 launch.js 保持一致） */
export function instanceLogPath(instanceId) {
  return path.join(dataDir(), 'logs', `${safeName(String(instanceId || 'instance'), 60)}.log`);
}

/** 保存的分析结果路径 */
export function crashRecordPath(instanceId) {
  return path.join(dataDir(), 'crash', `${safeName(String(instanceId || 'instance'), 60)}.json`);
}

/**
 * 读取文件尾部（避免超大日志把内存打满）
 * @returns {{text:string, size:number, truncated:boolean}}
 */
function readTail(file, maxBytes = MAX_LOG_BYTES) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return { text: '', size: 0, truncated: false };
  }
  const size = stat.size;
  if (!size) return { text: '', size: 0, truncated: false };
  const start = size > maxBytes ? size - maxBytes : 0;
  const length = size - start;
  const buf = Buffer.alloc(length);
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    fs.readSync(fd, buf, 0, length, start);
  } catch {
    return { text: '', size, truncated: false };
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
  let text = buf.toString('utf8');
  if (start > 0) {
    const nl = text.indexOf('\n');
    text = nl >= 0 ? text.slice(nl + 1) : '';
  }
  return { text, size, truncated: start > 0 };
}

/** 日志被切成多次启动，取最后一次启动的会话 */
function splitSessions(lines) {
  const headerRe = /^=====\s*(\S+)\s+启动实例\s+(\S*)\s*（版本\s*([^）]*)）\s*=====\s*$/;
  let last = -1;
  let header = null;
  let version = '';
  for (let i = 0; i < lines.length; i += 1) {
    const m = headerRe.exec(lines[i]);
    if (m) {
      last = i;
      header = lines[i];
      version = m[3] || '';
    }
  }
  if (last < 0) return { startIndex: 0, header: null, version: '', lines };
  return { startIndex: last, header, version, lines: lines.slice(last) };
}

const ERROR_SIGNATURES = [
  'UnsupportedClassVersionError',
  'java.lang.OutOfMemoryError',
  'OutOfMemoryError',
  'Missing or unsupported mandatory dependencies',
  'EXCEPTION_ACCESS_VIOLATION',
  'ModResolutionException',
  'Incompatible mod set',
  'Mixin apply failed',
  'MixinTransformerError',
  'NoClassDefFoundError',
  'ClassNotFoundException',
  'The game crashed whilst',
  'GLFW error',
  'Failed to create window',
  'These libraries failed to download',
  'Failed to download',
  'java.lang.Error',
  'java.lang.Exception',
  'Exception in thread',
  'Caused by:',
  '[main/ERROR]',
  '/ERROR]',
  'FATAL',
];

function isErrorLine(text) {
  if (!text) return false;
  if (/(^|\s)\[.*?\/ERROR\]/.test(text)) return true;
  if (/Exception|Error:|Throwable|Caused by:/.test(text)) return true;
  return ERROR_SIGNATURES.some((sig) => text.includes(sig));
}

function isWarnLine(text) {
  return /(^|\s)\[.*?\/WARN\]/.test(text) || /\bWARN\b/.test(text);
}

function isStackLine(text) {
  return /^\s+(at |\.\.\.\s|\u2026 )/.test(text) || /^\s+at\s+[\w$.]+\//.test(text) || /^\s+Suppressed:/.test(text);
}

/** 从错误起点向后吃掉整个异常块（堆栈 + Caused by 链） */
function blockEnd(lines, start) {
  let i = start;
  let guard = 0;
  while (i + 1 < lines.length && guard < 200) {
    const next = lines[i + 1];
    if (isStackLine(next) || /^\s*Caused by:/.test(next) || /^\s*Suppressed:/.test(next) || /^\s*\.\.\.\s\d+\smore/.test(next)) {
      i += 1;
      guard += 1;
      continue;
    }
    if (isErrorLine(next) && next.trim()) {
      i += 1;
      guard += 1;
      continue;
    }
    break;
  }
  return i;
}

/** 规则表：按顺序匹配，命中即产出「可能的原因」 */
const RULES = [
  {
    id: 'java-version',
    severity: 'fatal',
    title: 'Java 版本不匹配',
    re: /UnsupportedClassVersionError|class file version (\d+)(?:\.(\d+))?|requires Java (\d+)|当前 Java 版本过低|has been compiled by a more recent version/i,
    detail: (m) => `游戏或模组要求的 Java 版本比当前使用的高（日志：${clip(m[0])}）。`,
    suggestion: '在「设置 → Java 运行时」里为这个实例指定更高版本的 Java（1.20.5+ 通常需要 Java 21，1.17–1.20.4 用 Java 17），或打开「自动下载 Java」让 MCLink 自动获取。',
  },
  {
    id: 'out-of-memory',
    severity: 'fatal',
    title: '内存不足（OutOfMemoryError）',
    re: /java\.lang\.OutOfMemoryError|OutOfMemoryError: Java heap space|OutOfMemoryError: Metaspace|GC overhead limit exceeded/i,
    detail: (m) => `Java 堆内存不足，分配的内存无法支撑当前整合包（日志：${clip(m[0])}）。`,
    suggestion: '在「设置 → 性能」把游戏内存调大（大型整合包建议 6–8 GB，且不要超过物理内存的一半），然后重启游戏。若已给足内存仍 OOM，通常是某个模组内存泄漏（如世界生成/区块缓存类模组）。',
  },
  {
    id: 'missing-dependency',
    severity: 'error',
    title: '缺少前置模组',
    re: /Missing or unsupported mandatory dependencies|Mod ID:\s*'?([\w-]+)'?[\s\S]{0,200}?Actual version: '?\[MISSING\]|requires (.+?) which is not installed|Missing dependencies/i,
    detail: (m) => `有模组缺少必需的依赖（日志：${clip(m[0])}）。`,
    suggestion: '在「发现」页重新安装该模组，MCLink 会自动补 required 依赖；若是整合包，删掉实例后重新安装整合包最省事。也可以在日志里搜 "Mod ID:" 找到具体缺哪个前置。',
    supersedes: ['mod-resolution', 'fabric-loader-range'],
  },
  {
    id: 'duplicate-mod',
    severity: 'error',
    title: '模组重复',
    re: /Duplicate mods|Found a duplicate mod|duplicate mod file|already (?:been )?registered/i,
    detail: (m) => `同一个模组存在多个文件（日志：${clip(m[0])}）。`,
    suggestion: '打开实例的 mods 目录，按文件名排序，删掉重复版本的 jar（保留版本号更高的那个）；整合包升级后残留的旧 jar 是最常见来源。',
  },
  {
    id: 'invalid-mod-file',
    severity: 'error',
    title: '无效或不完整的模组文件',
    re: /Mod file .* is not a valid mod file|not a valid mod file|Invalid mod file|zip END header not found|Invalid LOC header|Unexpected end of ZLIB/i,
    detail: (m) => `某个 jar 文件损坏或不是模组（日志：${clip(m[0])}）。`,
    suggestion: '在实例的 mods 目录里找出日志提到的那个文件并删除，然后重新下载安装该模组。下载中断/磁盘写入错误常造成这类损坏。',
  },
  {
    id: 'mixin-failed',
    severity: 'error',
    title: 'Mixin 注入失败（模组冲突）',
    re: /Mixin apply failed|MixinTransformerError|Mixin (?:apply|transformation) failed|Critical injection failure/i,
    detail: (m) => `某个模组的 Mixin 注入失败，通常是两个模组改了同一处代码（日志：${clip(m[0])}）。`,
    suggestion: '按日志里 "Mixin apply failed" 后面出现的模组名，逐个禁用可疑模组排查；同时确认所有模组都是同一游戏版本 + 同一加载器版本。',
  },
  {
    id: 'class-missing',
    severity: 'error',
    title: '缺少类（依赖/版本不匹配）',
    re: /NoClassDefFoundError: ([\w$/]+)|ClassNotFoundException: ([\w$/]+)/i,
    detail: (m) => `运行期找不到类 ${clip(m[1] || m[2] || m[0])}，一般是库缺失或模组与加载器版本不匹配。`,
    suggestion: '如果日志里出现 loadingOverlay / net.minecraft 相关类，说明客户端 jar 没有被正确重映射：删除实例后重新安装最稳妥。否则检查是否缺少该模组的依赖库（前置模组）。',
  },
  {
    id: 'neoforge-client-jar',
    severity: 'fatal',
    title: 'NeoForge 客户端文件不完整',
    re: /net\/minecraft\/client\/gui\/screens\/LoadingOverlay|neoforge-.*-client\.jar|corrupted_installation/i,
    detail: () => 'MCLink 已支持该问题（1.6.1 修复过 NeoForge universal jar 进入 classpath 的问题），但当前实例的客户端文件仍不完整。',
    suggestion: '对实例点「准备文件」重新校验下载；若仍失败，删除实例后重新安装。',
  },
  {
    id: 'graphics',
    severity: 'error',
    title: '显卡 / 图形环境问题',
    re: /EXCEPTION_ACCESS_VIOLATION|GLFW error|Failed to create window|Failed to initialize GLFW|WGL: (?:Failed|The driver)|Pixel format not accelerated/i,
    detail: (m) => `Minecraft 无法正常创建 OpenGL 上下文或显卡驱动崩溃（日志：${clip(m[0])}）。`,
    suggestion: '更新显卡驱动；若是笔记本双显卡，在显卡控制面板里强制 java.exe 使用独立显卡；也确认没有在远程桌面上启动游戏（远程会话下 OpenGL 常不可用）。',
  },
  {
    id: 'mod-resolution',
    severity: 'error',
    title: '模组依赖无法解析',
    re: /ModResolutionException|Incompatible mod set|incompatible mods found|Mod resolution failed|Conflicting mods/i,
    detail: (m) => `整合包内的模组版本互相冲突（日志：${clip(m[0])}）。`,
    suggestion: '查看日志中列出的冲突模组，删掉版本不匹配的那个；或改用整合包作者指定的游戏版本 / 加载器版本重新安装。',
  },
  {
    id: 'fabric-loader-range',
    severity: 'warning',
    title: 'Fabric Loader 版本不满足模组要求',
    re: /requires fabricloader|Incompatible mod set|fabricloader.*>=|requires version of (?:fabric|quilt) loader/i,
    detail: (m) => `有模组要求的加载器版本比当前高（日志：${clip(m[0])}）。`,
    suggestion: '在实例上重新选择更高的加载器版本（或直接删掉实例、用「自动（最新）」重建），MCLink 会自动选满足要求的版本。',
  },
  {
    id: 'optifine-neoforge',
    severity: 'warning',
    title: 'OptiFine 与 NeoForge 不兼容',
    re: /optifine.*neoforge|neoforge.*optifine|OptiFine is not compatible/i,
    detail: () => 'OptiFine 与 NeoForge 同时存在时会互相破坏（MCLink 新建实例时已拦截该组合）。',
    suggestion: 'NeoForge 实例请改用 Embeddium / Sodium 之类的替代光影加载器，不要叠加 OptiFine。',
  },
  {
    id: 'download-failed',
    severity: 'error',
    title: '文件下载失败',
    re: /These libraries failed to download|Failed to download|download failed|SocketTimeoutException|Connect timed out|HttpTimeoutException/i,
    detail: (m) => `启动前/libraries 下载失败，游戏文件不完整（日志：${clip(m[0])}）。`,
    suggestion: '在「设置 → 镜像源」里把模式改成「镜像优先/自动」并点「测速」，或临时切到官方源重试；网络恢复后对实例点「准备文件」重新补齐。',
  },
  {
    id: 'auth-failed',
    severity: 'error',
    title: '登录 / 认证失败',
    re: /AuthenticationException|Invalid credentials|Failed to (?:login|authenticate)|Yggdrasil|authlib/i,
    detail: (m) => `账号认证没有通过（日志：${clip(m[0])}）。`,
    suggestion: '检查「设置 → 账号」里的外置登录地址与账号密码；只用离线登录的话，关掉外置登录开关。',
  },
  {
    id: 'mod-crash-other',
    severity: 'error',
    title: '模组导致游戏崩溃',
    re: /The game crashed whilst|Crash report saved to|Minecraft Crash Report|Description: (?:Ticking|Rendering|Initializing)[\s\S]{0,200}/i,
    detail: (m) => `游戏生成了崩溃报告（日志：${clip(m[0])}）。`,
    suggestion: '打开实例目录下的 crash-reports 文件夹查看完整报告，"Description:" 一行描述了崩在哪个阶段；把报告里的模组堆栈对应模组逐个禁用排查。',
  },
];

function clip(text, max = 220) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/** 从日志中提取涉及的模组名/ID，供界面展示 */
function extractMods(sessionText) {
  const mods = new Map();
  const add = (name, hint) => {
    const key = String(name || '').trim();
    if (!key || key.length > 64) return;
    if (!mods.has(key)) mods.set(key, { name: key, hint });
  };
  for (const m of sessionText.matchAll(/Mod ID:\s*'([^']+)'/g)) add(m[1], '缺少或版本不匹配');
  for (const m of sessionText.matchAll(/Found mod file "([^"]+?\.jar)"/g)) add(m[1], '已加载');
  for (const m of sessionText.matchAll(/\bMixin apply failed[^\n]*?(?:for|in)\s+([\w-]+)/gi)) add(m[1], 'Mixin 注入失败');
  for (const m of sessionText.matchAll(/Skipping \{\} because[\s\S]{0,80}?"([^"]+\.jar)"/g)) add(m[1], '重复');
  return [...mods.values()].slice(0, 12);
}

/**
 * 分析一段日志文本
 * @param {string} text 日志全文
 * @param {{exitCode?:number|null, logPath?:string, instanceId?:string, totalLines?:number}} opts
 */
export function analyzeText(text, opts = {}) {
  const raw = String(text || '');
  const allLines = raw.split(/\r?\n/);
  const session = splitSessions(allLines);
  const baseLine = session.startIndex; // 会话首行在整个文件中的 0 基偏移
  const lines = session.lines;

  // 找第一个"有意义"的错误行：优先高优先级签名
  const priority = [
    'Missing or unsupported mandatory dependencies',
    'UnsupportedClassVersionError',
    'OutOfMemoryError',
    'EXCEPTION_ACCESS_VIOLATION',
    'ModResolutionException',
    'Mixin apply failed',
    'NoClassDefFoundError',
    'The game crashed whilst',
  ];
  let firstError = -1;
  for (const sig of priority) {
    const idx = lines.findIndex((l) => l.includes(sig));
    if (idx >= 0 && (firstError < 0 || idx < firstError)) firstError = idx;
  }
  if (firstError < 0) {
    firstError = lines.findIndex((l) => /Exception|Error:|Throwable|Caused by:|\/ERROR\]/.test(l));
  }

  const exitCode = opts.exitCode === undefined || opts.exitCode === null ? null : Number(opts.exitCode);
  const sessionText = lines.join('\n');

  // 判断这次会话是否真的启动成功过：成功标记之后才出现的致命错误才算崩溃
  const SUCCESS_MARKERS = [
    'Backend library: LWJGL',
    'Sound engine started',
    'Game took',
    'Setting user:',
    'OpenAL initialized',
  ];
  const FATAL_SIGNATURES = [
    'EXCEPTION_ACCESS_VIOLATION',
    'OutOfMemoryError',
    'The game crashed whilst',
    'Minecraft Crash Report',
    'ModResolutionException',
    'Missing or unsupported mandatory dependencies',
    'UnsupportedClassVersionError',
    'A fatal error has been detected',
  ];
  let successIdx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (SUCCESS_MARKERS.some((sig) => lines[i].includes(sig))) successIdx = i;
  }
  let fatalAfterSuccess = -1;
  if (successIdx >= 0) {
    for (let i = successIdx + 1; i < lines.length; i += 1) {
      if (FATAL_SIGNATURES.some((sig) => lines[i].includes(sig))) {
        fatalAfterSuccess = i;
        break;
      }
    }
  }
  const realCrash = successIdx < 0 || fatalAfterSuccess >= 0;

  // 规则匹配
  const causes = [];
  const suppressed = new Set();
  for (const rule of RULES) {
    if (suppressed.has(rule.id)) continue;
    const m = rule.re.exec(sessionText);
    if (!m) continue;
    causes.push({
      id: rule.id,
      severity: rule.severity,
      title: rule.title,
      detail: typeof rule.detail === 'function' ? rule.detail(m) : rule.detail,
      suggestion: rule.suggestion,
    });
    for (const id of rule.supersedes || []) suppressed.add(id);
    if (causes.length >= 6) break;
  }

  const mods = extractMods(sessionText);
  const fatal = causes.some((c) => c.severity === 'fatal');
  const errored = causes.some((c) => c.severity === 'fatal' || c.severity === 'error');
  // 启动成功过、且之后没有致命错误的，视为「正常游玩后关闭」，不再报崩溃
  const crashed =
    realCrash && Boolean(firstError >= 0 || fatal || errored || (exitCode !== null && exitCode !== 0));
  const effectiveCauses = realCrash ? causes : [];

  // 摘录：错误块前 40 行 + 错误块本身 + 后 12 行
  let startLine = 0;
  let endLine = lines.length - 1;
  if (firstError >= 0) {
    const stop = blockEnd(lines, firstError);
    startLine = Math.max(0, firstError - PRE_CONTEXT);
    endLine = Math.min(lines.length - 1, Math.max(stop, firstError) + POST_CONTEXT);
  } else {
    // 没有错误：给最后 80 行作为上下文
    startLine = Math.max(0, lines.length - 80);
    endLine = lines.length - 1;
  }

  const excerptLines = [];
  for (let i = startLine; i <= endLine; i += 1) {
    const lower = lines[i] || '';
    let level = 'normal';
    if (isStackLine(lower)) level = 'stack';
    else if (isErrorLine(lower)) level = 'error';
    else if (isWarnLine(lower)) level = 'warn';
    excerptLines.push({
      n: baseLine + i + 1,
      text: lower,
      level,
      highlight: i >= firstError && firstError >= 0 && i <= blockEnd(lines, firstError),
    });
  }

  let headline;
  if (!realCrash) {
    headline = '游戏启动成功过（进程已结束，未发现致命错误）';
  } else if (exitCode === 0 && !errored) headline = '游戏已正常退出（未发现错误）';
  else if (causes.length) headline = causes[0].title;
  else if (firstError >= 0) headline = '游戏崩溃（未识别的错误）';
  else headline = '没有发现明显的崩溃记录';

  const suggestions = [...new Set(effectiveCauses.map((c) => c.suggestion))];
  if (exitCode !== null && exitCode !== 0 && !suggestions.length) {
    suggestions.push('先点「准备文件」重新校验一次游戏文件，再到「实例 → 日志」里查看完整输出。');
  }

  const rawTail = lines.slice(-RAW_TAIL_LINES).join('\n');

  return {
    available: true,
    instanceId: opts.instanceId || null,
    logPath: opts.logPath || null,
    logSize: opts.logSize || Buffer.byteLength(raw, 'utf8'),
    totalLines: (opts.totalLines || 0) + allLines.length,
    generatedAt: new Date().toISOString(),
    crashed,
    exitCode,
    headline,
    sessionStartLine: session.header ? baseLine + 1 : null,
    sessionVersion: session.version || null,
    excerpt: {
      startLine: baseLine + startLine + 1,
      endLine: baseLine + endLine + 1,
      lines: excerptLines,
    },
    causes: effectiveCauses,
    mods,
    suggestions,
    rawTail,
  };
}

/** 分析实例的最新启动日志 */
export function analyzeInstance(instance, opts = {}) {
  const logPath = opts.logPath || instanceLogPath(instance.id);
  const tail = readTail(logPath);
  if (!tail.text.trim()) {
    return {
      available: false,
      instanceId: instance.id,
      logPath,
      logSize: tail.size,
      generatedAt: new Date().toISOString(),
      crashed: false,
      exitCode: opts.exitCode === undefined ? null : opts.exitCode,
      headline: '没有找到启动日志',
      excerpt: { startLine: 0, endLine: 0, lines: [] },
      causes: [],
      mods: [],
      suggestions: ['先启动一次游戏，MCLink 会记录日志；启动失败后这里会自动分析。'],
      rawTail: '',
    };
  }
  const result = analyzeText(tail.text, {
    exitCode: opts.exitCode,
    logPath,
    instanceId: instance.id,
    logSize: tail.size,
  });
  result.truncated = tail.truncated;
  return result;
}

/** 落盘分析结果（供 GET /api/instances/:id/crash 读取） */
export function saveCrash(instanceId, result) {
  try {
    const file = crashRecordPath(instanceId);
    ensureDir(path.dirname(file));
    fs.writeFileSync(file, JSON.stringify(result, null, 2), 'utf8');
    return file;
  } catch (e) {
    console.warn('[MCLink] 保存崩溃分析失败:', e.message);
    return null;
  }
}

/** 读取上次保存的分析结果 */
export function readCrash(instanceId) {
  try {
    const text = fs.readFileSync(crashRecordPath(instanceId), 'utf8');
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 分析任意日志文件 */
export function analyzeFile(filePath) {
  const tail = readTail(filePath);
  if (!tail.text.trim()) throw new Error(`日志文件不存在或为空：${filePath}`);
  return analyzeText(tail.text, { logPath: filePath, logSize: tail.size });
}
