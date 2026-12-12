using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using MCLink.App.Services;

namespace MCLink.App.Views
{
    /// <summary>主区容器：顶栏 + 视图内容 + toast 层。</summary>
    public partial class MainHost : UserControl
    {
        private readonly Dictionary<string, FrameworkElement> _views = new();
        private readonly Dictionary<string, (string title, string subtitle)> _meta = new()
        {
            ["discover"] = ("发现", "探索 Modrinth 与 CurseForge 上的模组与整合包"),
            ["instances"] = ("实例", "管理本地 Minecraft 实例与运行状态"),
            ["downloads"] = ("下载", "查看下载与安装任务的实时进度"),
            ["settings"] = ("设置", "配置启动器、Java 与下载镜像"),
        };

        private string _current = "";
        private SideBar? _side;

        public MainHost()
        {
            InitializeComponent();
            Toast.Attach(ToastLayer);
            NavBar.MouseLeftButtonUp += (_, _) => NavigateTo("discover");
            NavRefresh.Click += async (_, _) => await RefreshCurrentAsync();

            // 启动失败自动弹一次错误分析（按 实例 + 退出时刻 去重，见 CrashService）
            AppState.Current.InstancesChanged += (_, _) => MaybeShowCrashDialog();
            Loaded += (_, _) =>
            {
                MaybeShowCrashDialog();
                ScheduleCrashProbe();
            };
        }

        /* --------------------------------------------------- 启动失败自动分析 */

        private bool _crashDialogOpen;
        private DispatcherTimer? _crashProbeTimer;

        /// <summary>启动后延迟复查（实例列表由后台轮询填充），最多复查若干次。</summary>
        private void ScheduleCrashProbe()
        {
            if (_crashProbeTimer != null) return;
            // 截图模式下不自动弹窗，否则会截到分析对话框而不是目标页面
            if (!string.IsNullOrWhiteSpace(App.Options.ScreenshotPath)) return;
            int left = 8;
            _crashProbeTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(6) };
            _crashProbeTimer.Tick += (_, _) =>
            {
                MaybeShowCrashDialog();
                if (--left <= 0 || _crashDialogOpen) StopCrashProbe();
            };
            _crashProbeTimer.Start();
        }

        private void StopCrashProbe()
        {
            _crashProbeTimer?.Stop();
            _crashProbeTimer = null;
        }

        private void MaybeShowCrashDialog()
        {
            if (_crashDialogOpen) return;
            if (Window.GetWindow(this) is not { IsLoaded: true } owner) return;
            var inst = CrashService.PickPendingFailure();
            if (inst == null) return;
            _crashDialogOpen = true;
            try
            {
                var dlg = new CrashDialog(inst) { Owner = owner };
                dlg.Closed += (_, _) => _crashDialogOpen = false;
                dlg.Show();
            }
            catch (Exception ex)
            {
                _crashDialogOpen = false;
                Toast.Error("打开错误分析失败：" + ex.Message);
                return;
            }
            StopCrashProbe();
        }

        public void Initialize(SideBar side)
        {
            _side = side;
            side.Navigated += (_, key) =>
            {
                NavigateTo(key);
                side.SetActive(key);
            };
            // 主题切换后让侧栏重新取色（导航项与底板都是自绘/整键替换的画刷）
            Services.ThemeService.Applied += (_, _) =>
            {
                try
                {
                    side.RefreshTheme();
                    RefreshAllViewStyles();
                }
                catch
                {
                    // 主题刷新失败不影响主流程
                }
            };
            var initial = string.IsNullOrWhiteSpace(App.Options.InitialView) ? "discover" : App.Options.InitialView!;
            NavigateTo(initial);
            side.SetActive(initial);
        }

        /// <summary>主题切换后让已缓存的视图重新取一次主题画刷。</summary>
        private void RefreshAllViewStyles()
        {
            foreach (var view in _views.Values)
            {
                if (view is FrameworkElement fe) fe.InvalidateVisual();
            }
        }

        public void NavigateTo(string key)
        {
            key = (key ?? "").ToLowerInvariant();
            if (!_meta.ContainsKey(key)) key = "discover";
            if (key == _current) return;
            _current = key;

            if (!_views.TryGetValue(key, out var view))
            {
                view = CreateView(key);
                _views[key] = view;
            }
            if (ViewHost.Content != view)
            {
                ViewHost.Content = view;
                AnimateViewIn(view);
            }

            var (title, subtitle) = _meta[key];
            PageTitle.Text = title;
            PageSubtitle.Text = subtitle;
            _side?.SetActive(key);

            if (view is IRefreshable vb)
            {
                _ = RefreshSafelyAsync(vb, key);
            }
        }

        /// <summary>视图切换：淡入 + 轻微上移（约 200ms，缓出）。</summary>
        private void AnimateViewIn(FrameworkElement view)
        {
            view.RenderTransform = new TranslateTransform(0, 10);
            view.Opacity = 0;

            var fade = new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(200))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
            };
            var rise = new DoubleAnimation(10, 0, TimeSpan.FromMilliseconds(200))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
            };
            view.BeginAnimation(OpacityProperty, fade);
            ((TranslateTransform)view.RenderTransform).BeginAnimation(TranslateTransform.YProperty, rise);
            view.InvalidateVisual();
        }

        /// <summary>刷新视图；异常只提示不抛出（避免未观察的 Task 异常把进程带崩）。</summary>
        private static async System.Threading.Tasks.Task RefreshSafelyAsync(IRefreshable view, string key)
        {
            try
            {
                await view.RefreshAsync();
            }
            catch (Exception ex)
            {
                Toast.Error($"刷新「{key}」失败：{ex.Message}");
            }
        }

        /// <summary>把当前视图的滚动区域向下滚动指定像素（--view-y 截图用）。</summary>
        public void ScrollCurrentView(double y)
        {
            if (ViewHost.Content is DependencyObject root && FindScroll(root) is { } sv) sv.ScrollToVerticalOffset(y);
        }

        private static ScrollViewer? FindScroll(DependencyObject root)
        {
            if (root is ScrollViewer direct) return direct;
            var n = VisualTreeHelper.GetChildrenCount(root);
            for (int i = 0; i < n; i++)
            {
                if (FindScroll(VisualTreeHelper.GetChild(root, i)) is { } sv) return sv;
            }
            return null;
        }

        /// <summary>--dialog detail：用已加载的第一个搜索结果打开详情抽屉（用于截图复核）。</summary>
        public DetailDrawer? CreateDemoDetail()
        {
            var item = (ViewHost.Content as DiscoverView)?.FirstProject ?? DemoProject();
            return new DetailDrawer(item) { Owner = Window.GetWindow(this) };
        }

        private static Models.ProjectItem DemoProject() => new()
        {
            Source = "modrinth",
            Id = "fabric-api",
            Title = "Fabric API",
            Description = "Lightweight and modular API providing common hooks and intercompatibility measures.",
            Downloads = 2900000000,
            Follows = 37000,
            Author = "modmuss50",
            ProjectType = "mod",
            Categories = { "fabric", "library" },
        };

        private FrameworkElement CreateView(string key) => key switch
        {
            "instances" => new InstancesView(),
            "downloads" => new DownloadsView(),
            "settings" => new SettingsView(),
            _ => new DiscoverView(),
        };

        private async System.Threading.Tasks.Task RefreshCurrentAsync()
        {
            if (_views.TryGetValue(_current, out var view) && view is IRefreshable vb)
            {
                await RefreshSafelyAsync(vb, _current);
                Toast.Info("已刷新");
            }
        }
    }

    /// <summary>视图接口：提供刷新入口（视图类本身继承 UserControl，故用接口而非基类）。</summary>
    public interface IRefreshable
    {
        System.Threading.Tasks.Task RefreshAsync();
    }
}
