using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;

namespace MCLink.App
{
    /// <summary>应用启动：解析 --url/--screenshot 等参数，创建主窗口，启动轮询。</summary>
    public partial class App : Application
    {
        public static Services.StartupOptions Options { get; private set; } = new();

        /// <summary>主窗口引用（Application.Window 在某些宿主下可能为 null，故单独缓存）。</summary>
        public static Views.MainWindow? Shell { get; private set; }

        /// <summary>启动诊断日志（--diag 时写 %LOCALAPPDATA%\MCLink\Logs\app.log），打包后无控制台可查。</summary>
        internal static void Diag(string message)
        {
            if (!Options.Diag) return;
            Boot.Write(message);
        }

        /// <summary>诊断用：列出前若干个非透明背景元素（含解析后的画刷颜色）。</summary>
        private static string DescribeBackgrounds(DependencyObject root, int depth)
        {
            var sb = new System.Text.StringBuilder();
            void Walk(DependencyObject d)
            {
                if (sb.Length > 1200) return;
                var type = d.GetType().Name;
                string info = "";
                if (d is Panel p && p.Background is { } pb) info += $" Panel.Background={Describe(pb)}";
                if (d is Border bd && bd.Background is { } bb) info += $" Border.Background={Describe(bb)}";
                if (d is Control c && c.Background is { } cb) info += $" Control.Background={Describe(cb)}";
                if (d is Control c2 && c2.Foreground is { } cf) info += $" Foreground={Describe(cf)}";
                if (info.Length > 0) sb.Append('[').Append(type).Append(info).Append(']');
                int n = VisualTreeHelper.GetChildrenCount(d);
                for (int i = 0; i < n; i++) Walk(VisualTreeHelper.GetChild(d, i));
            }
            Walk(root);
            return sb.ToString();
        }

        private static string Describe(System.Windows.Media.Brush b) => b switch
        {
            System.Windows.Media.SolidColorBrush s => s.Color.ToString(),
            System.Windows.Media.GradientBrush g => $"grad({g.GradientStops[0].Color}..{g.GradientStops[g.GradientStops.Count - 1].Color})",
            _ => b.GetType().Name,
        };

        protected override void OnStartup(StartupEventArgs e)
        {
            base.OnStartup(e);

            Boot.Trace("OnStartup begin");
            Options = Services.StartupOptions.Parse(e.Args);
            Boot.Trace("options parsed " + Options.BaseUrl);
            Diag("start args=" + string.Join(" ", e.Args));

            // --web：不显示原生窗口，直接用默认浏览器打开后端页面（保留旧的网页前端入口）
            if (Options.OpenWeb)
            {
                try
                {
                    System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(Options.BaseUrl + "/")
                    {
                        UseShellExecute = true,
                    });
                }
                catch
                {
                    // 无浏览器/被拦截时静默退出，不弹窗
                }
                Shutdown(0);
                return;
            }

            DispatcherUnhandledException += OnUnhandledException;
            AppDomain.CurrentDomain.UnhandledException += (_, args) =>
            {
                Diag("fatal: " + args.ExceptionObject);
            };

            var state = new Services.AppState(Options.BaseUrl, AssemblyVersion());
            Boot.Trace("state created");
            Resources["AppState"] = state;

            // 建窗口之前先套上次保存的主题（桌面端缓存），避免先闪一帧默认绿色再跳到用户主题
            try
            {
                var cached = Services.ThemeService.LoadCached();
                if (cached != null)
                {
                    Services.ThemeService.Apply(cached, animate: false);
                    Boot.Trace("theme cached " + cached.Preset);
                }
            }
            catch (Exception ex)
            {
                Diag("theme cache failed: " + ex.Message);
            }

            Shell = new Views.MainWindow();
            Boot.Trace("window created");
            if (Options.Diag)
            {
                foreach (var k in new[] { "BgBrush", "PageBrush", "CardBrush", "TextBrush", "SidebarBrush", "NavActiveBrush", "SurfaceBrush" })
                {
                    var b = Application.Current.TryFindResource(k);
                    string d = b switch
                    {
                        System.Windows.Media.SolidColorBrush s => $"solid {s.Color} frozen={s.IsFrozen}",
                        System.Windows.Media.GradientBrush g => $"gradient {g.GradientStops[0].Color}..{g.GradientStops[g.GradientStops.Count - 1].Color} frozen={g.IsFrozen}",
                        null => "NULL",
                        _ => b.GetType().Name,
                    };
                    Diag($"theme probe {k} = {d}");
                }
                Shell.Loaded += (_, _) => Diag("tree " + DescribeBackgrounds(Shell, 0));
            }
            Shell.Width = Options.WindowWidth;
            Shell.Height = Options.WindowHeight;
            Diag($"window {Options.WindowWidth}x{Options.WindowHeight}");
            Shell.Show();
            Diag("shown");
            Boot.Trace("window shown");

            state.Start();
            Boot.Trace("state started");

            if (!string.IsNullOrWhiteSpace(Options.InitialView))
            {
                Shell.NavigateTo(Options.InitialView!);
                Diag("view " + Options.InitialView);
            }

            if (!string.IsNullOrWhiteSpace(Options.ScreenshotPath))
            {
                ScheduleScreenshot(Options.ScreenshotPath!);
            }
        }

        /// <summary>
        /// 延时后把主窗口渲染成 PNG 并退出。
        /// 先在 Background 优先级上排空一次渲染，再 Capture，避免截到未布局完的空白帧。
        /// </summary>
        private void ScheduleScreenshot(string path)
        {
            Diag("screenshot scheduled: " + path);
            var timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(Math.Max(800, Options.ScreenshotDelayMs)) };
            timer.Tick += async (_, _) =>
            {
                timer.Stop();
                try
                {
                    // 先重复排空渲染队列，让图片/布局全部落到视觉树上（无窗口消息循环时 Background 优先级即可驱动渲染）
                    for (int i = 0; i < 6; i++)
                    {
                        await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.Background);
                        await System.Threading.Tasks.Task.Delay(120);
                    }
                    if (Options.ScrollY > 0 && Shell?.Host is not null)
                    {
                        Shell.Host.ScrollCurrentView(Options.ScrollY);
                        await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.Background);
                    }
                    Diag("capturing");
                    var target = ScreenshotTarget();
                    for (int i = 0; i < 2; i++)
                    {
                        await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.Background);
                        target.UpdateLayout();
                    }
                    // 新打开的窗口需要几次真正的渲染帧，TextBox 内部的可视化（TextBoxView）才会把文字画出来，
                    // 否则截图里的输入框只有边框、文字是空的。
                    for (int i = 0; i < 12; i++)
                    {
                        await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.Render);
                        await System.Threading.Tasks.Task.Delay(150);
                    }
                    // 截图前把焦点放到普通按钮上：避免 TextBox 处于焦点态（光标闪烁等）干扰对比
                    if (target is Views.CreateInstanceDialog && target.FindName("CreateButton") is UIElement btn)
                    {
                        btn.Focus();
                        await Dispatcher.InvokeAsync(() => { }, DispatcherPriority.Render);
                    }
                    Screenshot.Capture(target, path);
                    Diag("captured");
                    Shutdown(0);
                }
                catch (Exception ex)
                {
                    Diag("capture failed: " + ex);
                    try
                    {
                        System.IO.File.WriteAllText(path + ".error.txt", ex.ToString());
                    }
                    catch
                    {
                        // 忽略写日志失败
                    }
                    Shutdown(2);
                }
            };
            timer.Start();
        }

        /// <summary>
        /// --dialog create|detail|logs：截图前打开对应窗口，并把截图目标切到该窗口。
        /// --dialog 不带值时只裁主窗口里的遮罩层（用于验证模态观感）。
        /// </summary>
        private Window ScreenshotTarget()
        {
            var name = (Options.Dialog ?? "").Trim().ToLowerInvariant();
            if (name.Length == 0) return Shell!;
            Window? dlg = null;
            try
            {
                switch (name)
                {
                    case "create":
                        dlg = new Views.CreateInstanceDialog("1.20.1") { Owner = Shell };
                        break;
                    case "detail":
                        dlg = Shell!.Host?.CreateDemoDetail();
                        break;
                    case "logs":
                        dlg = new Views.InstanceLogsDialog(Services.AppState.Current.Instances.FirstOrDefault()) { Owner = Shell };
                        break;
                    case "crash":
                        // 优先用「崩溃演示」实例，其次任何带 lastExit 的实例，最后退回第一个实例
                        var crashTarget = Services.AppState.Current.Instances.FirstOrDefault(i => i.Name == "崩溃演示")
                                          ?? Services.AppState.Current.Instances.FirstOrDefault(i => i.LastExit != null)
                                          ?? Services.AppState.Current.Instances.FirstOrDefault();
                        dlg = crashTarget != null
                            ? new Views.CrashDialog(crashTarget) { Owner = Shell }
                            : new Views.CrashDialog("粘贴日志分析") { Owner = Shell };
                        break;
                    case "crash-paste":
                        dlg = new Views.CrashDialog("粘贴日志分析") { Owner = Shell };
                        break;
                }
            }
            catch (Exception ex)
            {
                Diag("dialog failed: " + ex);
            }
            if (dlg == null) return Shell!;
            // 截图模式：跳过淡入动画（无消息循环时动画时钟推进不完整，会截到半透明帧）
            dlg.BeginAnimation(Window.OpacityProperty, null);
            dlg.Opacity = 1;
            dlg.Show();

            // 无消息循环的渲染间隙里，TextBox 的文本渲染要等一次布局；把对话框内部真正挂到视觉树上再排空几次
            dlg.Dispatcher.Invoke(() => { }, DispatcherPriority.Loaded);
            dlg.UpdateLayout();
            dlg.Dispatcher.Invoke(() => { }, DispatcherPriority.Render);
            dlg.Dispatcher.Invoke(() => { }, DispatcherPriority.Background);

            // 关键：Show() 之后只是排了布局队列，此时立刻渲染会拿到还没完成为第一次布局的视觉树
            // （新建实例对话框的字段默认值会在下一次布局前刷新掉）。这里强制同步完成一次布局。
            dlg.UpdateLayout();
            return dlg;
        }

        private void OnUnhandledException(object sender, DispatcherUnhandledExceptionEventArgs e)
        {
            e.Handled = true;
            Diag("ui exception: " + e.Exception);
            Services.Toast.Error("界面异常：" + e.Exception.Message);
            System.Diagnostics.Debug.WriteLine(e.Exception);
        }

        public static string AssemblyVersion()
        {
            try
            {
                var v = typeof(App).Assembly.GetName().Version;
                return v == null ? "1.4.0" : $"{v.Major}.{v.Minor}.{Math.Max(0, v.Build)}";
            }
            catch
            {
                return "1.4.0";
            }
        }
    }
}
