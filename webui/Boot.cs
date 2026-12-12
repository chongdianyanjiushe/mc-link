using System;
using System.Diagnostics;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace MCLink.App
{
    /// <summary>
    /// 启动诊断：写 %LOCALAPPDATA%\MCLink\Logs\app.log；该目录不可写时退回 %TEMP%\MCLink\Logs。
    /// 不依赖当前工作目录（打包后由外部启动器从任意目录拉起），也不假设 %LOCALAPPDATA% 一定可写。
    /// </summary>
    internal static class Boot
    {
        private static readonly object Gate = new();
        private static readonly bool TraceEnabled = Environment.GetEnvironmentVariable("MCLINK_TRACE") == "1";
        private static string? _dir;

        private static string Dir
        {
            get
            {
                if (_dir != null) return _dir;
                lock (Gate)
                {
                    if (_dir != null) return _dir;
                    // 注意：不能无条件写环境变量给出的目录（%LOCALAPPDATA%\MCLink 在受管环境下可能被 ACL 拒绝），
                    // 逐个候选做「建目录 + 写探针文件」双重探测，只选真正可写的目录。
                    var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                    var candidates = new List<string>();
                    if (!string.IsNullOrWhiteSpace(CommandLine.LogDirHint)) candidates.Add(CommandLine.LogDirHint!);
                    if (!string.IsNullOrWhiteSpace(local)) candidates.Add(Path.Combine(local, "MCLink", "Logs"));
                    candidates.Add(Path.Combine(Path.GetTempPath(), "MCLink", "Logs"));
                    candidates.Add(Path.GetTempPath());

                    foreach (var c in candidates)
                    {
                        try
                        {
                            Directory.CreateDirectory(c);
                            var probe = Path.Combine(c, ".probe");
                            File.WriteAllText(probe, "ok");
                            File.Delete(probe);
                            _dir = c;
                            return _dir;
                        }
                        catch
                        {
                            // 尝试下一个候选目录
                        }
                    }
                    _dir = null;
                }
                // 所有候选都写不了：退到进程临时目录（不使用当前工作目录，避免污染启动器的 cwd）
                return _dir ??= Path.GetTempPath();
            }
        }

        public static string LogPath => Path.Combine(Dir, "app.log");

        public static void Init()
        {
            AppDomain.CurrentDomain.UnhandledException += (_, e) =>
            {
                Write("fatal: " + e.ExceptionObject);
                Trace("fatal: " + e.ExceptionObject);
            };
            System.Threading.Tasks.TaskScheduler.UnobservedTaskException += (_, e) =>
            {
                Write("unobserved: " + e.Exception);
                Trace("unobserved: " + e.Exception);
                e.SetObserved();
            };
        }

        public static void Write(string message)
        {
            try
            {
                lock (Gate)
                {
                    File.AppendAllText(LogPath, $"{DateTime.Now:HH:mm:ss.fff} {message}{Environment.NewLine}", Encoding.UTF8);
                }
            }
            catch
            {
                // 诊断失败不影响主流程
            }
        }

        /// <summary>仅在 MCLINK_TRACE=1 时同时输出到 stderr（调试控制台可见）。</summary>
        public static void Trace(string message)
        {
            if (!TraceEnabled) return;
            try
            {
                Console.Error.WriteLine("[mclink] " + message);
            }
            catch
            {
                // 无控制台环境：忽略
            }
        }
    }
}
