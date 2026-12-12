#!/usr/bin/env node
// MCLink 端到端冒烟测试：对已启动的服务执行核心流程
// 用法： node scripts/e2e.mjs            （默认 http://127.0.0.1:23777）
//        MCLINK_BASE=http://127.0.0.1:23778 node scripts/e2e.mjs
//        SLOW=1 node scripts/e2e.mjs      （额外测试整合包安装，约 30MB 下载）
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.MCLINK_BASE || 'http://127.0.0.1:23777';
let passed = 0;
let failed = 0;
const failures = [];

function ok(name, detail = '') {
  passed++;
  console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ''}`);
}
function bad(name, err) {
  failed++;
  failures.push(`${name}: ${err}`);
  console.log(`  ✗ ${name} — ${err}`);
}
async function check(name, fn) {
  try {
    const r = await fn();
    ok(name, r === undefined ? '' : String(r).slice(0, 120));
    return r;
  } catch (e) {
    bad(name, e.message);
    return null;
  }
}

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

async function waitJob(jobId, timeoutMs = 300000) {
  const start = Date.now();
  let last = '';
  while (Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 500));
    const { job } = await api(`/api/jobs/${jobId}`);
    const line = `${job.status} ${job.progress}% ${job.doneBytesText}/${job.totalBytesText} ${job.speedText}`;
    if (line !== last) {
      process.stdout.write(`      · ${job.status} ${job.progress.toFixed(1)}% ${job.doneBytesText}/${job.totalBytesText} ${job.speedText}\n`);
      last = line;
    }
    if (job.status === 'done') return job;
    if (job.status === 'error') throw new Error(job.error || '任务失败');
    if (job.status === 'cancelled') throw new Error('任务被取消');
  }
  throw new Error('任务超时');
}

console.log(`\nMCLink 冒烟测试 @ ${BASE}\n`);

const health = await check('健康检查', async () => {
  const h = await api('/api/health');
  if (!h.ok) throw new Error('ok !== true');
  return `v${h.version}`;
});

await check('标签接口', async () => {
  const t = await api('/api/tags');
  if (!t.gameVersions?.length) throw new Error('无游戏版本');
  return `${t.gameVersions.length} 个版本 / ${t.loaders.length} 个加载器 / ${t.categories.length} 个分类`;
});

const search = await check('搜索 Sodium', async () => {
  const s = await api('/api/search?type=mod&q=sodium&limit=5');
  if (!s.hits?.length) throw new Error('无结果');
  return `${s.total} 条结果`;
});

let sodiumVersionId = null;
await check('项目详情 + 版本列表', async () => {
  const id = search?.hits?.[0]?.projectId || 'AANobbMI';
  const p = await api(`/api/project/${id}`);
  const vs = await api(`/api/project/${id}/versions?gameVersion=1.20.1&loader=fabric`);
  if (!p.project?.title) throw new Error('项目详情为空');
  if (!vs.length) throw new Error('无 1.20.1 fabric 版本');
  sodiumVersionId = vs[0].id;
  return `${p.project.title} / ${vs[0].versionNumber}`;
});

await check('下载单个版本到本地库', async () => {
  if (!sodiumVersionId) throw new Error('缺少版本 ID');
  const { jobId } = await api('/api/download/version', {
    method: 'POST',
    body: JSON.stringify({ versionId: sodiumVersionId, target: 'library' }),
  });
  const job = await waitJob(jobId, 120000);
  if (!job.doneBytes) throw new Error('未下载任何数据');
  return `${job.doneBytesText} / ${job.totalFiles} 个文件`;
});

const instance = await check('创建实例', async () => {
  const r = await api('/api/instances', {
    method: 'POST',
    body: JSON.stringify({ name: 'E2E 测试实例', mcVersion: '1.20.1', loader: { type: 'fabric', version: '0.16.9' } }),
  });
  return r.instance;
});

await check('列出实例', async () => {
  const r = await api('/api/instances');
  if (!r.instances.some((i) => i.id === instance.id)) throw new Error('新建实例不在列表中');
  return `${r.instances.length} 个实例`;
});

await check('安装模组（含依赖）到实例', async () => {
  const s = await api('/api/search?type=mod&q=sodium+extra&limit=1');
  const pid = s.hits[0].projectId;
  const vs = await api(`/api/project/${pid}/versions?gameVersion=1.20.1&loader=fabric`);
  const { jobId } = await api(`/api/instances/${instance.id}/install-mod`, {
    method: 'POST',
    body: JSON.stringify({ versionId: vs[0].id, projectId: pid }),
  });
  const job = await waitJob(jobId, 180000);
  const contents = await api(`/api/instances/${instance.id}/contents`);
  if (!contents.mods.some((m) => m.name.toLowerCase().includes('sodium-extra'))) throw new Error('mods 目录中没有 Sodium Extra');
  return `${contents.mods.length} 个模组`;
});

await check('读取实例文件列表', async () => {
  const c = await api(`/api/instances/${instance.id}/contents`);
  if (!Array.isArray(c.mods)) throw new Error('返回结构异常');
  return `${c.mods.length} mods / ${c.resourcepacks.length} resourcepacks`;
});

if (process.env.SLOW === '1') {
  await check('安装整合包（Fabulously Optimized）', async () => {
    const vs = await api('/api/project/1KVo5zza/versions?gameVersion=1.20.1&loader=fabric');
    const { jobId } = await api('/api/modpacks/install', {
      method: 'POST',
      body: JSON.stringify({ versionId: vs[0].id, projectId: '1KVo5zza', name: 'E2E 整合包实例' }),
    });
    const job = await waitJob(jobId, 600000);
    if (!job.doneFiles) throw new Error('没有安装文件');
    return `${job.doneFiles} 个文件`;
  });
}

await check('错误分析：实例日志', async () => {
  // 先给测试实例写一份合成崩溃日志（等价于真实启动失败产生的日志结构），
  // 这样这条检查验证的是「读日志 → 解析 → 落盘」的完整链路，而不是空日志兜底。
  const dataRoot = process.env.MCLINK_DATA || path.join(process.cwd(), 'data');
  const logPath = path.join(dataRoot, 'logs', `${instance.id}.log`);
  await fs.promises.mkdir(path.dirname(logPath), { recursive: true });
  await fs.promises.writeFile(
    logPath,
    [
      `===== 2026-01-01T00:00:00.000Z 启动实例 ${instance.id}（版本 1.20.1-fabric0.16.9） =====`,
      'java: C:\\Java\\bin\\java.exe',
      'cwd: C:\\demo',
      '[09:41:03] [main/INFO]  Loading 214 mods:',
      '[09:41:03] [main/INFO]   - sodium-0.jar',
      '[09:41:05] [main/INFO]  Searching for mods...',
      '[09:41:06] [main/INFO]  Found 214 mods, 198 dependencies',
      '[09:41:07] [main/ERROR] [loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:',
      "\tMod ID: 'indium', Requested by: 'sodium-extra', Expected range: '[1.0.30,)', Actual version: '[MISSING]'",
      'java.lang.RuntimeException: java.lang.RuntimeException: Mod resolution failed',
      '\tat net.fabricmc.loader.impl.FormattedException.ofLocalized(FormattedException.java:63)',
      '\tat net.fabricmc.loader.impl.launch.knot.Knot.init(Knot.java:148)',
      'Caused by: net.fabricmc.loader.impl.discovery.ModResolutionException: Mod resolution encountered an incompatible mod set!',
      '[进程退出] 退出码=1 信号=- 时间=2026-01-01T00:01:00.000Z',
    ].join('\n'),
    'utf8',
  );

  const r = await api(`/api/instances/${instance.id}/analyze`, { method: 'POST', body: JSON.stringify({ exitCode: 1 }) });
  if (r.instanceId !== instance.id) throw new Error('instanceId 不匹配');
  if (!r.excerpt || !Array.isArray(r.excerpt.lines)) throw new Error('excerpt 结构异常');
  if (r.crashed !== true) throw new Error('未识别为崩溃: ' + r.headline);
  if (!r.causes.length) throw new Error('没有给出原因');
  if (!r.excerpt.lines.some((l) => l.level === 'error')) throw new Error('摘录里没有 error 行');
  const saved = await api(`/api/instances/${instance.id}/crash`);
  if (!saved.available) throw new Error('分析结果没有落盘');
  return `${r.headline} / ${r.causes.length} 条原因 / 摘录 ${r.excerpt.lines.length} 行`;
});

await check('删除测试实例', async () => {
  await api(`/api/instances/${instance.id}`, { method: 'DELETE' });
  const r = await api('/api/instances');
  if (r.instances.some((i) => i.id === instance.id)) throw new Error('实例仍然存在');
  return 'ok';
});

await check('设置 / 镜像源', async () => {
  const s = await api('/api/settings');
  if (!Object.keys(s.mirrors).length) throw new Error('镜像配置为空');
  return `${Object.keys(s.mirrors).length} 个镜像分组 / Java ${s.java.length} 个`;
});

await check('本地 .mrpack 导入接口（参数校验）', async () => {
  const r = await fetch(BASE + '/api/modpacks/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  const text = await r.text();
  if (r.ok) throw new Error('空路径不应成功');
  if (!/路径/.test(text)) throw new Error('错误提示异常: ' + text.slice(0, 120));
  return '缺少路径时正确报错';
});

await check('错误分析：任意日志文本', async () => {
  const sample = [
    '===== 2026-01-01T00:00:00Z 启动实例 demo（版本 1.20.1） =====',
    'java: java.exe',
    'cwd: C:\\demo',
    '[main/ERROR] Missing or unsupported mandatory dependencies:',
    "\tMod ID: 'sodium', Requested by: 'iris'",
    'java.lang.NoClassDefFoundError: net/minecraft/class_123',
    '\tat a.b(C.java:1)',
    '[进程退出] 退出码=1 信号=- 时间=x',
  ].join('\n');
  const r = await api('/api/crash/analyze', { method: 'POST', body: JSON.stringify({ text: sample }) });
  if (!r.available) throw new Error('available=false');
  if (r.crashed !== true) throw new Error('未识别为崩溃');
  if (!r.causes.length) throw new Error('没有给出原因');
  if (!r.excerpt.lines.length) throw new Error('日志摘录为空');
  return `${r.causes.length} 条原因 / 摘录 ${r.excerpt.lines.length} 行`;
});

await check('主题设置持久化', async () => {
  const before = await api('/api/settings');
  const old = before.settings.theme || {};
  await api('/api/settings', {
    method: 'PUT',
    body: JSON.stringify({ theme: { preset: 'custom', accent: '#66CCFF', background: '#101820', surface: '#182430' } }),
  });
  const mid = await api('/api/settings');
  if (mid.settings.theme.accent !== '#66CCFF') throw new Error('自定义颜色未保存: ' + JSON.stringify(mid.settings.theme));
  await api('/api/settings', { method: 'PUT', body: JSON.stringify({ theme: old }) });
  return `preset=${mid.settings.theme.preset} accent=${mid.settings.theme.accent}`;
});
await check('静态页面', async () => {
  const res = await fetch(BASE + '/');
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!/MCLink/i.test(text)) throw new Error('页面内容异常');
  return `${(text.length / 1024).toFixed(1)} KB`;
});

console.log(`\n结果：${passed} 通过，${failed} 失败`);
if (failed) {
  console.log('失败项：');
  for (const f of failures) console.log('  -', f);
  process.exit(1);
}
console.log('全部通过 ✅\n');
