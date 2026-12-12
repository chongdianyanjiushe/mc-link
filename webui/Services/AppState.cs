using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Threading;
using MCLink.App.Models;

namespace MCLink.App.Services
{
    public enum ServiceState { Connecting, Online, Offline }

    /// <summary>
    /// 应用运行期共享状态：API 客户端、轮询器、健康状态、任务列表、实例列表、设置。
    /// 所有网络请求都 async；轮询用 DispatcherTimer 只做「触发」，实际请求在后台线程完成后再回 UI 线程。
    /// </summary>
    public sealed class AppState : IDisposable
    {
        public static AppState Current { get; private set; } = null!;

        public ApiClient Api { get; }
        public string BaseUrl { get; }
        public string AppVersion { get; }

        /// <summary>实例列表（所有视图共享，实例视图与详情抽屉的目标实例下拉都绑这个）。</summary>
        public ObservableCollection<InstanceItem> Instances { get; } = new();

        /// <summary>任务列表（下载视图）。</summary>
        public ObservableCollection<JobItem> Jobs { get; } = new();

        public AppSettings Settings { get; private set; } = new();
        public string ServerVersion { get; private set; } = "";

        private ServiceState _state = ServiceState.Connecting;
        public ServiceState State
        {
            get => _state;
            private set
            {
                if (_state == value) return;
                _state = value;
                StateChanged?.Invoke(this, value);
            }
        }

        public event EventHandler<ServiceState>? StateChanged;
        public event EventHandler? InstancesChanged;
        public event EventHandler? JobsChanged;
        public event EventHandler<Models.JobItem>? JobUpdated;

        private readonly DispatcherTimer _healthTimer;
        private readonly DispatcherTimer _pollTimer;
        private readonly SemaphoreSlim _jobsGate = new(1, 1);
        private readonly SemaphoreSlim _instGate = new(1, 1);
        private bool _polling;

        public AppState(string baseUrl, string appVersion)
        {
            BaseUrl = ApiClient.NormalizeBase(baseUrl);
            AppVersion = appVersion;
            Api = new ApiClient(BaseUrl);
            Current = this;

            _healthTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(5) };
            _healthTimer.Tick += async (_, _) => await CheckHealthAsync().ConfigureAwait(true);

            // 进度实时刷新：1.5s 轮询 /api/jobs（与任务管理一致）
            _pollTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(1500) };
            _pollTimer.Tick += async (_, _) => await PollTickAsync().ConfigureAwait(true);
        }

        public void Start()
        {
            _healthTimer.Start();
            _pollTimer.Start();
            _ = InitialLoadAsync();
        }

        private async Task InitialLoadAsync()
        {
            await CheckHealthAsync().ConfigureAwait(true);
            await RefreshJobsAsync().ConfigureAwait(true);
            await RefreshInstancesAsync().ConfigureAwait(true);
            await LoadSettingsAsync().ConfigureAwait(true);
        }

        /* ---------------------------------------------------------------- 健康检查 */
        public async Task CheckHealthAsync()
        {
            try
            {
                using var doc = await Api.GetJsonAsync("api/health", null, CancellationToken.None).ConfigureAwait(true);
                ServerVersion = doc.RootElement.Str("version");
                State = ServiceState.Online;
            }
            catch
            {
                State = State == ServiceState.Online ? ServiceState.Offline : (State == ServiceState.Connecting ? ServiceState.Offline : State);
            }
        }

        /* ---------------------------------------------------------------- 任务轮询 */
        private async Task PollTickAsync()
        {
            if (_polling) return;
            _polling = true;
            try
            {
                await RefreshJobsAsync().ConfigureAwait(true);
                bool anyInstalling = Instances.Any(i => i.IsInstalling) || Jobs.Any(j => j.IsActive);
                if (anyInstalling) await RefreshInstancesAsync(silent: true).ConfigureAwait(true);
                if (State != ServiceState.Online) await CheckHealthAsync().ConfigureAwait(true);
                if (State == ServiceState.Online && _pollTimeout > 0 && DateTime.Now > _lastJobPoll.AddSeconds(1)) _pollTimeout = 0;
            }
            catch
            {
                // 轮询失败不打扰用户，下一轮重试
            }
            finally
            {
                _pollTimeout = 0;
                _polling = false;
            }
        }

        private int _pollTimeout;
        private DateTime _lastJobPoll = DateTime.MinValue;

        /// <summary>拉取任务列表并就地合并（保持滚动位置与展开状态）。</summary>
        public async Task RefreshJobsAsync()
        {
            if (!await _jobsGate.WaitAsync(0)) return;
            try
            {
                using var doc = await Api.GetJsonAsync("api/jobs", null, CancellationToken.None).ConfigureAwait(true);
                _lastJobPoll = DateTime.Now;
                State = ServiceState.Online;

                var incoming = new List<JobItem>();
                foreach (var e in doc.RootElement.Arr("jobs")) incoming.Add(JobItem.FromJson(e));

                Ui.Post(() => MergeJobs(incoming));
            }
            catch (ApiException)
            {
                // 保持旧数据
            }
            finally
            {
                _jobsGate.Release();
            }
        }

        private void MergeJobs(List<JobItem> incoming)
        {
            var byId = Jobs.ToDictionary(j => j.Id, StringComparer.Ordinal);
            bool changed = false;

            // 删除后端已不存在的任务
            for (int i = Jobs.Count - 1; i >= 0; i--)
            {
                if (!incoming.Any(x => x.Id == Jobs[i].Id))
                {
                    Jobs.RemoveAt(i);
                    changed = true;
                }
            }

            // 更新 / 新增
            for (int i = 0; i < incoming.Count; i++)
            {
                var inc = incoming[i];
                var existing = Jobs.FirstOrDefault(j => j.Id == inc.Id);
                if (existing == null)
                {
                    Jobs.Insert(Math.Min(i, Jobs.Count), inc);
                    changed = true;
                    JobUpdated?.Invoke(this, inc);
                }
                else if (!JobEquals(existing, inc))
                {
                    existing.CopyFrom(inc);
                    JobUpdated?.Invoke(this, existing);
                    changed = true;
                }
            }

            if (changed) JobsChanged?.Invoke(this, EventArgs.Empty);

            // 任务状态变化会影响实例卡的「运行中/停止」按钮，刷新一次绑定
            foreach (var inst in Instances) inst.RaiseStateVisuals();
        }

        private static bool JobEquals(JobItem a, JobItem b)
            => a.Status == b.Status && Math.Abs(a.Progress - b.Progress) < 0.05 && a.DoneBytes == b.DoneBytes
               && a.TotalBytes == b.TotalBytes && a.DoneFiles == b.DoneFiles && a.TotalFiles == b.TotalFiles
               && a.Message == b.Message && a.ProgressMessage == b.ProgressMessage && a.Title == b.Title
               && a.Logs.Count == b.Logs.Count && a.FinishedAt == b.FinishedAt && Math.Abs(a.Speed - b.Speed) < 1;

        /// <summary>立即拉一次任务列表（不等 1.5s 轮询）。</summary>
        public void RefreshJobsNow()
        {
            _ = RefreshJobsAsync();
        }

        public async Task CancelJobAsync(string jobId)
        {
            await Api.PostJsonAsync($"api/jobs/{Uri.EscapeDataString(jobId)}/cancel").ConfigureAwait(true);
            await RefreshJobsAsync().ConfigureAwait(true);
        }

        public async Task ClearFinishedJobsAsync()
        {
            await Api.PostJsonAsync("api/jobs/clear").ConfigureAwait(true);
            await RefreshJobsAsync().ConfigureAwait(true);
        }

        /* ---------------------------------------------------------------- 实例 */
        public async Task RefreshInstancesAsync(bool silent = false)
        {
            if (!await _instGate.WaitAsync(0)) return;
            try
            {
                using var doc = await Api.GetJsonAsync("api/instances", null, CancellationToken.None).ConfigureAwait(true);
                var list = new List<InstanceItem>();
                foreach (var e in doc.RootElement.Arr("instances")) list.Add(InstanceItem.FromJson(e));

                // 用任务里的安装进度给「安装中」实例补充百分比
                Ui.Post(() =>
                {
                    foreach (var inst in list)
                    {
                        if (!inst.IsInstalling) continue;
                        var job = Jobs.FirstOrDefault(j => j.IsActive && j.InstanceId == inst.Id);
                        if (job != null)
                        {
                            inst.InstallProgress = job.PercentValue;
                            inst.InstallMessage = job.MainMessage;
                        }
                    }
                    MergeInstances(list);
                });            }
            catch (ApiException e)
            {
                if (!silent) Toast.Error(e.Message);
            }
            finally
            {
                _instGate.Release();
            }
        }

        private void MergeInstances(List<InstanceItem> incoming)
        {
            bool changed = false;
            for (int i = Instances.Count - 1; i >= 0; i--)
            {
                if (!incoming.Any(x => x.Id == Instances[i].Id))
                {
                    Instances.RemoveAt(i);
                    changed = true;
                }
            }
            for (int i = 0; i < incoming.Count; i++)
            {
                var inc = incoming[i];
                var existing = Instances.FirstOrDefault(x => x.Id == inc.Id);
                if (existing == null)
                {
                    Instances.Insert(Math.Min(i, Instances.Count), inc);
                    changed = true;
                }
                else
                {
                    int idx = Instances.IndexOf(existing);
                    if (InstanceEquals(existing, inc))
                    {
                        // 内容没变也刷新一下运行态（依赖 Jobs 的 IsRunning）
                        existing.RaiseStateVisuals();
                    }
                    else
                    {
                        Instances[idx] = inc;
                        changed = true;
                    }
                }
            }
            if (changed) InstancesChanged?.Invoke(this, EventArgs.Empty);
        }

        private static bool InstanceEquals(InstanceItem a, InstanceItem b)
            => a.Name == b.Name && a.McVersion == b.McVersion && a.LoaderType == b.LoaderType
               && a.LoaderVersion == b.LoaderVersion && a.InstallState == b.InstallState
               && Math.Abs(a.InstallProgress - b.InstallProgress) < 0.5 && a.SizeText == b.SizeText
               && a.LastPlayed == b.LastPlayed && a.OptiFineLabel == b.OptiFineLabel
               && (a.LastExit?.Key ?? "") == (b.LastExit?.Key ?? "");

        /* ---------------------------------------------------------------- 设置 */
        public async Task LoadSettingsAsync()
        {
            try
            {
                using var doc = await Api.GetJsonAsync("api/settings", null, CancellationToken.None).ConfigureAwait(true);
                if (doc.RootElement.Obj("settings") is { } s)
                {
                    Settings = AppSettings.FromJson(s);
                    // 主题存在 settings.theme 里：拉到就即时应用（启动时先用缓存上色，这里再做一次权威同步）
                    ThemeService.ApplyFromSettings(s);
                }
                ServerVersion = doc.RootElement.Str("version", ServerVersion);
            }
            catch (ApiException)
            {
                // 离线时保留默认值
            }
        }

        public async Task SaveSettingsAsync(IDictionary<string, object?> patch)
        {
            try
            {
                using var doc = await Api.PutJsonAsync("api/settings", patch).ConfigureAwait(true);
                if (doc.RootElement.Obj("settings") is { } s) Settings = AppSettings.FromJson(s);
                Toast.Success("设置已保存");
            }
            catch (ApiException e)
            {
                // 某些后端只实现了 POST，重试一次
                if (e.Status == 404 || e.Status == 405)
                {
                    using var doc = await Api.PostJsonAsync("api/settings", patch).ConfigureAwait(true);
                    if (doc.RootElement.Obj("settings") is { } s) Settings = AppSettings.FromJson(s);
                    Toast.Success("设置已保存");
                    return;
                }
                Toast.Error(e.Message);
            }
        }

        public void Dispose()
        {
            _healthTimer.Stop();
            _pollTimer.Stop();
            Api.Dispose();
        }
    }
}
