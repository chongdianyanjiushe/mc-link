// 诊断：逐个测试资源的下载速度，找出慢 URL / 慢镜像
import { fetchWithTimeout } from '../lib/http.js';
import { candidates } from '../lib/mirrors.js';

const hashes = process.argv.slice(2);
if (!hashes.length) {
  console.error('用法: node scripts/diag-asset.mjs <hash> [hash...]');
  process.exit(1);
}

async function timeOne(url) {
  const t0 = Date.now();
  try {
    const res = await fetchWithTimeout(url, { timeout: 60000 });
    if (!res.ok) {
      await res.body?.cancel();
      return { url, status: res.status, ms: Date.now() - t0, bytes: 0 };
    }
    let bytes = 0;
    for await (const chunk of res.body) bytes += chunk.length;
    return { url, status: res.status, ms: Date.now() - t0, bytes };
  } catch (e) {
    return { url, status: 'ERR ' + e.name + ' ' + e.message, ms: Date.now() - t0, bytes: 0 };
  }
}

for (const hash of hashes) {
  const sub = hash.slice(0, 2);
  const url = `https://resources.download.minecraft.net/${sub}/${hash}`;
  const urls = candidates(url, 'minecraft');
  console.log(`\n== ${hash} （候选 ${urls.length} 个）`);
  for (const u of urls) {
    const r = await timeOne(u);
    const mbps = r.bytes ? (r.bytes / 1048576 / (r.ms / 1000)).toFixed(2) : '-';
    console.log(`  ${String(r.status).padEnd(6)} ${String(r.ms).padStart(6)}ms ${String(r.bytes).padStart(9)}B ${mbps.padStart(6)}MB/s  ${u}`);
  }
}
