// 启动 Minecraft：拼装 JVM/游戏参数、classpath、natives，spawn Java 进程
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { getSettings, logsDir } from './config.js';
import { ensureDir, ensureDirAsync, fileExists, safeName } from './util.js';
import { resolveAuth, ensureAuthlibInjector } from './auth.js';
import { resolveJava } from './java.js';
import { prepareInstance, loaderVersionId } from './mc/install.js';
import {
  getMergedVersion,
  resolveRootVersionId,
  javaMajorOf,
  clientJarPath,
  readInstalledVersion,
} from './mc/version.js';
import {
  matchRules,
  nativeClassifierOf,
  nativeMatchesArch,
  mavenToPath,
  splitArgs,
} from './mc/rules.js';

const LAUNCHER_NAME = 'MCLink';
const LAUNCHER_VERSION = '1.0';
const DEFAULT_MEMORY_MB = 4096;

function settingsSafe() {
  try {
    return getSettings();
  } catch {
    return {};
  }
}

/** 判断某个 library 是否应放进 classpath */
function classpathEntry(instance, library) {
  const classifier = nativeClassifierOf(library);
  if (classifier) {
    // 现代格式 natives：只有与当前架构匹配的那一个需要放到 classpath
    if (!nativeMatchesArch(classifier)) return null;
    const artifact = library?.downloads?.artifact;
    return artifact?.path ? path.join(instance.dir, 'libraries', artifact.path) : null;
  }
  const artifact = library?.downloads?.artifact;
  if (artifact?.path) return path.join(instance.dir, 'libraries', artifact.path);
  if (library?.name) {
    const rel = mavenToPath(library.name);
    if (rel) return path.join(instance.dir, 'libraries', rel);
  }
  return null;
}

/** 是否为 NeoForge 的 universal 模组 jar（net.neoforged:neoforge:<ver>[:universal]） */
function isNeoForgeUniversal(library) {
  const parts = String(library?.name || '').split(':');
  if (parts.length < 3 || parts[0] !== 'net.neoforged' || parts[1] !== 'neoforge') return false;
  return parts.length === 3 || parts[3] === 'universal';
}

/** 组装 classpath（客户端 jar + 全部生效的库，去重保序）
 *
 * 关键：Forge / NeoForge 安装器的处理链会生成一个「合并/重映射后的客户端 jar」
 * （versions/<loaderId>/<loaderId>.jar），它已经包含了原版客户端类，只是名字换成了
 * Mojang mappings。此时必须：
 *   - 用合并 jar 替代原版混淆 jar（否则模块解析冲突：
 *     `Modules _1._21._1 and minecraft export package com.mojang.blaze3d.platform`）
 *   - 原版 jar 里的 resources 仍需要（textures/sounds 等），由 -DignoreList 交给 FML 处理，
 *     不需要进 classpath。
 * Fabric / Quilt / 原版没有合并 jar，行为不变。
 */
export function buildClasspath(instance, mergedVersion, rootVersionId, versionId) {
  const out = [];
  const seen = new Set();
  const push = (p) => {
    if (!p) return;
    const key = process.platform === 'win32' ? p.toLowerCase() : p;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(p);
  };

  const loaderId = versionId || mergedVersion.id;
  const mergedJar = loaderId && loaderId !== rootVersionId ? clientJarPath(instance, loaderId) : null;
  const rootJar = clientJarPath(instance, rootVersionId);
  const useMergedJar = Boolean(mergedJar && fileExists(mergedJar) && (fs.statSync(mergedJar).size || 0) > 1e5);
  // 现代 NeoForge（bootstraplauncher + srg/extra 方案）不用类路径上的客户端 jar：
  // minecraft 模块由 FML 自己从 libraries 里的 client-<ver>-srg.jar / -extra.jar
  // (+ 打了补丁的 -client.jar) 组装；类路径上再放一个 1.21.1.jar 会变成自动模块
  // `_1._21._1`，与 minecraft 模块同时导出 com.mojang.blaze3d.platform，导致
  // `java.lang.module.ResolutionException: Modules _1._21._1 and minecraft export package ...`
  // 旧版 Forge 仍需要 versions/<loaderId>/<loaderId>.jar，所以只对 NeoForge 生效。
  const bootstrapLoader = /bootstraplauncher/i.test(String(mergedVersion.mainClass || ''));
  const neoForgeModern =
    bootstrapLoader && String(instance?.loader?.type || '').toLowerCase() === 'neoforge';
  if (neoForgeModern) {
    // 交给 FML 从 libraryDirectory 装载，不往 classpath 放任何客户端 jar
  } else if (useMergedJar) {
    push(mergedJar);
  } else {
    if (!fileExists(rootJar)) {
      throw new Error(`缺少客户端 jar：${rootJar}\n请先完成版本安装（或检查 versions/${rootVersionId}/${rootVersionId}.jar）`);
    }
    push(rootJar);
  }

  for (const library of mergedVersion.libraries || []) {
    if (!library) continue;
    if (!matchRules(library.rules)) continue;
    // 现代 NeoForge：neoforge universal jar 不能出现在 classpath 上。
    // 它在 MANIFEST 里声明了 FML-System-Mods: neoforge，classpath 上的副本会被
    // BootstrapLauncher 当成 MC-BOOTSTRAP 层的自动模块（module neoforge），
    // 该模块看不到游戏层 minecraft 模块里的类，于是
    // DisplayWindow.updateModuleReads -> Class.forName(NeoForgeLoadingOverlay)
    // 触发 `NoClassDefFoundError: net/minecraft/client/gui/screens/LoadingOverlay`；
    // 同时它会被 FML 视为“已定位”而不再作为 mod 文件加载，导致
    // `Mod ID: 'neoforge' ... Actual version: '[MISSING]'`。
    // 正确做法：只让它通过 -DlibraryDirectory 被 LibraryFinder/PathBasedLocator
    // 当作 mod 文件发现（见 NeoForgeClientLaunchHandler）。
    if (neoForgeModern && isNeoForgeUniversal(library)) continue;
    const entry = classpathEntry(instance, library);
    if (entry) push(entry);
  }
  return out;
}

/** 生成参数占位符映射 */
function buildPlaceholders(instance, versionId, auth, opts) {
  const assetsRoot = path.join(instance.dir, 'assets');
  const nativesDir = path.join(instance.dir, 'versions', opts.rootVersionId, 'natives');
  const width = Number(opts.width) || 854;
  const height = Number(opts.height) || 480;
  return {
    auth_player_name: auth.name,
    version_name: versionId,
    game_directory: instance.dir,
    assets_root: assetsRoot,
    game_assets: path.join(assetsRoot, 'virtual', 'legacy'),
    assets_index_name: opts.assetsIndexName || versionId,
    auth_uuid: auth.uuid,
    auth_access_token: auth.accessToken,
    auth_session: auth.accessToken,
    user_type: auth.userType,
    version_type: opts.versionType || 'release',
    clientid: auth.clientId || '',
    auth_xuid: auth.xuid || '',
    user_properties: '{}',
    natives_directory: nativesDir,
    launcher_name: LAUNCHER_NAME,
    launcher_version: LAUNCHER_VERSION,
    classpath: opts.classpath,
    classpath_separator: process.platform === 'win32' ? ';' : ':',
    library_directory: path.join(instance.dir, 'libraries'),
    resolution_width: String(width),
    resolution_height: String(height),
    quickPlayPath: '',
    quickPlaySingleplayer: '',
    quickPlayMultiplayer: '',
    quickPlayRealms: '',
  };
}

function replacePlaceholders(text, placeholders) {
  if (typeof text !== 'string') return text;
  return text.replace(/\$\{([a-zA-Z0-9_]+)\}/g, (whole, key) => {
    if (Object.prototype.hasOwnProperty.call(placeholders, key)) return String(placeholders[key]);
    return whole;
  });
}

/** 展开 arguments 数组（字符串 / {rules,value}） */
function collectArgumentEntries(entries, features, placeholders) {
  const out = [];
  for (const entry of entries || []) {
    if (typeof entry === 'string') {
      out.push(replacePlaceholders(entry, placeholders));
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    if (!matchRules(entry.rules, features)) continue;
    const value = entry.value;
    if (Array.isArray(value)) {
      for (const v of value) out.push(replacePlaceholders(v, placeholders));
    } else if (typeof value === 'string') {
      out.push(replacePlaceholders(value, placeholders));
    }
  }
  return out;
}

/** 选择要启动的版本号：实例加载器版本（需已安装）优先 */
async function resolveLaunchVersionId(instance) {
  const id = await loaderVersionId(instance);
  const local = readInstalledVersion(instance, id);
  if (!local) {
    throw new Error(
      `找不到已安装的版本 ${id}（versions/${id}/${id}.json）\n请先完成安装：调用 prepareInstance 或启动安装任务`
    );
  }
  return id;
}

/**
 * 拼装启动命令，不启动进程。
 * @param {object} instance { id, name, dir, mcVersion, loader }
 * @param {object} options { username, memoryMB, javaPath, jvmArgs, authType, yggdrasil, width, height, onProgress }
 * @returns {Promise<{java:string, args:string[], cwd:string, versionId:string, mainClass:string, classpath:string[]}>}
 */
export async function buildLaunchCommand(instance, options = {}) {
  if (!instance?.dir) throw new Error('实例缺少游戏目录（dir）');
  const settings = settingsSafe();
  const versionId = await resolveLaunchVersionId(instance);
  const merged = await getMergedVersion(instance, versionId);
  const rootVersionId = await resolveRootVersionId(instance, versionId);

  const javaMajor = javaMajorOf(merged, instance.mcVersion);

  // Java 路径：options.javaPath > settings.javaPath > 已安装/自动下载
  let javaInfo;
  if (options.javaPath) {
    if (!fileExists(options.javaPath)) throw new Error(`指定的 Java 不存在：${options.javaPath}`);
    javaInfo = { path: path.resolve(options.javaPath), major: javaMajor };
  } else if (settings.javaPath && fileExists(settings.javaPath)) {
    javaInfo = { path: path.resolve(settings.javaPath), major: javaMajor };
  } else {
    javaInfo = await resolveJava(javaMajor, options.onProgress);
  }

  const auth = await resolveAuth(options);
  const classpath = buildClasspath(instance, merged, rootVersionId, versionId);
  const cpString = classpath.join(process.platform === 'win32' ? ';' : ':');

  const assetsIndexName = merged.assetIndex?.id || merged.assets || versionId;
  const features = {
    is_demo_user: false,
    has_custom_resolution: Number(options.width) > 0 && Number(options.height) > 0,
    has_quick_plays_support: false,
    is_quick_play_singleplayer: false,
    is_quick_play_multiplayer: false,
    is_quick_play_realms: false,
  };
  const placeholders = buildPlaceholders(instance, versionId, auth, {
    rootVersionId,
    classpath: cpString,
    assetsIndexName,
    versionType: merged.type || 'release',
    width: options.width,
    height: options.height,
  });

  // ---- JVM 参数 ----
  const jvmArgs = [];
  const userMemory = Number(options.memoryMB) > 0 ? Number(options.memoryMB) : Number(settings.memoryMB) || DEFAULT_MEMORY_MB;
  jvmArgs.push(`-Xmx${Math.round(userMemory)}M`);
  jvmArgs.push(`-Xms${Math.max(512, Math.round(userMemory / 2))}M`);

  const modernJvm = Array.isArray(merged.arguments?.jvm) && merged.arguments.jvm.length > 0;
  if (modernJvm) {
    jvmArgs.push(...collectArgumentEntries(merged.arguments.jvm, features, placeholders));
  } else {
    // 旧版本默认 JVM 参数
    jvmArgs.push(`-Djava.library.path=${placeholders.natives_directory}`);
    jvmArgs.push('-cp', cpString);
  }

  // 外置登录：注入 authlib-injector
  const authType = String(options.authType || settings.authType || 'offline').toLowerCase();
  const yggOpt = options.yggdrasil;
  const yggdrasilUrl =
    (typeof yggOpt === 'string' ? yggOpt : yggOpt && typeof yggOpt === 'object' ? yggOpt.url : '') ||
    options.yggdrasilUrl ||
    settings.yggdrasilUrl;
  if (authType === 'yggdrasil' && yggdrasilUrl && options.authlibInjector !== false) {
    const injectorJar =
      typeof options.authlibInjector === 'string' && options.authlibInjector
        ? options.authlibInjector
        : await ensureAuthlibInjector(options.onProgress);
    jvmArgs.push(`-javaagent:${injectorJar}=${String(yggdrasilUrl).replace(/\/+$/, '')}`);
  }

  // 用户自定义 JVM 参数
  const extraJvm = options.jvmArgs;
  if (Array.isArray(extraJvm)) {
    for (const arg of extraJvm) if (arg) jvmArgs.push(String(arg));
  } else if (typeof extraJvm === 'string' && extraJvm.trim()) {
    jvmArgs.push(...splitArgs(extraJvm));
  }

  // ---- 游戏参数 ----
  let gameArgs = [];
  if (Array.isArray(merged.arguments?.game) && merged.arguments.game.length) {
    gameArgs = collectArgumentEntries(merged.arguments.game, features, placeholders);
  } else if (typeof merged.minecraftArguments === 'string' && merged.minecraftArguments.trim()) {
    gameArgs = splitArgs(merged.minecraftArguments).map((a) => replacePlaceholders(a, placeholders));
  } else {
    throw new Error(`版本 ${versionId} 既没有 arguments.game 也没有 minecraftArguments，无法启动`);
  }

  const args = [...jvmArgs, merged.mainClass, ...gameArgs];
  return {
    java: javaInfo.path,
    args,
    cwd: instance.dir,
    versionId,
    mainClass: merged.mainClass,
    classpath,
    javaMajor,
    auth,
  };
}

/** 把日志行回调包装成安全调用 */
function safeLog(onLog, text) {
  if (typeof onLog !== 'function') return;
  try {
    onLog(text);
  } catch {}
}

/**
 * 启动实例（不等待进程结束）。
 * @param {object} instance
 * @param {object} options { username, memoryMB, javaPath, jvmArgs, authType, yggdrasil, onLog, skipPrepare, job }
 * @returns {Promise<{pid:number|undefined, process:import('node:child_process').ChildProcess, logFile:string, versionId:string}>}
 */
export async function launchInstance(instance, options = {}) {
  if (!instance?.dir) throw new Error('实例缺少游戏目录（dir）');
  await ensureDirAsync(instance.dir);

  if (!options.skipPrepare) {
    const prepared = await prepareInstance(instance, { onProgress: options.onProgress, job: options.job });
    if (options.job && typeof options.job.log === 'function') {
      options.job.log(`准备完成：版本 ${prepared.versionId}，Java ${prepared.javaMajor}`);
    }
  }

  const command = await buildLaunchCommand(instance, options);

  const logFile = path.join(logsDir(), `${safeName(instance.id || 'instance', 60)}.log`);
  ensureDir(path.dirname(logFile));
  const stream = fs.createWriteStream(logFile, { flags: 'a' });
  const header =
    `\n===== ${new Date().toISOString()} 启动实例 ${instance.id || ''}（版本 ${command.versionId}） =====\n` +
    `java: ${command.java}\ncwd: ${command.cwd}\n`;
  stream.write(header);

  safeLog(options.onLog, header);

  const child = spawn(command.java, command.args, {
    cwd: command.cwd,
    windowsHide: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const pipe = (source) => {
    if (!source) return;
    source.setEncoding('utf8');
    source.on('data', (chunk) => {
      const text = String(chunk);
      stream.write(text);
      safeLog(options.onLog, text);
    });
  };
  pipe(child.stdout);
  pipe(child.stderr);

  child.on('error', (err) => {
    const line = `\n[启动失败] 无法启动 Java 进程：${err.message}\n`;
    stream.write(line);
    safeLog(options.onLog, line);
    stream.end();
  });
  child.on('exit', (code, signal) => {
    const line = `\n[进程退出] 退出码=${code} 信号=${signal || '-'} 时间=${new Date().toISOString()}\n`;
    stream.write(line);
    safeLog(options.onLog, line);
    stream.end();
    // 退出码非 0 时自动做一次崩溃分析，落盘并记到实例上，界面据此弹「错误分析」
    if (Number(code) !== 0) {
      const finished = new Date().toISOString();
      setTimeout(() => {
        (async () => {
          try {
            const crash = await import('./crash.js');
            const store = await import('./store.js');
            const analysis = crash.analyzeInstance(instance, { exitCode: Number(code) });
            if (analysis?.available) {
              analysis.exitAt = finished;
              crash.saveCrash(instance.id, analysis);
              store.updateInstance(instance.id, {
                lastExit: { code: Number(code), at: finished, headline: analysis.headline },
              });
              console.log(`[MCLink] 崩溃分析完成：${instance.name || instance.id} → ${analysis.headline}`);
            }
          } catch (e) {
            console.warn('[MCLink] 崩溃分析失败:', e.message);
          }
        })();
      }, 600); // 等日志流 flush 完再读
    } else {
      (async () => {
        try {
          const store = await import('./store.js');
          const inst = store.getInstance(instance.id);
          if (inst?.lastExit) store.updateInstance(instance.id, { lastExit: null });
        } catch {}
      })();
    }
  });

  if (options.job && typeof options.job.log === 'function') {
    options.job.log(`已启动 Java 进程（pid=${child.pid}），日志：${logFile}`);
  }

  return { pid: child.pid, process: child, logFile, versionId: command.versionId };
}
