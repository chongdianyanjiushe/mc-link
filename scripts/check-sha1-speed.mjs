// 基准：按当前设置下载任意一批小文件（默认取 1.21.1 资源索引前 N 个）
// 用法：node scripts/check-sha1-speed.mjs [N]
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { downloadMany, getDownloadOptions } from '../lib/downloader.js';

const N = Number(process.argv[2] || 150);
const indexFile = process.argv[3] || path.join(import.meta.dirname, '..', 'instances', 'CF__-ATM10-567797', 'assets', 'indexes', '17.json');

const index = JSON.parse(await fsp.readFile(indexFile, 'utf8'));
const hashes = Object.values(index.objects).slice(0, N);
const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'mclink-bench-'));
const tasks = hashes.map((o) => {
  const sub = o.hash.slice(0, 2);
  return {
    url: `https://resources.download.minecraft.net/${sub}/${o.hash}`,
    group: 'minecraft',
    dest: path.join(tmp, sub, o.hash),
    sha1: o.hash,
    size: Number(o.size) || 0,
  };
});
const total = tasks.reduce((n, t) => n + t.size, 0);
console.log(`文件 ${tasks.length} 个，共 ${(total / 1048576).toFixed(1)} MB，并发设置 ${JSON.stringify(getDownloadOptions())}`);

const t0 = Date.now();
await downloadMany(tasks, { warm: true });
const dt = (Date.now() - t0) / 1000;
console.log(`耗时 ${dt.toFixed(1)}s → ${(total / 1048576 / dt).toFixed(2)} MB/s，${(tasks.length / dt).toFixed(1)} 个/s`);
await fsp.rm(tmp, { recursive: true, force: true });
