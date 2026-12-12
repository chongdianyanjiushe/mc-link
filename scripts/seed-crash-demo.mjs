// 生成一个「崩溃演示」实例 + 真实感崩溃日志，便于调试错误分析界面
import fs from 'node:fs';
import path from 'node:path';
import { dataDir, ensureDir } from '../lib/util.js';

const BASE = process.env.MCLINK_BASE || 'http://127.0.0.1:23777';

async function api(p, opts = {}) {
  const res = await fetch(BASE + p, {
    ...opts,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...(opts.headers || {}) },
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw new Error(`${res.status} ${data?.error || text.slice(0, 200)}`);
  return data;
}

const instances = await api('/api/instances');
let demo = (instances.instances || []).find((i) => i.name === '崩溃演示');
if (!demo) {
  const created = await api('/api/instances', {
    method: 'POST',
    body: JSON.stringify({ name: '崩溃演示', mcVersion: '1.20.1', loader: { type: 'fabric', version: '0.16.9' } }),
  });
  demo = created.instance;
  console.log('已创建实例：', demo.id);
} else {
  console.log('复用实例：', demo.id);
}

const info = (ts, thread, msg) => `[${ts}] [${thread}/INFO] ${msg}`;
const warn = (ts, thread, msg) => `[${ts}] [${thread}/WARN] ${msg}`;
const err = (ts, thread, msg) => `[${ts}] [${thread}/ERROR] ${msg}`;

const lines = [];
lines.push(`===== ${new Date().toISOString()} 启动实例 ${demo.id}（版本 1.20.1-fabric0.16.9） =====`);
lines.push('java: C:\\Program Files\\Java\\jdk-17\\bin\\java.exe');
lines.push(`cwd: ${demo.dir}`);
lines.push(info('09:41:02', 'main', 'Fabric Loader 0.16.9 (0.16.9)'));
lines.push(info('09:41:02', 'main', 'Loading 214 mods:'));
for (let i = 0; i < 26; i += 1) {
  lines.push(info('09:41:03', 'main', `  - ${['sodium', 'iris', 'lithium', 'ferritecore', 'architectury', 'cloth-config', 'fabric-api', 'modmenu', 'jei', 'create', 'botania', 'mekanism'][i % 12]}-${i}.jar`));
}
lines.push(info('09:41:05', 'main', 'Searching for mods...'));
lines.push(info('09:41:06', 'main', 'Found 214 mods, 198 dependencies'));
lines.push(info('09:41:07', 'main', 'Loading Minecraft 1.20.1 with Fabric Loader 0.16.9'));
lines.push(warn('09:41:08', 'main', 'Mod resolution completed, but 1 mod has an unresolved dependency'));
lines.push(err('09:41:09', 'main', '[loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:'));
lines.push("\tMod ID: 'indium', Requested by: 'sodium-extra', Expected range: '[1.0.30,)', Actual version: '[MISSING]'");
lines.push("\tMod ID: 'fabric-rendering-fluids-v1', Requested by: 'create-fabric', Expected range: '[*]', Actual version: '[MISSING]'");
lines.push('java.lang.RuntimeException: java.lang.RuntimeException: Mod resolution failed');
lines.push('\tat net.fabricmc.loader.impl.FormattedException.ofLocalized(FormattedException.java:63)');
lines.push('\tat net.fabricmc.loader.impl.FabricLoaderImpl.load(FabricLoaderImpl.java:194)');
lines.push('\tat net.fabricmc.loader.impl.launch.knot.Knot.init(Knot.java:148)');
lines.push('\tat net.fabricmc.loader.impl.launch.knot.Knot.launch(Knot.java:68)');
lines.push('Caused by: java.lang.RuntimeException: Mod resolution failed');
lines.push('\tat net.fabricmc.loader.impl.discovery.ModSorter.sort(ModSorter.java:96)');
lines.push('\tat net.fabricmc.loader.impl.discovery.ModDiscoverer.discoverMods(ModDiscoverer.java:182)');
lines.push('\t... 12 more');
lines.push('Caused by: net.fabricmc.loader.impl.discovery.ModResolutionException: Mod resolution encountered an incompatible mod set!');
lines.push('\tA potential solution has been determined:');
lines.push('\t\t - Install indium, version 1.0.30 or later.');
lines.push('\t\t - Install fabric-rendering-fluids-v1, version 1.0.20 or later.');
lines.push('\tat net.fabricmc.loader.impl.discovery.ModSorter.sort(ModSorter.java:88)');
lines.push('\t... 14 more');
lines.push(`[进程退出] 退出码=1 信号=- 时间=${new Date().toISOString()}`);

const logPath = path.join(dataDir(), 'logs', `${demo.id}.log`);
ensureDir(path.dirname(logPath));
fs.writeFileSync(logPath, lines.join('\n') + '\n', 'utf8');
console.log('已写入演示日志：', logPath, fs.statSync(logPath).size, 'bytes');

const analysis = await api(`/api/instances/${demo.id}/analyze`, {
  method: 'POST',
  body: JSON.stringify({ exitCode: 1 }),
});
console.log('分析结果：', analysis.headline);
console.log('  causes:', analysis.causes.map((c) => `${c.severity}:${c.title}`).join(' | '));
console.log('  excerpt:', analysis.excerpt.startLine, '-', analysis.excerpt.endLine, analysis.excerpt.lines.length, '行');
const saved = await api(`/api/instances/${demo.id}/crash`);
console.log('落盘记录：available =', saved.available, '| exitCode =', saved.exitCode);
