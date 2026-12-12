import { analyzeText } from '../lib/crash.js';

const header = '===== 2026-01-02T00:00:00Z 启动实例 abc（版本 1.21.1） =====\njava: java.exe\ncwd: C:\\x\n';

// 1) 真正崩溃：启动前失败
const preStart = `${header}[main/INFO] loading\n[main/ERROR] Missing or unsupported mandatory dependencies:\n\tMod ID: 'neoforge'\njava.lang.NoClassDefFoundError: net/minecraft/client/gui/screens/LoadingOverlay\n\tat x.y(Z.java:1)\n[进程退出] 退出码=1 信号=- 时间=x\n`;

// 2) 启动成功后用户关闭（日志里有可忽略的类缺失告警）
const playedThenQuit = `${header}[main/INFO] probe NoClassDefFoundError: optional/Thing (recovered)\n[Render thread/INFO] Backend library: LWJGL version 3.3.3\n[Render thread/INFO] Sound engine started\n[Render thread/INFO] Game took 95.5s to start\n[main/INFO] Stopping!\n[进程退出] 退出码=1 信号=- 时间=x\n`;

// 3) 玩了一会儿之后显卡崩了
const crashWhilePlaying = `${header}[Render thread/INFO] Backend library: LWJGL version 3.3.3\n[Render thread/INFO] Sound engine started\n[Render thread/INFO] Game took 40s to start\n[Render thread/WARN] playing...\n# A fatal error has been detected by the Java Runtime Environment:\n#  EXCEPTION_ACCESS_VIOLATION (0xc0000005)\n[进程退出] 退出码=1 信号=- 时间=x\n`;

const cases = [
  ['启动前崩溃', preStart, 1],
  ['启动成功后关闭', playedThenQuit, 1],
  ['游玩中显卡崩溃', crashWhilePlaying, 1],
];

for (const [label, text, code] of cases) {
  const r = analyzeText(text, { exitCode: code });
  console.log(`--- ${label} ---`);
  console.log('  headline:', r.headline);
  console.log('  crashed:', r.crashed, '| causes:', r.causes.map((c) => c.id).join(',') || '(none)');
  console.log('  excerpt:', r.excerpt.lines.length, 'lines, levels:', r.excerpt.lines.map((l) => l.level[0]).join(''));
}
