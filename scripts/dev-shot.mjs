#!/usr/bin/env node
// 开发辅助：用无头 Chrome + CDP 截图（验证前端页面）
// 用法：node scripts/dev-shot.mjs <urlPath> <输出png> [等待毫秒]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const urlPath = process.argv[2] || '/';
const outFile = path.resolve(process.argv[3] || '.test/shot.png');
const waitMs = Number(process.argv[4] || 4000);
const BASE = process.env.MCLINK_BASE || 'http://127.0.0.1:23777';
const PORT = 19333 + Math.floor(Math.random() * 500);

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const chromePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!chromePath) {
  console.error('未找到 Chrome / Edge');
  process.exit(1);
}

fs.mkdirSync(path.dirname(outFile), { recursive: true });
const userDataDir = path.join(os.tmpdir(), `mclink-shot-${Date.now()}`);

const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--mute-audio',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ],
  { stdio: 'ignore', windowsHide: true }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(200);
  }
  throw new Error('无法连接 Chrome DevTools');
}

const wsUrl = await getWsUrl();
const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});

let msgId = 0;
const pending = new Map();
const consoleErrors = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(msg.params?.exceptionDetails?.exception?.description || 'exception');
  } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  } else if (msg.method === 'Page.javascriptDialogOpening') {
    // 自动关闭弹窗，避免卡住
    ws.send(JSON.stringify({ id: ++msgId, method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
  }
};

function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: BASE + urlPath });
await sleep(waitMs);

const preEval = process.argv[5];
if (preEval) {
  const r = await send('Runtime.evaluate', { expression: preEval, awaitPromise: true, returnByValue: true });
  if (r?.result?.value !== undefined) console.log('eval:', JSON.stringify(r.result.value).slice(0, 300));
  await sleep(1500);
}

const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
fs.writeFileSync(outFile, Buffer.from(data, 'base64'));

if (consoleErrors.length) {
  console.log('页面控制台错误：');
  for (const e of consoleErrors.slice(0, 10)) console.log('  -', String(e).slice(0, 400));
} else {
  console.log('无页面控制台错误');
}
console.log(`screenshot: ${outFile}`);
console.log(`title: ${(await send('Runtime.evaluate', { expression: 'document.title' })).result.value}`);

ws.close();
chrome.kill();
try {
  fs.rmSync(userDataDir, { recursive: true, force: true });
} catch {}
process.exit(0);
