using System;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using MCLink.App.Models;
using MCLink.App.Services;

namespace MCLink.App.Views
{
    /// <summary>下载任务视图：任务列表 + 实时进度 + 日志展开 + 取消 / 清空已完成。</summary>
    public partial class DownloadsView 
    {
        private bool _loaded;
        private bool _subscribed;

        public DownloadsView()
        {
            InitializeComponent();
            JobList.ItemsSource = AppState.Current.Jobs;
            Loaded += async (_, _) =>
            {
                if (!_subscribed)
                {
                    _subscribed = true;
                    AppState.Current.JobsChanged += (_, _) => UpdateEmpty();
                    AppState.Current.Jobs.CollectionChanged += (_, _) => UpdateEmpty();
                }
                UpdateEmpty();
                if (_loaded) return;
                _loaded = true;
                await AppState.Current.RefreshJobsAsync();
                UpdateEmpty();
            };
        }

        public async Task RefreshAsync()
        {
            await AppState.Current.RefreshJobsAsync();
            UpdateEmpty();
        }

        private void UpdateEmpty()
        {
            var n = AppState.Current.Jobs.Count;
            CountText.Text = $"{n} 个任务";
            EmptyPanel.Visibility = n == 0 ? Visibility.Visible : Visibility.Collapsed;
            ClearButton.IsEnabled = AppState.Current.Jobs.Any(j => !j.IsActive);
        }

        private void OnRefresh(object sender, RoutedEventArgs e) => _ = RefreshAsync();

        private async void OnClear(object sender, RoutedEventArgs e)
        {
            try
            {
                await AppState.Current.ClearFinishedJobsAsync();
                Toast.Success("已清空已完成的任务");
                UpdateEmpty();
            }
            catch (ApiException ex)
            {
                Toast.Error("清空失败：" + ex.Message);
            }
        }

        private async void OnCancel(object sender, RoutedEventArgs e)
        {
            if ((sender as FrameworkElement)?.Tag is not JobItem job) return;
            try
            {
                await AppState.Current.CancelJobAsync(job.Id);
                Toast.Info($"已请求取消「{job.Title}」");
            }
            catch (ApiException ex)
            {
                Toast.Error("取消失败：" + ex.Message);
            }
        }

        private void OnToggleLogs(object sender, RoutedEventArgs e)
        {
            if ((sender as FrameworkElement)?.Tag is not JobItem job) return;
            job.ToggleLogs();
        }
    }
}
