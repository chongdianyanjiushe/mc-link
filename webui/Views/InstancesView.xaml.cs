using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using MCLink.App.Models;
using MCLink.App.Services;

namespace MCLink.App.Views
{
    public partial class InstancesView  : UserControl, IRefreshable
    {
        private bool _loaded;
        private bool _subscribed;

        public InstancesView()
        {
            InitializeComponent();
            InstanceList.ItemsSource = AppState.Current.Instances;
            Loaded += (_, _) => { UpdateColumns(); _ = OnLoadedAsync(); };
            SizeChanged += (_, _) => UpdateColumns();
        }

        /// <summary>实例卡片列数随窗口宽度变化（每列最少约 380px）。</summary>
        private void UpdateColumns()
        {
            var width = InstanceList.ActualWidth > 0 ? InstanceList.ActualWidth : ActualWidth - 56;
            if (width <= 0) return;
            var grid = FindUniformGrid(InstanceList);
            if (grid == null) return;
            grid.Columns = Math.Max(1, Math.Min(5, (int)Math.Floor((width + 14) / 380.0)));
        }

        private static UniformGrid? FindUniformGrid(DependencyObject root)
        {
            if (root is UniformGrid ug) return ug;
            for (var i = 0; i < VisualTreeHelper.GetChildrenCount(root); i++)
            {
                var found = FindUniformGrid(VisualTreeHelper.GetChild(root, i));
                if (found != null) return found;
            }
            return null;
        }

        private async Task OnLoadedAsync()
        {
            if (!_subscribed)
            {
                _subscribed = true;
                AppState.Current.InstancesChanged += (_, _) => UpdateCount();
                AppState.Current.Instances.CollectionChanged += (_, _) => UpdateCount();
            }
            UpdateCount();
            if (_loaded) return;
            _loaded = true;
            await AppState.Current.RefreshInstancesAsync(silent: true);
            UpdateCount();
        }

        public async Task RefreshAsync()
        {
            await AppState.Current.RefreshInstancesAsync(silent: false);
            UpdateCount();
        }

        private void UpdateCount()
        {
            var n = AppState.Current.Instances.Count;
            CountText.Text = $"{n} 个实例";
            EmptyPanel.Visibility = n == 0 ? Visibility.Visible : Visibility.Collapsed;
        }

        private void OnRefresh(object sender, RoutedEventArgs e) => _ = RefreshAsync();

        private async void OnCreate(object sender, RoutedEventArgs e)
        {
            var dlg = new CreateInstanceDialog("") { Owner = Window.GetWindow(this) };
            await dlg.ShowDialogAsync();
            if (dlg.CreatedInstance != null)
            {
                Toast.Success($"已创建实例「{dlg.CreatedInstance.Name}」，正在后台准备文件");
                await AppState.Current.RefreshInstancesAsync(silent: true);
                UpdateCount();
            }
        }

        private static InstanceItem? Of(object sender) => (sender as FrameworkElement)?.Tag as InstanceItem;

        private async void OnLaunch(object sender, RoutedEventArgs e)
        {
            var item = Of(sender);
            if (item == null) return;
            try
            {
                var settings = AppState.Current.Settings;
                await AppState.Current.Api.PostJsonAsync(
                    $"api/instances/{Uri.EscapeDataString(item.Id)}/launch",
                    new { username = settings?.Username ?? "Steve", memoryMB = settings?.MemoryMB ?? 4096 });
                Toast.Success($"正在启动「{item.Name}」");
                AppState.Current.RefreshJobsNow();
            }
            catch (ApiException ex)
            {
                Toast.Error("启动失败：" + ex.Message);
            }
        }

        private async void OnStop(object sender, RoutedEventArgs e)
        {
            var item = Of(sender);
            if (item == null) return;
            try
            {
                await AppState.Current.Api.PostJsonAsync($"api/instances/{Uri.EscapeDataString(item.Id)}/stop", new { });
                Toast.Info($"已发送停止指令：{item.Name}");
                AppState.Current.RefreshJobsNow();
            }
            catch (ApiException ex)
            {
                Toast.Error("停止失败：" + ex.Message);
            }
        }

        private async void OnPrepare(object sender, RoutedEventArgs e)
        {
            var item = Of(sender);
            if (item == null) return;
            try
            {
                await AppState.Current.Api.PostJsonAsync($"api/instances/{Uri.EscapeDataString(item.Id)}/prepare", new { });
                Toast.Success($"正在准备「{item.Name}」");
                AppState.Current.RefreshJobsNow();
            }
            catch (ApiException ex)
            {
                Toast.Error("准备失败：" + ex.Message);
            }
        }

        private async void OnOpenFolder(object sender, RoutedEventArgs e)
        {
            var item = Of(sender);
            if (item == null) return;
            try
            {
                await AppState.Current.Api.PostJsonAsync($"api/instances/{Uri.EscapeDataString(item.Id)}/open-folder", new { });
            }
            catch (ApiException ex)
            {
                Toast.Error("打开文件夹失败：" + ex.Message);
            }
        }

        private async void OnAnalyzeCrash(object sender, RoutedEventArgs e)
        {
            var item = Of(sender);
            if (item == null) return;
            var owner = Window.GetWindow(this);
            try
            {
                new CrashDialog(item) { Owner = owner }.Show();
            }
            catch (Exception ex)
            {
                Toast.Error("打开错误分析失败：" + ex.Message);
            }
            await Task.CompletedTask;
        }

        private async void OnRename(object sender, RoutedEventArgs e)
        {
            var item = Of(sender);
            if (item == null) return;
            var owner = Window.GetWindow(this);
            var name = PromptDialog.Ask(owner, "重命名实例", "新的实例名称", item.Name);
            if (string.IsNullOrWhiteSpace(name) || name == item.Name) return;
            try
            {
                await AppState.Current.Api.PatchJsonAsync($"api/instances/{Uri.EscapeDataString(item.Id)}",
                    new { name = name.Trim() });
                Toast.Success("已重命名");
                await AppState.Current.RefreshInstancesAsync(silent: true);
            }
            catch (ApiException ex)
            {
                Toast.Error("重命名失败：" + ex.Message);
            }
        }

        private async void OnDelete(object sender, RoutedEventArgs e)
        {
            var item = Of(sender);
            if (item == null) return;
            var owner = Window.GetWindow(this);
            if (!PromptDialog.Confirm(owner, "删除实例", $"确定要删除实例「{item.Name}」吗？\n实例目录中的文件也会被移除，此操作不可撤销。"))
                return;
            try
            {
                await AppState.Current.Api.DeleteJsonAsync($"api/instances/{Uri.EscapeDataString(item.Id)}");
                Toast.Success($"已删除「{item.Name}」");
                await AppState.Current.RefreshInstancesAsync(silent: true);
                UpdateCount();
            }
            catch (ApiException ex)
            {
                Toast.Error("删除失败：" + ex.Message);
            }
        }

        private async void OnLogs(object sender, RoutedEventArgs e)
        {
            var item = Of(sender);
            if (item == null) return;
            var dlg = new InstanceLogsDialog(item) { Owner = Window.GetWindow(this) };
            await dlg.ShowDialogAsync();
        }

        private void OnCardClick(object sender, MouseButtonEventArgs e)
        {
            if (e.ClickCount != 2) return;
            if (FindInstance(e.OriginalSource as DependencyObject)?.DataContext is InstanceItem item)
            {
                var dlg = new InstanceLogsDialog(item) { Owner = Window.GetWindow(this) };
                _ = dlg.ShowDialogAsync();
            }
        }

        private static FrameworkElement? FindInstance(DependencyObject? start)
        {
            var node = start;
            while (node != null)
            {
                if (node is FrameworkElement fe && fe.DataContext is InstanceItem) return fe;
                node = node is Visual ? VisualTreeHelper.GetParent(node) : null;
            }
            return null;
        }
    }
}
