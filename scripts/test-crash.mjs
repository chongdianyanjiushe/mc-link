import { analyzeText } from '../lib/crash.js';
import fs from 'node:fs';

const sample = `===== 2026-01-01T00:00:00Z 启动实例 abc（版本 1.21.1） =====
java: java.exe
cwd: C:\\x
[Minecraft] loading 499 mods
[main/INFO] preparing
[main/ERROR] [loading.ModSorter/LOADING]: Missing or unsupported mandatory dependencies:
\tMod ID: 'neoforge', Requested by: 'atm', Expected range: '[21.1.265,)', Actual version: '[MISSING]'
\tMod ID: 'minecraft', Requested by: 'atm', Expected range: '[1.21.1,)', Actual version: '[MISSING]'
java.lang.RuntimeException: java.util.NoSuchElementException: No value present
\tat cpw.mods.modlauncher.LaunchServiceHandlerDecorator.launch(LaunchServiceHandlerDecorator.java:39)
\tat cpw.mods.modlauncher.Launcher.run(Launcher.java:69)
Caused by: java.lang.NoClassDefFoundError: net/minecraft/client/gui/screens/LoadingOverlay
\tat cpw.mods.cl.ModuleClassLoader.readerToClass(ModuleClassLoader.java:196)
\tat cpw.mods.cl.ModuleClassLoader.loadClass(ModuleClassLoader.java:216)
[进程退出] 退出码=1 信号=- 时间=2026-01-01T00:01:00Z
`;

const r = analyzeText(sample, { exitCode: 1, logPath: 'C:\\logs\\abc.log' });
console.log('headline:', r.headline);
console.log('crashed:', r.crashed, 'exitCode:', r.exitCode);
console.log('causes:', r.causes.map((c) => `${c.severity}:${c.id}`).join(', '));
console.log('mods:', JSON.stringify(r.mods));
console.log('excerpt range:', r.excerpt.startLine, '-', r.excerpt.endLine, 'lines:', r.excerpt.lines.length);
console.log('levels sample:', r.excerpt.lines.slice(0, 8).map((l) => `${l.n}:${l.level}${l.highlight ? '*' : ''}`).join(' '));
console.log('suggestions:', r.suggestions.length);

// 另一个样本：OOM + 无会话头
const oom = analyzeText('some log\njava.lang.OutOfMemoryError: Java heap space\n\tat a.b(C.java:1)\n', { exitCode: 1 });
console.log('oom headline:', oom.headline, '| causes:', oom.causes.map((c) => c.id).join(','));

// 正常退出
const ok = analyzeText('[main/INFO] Game started\n[main/INFO] Stopping!\n', { exitCode: 0 });
console.log('normal headline:', ok.headline, '| crashed:', ok.crashed);

// 大日志快速检查
const big = 'x\n'.repeat(200000) + 'java.lang.OutOfMemoryError: Java heap space\n';
const t0 = Date.now();
const rb = analyzeText(big, { exitCode: 1 });
console.log('big log lines:', big.split('\n').length, 'parse ms:', Date.now() - t0, 'causes:', rb.causes.map((c) => c.id).join(','));
