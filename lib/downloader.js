// 下载器：多镜像回退、断点续传、并发控制、SHA1 校验、进度上报
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { candidates, recordHostResult } from './mirrors.js';
import { fetchWithTimeout, USER_AGENT } from './http.js';
import { ensureDirAsync, sha1File, sleep } from './util.js';

/* ---------------- 并发控制 ---------------- */
let maxConcurrent = 4;
let activeCount = 0;
const waiters = [];

export function setConcurrency(n) {
  maxConcurrent = Math.max(1, Math.min(32, Number(n) || 4));
  while (activeCount < maxConcurrent && waiters.length) {
    activeCount++;
    waiters.shift()();
  }
}

export function getConcurrency() {
  return { max: maxConcurrent, active: activeCount, waiting: waiters.length };
}

function acquire() {
  if (activeCount < maxConcurrent) {
    activeCount++;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiters.push(() => resolve()));
}

function release() {
  activeCount = Math.max(0, activeCount - 1);
  const next = waiters.shift();
  if (next) {
    activeCount++;
    next();
  }
}

/** 判断已存在文件是否可复用（sha1 或大小校验） */
async function isValidFile(dest, sha1, size) {
  try {
    const st = await fsp.stat(dest);
    if (!st.isFile()) return false;
    if (size && st.size !== size) return false;
    if (sha1) {
      const actual = await sha1File(dest);
      return actual.toLowerCase() === String(sha1).toLowerCase();
    }
    return st.size > 0 || size === 0;
  } catch {
    return false;
  }
}

function parseContentRange(header) {
  // bytes 100-199/2000
  const m = /bytes\s+(\d+)-(\d+)\/(\d+|\*)/i.exec(header || '');
  if (!m) return null;
  return { start: Number(m[1]), end: Number(m[2]), total: m[3] === '*' ? null : Number(m[3]) };
}

/* ---------------- 单文件分片多线程下载 ---------------- */
const SEGMENT_MIN = 4 * 1024 * 1024; // 4MB 以上才分片
const SMALL_FILE_CONCURRENCY = 8; // 海量小文件（资源/库）时的并发上限；官方 CDN 在高并发下响应明显变慢
let fileThreads = 4;

export function setFileThreads(n) {
  fileThreads = Math.max(1, Math.min(16, Number(n) || 4));
}

export function getFileThreads() {
  return fileThreads;
}

export function getDownloadOptions() {
  return { concurrency: maxConcurrent, fileThreads };
}

/** 探测服务器是否支持 Range，并返回文件总大小 */
async function probeRange(url, signal) {
  const tryGet = async () => {
    const res = await fetchWithTimeout(url, {
      headers: { Range: 'bytes=0-0' },
      timeout: 15000,
      signal,
    });
    try {
      if (res.status !== 206) return null;
      const cr = parseContentRange(res.headers.get('content-range'));
      if (!cr?.total) return null;
      return { total: cr.total };
    } finally {
      try {
        await res.body?.cancel();
      } catch {}
    }
  };
  try {
    const head = await fetchWithTimeout(url, { method: 'HEAD', timeout: 15000, signal });
    if (head.ok) {
      const total = Number(head.headers.get('content-length') || 0);
      if (total > 0) {
        const probe = await tryGet();
        if (probe) return probe;
      }
    }
  } catch {}
  return tryGet().catch(() => null);
}

/** 下载单个分片（失败自动换镜像/重试） */
async function downloadPart(urls, part, { onBytes, signal }) {
  const expected = part.end - part.start + 1;
  const errors = [];
  for (const url of urls) {
    for (let attempt = 0; attempt <= 2; attempt++) {
      if (signal?.aborted) throw new Error('已取消');
      await acquire();
      const ctrl = new AbortController();
      const onAbort = () => ctrl.abort(new Error('已取消'));
      signal?.addEventListener('abort', onAbort, { once: true });
      // 超时 = 头顶（收到响应前）+ 数据传输时间；停滞看门狗在收到响应后才开始计时，
      // 避免镜像迟迟不返回响应头时永远卡住（曾出现 21 分钟无进展）
      const timeoutMs = Math.round(Math.min(120000 + expected / 2000, 30 * 60 * 1000));
      const connectTimer = setTimeout(() => ctrl.abort(new Error('分片请求无响应（120 秒）')), 120000);
      let stalled = false;
      let lastDataAt = Date.now();
      let watchdog = null;
      const startWatchdog = () => {
        if (watchdog) return;
        lastDataAt = Date.now();
        watchdog = setInterval(() => {
          if (Date.now() - lastDataAt > 45000) {
            stalled = true;
            ctrl.abort(new Error('分片下载停滞（45 秒无数据）'));
          }
        }, 5000);
      };
      let timer = null;
      const cleanup = () => {
        clearTimeout(connectTimer);
        if (timer) clearTimeout(timer);
        if (watchdog) clearInterval(watchdog);
        signal?.removeEventListener('abort', onAbort);
      };
      const startedAt = Date.now();
      let bodyStart = 0;
      try {
        const res = await fetchWithTimeout(url, {
          headers: { Range: `bytes=${part.start}-${part.end}` },
          signal: ctrl.signal,
          timeout: timeoutMs,
        });
        clearTimeout(connectTimer);
        if (res.status !== 206) {
          try {
            await res.body?.cancel();
          } catch {}
          throw new Error(`分片请求返回 ${res.status}`);
        }
        timer = setTimeout(() => ctrl.abort(new Error('分片下载超时')), timeoutMs);
        bodyStart = Date.now();
        startWatchdog();
        const body = Readable.fromWeb(res.body);
        const out = fs.createWriteStream(part.file, { flags: 'w' });
        let done = 0;
        let lastReport = 0;
        body.on('data', (chunk) => {
          done += chunk.length;
          lastDataAt = Date.now();
          const now = Date.now();
          if (now - lastReport > 150) {
            lastReport = now;
            onBytes(done);
          }
        });
        try {
          await pipeline(body, out);
        } catch (e) {
          cleanup();
          throw stalled ? new Error('分片下载停滞（45 秒无数据），换源重试') : e;
        }
        const partMs = Date.now() - bodyStart;
        cleanup();
        if (done !== expected) throw new Error(`分片大小不符（${done}/${expected}）`);
        recordHostResult(url, { ok: true, ms: Date.now() - startedAt - partMs, slow: partMs > 8000 });
        onBytes(done);
        return true;
      } catch (e) {
        cleanup();
        recordHostResult(url, { ok: false });
        errors.push(`${url} -> ${e.message}`);
        if (signal?.aborted) throw new Error('已取消');
        if (attempt < 2) await sleep(500 * (attempt + 1));
      } finally {
        release();
      }
    }
  }
  throw new Error(`分片下载失败（已尝试 ${urls.length} 个源）:\n${errors.slice(-4).join('\n')}`);
}

/**
 * 尝试分片多线程下载；不支持 Range 或文件太小时返回 null 由调用方回退单连接
 */
async function segmentedDownloadFile(urls, dest, { size, sha1, onProgress, signal, job }) {
  if (fileThreads <= 1) return null;

  let total = 0;
  for (const url of urls) {
    const info = await probeRange(url, signal);
    if (info?.total) {
      total = info.total;
      break;
    }
  }
  if (!total) return null;
  if (size && total !== size) return null; // 大小不一致时不冒险分片
  if (total < SEGMENT_MIN) return null;

  const threadCount = Math.max(1, Math.min(fileThreads, Math.ceil(total / (2 * 1024 * 1024))));
  if (threadCount < 2) return null;

  const chunkSize = Math.ceil(total / threadCount);
  const parts = [];
  for (let i = 0; i < threadCount; i++) {
    const start = i * chunkSize;
    const end = Math.min(total - 1, start + chunkSize - 1);
    if (start > end) break;
    parts.push({ i, start, end, file: `${dest}.seg${i}` });
  }
  if (parts.length < 2) return null;

  const prev = new Array(parts.length).fill(0);
  let doneBytes = 0;
  const reportPart = (idx, done) => {
    if (done <= prev[idx]) return;
    const delta = done - prev[idx];
    prev[idx] = done;
    doneBytes += delta;
    if (job) job.addBytes(delta);
    if (onProgress) onProgress(doneBytes, total);
    if (job) job.setMessage(`分片下载 ${parts.length} 线程 · ${Math.round((doneBytes / total) * 100)}%`);
  };

  try {
    await Promise.all(parts.map((p) => downloadPart(urls, p, { onBytes: (d) => reportPart(p.i, d), signal })));

    // 合并分片
    const merged = `${dest}.merging`;
    // 目标目录可能在上传/删除实例时消失，合并前先确保目录存在，避免流 error 崩掉进程
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    const out = fs.createWriteStream(merged, { flags: 'w' });
    let outError = null;
    out.on('error', (err) => {
      outError = err;
    });
    try {
      for (const p of parts) {
        if (outError) throw outError;
        const st = await fsp.stat(p.file);
        if (st.size !== p.end - p.start + 1) throw new Error('分片文件大小校验失败');
        await new Promise((resolve, reject) => {
          const rs = fs.createReadStream(p.file);
          rs.on('error', reject);
          rs.on('end', resolve);
          rs.pipe(out, { end: false });
        });
      }
    } finally {
      await new Promise((resolve, reject) => {
        out.end((err) => (err ? reject(err) : resolve()));
      });
    }
    if (outError) throw outError;

    if (sha1) {
      const actual = await sha1File(merged);
      if (actual.toLowerCase() !== String(sha1).toLowerCase()) {
        await fsp.rm(merged, { force: true });
        throw new Error('SHA1 校验失败');
      }
    }
    await fsp.rename(merged, dest);
  } finally {
    for (const p of parts) {
      try {
        await fsp.rm(p.file, { force: true });
      } catch {}
    }
  }

  return { path: dest, skipped: false, size: total, segmented: true, threads: parts.length };
}

/**
 * 下载单个文件
 * @param {object} opts
 * @param {string} opts.url 官方 URL（会自动展开镜像候选）
 * @param {string} [opts.group] 镜像分组，如 'modrinthCdn' / 'minecraft'
 * @param {string} opts.dest 目标文件
 * @param {string} [opts.sha1] 期望 SHA1
 * @param {number} [opts.size] 期望大小
 * @param {(done:number,total:number)=>void} [opts.onProgress]
 * @param {AbortSignal} [opts.signal]
 * @param {object} [opts.job] 任务对象（可选，自动累计进度）
 * @returns {Promise<{path:string, skipped:boolean, size:number}>}
 */
export async function downloadFile(opts) {
  const { url, group = null, dest, sha1 = null, size = 0, onProgress, signal, job = null, retries = 2 } = opts;
  if (!url) throw new Error('缺少下载地址');
  if (!dest) throw new Error('缺少目标路径');

  await ensureDirAsync(path.dirname(dest));

  if (await isValidFile(dest, sha1, size)) {
    if (job && size) job.addBytes(size);
    if (onProgress) onProgress(size || 0, size || 0);
    return { path: dest, skipped: true, size };
  }

  const urls = group ? candidates(url, group) : [url];
  // 调用方可补充备用地址（如 CurseForge 的 edge/mediafilez 两个 CDN 域名）
  for (const alt of opts.alternates || []) {
    if (alt && !urls.includes(alt)) urls.push(alt);
  }
  const tmp = `${dest}.part`;
  const errors = [];

  // 大文件优先尝试分片多线程（4 线程并发 Range 请求）
  if (fileThreads > 1 && (!size || size >= SEGMENT_MIN)) {
    const seg = await segmentedDownloadFile(urls, dest, { size, sha1, onProgress, signal, job });
    if (seg) return seg;
  }

  await acquire();
  try {
    for (const rawUrl of urls) {
      for (let attempt = 0; attempt <= retries; attempt++) {
        if (signal?.aborted) throw new Error('已取消');
        let currentUrl = rawUrl;
        try {
          // 断点续传：存在 .part 时尝试 Range
          let have = 0;
          try {
            const st = await fsp.stat(tmp);
            have = st.size;
          } catch {}
          if (size && have > size) {
            await fsp.rm(tmp, { force: true });
            have = 0;
          }

          const headers = { 'User-Agent': USER_AGENT };
          if (have > 0) headers.Range = `bytes=${have}-`;

          const ctrl = new AbortController();
          const onAbort = () => ctrl.abort(new Error('已取消'));
          signal?.addEventListener('abort', onAbort, { once: true });
          // 总体超时：基础 60s + 按体积放宽（覆盖 header + body 全程）
          const timeoutMs = Math.round(Math.min(60000 + (size || 0) / 2000, 30 * 60 * 1000));
          // 连接阶段超时（拿不到响应头就换源），body 阶段另用总体超时 + 停滞检测
          const connectTimer = setTimeout(() => ctrl.abort(new Error('请求无响应（120 秒）')), 120000);
          let stalled = false;
          let lastDataAt = Date.now();
          let timer = null;
          let watchdog = null;
          const startBodyTimers = () => {
            clearTimeout(connectTimer);
            timer = setTimeout(() => ctrl.abort(new Error('下载超时')), timeoutMs);
            lastDataAt = Date.now();
            // 停滞检测：45 秒没有收到任何数据就中止，避免 body 卡死
            watchdog = setInterval(() => {
              if (Date.now() - lastDataAt > 45000) {
                stalled = true;
                ctrl.abort(new Error('下载停滞（45 秒无数据）'));
              }
            }, 5000);
          };
          const cleanup = () => {
            clearTimeout(connectTimer);
            if (timer) clearTimeout(timer);
            if (watchdog) clearInterval(watchdog);
            signal?.removeEventListener('abort', onAbort);
          };

          let res;
          try {
            res = await fetchWithTimeout(currentUrl, {
              signal: ctrl.signal,
              headers,
              timeout: timeoutMs,
            });
          } catch (e) {
            cleanup();
            throw e;
          }
          startBodyTimers();

          if (res.status === 416) {
            // 已经下载完但 sha 不对
            await fsp.rm(tmp, { force: true });
            cleanup();
            throw new Error('下载内容不完整（416）');
          }
          if (!res.ok) {
            cleanup();
            throw new Error(`HTTP ${res.status}`);
          }

          let start = have;
          if (have > 0 && res.status !== 206) start = 0; // 服务器不支持续传，重下
          if (have === 0 && res.status === 206) {
            const cr = parseContentRange(res.headers.get('content-range'));
            start = cr?.start ?? 0;
          }

          const contentLength = Number(res.headers.get('content-length') || 0);
          const total = start + contentLength || size || 0;
          let done = start;
          if (onProgress) onProgress(done, total);

          const body = Readable.fromWeb(res.body);
          const out = fs.createWriteStream(tmp, { flags: start > 0 ? 'r+' : 'w', start });
          // r+ 需要已存在且定位到 start
          if (start > 0 && (await fsp.stat(tmp).catch(() => null)) === null) {
            out.destroy();
            cleanup();
            throw new Error('续传文件丢失');
          }
          const bodyStartAt = Date.now();
          let lastTick = 0;
          let maxReported = 0;
          const reportBytes = (bytes) => {
            if (!job) return;
            if (bytes > maxReported) {
              job.addBytes(bytes - maxReported);
              maxReported = bytes;
            }
          };
          body.on('data', (chunk) => {
            done += chunk.length;
            const now = Date.now();
            lastDataAt = now;
            reportBytes(done);
            if (now - lastTick > 150) {
              lastTick = now;
              if (onProgress) onProgress(done, total || done);
              if (job) job.setMessage(`下载中 ${currentUrl.split('/').slice(-1)[0]}`);
            }
          });
          try {
            await pipeline(body, out);
          } catch (e) {
            cleanup();
            throw e;
          }
          if (onProgress) onProgress(done, total || done);
          recordHostResult(currentUrl, { ok: true, ms: Date.now() - bodyStartAt, slow: Date.now() - bodyStartAt > 8000 });

          cleanup();

          // 校验
          if (size && (await fsp.stat(tmp)).size !== size) {
            throw new Error('文件大小不匹配');
          }
          if (sha1) {
            const actual = await sha1File(tmp);
            if (actual.toLowerCase() !== String(sha1).toLowerCase()) {
              await fsp.rm(tmp, { force: true });
              throw new Error('SHA1 校验失败');
            }
          }
          if (job && size) {
            // 之前 addBytes 已累计，避免重复
          }
          await fsp.rename(tmp, dest);
          return { path: dest, skipped: false, size: (await fsp.stat(dest)).size };
        } catch (err) {
          recordHostResult(currentUrl, { ok: false });
          errors.push(`${currentUrl} -> ${err.message}`);
          if (signal?.aborted) throw new Error('已取消');
          if (attempt < retries) await sleep(600 * (attempt + 1));
        }
      }
    }
  } finally {
    release();
  }

  throw new Error(`下载失败（已尝试 ${urls.length} 个源）:\n${errors.slice(-6).join('\n')}`);
}

/**
 * 批量下载（并发 + 汇总进度）
 * @param {Array<{url:string, group?:string, dest:string, sha1?:string, size?:number}>} tasks
 * @param {{concurrency?:number, job?:object, onProgress?:(done:number,total:number)=>void, label?:string}} options
 */
export async function downloadMany(tasks, options = {}) {
  const {
    concurrency = maxConcurrent,
    job = null,
    onProgress,
    onFileDone,
    tolerateErrors = false,
    warm = false,
  } = options;
  if (!tasks.length) return { total: 0, skipped: 0, results: [], errorCount: 0 };
  if (concurrency) setConcurrency(concurrency);

  // 大量小文件（如 3888 个资源文件）时 4 个并发只能跑到几百 KB/s；
  // 这类任务体积小、单个耗时短，适当提高并发才不会让安装阶段变成 10+ 分钟
  const totalBytes = tasks.reduce((n, t) => n + (t.size || 0), 0);
  const avgSize = totalBytes / tasks.length;
  if (warm && avgSize < 2 * 1024 * 1024) setConcurrency(Math.max(concurrency, SMALL_FILE_CONCURRENCY));

  const totalFiles = tasks.length;
  if (job) {
    job.addTotal(totalBytes);
    job.setFileProgress(0, totalFiles);
  }

  let index = 0;
  let doneFiles = 0;
  let skipped = 0;
  let firstErr = null;
  let localDone = 0;
  const results = new Array(tasks.length).fill(null);
  const failures = [];

  const report = (chunkBytes) => {
    localDone += chunkBytes;
    if (onProgress) onProgress(localDone, totalBytes);
  };

  const worker = async () => {
    while (index < tasks.length) {
      if (firstErr) return;
      const i = index++;
      const t = tasks[i];
      try {
        const res = await downloadFile({
          ...t,
          job: null,
          onProgress: (done) => {
            // 只上报增长量；镜像重试导致进度回退时不回退全局进度
            if (!t._last) t._last = 0;
            if (done > t._last) {
              const delta = done - t._last;
              t._last = done;
              report(delta);
              if (job) job.addBytes(delta);
            }
          },
        });
        if (res.skipped) skipped++;
        else if (t.size) {
          // 已通过 onProgress 上报；若服务器未给 content-length 则补齐
          const reported = t._last || 0;
          if (reported < t.size) {
            const rest = t.size - reported;
            report(rest);
            if (job) job.addBytes(rest);
          }
        }
        doneFiles++;
        if (job) job.setFileProgress(doneFiles, totalFiles);
        results[i] = { ...res, dest: t.dest };
        if (onFileDone) onFileDone(t, res);
      } catch (e) {
        if (tolerateErrors) {
          // 容错模式：记录失败文件并继续，让整合包其余内容尽量装上
          results[i] = { ok: false, error: e.message, dest: t.dest };
          failures.push({ task: t, error: e.message });
          if (job) job.log(`失败: ${path.basename(t.dest)} — ${e.message}`);
          if (concurrency) setConcurrency(concurrency);
          continue;
        }
        firstErr = e;
        if (job) job.log(`失败: ${path.basename(t.dest)} — ${e.message}`);
        return;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  if (firstErr) throw firstErr;
  if (tolerateErrors) {
    const failedBytes = failures.reduce((n, f) => n + (f.task?.size || 0), 0);
    const doneBytes = tasks.reduce((n, t) => n + Math.max(0, t._last || 0), 0);
    const missing = totalBytes - doneBytes;
    if (job && missing > 0) job.addBytes(missing);
    return { total: totalFiles, skipped, results, errorCount: failures.length, failures, failedBytes };
  }
  return { total: totalFiles, skipped, results, errorCount: 0 };
}
