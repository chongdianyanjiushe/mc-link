// HTTP 辅助：统一 UA、超时、重试、多镜像回退
import { candidates } from './mirrors.js';
import { sleep } from './util.js';

export const USER_AGENT = 'MCLink/1.0 (Modrinth downloader & Minecraft launcher; local app)';

export async function fetchWithTimeout(url, opts = {}) {
  const { timeout = 30000, headers = {}, signal, ...rest } = opts;
  // 合并调用方 signal 与超时 signal（body 读取阶段同样受超时约束）
  const timeoutMs = Number(timeout) > 0 ? Math.round(Number(timeout)) : 0;
  const timeoutSignal = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : null;
  const combined = signal && timeoutSignal ? AbortSignal.any([signal, timeoutSignal]) : signal || timeoutSignal;
  return await fetch(url, {
    redirect: 'follow',
    ...rest,
    headers: { 'User-Agent': USER_AGENT, ...headers },
    signal: combined,
  });
}

/** 单 URL 重试 */
export async function fetchRetry(url, opts = {}) {
  const { retries = 2, retryDelay = 500, ...rest } = opts;
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fetchWithTimeout(url, rest);
    } catch (e) {
      lastErr = e;
      if (i < retries) await sleep(retryDelay * (i + 1));
    }
  }
  throw lastErr;
}

/** 拉取 JSON（单 URL） */
export async function getJson(url, opts = {}) {
  const res = await fetchRetry(url, { timeout: 20000, ...opts });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} ${url}${body ? ` :: ${body.slice(0, 200)}` : ''}`);
  }
  return res.json();
}

/** 按镜像候选列表依次尝试拉取 JSON */
export async function getJsonMirrored(url, group, opts = {}) {
  const urls = candidates(url, group);
  let lastErr;
  for (const u of urls) {
    try {
      return await getJson(u, opts);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error(`无法获取: ${url}`);
}

/** 按镜像候选列表依次尝试获取文本 */
export async function getTextMirrored(url, group, opts = {}) {
  const urls = candidates(url, group);
  let lastErr;
  for (const u of urls) {
    try {
      const res = await fetchRetry(u, { timeout: 20000, ...opts });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${u}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error(`无法获取: ${url}`);
}

/** 下载小文件到内存 */
export async function getBufferMirrored(url, group, opts = {}) {
  const urls = candidates(url, group);
  let lastErr;
  for (const u of urls) {
    try {
      const res = await fetchRetry(u, { timeout: 60000, ...opts });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${u}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error(`无法下载: ${url}`);
}

export function encodeQuery(params = {}) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    u.set(k, String(v));
  }
  return u.toString();
}
