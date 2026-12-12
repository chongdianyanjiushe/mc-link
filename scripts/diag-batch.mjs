// 诊断：连续拉取同一批资源文件，观察每批耗时与失败（定位慢在哪一步）
import { fetchWithTimeout } from '../lib/http.js';
import { candidates } from '../lib/mirrors.js';

const N = Number(process.argv[2] || 40);
const rounds = Number(process.argv[3] || 3);
const sub = '5f'; // 用一个小文件目录即可，只测延迟

const index = JSON.parse(
  await (await import('node:fs/promises')).readFile(
    new URL('../instances/CF__-ATM10-567797/assets/indexes/17.json', import.meta.url),
    'utf8'
  )
);
const objs = Object.values(index.objects).slice(0, 200);

async function tryUrl(url) {
  const t0 = Date.now();
  try {
    const res = await fetchWithTimeout(url, { timeout: 30000 });
    if (!res.ok) {
      await res.body?.cancel();
      return { ok: false, ms: Date.now() - t0, err: 'HTTP ' + res.status };
    }
    let n = 0;
    for await (const c of res.body) n += c.length;
    return { ok: true, ms: Date.now() - t0, bytes: n };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, err: e.name + ': ' + e.message };
  }
}

for (let r = 1; r <= rounds; r++) {
  const batch = objs.slice((r - 1) * N, (r - 1) * N + N);
  const t0 = Date.now();
  const results = await Promise.all(
    batch.map((o) => tryUrl(candidates(`https://resources.download.minecraft.net/${o.hash.slice(0, 2)}/${o.hash}`, 'minecraft')[0]))
  );
  const ok = results.filter((x) => x.ok).length;
  const slow = results.filter((x) => x.ms > 1500).length;
  const errs = results.filter((x) => !x.ok);
  console.log(
    `round ${r}: ${batch.length} 个，成功 ${ok}，>1.5s ${slow}，用时 ${Date.now() - t0}ms，` +
      `平均 ${Math.round(results.reduce((s, x) => s + x.ms, 0) / results.length)}ms` +
      (errs.length ? `，失败 ${errs.length}（${errs[0].err}）` : '')
  );
}
