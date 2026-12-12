using System;
using System.Collections.Generic;
using System.Globalization;

namespace MCLink.App.Services
{
    /// <summary>命令行参数解析：--url / --window-width / --window-height / --screenshot / --view / --no-cache</summary>
    public sealed class StartupOptions
    {
        public string BaseUrl { get; private set; } = "http://127.0.0.1:23777";
        public double WindowWidth { get; private set; } = 1440;
        public double WindowHeight { get; private set; } = 920;
        public string? ScreenshotPath { get; private set; }
        public string? InitialView { get; private set; }
        public int ScreenshotDelayMs { get; private set; } = 4000;
        public bool DebugMode { get; private set; }

        /// <summary>--web：不显示原生窗口，直接在默认浏览器里打开 BaseUrl（兼容旧网页版前端）。</summary>
        public bool OpenWeb { get; private set; }

        /// <summary>--diag：把启动/截图过程写入 %TEMP%\MCLink\Logs\app.log（可回退）。</summary>
        public bool Diag { get; private set; }

        /// <summary>--log-dir：强制诊断日志目录（便于自动化测试收集）。</summary>
        public string? LogDir { get; private set; }

        /// <summary>--view-y：截图前把当前视图向下滚动指定像素（用于检查长页面）。</summary>
        public double ScrollY { get; private set; }

        /// <summary>--dialog：截图前打开指定对话框（create=新建实例 / detail=详情抽屉 / logs=实例日志）。</summary>
        public string? Dialog { get; private set; }

        /// <summary>--discover-type：发现页初始选中的内容类型 tab（mod/modpack/resourcepack/shader/datapack/world/vanilla）。</summary>
        public string? DiscoverType { get; private set; }

        public static StartupOptions Parse(string[] args)
        {
            var o = new StartupOptions();

            // 1) 环境变量
            var envUrl = Environment.GetEnvironmentVariable("MCLINK_URL");
            if (!string.IsNullOrWhiteSpace(envUrl)) o.BaseUrl = ApiClient.NormalizeBase(envUrl);

            int envW = IntEnv("MCLINK_WINDOW_WIDTH");
            int envH = IntEnv("MCLINK_WINDOW_HEIGHT");
            var envShot = Environment.GetEnvironmentVariable("MCLINK_SCREENSHOT");
            if (envW > 0) o.WindowWidth = envW;
            if (envH > 0) o.WindowHeight = envH;
            if (!string.IsNullOrWhiteSpace(envShot)) o.ScreenshotPath = envShot;

            // 2) 命令行覆盖
            for (int i = 0; i < args.Length; i++)
            {
                var a = args[i];
                string? Next() => i + 1 < args.Length ? args[++i] : null;
                switch (a.TrimStart('-').ToLowerInvariant())
                {
                    case "url":
                    case "base-url":
                        var u = Next();
                        if (!string.IsNullOrWhiteSpace(u)) o.BaseUrl = ApiClient.NormalizeBase(u);
                        break;
                    case "window-width":
                    case "width":
                        if (double.TryParse(Next(), NumberStyles.Float, CultureInfo.InvariantCulture, out var w) && w >= 640) o.WindowWidth = w;
                        break;
                    case "window-height":
                    case "height":
                        if (double.TryParse(Next(), NumberStyles.Float, CultureInfo.InvariantCulture, out var h) && h >= 480) o.WindowHeight = h;
                        break;
                    case "screenshot":
                        o.ScreenshotPath = Next();
                        break;
                    case "screenshot-delay":
                        if (int.TryParse(Next(), out var d) && d >= 0) o.ScreenshotDelayMs = d;
                        break;
                    case "view":
                    case "page":
                        o.InitialView = Next();
                        break;
                    case "debug":
                        o.DebugMode = true;
                        break;
                    case "diag":
                    case "verbose":
                        o.Diag = true;
                        break;
                    case "log-dir":
                        o.LogDir = Next();
                        break;
                    case "view-y":
                        if (double.TryParse(Next(), NumberStyles.Float, CultureInfo.InvariantCulture, out var sy) && sy >= 0) o.ScrollY = sy;
                        break;
                    case "dialog":
                        o.Dialog = Next();
                        break;
                    case "discover-type":
                    case "content-type":
                        o.DiscoverType = Next();
                        break;
                    case "web":
                    case "browser":
                        o.OpenWeb = true;
                        break;
                }
            }
            return o;
        }

        private static int IntEnv(string name)
            => int.TryParse(Environment.GetEnvironmentVariable(name), out var v) ? v : 0;
    }
}
