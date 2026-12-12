// 纯 JS ZIP 读取/解压（支持 store / deflate，供 .mrpack / 资源包解析使用）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ensureDirAsync } from './util.js';

const SIG_EOCD = 0x06054b50;
const SIG_CD = 0x02014b50;
const SIG_LH = 0x04034b50;

function findEOCD(buf) {
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  throw new Error('不是有效的 ZIP 文件（未找到目录结尾）');
}

/** 读取 ZIP 中央目录 */
export function readZipEntries(file) {
  const buf = fs.readFileSync(file);
  const eocd = findEOCD(buf);
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== SIG_CD) throw new Error('ZIP 中央目录损坏');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.push({ name, flags, method, csize, usize, localOff });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { buf, entries };
}

function readEntryData(buf, entry) {
  const lh = entry.localOff;
  if (buf.readUInt32LE(lh) !== SIG_LH) throw new Error(`ZIP 本地头损坏: ${entry.name}`);
  const nameLen = buf.readUInt16LE(lh + 26);
  const extraLen = buf.readUInt16LE(lh + 28);
  const start = lh + 30 + nameLen + extraLen;
  const raw = buf.subarray(start, start + entry.csize);
  if (entry.method === 0) return Buffer.from(raw);
  if (entry.method === 8) return zlib.inflateRawSync(raw);
  throw new Error(`不支持的 ZIP 压缩方式 ${entry.method}: ${entry.name}`);
}

/** 读取 ZIP 内某个文件为 Buffer */
export function readZipFile(file, entryName) {
  const { buf, entries } = readZipEntries(file);
  const entry = entries.find((e) => e.name === entryName);
  if (!entry) return null;
  return readEntryData(buf, entry);
}

/**
 * 扫描 ZIP 内所有 JSON 条目，返回 [{ name, json }]。
 * 用于从安装器 jar 里找 version.json（Forge/NeoForge 的安装包结构不完全固定）。
 */
export function readAllZipJson(file, filter = () => true) {
  const { buf, entries } = readZipEntries(file);
  const out = [];
  for (const entry of entries) {
    if (!/\.json$/i.test(entry.name) || entry.usize > 4 * 1024 * 1024) continue;
    if (!filter(entry.name)) continue;
    try {
      out.push({ name: entry.name, json: JSON.parse(readEntryData(buf, entry).toString('utf8')) });
    } catch {
      /* 忽略损坏条目 */
    }
  }
  return out;
}

/** 读取 ZIP 内 JSON */
export function readZipJson(file, entryName) {
  const data = readZipFile(file, entryName);
  if (!data) return null;
  return JSON.parse(data.toString('utf8'));
}

/** 列出 ZIP 内文件名（统一用 / 分隔，兼容用 \ 打包的 zip） */
export function listZip(file) {
  return readZipEntries(file).entries.map((e) => e.name.replace(/\\/g, '/'));
}

/**
 * 解压 ZIP
 * @param {string} file zip 路径
 * @param {string} destDir 目标目录
 * @param {object} [opts] { prefix?: string, filter?: (name)=>boolean, onProgress?: (done,total)=>void }
 */
export async function extractZip(file, destDir, opts = {}) {
  const { prefix = '', filter = null, onProgress = null } = opts;
  const { buf, entries } = readZipEntries(file);
  const resolvedRoot = path.resolve(destDir);
  const files = entries
    .map((e) => ({ entry: e, name: e.name.replace(/\\/g, '/') }))
    .filter((x) => !x.name.endsWith('/'));
  let done = 0;
  for (const { entry, name } of files) {
    if (prefix && !name.startsWith(prefix)) continue;
    if (filter && !filter(name)) continue;
    const rel = prefix ? name.slice(prefix.length) : name;
    if (!rel) continue;
    const out = path.resolve(destDir, rel);
    if (out !== resolvedRoot && !out.startsWith(resolvedRoot + path.sep)) {
      throw new Error(`ZIP 路径越界: ${entry.name}`);
    }
    const data = readEntryData(buf, entry);
    await ensureDirAsync(path.dirname(out));
    await fs.promises.writeFile(out, data);
    done++;
    if (onProgress) onProgress(done, files.length);
  }
  return { extracted: done, total: files.length };
}
