// MCLink 服务入口：静态页面 + JSON API
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { handleApi } from './lib/api.js';
import { loadConfig, getSettings } from './lib/config.js';
import { ROOT, ensureDir, humanBytes } from './lib/util.js';
import { setConcurrency, setFileThreads } from './lib/downloader.js';
import { warmAllLatency } from './lib/mirrors.js';
import * as store from './lib/store.js';

const WEB = path.join(ROOT, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function serveStatic(pathname, res) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.join(WEB, rel);
  const resolved = path.resolve(file);
  if (resolved !== WEB && !resolved.startsWith(WEB + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(resolved, (err, st) => {
    if (err || !st.isFile()) {
      if (rel === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      // 前端 hash 路由，未命中的静态资源返回 index.html 以便直接刷新
      if (!path.extname(rel)) {
        const index = path.join(WEB, 'index.html');
        if (fs.existsSync(index)) {
          res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
          fs.createReadStream(index).pipe(res);
          return;
        }
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    if (await handleApi(req, res, url)) return;
    serveStatic(url.pathname, res);
  } catch (e) {
    if (!res.writableEnded) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: e?.message || String(e) }));
    }
  }
});

function openBrowser(url) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}

function listenWithFallback(startPort) {
  let port = startPort;
  let attempts = 0;
  const tryListen = () => {
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE' && attempts < 20) {
        attempts++;
        port++;
        tryListen();
      } else {
        console.error(`[MCLink] 启动失败: ${err.message}`);
        process.exit(1);
      }
    });
    server.listen(port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${port}`;
      console.log('');
      console.log('  ███╗   ███╗ ██████╗██╗     ██╗███╗   ██╗██╗  ██╗');
      console.log('  ████╗ ████║██╔════╝██║     ██║████╗  ██║██║ ██╔╝');
      console.log('  ██╔████╔██║██║     ██║     ██║██╔██╗ ██║█████╔╝ ');
      console.log('  ██║╚██╔╝██║██║     ██║     ██║██║╚██╗██║██╔═██╗ ');
      console.log('  ██║ ╚═╝ ██║╚██████╗███████╗██║██║ ╚████║██║  ██╗');
      console.log('  ╚═╝     ╚═╝ ╚═════╝╚══════╝╚═╝╚═╝  ╚═══╝╚═╝  ╚═╝');
      console.log('');
      console.log(`  MCLink 已启动：${url}`);
      console.log(`  数据目录：${getSettings().instancesDir}`);
      console.log('  按 Ctrl+C 退出');
      console.log('');
      if (process.env.MCLINK_NO_OPEN !== '1') openBrowser(url);
      // 后台测量各镜像延迟，auto 模式会按实测速度排序
      setTimeout(() => {
        warmAllLatency()
          .then(() => console.log('[MCLink] 镜像测速完成（auto 模式已按延迟排序）'))
          .catch(() => {});
      }, 400);
    });
  };
  tryListen();
}

// 启动前准备
loadConfig();
ensureDir(path.join(ROOT, 'data'));
ensureDir(path.join(ROOT, 'data', 'logs'));
setConcurrency(getSettings().maxConcurrent || 4);
setFileThreads(getSettings().downloadThreads || 4);
try {
  store.loadInstances();
  store.scanInstances();
} catch (e) {
  console.warn('[MCLink] 实例扫描失败:', e.message);
}

const startPort = Number(process.env.MCLINK_PORT || process.env.PORT || 23777);
listenWithFallback(startPort);

process.on('SIGINT', () => {
  console.log('\n[MCLink] 正在退出...');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
});

// 兜底：单个任务/下载里的异常不应该拖垮整个服务（例如实例被删、磁盘被占用）
process.on('unhandledRejection', (err) => {
  console.warn('[MCLink] 未处理的 Promise 异常:', err && (err.stack || err.message || err));
});
process.on('uncaughtException', (err) => {
  console.warn('[MCLink] 未捕获异常:', err && (err.stack || err.message || err));
});
