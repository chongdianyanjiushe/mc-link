using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using MCLink.App.Models;
using MCLink.App.Services;

namespace MCLink.App.Views
{
    /// <summary>
    /// 崩溃分析对话框：左栏日志（行号 + 级别着色 + 自动滚到错误块），右栏结论 + 原因卡片。
    /// 构造时传入实例则自动分析；也可用 <see cref="ViewModels.CrashDialogVm"/> 的粘贴模式分析任意日志文本。
    /// </summary>
    public partial class CrashDialog : Window
    {
        public CrashDialogVm Vm { get; }

        /// <summary>打开某个实例的崩溃分析。</summary>
        public CrashDialog(InstanceItem instance)
        {
            InitializeComponent();
            Vm = new CrashDialogVm(instance);
            DataContext = Vm;
            Opacity = 0;
            Loaded += OnLoadedAsync;
        }

        /// <summary>粘贴日志分析模式（没有实例时）。</summary>
        public CrashDialog(string pastedTitle)
        {
            InitializeComponent();
            Vm = new CrashDialogVm(pastedTitle);
            DataContext = Vm;
            Opacity = 0;
            Loaded += OnLoadedAsync;
        }

        private async void OnLoadedAsync(object sender, RoutedEventArgs e)
        {
            PlayIntro();
            await Vm.LoadAsync();
            ScrollToFirstError();
        }

        /// <summary>分析完成后把左栏滚到第一条 error 行（留 3 行上下文）。</summary>
        private void ScrollToFirstError()
        {
            var index = Vm.ScrollToLine;
            if (index < 0) return;
            Dispatcher.BeginInvoke(new Action(() =>
            {
                try
                {
                    if (LogList.Items.Count == 0) return;
                    double rowHeight = 0;
                    if (LogList.ItemContainerGenerator.ContainerFromIndex(Math.Min(index, LogList.Items.Count - 1)) is FrameworkElement fe
                        && fe.ActualHeight > 0) rowHeight = fe.ActualHeight;
                    if (rowHeight <= 0 && LogList.ItemContainerGenerator.ContainerFromIndex(0) is FrameworkElement first
                        && first.ActualHeight > 0) rowHeight = first.ActualHeight;
                    if (rowHeight <= 0) rowHeight = 16.5;
                    LogScroller.ScrollToVerticalOffset(Math.Max(0, (index - 3) * rowHeight));
                }
                catch
                {
                    // 滚动失败不影响分析结果
                }
            }), System.Windows.Threading.DispatcherPriority.Loaded);
        }

        /* ------------------------------------------------------------- 入场动画 */

        /// <summary>整体 160ms 缩放 0.97→1 + 淡入；左右两栏错开 0/80ms 淡入。</summary>
        private void PlayIntro()
        {
            var root = DialogShell;
            root.RenderTransformOrigin = new Point(0.5, 0.5);
            root.RenderTransform = new ScaleTransform(0.97, 0.97);

            var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
            BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(160)) { EasingFunction = ease });
            ((ScaleTransform)root.RenderTransform).BeginAnimation(ScaleTransform.ScaleXProperty,
                new DoubleAnimation(0.97, 1, TimeSpan.FromMilliseconds(160)) { EasingFunction = ease });
            ((ScaleTransform)root.RenderTransform).BeginAnimation(ScaleTransform.ScaleYProperty,
                new DoubleAnimation(0.97, 1, TimeSpan.FromMilliseconds(160)) { EasingFunction = ease });

            FadeInColumn(LogPaneHost, 0);
            FadeInColumn(AnalysisPaneHost, 80);
        }

        private static void FadeInColumn(UIElement? target, int delayMs)
        {
            if (target == null) return;
            target.Opacity = 0;
            var anim = new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(150))
            {
                BeginTime = TimeSpan.FromMilliseconds(delayMs),
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
                FillBehavior = FillBehavior.HoldEnd,
            };
            target.BeginAnimation(UIElement.OpacityProperty, anim);
        }

        /* ------------------------------------------------------------- 交互 */

        private void OnClose(object sender, RoutedEventArgs e) => Close();

        private void OnHeaderMouseDown(object sender, System.Windows.Input.MouseButtonEventArgs e)
        {
            if (e.ButtonState == System.Windows.Input.MouseButtonState.Pressed && e.ChangedButton == System.Windows.Input.MouseButton.Left)
            {
                try { DragMove(); } catch { /* 非拖动区域时忽略 */ }
            }
        }

        private async void OnReanalyze(object sender, RoutedEventArgs e) => await Vm.ReanalyzeAsync();

        private void OnCopyReport(object sender, RoutedEventArgs e)
        {
            try
            {
                var text = Vm.Result?.ToReport() ?? Vm.EmptyReport();
                if (string.IsNullOrWhiteSpace(text)) return;
                Clipboard.SetText(text);
                Toast.Success("分析报告已复制到剪贴板");
            }
            catch (Exception)
            {
                Toast.Error("复制失败（剪贴板被占用）");
            }
        }

        private async void OnOpenLogFolder(object sender, RoutedEventArgs e)
        {
            var inst = Vm.Instance;
            if (inst == null || string.IsNullOrWhiteSpace(inst.Id))
            {
                Toast.Info("没有可打开的实例目录");
                return;
            }
            try
            {
                await AppState.Current.Api.PostJsonAsync($"api/instances/{Uri.EscapeDataString(inst.Id)}/open-folder", new { });
            }
            catch (ApiException ex)
            {
                Toast.Error("打开文件夹失败：" + ex.Message);
            }
        }

        private void OnPasteToggle(object sender, RoutedEventArgs e) => Vm.TogglePasteMode();

        private async void OnAnalyzePasted(object sender, RoutedEventArgs e) => await Vm.AnalyzePastedAsync();
    }

    /// <summary>
    /// 崩溃对话框的视图模型：负责状态（加载中/无数据/有结果）与左栏日志行的可视化着色。
    /// 注：界面元素由 XAML 绑定，这里只提供数据与状态标志。
    /// </summary>
    public sealed class CrashDialogVm : ObservableObject
    {
        private bool _loading;
        private bool _pasteMode;
        private string _pastedText = "";
        private CrashResult? _result;
        private string _error = "";
        private int _scrollToLine = -1;

        public InstanceItem? Instance { get; }
        public string Title { get; }
        public string Subtitle { get; }
        public ObservableCollection<CrashLineView> Lines { get; } = new();
        public ObservableCollection<CrashCause> Causes { get; } = new();
        public ObservableCollection<CrashMod> Mods { get; } = new();

        public CrashDialogVm(InstanceItem instance)
        {
            Instance = instance;
            Title = "错误分析";
            Subtitle = string.IsNullOrWhiteSpace(instance.Name) ? "实例" : instance.Name;
            if (!string.IsNullOrWhiteSpace(instance.McVersionLabel)) Subtitle += " · " + instance.McVersionLabel;
            if (instance.HasLoader) Subtitle += " · " + instance.LoaderLabel;
        }

        public CrashDialogVm(string title)
        {
            Title = "错误分析";
            Subtitle = string.IsNullOrWhiteSpace(title) ? "粘贴日志分析" : title;
            _pasteMode = true;
        }

        public CrashResult? Result
        {
            get => _result;
            private set
            {
                _result = value;
                Raise(nameof(Result));
                Raise(nameof(Headline));
                Raise(nameof(SeverityLabel));
                Raise(nameof(ExitCodeText));
                Raise(nameof(GeneratedText));
                Raise(nameof(HasResult));
                Raise(nameof(ShowEmpty));
                Raise(nameof(HasCauses));
                Raise(nameof(HasMods));
                Raise(nameof(HasLog));
                Raise(nameof(HasSuggestions));
                Raise(nameof(LogPathText));
                Raise(nameof(SeverityBackground));
                Raise(nameof(SeverityBorder));
                Raise(nameof(SeverityForeground));
            }
        }

        public bool Loading
        {
            get => _loading;
            private set { _loading = value; Raise(nameof(Loading)); Raise(nameof(ShowSkeleton)); Raise(nameof(ShowEmpty)); }
        }

        public bool PasteMode
        {
            get => _pasteMode;
            private set { _pasteMode = value; Raise(nameof(PasteMode)); Raise(nameof(PasteButtonText)); }
        }

        public string PastedText
        {
            get => _pastedText;
            set { _pastedText = value ?? ""; Raise(nameof(PastedText)); Raise(nameof(CanAnalyzePasted)); }
        }

        public bool CanAnalyzePasted => !string.IsNullOrWhiteSpace(_pastedText);

        public string PasteButtonText => PasteMode ? "收起粘贴" : "粘贴日志分析";

        public string ErrorText { get => _error; private set { _error = value; Raise(nameof(ErrorText)); Raise(nameof(HasError)); } }
        public bool HasError => !string.IsNullOrWhiteSpace(_error);

        public bool HasResult => _result is { Available: true };
        public bool ShowSkeleton => Loading;
        public bool ShowEmpty => !Loading && !HasResult && !PasteMode;

        public string Headline => _result == null || string.IsNullOrWhiteSpace(_result.Headline)
            ? (_result == null ? "没有发现明显的崩溃记录" : _result.SeverityLabel)
            : _result.Headline;
        public string SeverityLabel => _result?.SeverityLabel ?? "未分析";
        public string ExitCodeText => _result?.ExitCodeText ?? "";
        public string GeneratedText => _result?.GeneratedText ?? "";
        public string LogPathText => _result == null || string.IsNullOrWhiteSpace(_result.LogPath) ? "" : _result.LogPath;

        public bool HasCauses => _result is { Causes.Count: > 0 };
        public bool HasMods => _result is { Mods.Count: > 0 };
        public bool HasSuggestions => _result is { Suggestions.Count: > 0 };
        public bool HasLog => _result is { Excerpt.Lines.Count: > 0 };

        /* 严重级别配色（结论色块） */
        public Brush SeverityBackground => SeverityBrush(0x22);
        public Brush SeverityBorder => SeverityBrush(0x66);
        public Brush SeverityForeground => SeverityBrush(0xFF);

        private Brush SeverityBrush(byte alpha)
        {
            // 从主题色派生（换肤时结论色块跟着变）：fatal 用 danger 加深，error 用 danger，warning 用 warn，其它用 accent
            Color baseColor = (_result?.TopSeverity) switch
            {
                "fatal" => ColorUtil.Darken(ThemeService.Find("DangerColor"), 0.25),
                "error" => ThemeService.Find("DangerColor"),
                "warning" => ThemeService.Find("WarnColor"),
                _ => ThemeService.Find("AccentColor"),
            };
            return new SolidColorBrush(ColorUtil.WithAlpha(baseColor, alpha));
        }

        /// <summary>左栏需要滚动到的行（-1 表示不滚）。</summary>
        public int ScrollToLine
        {
            get => _scrollToLine;
            private set { _scrollToLine = value; Raise(nameof(ScrollToLine)); }
        }

        /* ------------------------------------------------------------ 动作 */

        public async System.Threading.Tasks.Task LoadAsync()
        {
            if (PasteMode) return;
            if (Instance == null) return;
            await RunAsync(async () =>
            {
                var r = await CrashService.AnalyzeInstanceAsync(Instance);
                Apply(r);
            });
        }

        public async System.Threading.Tasks.Task ReanalyzeAsync()
        {
            await RunAsync(async () =>
            {
                var r = Instance != null
                    ? await CrashService.AnalyzeInstanceAsync(Instance)
                    : await CrashService.AnalyzeTextAsync(PastedText);
                Apply(r);
            });
        }

        public async System.Threading.Tasks.Task AnalyzePastedAsync()
        {
            if (!CanAnalyzePasted) return;
            await RunAsync(async () =>
            {
                var r = await CrashService.AnalyzeTextAsync(PastedText);
                Apply(r);
            });
        }

        public void TogglePasteMode()
        {
            PasteMode = !PasteMode;
            if (PasteMode) Result = null;
            else _ = LoadAsync();
        }

        private async System.Threading.Tasks.Task RunAsync(Func<System.Threading.Tasks.Task> work)
        {
            Loading = true;
            ErrorText = "";
            try
            {
                await work();
            }
            catch (Exception ex)
            {
                ErrorText = ex.Message;
            }
            finally
            {
                Loading = false;
            }
        }

        private void Apply(CrashResult? r)
        {
            Result = r;
            Lines.Clear();
            Causes.Clear();
            Mods.Clear();
            if (r == null) return;

            int errorIndex = -1;
            for (int i = 0; i < (r.Excerpt?.Lines.Count ?? 0); i++)
            {
                var l = r.Excerpt!.Lines[i];
                if (l.IsError && errorIndex < 0) errorIndex = i;
                Lines.Add(new CrashLineView(l));
            }
            foreach (var c in r.Causes) Causes.Add(c);
            foreach (var m in r.Mods) Mods.Add(m);
            ScrollToLine = errorIndex;
        }

        /// <summary>空状态时「复制报告」也能给出点东西。</summary>
        public string EmptyReport()
        {
            var sb = new System.Text.StringBuilder();
            sb.AppendLine("MCLink 错误分析");
            sb.AppendLine(Subtitle);
            sb.AppendLine("没有发现明显的崩溃记录。");
            if (!string.IsNullOrWhiteSpace(LogPathText)) sb.AppendLine("日志文件：" + LogPathText);
            return sb.ToString();
        }
    }

    /// <summary>日志行的显示包装（行号 / 文本 / 颜色）。</summary>
    public sealed class CrashLineView
    {
        public CrashLineView(CrashLine line)
        {
            Line = line;
        }

        public CrashLine Line { get; }
        public string NumberText => Line.NumberText;
        public string Text => Line.Text;
        public bool IsError => Line.IsError;
        public bool IsWarn => Line.IsWarn;
        public bool IsStack => Line.IsStack;

        /// <summary>高亮行（错误块首行）用淡红底。</summary>
        public bool Highlight => Line.Highlight || Line.IsError;

        public Brush Foreground => Line.Level.ToLowerInvariant() switch
        {
            "error" => ThemeService.Brush("DangerBrush"),
            "warn" or "warning" => ThemeService.Brush("WarnBrush"),
            "stack" => ThemeService.Brush("TextMutedBrush"),
            _ => ThemeService.Brush("TextSoftBrush"),
        };

        public Brush Background => Line.IsError ? ThemeService.Brush("DangerSoftBrush") : Brushes.Transparent;

        /// <summary>stack 行缩进（16px）。</summary>
        public Thickness Indent => Line.IsStack ? new Thickness(16, 0, 0, 0) : new Thickness(0);
    }
}
