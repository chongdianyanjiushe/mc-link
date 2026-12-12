using System;
using System.Windows;

namespace MCLink.App
{
    /// <summary>
    /// 程序入口（替代 WPF 自动生成的 Main）：
    /// 1. 第一时间输出启动进度日志，便于排查打包后无控制台环境下的启动失败；
    /// 2. 捕获首次机会异常（含资源字典 / XAML 解析失败）并记录；
    /// 3. 正常创建 Application 并进入消息循环。
    /// 注意：任何异常都不会弹 MessageBox（服务/无界面环境），只写日志。
    /// </summary>
    public static class Program
    {
        [STAThread]
        public static int Main(string[] args)
        {
            var diag = Array.Exists(args, a =>
                string.Equals(a, "--diag", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(a, "--verbose", StringComparison.OrdinalIgnoreCase));

            // 先解析日志目录提示（Boot 的日志目录候选会用到）
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--log-dir", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    CommandLine.LogDirHint = args[i + 1];
                }
            }

            try
            {
                Boot.Init();
                Boot.Trace("main: " + string.Join(" ", args));

                AppDomain.CurrentDomain.FirstChanceException += (_, e) =>
                {
                    if (diag) Boot.Trace("first-chance: " + e.Exception.GetType().Name + ": " + e.Exception.Message + Environment.NewLine + e.Exception.StackTrace);
                };

                var app = new App();
                Boot.Trace("app created");
                app.InitializeComponent();
                Boot.Trace("app initialized");
                var code = app.Run();
                Boot.Trace("app exited " + code);
                return code;
            }
            catch (Exception ex)
            {
                Boot.Write("startup failed: " + ex);
                Boot.Trace("startup failed: " + ex);
                return 3;
            }
        }
    }
}
