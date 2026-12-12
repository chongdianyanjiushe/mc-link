// 登录：离线账号 / 外置登录（Yggdrasil，如 LittleSkin / Blessing Skin）
import crypto from 'node:crypto';
import path from 'node:path';

import { getSettings } from './config.js';
import { fetchWithTimeout, getJson } from './http.js';
import { downloadFile } from './downloader.js';
import { ensureDirAsync, fileExists, dataDir } from './util.js';

/** 离线模式 UUID：MD5("OfflinePlayer:<name>") 并设置版本位（3）与变体位 */
export function offlineUuid(name) {
  const hash = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** 把任意用户名整理成合法的 MC 玩家名 */
export function normalizePlayerName(input) {
  let name = String(input ?? '').trim();
  if (!name) return '';
  name = name.replace(/[^\w\u4e00-\u9fff]/g, '');
  if (!name) return '';
  if (name.length > 16) name = name.slice(0, 16);
  return name;
}

/** 离线登录 */
function offlineAuth(options = {}) {
  const settings = (() => {
    try {
      return getSettings();
    } catch {
      return {};
    }
  })();
  const name = normalizePlayerName(options.username || settings.username || 'Steve') || 'Steve';
  return {
    name,
    uuid: offlineUuid(name),
    accessToken: '0',
    userType: 'legacy',
    clientId: '',
    xuid: '',
    authType: 'offline',
  };
}

function normalizeYggdrasilUrl(url) {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '');
}

/**
 * 外置登录（Yggdrasil）。
 * @param {object} options
 * @returns {Promise<object>}
 */
async function yggdrasilAuth(options = {}) {
  const settings = (() => {
    try {
      return getSettings();
    } catch {
      return {};
    }
  })();
  // options.yggdrasil 兼容两种形式：字符串 URL，或 { url, email, password } 对象
  const yggOpt = options.yggdrasil;
  const yggIsObject = yggOpt && typeof yggOpt === 'object';
  const base = normalizeYggdrasilUrl(
    (typeof yggOpt === 'string' ? yggOpt : yggIsObject ? yggOpt.url : '') || options.yggdrasilUrl || settings.yggdrasilUrl
  );
  if (!base) {
    throw new Error('外置登录失败：未配置外置登录服务器地址，请在设置中填写（例如 LittleSkin 的 https://littleskin.cn/api/yggdrasil）');
  }
  const username =
    (yggIsObject ? yggOpt.email : '') || options.username || options.email || settings.yggdrasilEmail;
  const password = (yggIsObject ? yggOpt.password : '') || options.password || settings.yggdrasilPassword;
  if (!username || !password) {
    throw new Error('外置登录失败：缺少账号或密码，请在设置中填写外置登录账号（邮箱）与密码');
  }
  const clientToken = options.clientToken || crypto.randomUUID();

  let res;
  try {
    res = await fetchWithTimeout(`${base}/authserver/authenticate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username,
        password,
        clientToken,
        agent: { name: 'Minecraft', version: 1 },
        requestUser: false,
      }),
      timeout: 20000,
    });
  } catch (err) {
    throw new Error(`外置登录失败：无法连接 ${base}（${err.message}）`);
  }

  const text = await res.text().catch(() => '');
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}

  if (!res.ok) {
    const detail = data?.errorMessage || data?.message || text.slice(0, 200) || `HTTP ${res.status}`;
    throw new Error(`外置登录失败：${detail}（服务器：${base}）`);
  }
  if (!data?.accessToken) {
    throw new Error(`外置登录失败：服务器返回异常（缺少 accessToken），服务器：${base}`);
  }
  const profile = data.selectedProfile;
  if (!profile?.id || !profile?.name) {
    throw new Error('外置登录失败：该账号尚未创建或选择角色（selectedProfile 为空）');
  }
  return {
    name: profile.name,
    uuid: String(profile.id),
    accessToken: data.accessToken,
    userType: 'mojang',
    clientId: '',
    xuid: '',
    authType: 'yggdrasil',
    yggdrasilUrl: base,
  };
}

/**
 * 解析登录信息。
 * @param {object} [options] { authType, username, password, yggdrasil, yggdrasilUrl }
 * @returns {Promise<{name:string, uuid:string, accessToken:string, userType:string, clientId:string, xuid:string}>}
 */
export async function resolveAuth(options = {}) {
  const settings = (() => {
    try {
      return getSettings();
    } catch {
      return {};
    }
  })();
  const authType = String(options.authType || settings.authType || 'offline').toLowerCase();
  if (authType === 'yggdrasil' || authType === 'authlib' || authType === 'external') {
    return yggdrasilAuth(options);
  }
  if (authType !== 'offline') {
    throw new Error(`不支持的登录方式：${authType}（支持 offline / yggdrasil）`);
  }
  return offlineAuth(options);
}

const AUTHLIB_LATEST = 'https://authlib-injector.yushi.moe/artifact/latest.json';

/**
 * 确保 authlib-injector.jar 存在（外置登录启动时需要 -javaagent 注入）。
 * 优先 BMCLAPI Maven，其次 authlib-injector 官方。
 * @param {(message:string)=>void} [onProgress]
 * @returns {Promise<string>} jar 路径
 */
export async function ensureAuthlibInjector(onProgress) {
  const dest = path.join(dataDir(), 'cache', 'authlib-injector.jar');
  if (fileExists(dest)) return dest;
  await ensureDirAsync(path.dirname(dest));

  let version = null;
  try {
    const latest = await getJson(AUTHLIB_LATEST, { timeout: 20000 });
    version = latest?.version || null;
  } catch {
    // 官方接口不可达时尝试从 Maven 元数据取版本
    try {
      const meta = await getJson('https://bmclapi2.bangbang93.com/maven/org/glavo/authlib-injector/maven-metadata.xml', {
        timeout: 20000,
      });
      version = meta?.versioning?.latest || null;
    } catch {}
  }
  if (!version) version = '1.2.5'; // 已知可用版本兜底

  log(onProgress, `正在获取 authlib-injector ${version}…`);
  const sources = [
    `https://bmclapi2.bangbang93.com/maven/org/glavo/authlib-injector/${version}/authlib-injector-${version}.jar`,
    `https://authlib-injector.yushi.moe/artifact/${version}/authlib-injector-${version}.jar`,
    'https://bmclapi2.bangbang93.com/maven/org/glavo/authlib-injector/latest/authlib-injector-latest.jar',
  ];
  const errors = [];
  for (const url of sources) {
    try {
      await downloadFile({ url, dest, onProgress: undefined });
      return dest;
    } catch (err) {
      errors.push(`${url} -> ${String(err.message).split('\n')[0]}`);
    }
  }
  throw new Error(`下载 authlib-injector 失败（外置登录必需）：\n${errors.slice(-3).join('\n')}`);
}

function log(onProgress, message) {
  if (typeof onProgress === 'function') {
    try {
      onProgress(message);
    } catch {}
  }
}

/** 可选：刷新外置登录令牌 */
export async function refreshYggdrasil({ yggdrasilUrl, accessToken, clientToken } = {}) {
  const base = normalizeYggdrasilUrl(yggdrasilUrl);
  if (!base || !accessToken) throw new Error('刷新登录令牌失败：缺少服务器地址或 accessToken');
  let res;
  try {
    res = await fetchWithTimeout(`${base}/authserver/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken, clientToken }),
      timeout: 20000,
    });
  } catch (err) {
    throw new Error(`刷新登录令牌失败：无法连接 ${base}（${err.message}）`);
  }
  const text = await res.text().catch(() => '');
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok || !data?.accessToken) {
    throw new Error(`刷新登录令牌失败：${data?.errorMessage || text.slice(0, 200) || `HTTP ${res.status}`}`);
  }
  return {
    accessToken: data.accessToken,
    uuid: data.selectedProfile?.id || '',
    name: data.selectedProfile?.name || '',
  };
}
