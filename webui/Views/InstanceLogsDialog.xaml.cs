using System;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Media.Animation;
using MCLink.App.Models;
using MCLink.App.Services;

namespace MCLink.App.Views
{
    public partial class InstanceLogsDialog : Window
    {
        private readonly InstanceItem _instance;
        private bool _loaded;

        public InstanceLogsDialog(InstanceItem? instance)
        {
            InitializeComponent();
            _instance = instance ?? new InstanceItem();
            SubText.Text = instance == null
                ? "实例"
                : $"{instance.Name} · {instance.McVersionLabel}" + (instance.HasLoader ? $" · {instance.LoaderLabel}" : "");
            Loaded += async (_, _) => { if (!_loaded) { _loaded = true; await ReloadAsync(); } };
            Opacity = 0;
            BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(140))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
            });
            if (DialogShell.RenderTransform is System.Windows.Media.ScaleTransform scale)
            {
                var grow = new DoubleAnimation(0.97, 1, TimeSpan.FromMilliseconds(150))
                {
                    EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
                };
                scale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleXProperty, grow);
                scale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleYProperty, grow);
            }
        }

        private async Task ReloadAsync()
        {
            StatusText.Text = "正在加载日志…";
            try
            {
                using var doc = await AppState.Current.Api.GetJsonAsync(
                    $"api/instances/{Uri.EscapeDataString(_instance.Id)}/logs",
                    ApiClient.Query(("limit", 500)));
                var lines = doc.RootElement.Arr("logs")
                    .Select(l => l.ValueKind == System.Text.Json.JsonValueKind.String ? l.GetString() ?? "" : l.GetRawText())
                    .ToList();
                LogBox.Text = lines.Count == 0 ? "（暂无日志）" : string.Join(Environment.NewLine, lines);
                LogBox.ScrollToEnd();
                var total = doc.RootElement.Num("total");
                StatusText.Text = total > lines.Count ? $"显示最近 {lines.Count} / 共 {total:0} 行" : $"共 {lines.Count} 行";
            }
            catch (ApiException ex)
            {
                LogBox.Text = "";
                StatusText.Text = ex.Message;
            }
        }

        private void OnReload(object sender, RoutedEventArgs e) => _ = ReloadAsync();

        private void OnCopy(object sender, RoutedEventArgs e)
        {
            try
            {
                Clipboard.SetText(LogBox.Text ?? "");
                Toast.Success("日志已复制到剪贴板");
            }
            catch (Exception)
            {
                Toast.Error("复制失败");
            }
        }

        private void OnClose(object sender, RoutedEventArgs e) => Close();

        public Task ShowDialogAsync()
        {
            Show();
            var tcs = new TaskCompletionSource();
            Closed += (_, _) => tcs.TrySetResult();
            return tcs.Task;
        }
    }
}
