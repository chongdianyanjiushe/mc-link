using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using MCLink.App.Models;
using MCLink.App.Services;

namespace MCLink.App.Views
{
    /// <summary>新建实例对话框：名称 / 游戏版本（可手填）/ 基础加载器单选 + OptiFine 可叠加。</summary>
    public partial class CreateInstanceDialog : Window
    {
        private const string AutoLatest = "自动（最新）";
        private const string AutoStable = "自动（最新稳定版）";

        private readonly string _initialVersion;
        private bool _suppress;
        private bool _loadedOnce;
        private readonly Dictionary<string, List<string>> _loaderCache = new();
        private DispatcherTimer? _reloadTimer;

        public InstanceItem? CreatedInstance { get; private set; }

        public CreateInstanceDialog(string initialVersion)
        {
            InitializeComponent();
            _initialVersion = initialVersion ?? "";

            _suppress = true;
            FabricCombo.Items.Add(AutoLatest);
            ForgeCombo.Items.Add(AutoLatest);
            NeoForgeCombo.Items.Add(AutoLatest);
            QuiltCombo.Items.Add(AutoLatest);
            OptiFineCombo.Items.Add(AutoStable);
            foreach (var c in new[] { FabricCombo, ForgeCombo, NeoForgeCombo, QuiltCombo, OptiFineCombo }) c.SelectedIndex = 0;
            _suppress = false;

            // 默认勾选 Fabric，与网页版一致
            FabricCheck.IsChecked = true;

            // 先把默认值填好（不依赖网络），随后再异步补全版本 / 加载器下拉
            if (_initialVersion.Length > 0)
            {
                VersionCombo.Text = _initialVersion;
                NameBox.Text = $"Minecraft {_initialVersion}";
            }
            else
            {
                VersionCombo.Text = "1.20.1";
                NameBox.Text = "我的 1.20.1 冒险整合包";
            }
            NameBox.ToolTip = "例如：我的 1.21 冒险整合包";


            Loaded += async (_, _) => await OnLoadedAsync();
            Opacity = 0;
            var fade = new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(150))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
            };
            BeginAnimation(OpacityProperty, fade);
            // 轻微放大入场（0.97 → 1），和淡入同步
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

        private async Task OnLoadedAsync()
        {
            if (_loadedOnce) return;
            _loadedOnce = true;

            await LoadVersionListAsync();
            await ReloadLoaderVersionsAsync();
        }

        private void UpdateNameHint()
        {
        }

        private async Task LoadVersionListAsync()
        {
            try
            {
                using var doc = await AppState.Current.Api.GetJsonAsync("api/minecraft/versions",
                    ApiClient.Query(("type", "release"), ("limit", 200)));
                foreach (var v in doc.RootElement.Arr("versions"))
                {
                    var id = v.Str("id");
                    if (id.Length > 0) VersionCombo.Items.Add(id);
                }
            }
            catch (ApiException)
            {
                // 拿不到版本列表时允许用户手填
            }
        }

        /* ------------------------------------------------------------- 事件 */
        private void OnNameChanged(object sender, TextChangedEventArgs e)
        {
        }

        private async void OnVersionChanged(object sender, SelectionChangedEventArgs e)
        {
            if (_suppress) return;
            await ReloadLoaderVersionsAsync();
        }

        private void OnVersionTextChanged(object sender, TextChangedEventArgs e)
        {
            if (_suppress) return;
            ScheduleReload();
        }

        /// <summary>手输版本号时防抖：连续敲字只发一轮 loader 查询（每次 5 个请求）。</summary>
        private void ScheduleReload()
        {
            if (_reloadTimer == null)
            {
                _reloadTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(400) };
                _reloadTimer.Tick += async (_, _) =>
                {
                    _reloadTimer!.Stop();
                    await ReloadLoaderVersionsAsync();
                };
            }
            _reloadTimer.Stop();
            _reloadTimer.Start();
        }

        private async void OnLoaderChecked(object sender, RoutedEventArgs e)
        {
            if (_suppress) return;
            // 基础加载器互斥（OptiFine 独立）
            var cbs = new[] { FabricCheck, ForgeCheck, NeoForgeCheck, QuiltCheck };
            if (sender is CheckBox me && me != OptiFineCheck && me.IsChecked == true)
            {
                _suppress = true;
                foreach (var cb in cbs) if (cb != me) cb.IsChecked = false;
                _suppress = false;
            }

            FabricCombo.IsEnabled = FabricCheck.IsChecked == true;
            ForgeCombo.IsEnabled = ForgeCheck.IsChecked == true;
            NeoForgeCombo.IsEnabled = NeoForgeCheck.IsChecked == true;
            QuiltCombo.IsEnabled = QuiltCheck.IsChecked == true;
            OptiFineCombo.IsEnabled = OptiFineCheck.IsChecked == true;

            await ReloadLoaderVersionsAsync();
        }

        private string GameVersion => (VersionCombo.Text ?? "").Trim().Length > 0
            ? VersionCombo.Text!.Trim()
            : VersionCombo.SelectedItem as string ?? "";

        private async Task ReloadLoaderVersionsAsync()
        {
            var mc = GameVersion;
            if (mc.Length == 0) return;

            await FillLoaderAsync(FabricCombo, FabricCheck, "fabric", mc, AutoLatest);
            await FillLoaderAsync(ForgeCombo, ForgeCheck, "forge", mc, AutoLatest);
            await FillLoaderAsync(NeoForgeCombo, NeoForgeCheck, "neoforge", mc, AutoLatest);
            await FillLoaderAsync(QuiltCombo, QuiltCheck, "quilt", mc, AutoLatest);
            await FillOptiFineAsync(mc);
        }

        private async Task FillLoaderAsync(ComboBox combo, CheckBox check, string type, string mc, string autooabel)
        {
            if (check.IsChecked != true) return;
            var key = type + "|" + mc;
            if (!_loaderCache.TryGetValue(key, out var list))
            {
                try
                {
                    using var doc = await AppState.Current.Api.GetJsonAsync("api/loaders/versions",
                        ApiClient.Query(("type", type), ("mcVersion", mc)));
                    list = doc.RootElement.Arr("versions")
                        .Select(v => v.ValueKind == System.Text.Json.JsonValueKind.String ? v.GetString() ?? "" : v.Str("version", "id", "name"))
                        .Where(s => s.Length > 0)
                        .Take(40)
                        .ToList();
                }
                catch
                {
                    list = new List<string>();
                }
                _loaderCache[key] = list;
            }

            if (list.Count == 0)
            {
                _suppress = true;
                var keep = combo.SelectedItem as string;
                combo.Items.Clear();
                combo.Items.Add(autooabel);
                combo.SelectedIndex = 0;
                _suppress = false;
                return;
            }

            _suppress = true;
            combo.Items.Clear();
            combo.Items.Add(autooabel);
            foreach (var v in list) combo.Items.Add(v);
            combo.SelectedIndex = 0;
            _suppress = false;
        }

        private async Task FillOptiFineAsync(string mc)
        {
            if (OptiFineCheck.IsChecked != true) return;
            try
            {
                using var doc = await AppState.Current.Api.GetJsonAsync("api/optifine/versions",
                    ApiClient.Query(("mcVersion", mc)));
                var list = doc.RootElement.Arr("versions").Take(20).ToList();
                _suppress = true;
                OptiFineCombo.Items.Clear();
                OptiFineCombo.Items.Add(AutoStable);
                foreach (var v in list)
                {
                    var t = v.Str("type");
                    var p = v.Str("patch");
                    var label = (t + " " + p).Trim();
                    if (label.Length == 0) label = v.Str("filename");
                    if (v.Bool("preview")) label += "（预览）";
                    OptiFineCombo.Items.Add(label);
                }
                OptiFineCombo.SelectedIndex = 0;
                _suppress = false;
                ErrorBar.Visibility = Visibility.Collapsed;
            }
            catch (ApiException ex)
            {
                _suppress = true;
                OptiFineCombo.Items.Clear();
                OptiFineCombo.Items.Add(AutoStable);
                OptiFineCombo.SelectedIndex = 0;
                _suppress = false;
                ShowError($"OptiFine 版本获取失败：{ex.Message}");
            }
        }

        private void ShowError(string message)
        {
            ErrorText.Text = message;
            ErrorBar.Visibility = Visibility.Visible;
        }

        private void OnCancel(object sender, RoutedEventArgs e) => Close();

        private async void OnCreate(object sender, RoutedEventArgs e)
        {
            ErrorBar.Visibility = Visibility.Collapsed;
            var name = (NameBox.Text ?? "").Trim();
            var mc = GameVersion;

            if (name.Length == 0) { ShowError("请填写实例名称。"); return; }
            if (mc.Length == 0) { ShowError("请填写游戏版本，例如 1.20.1。"); return; }
            if (!System.Text.RegularExpressions.Regex.IsMatch(mc, @"^\d+\.\d+(\.\d+)?([-_a-zA-Z0-9.+]*)$"))
            {
                ShowError("游戏版本格式不正确，例如 1.20.1。");
                return;
            }
            if (OptiFineCheck.IsChecked == true && NeoForgeCheck.IsChecked == true)
            {
                ShowError("OptiFine 不支持与 NeoForge 同时使用，请取消其中一个。");
                return;
            }

            CreateButton.IsEnabled = false;
            CreateText.Text = "创建中…";

            try
            {
                string? loaderType = null;
                string? loaderVersion = null;
                string? picked = null;
                if (FabricCheck.IsChecked == true) { loaderType = "fabric"; picked = FabricCombo.SelectedItem as string; }
                else if (ForgeCheck.IsChecked == true) { loaderType = "forge"; picked = ForgeCombo.SelectedItem as string; }
                else if (NeoForgeCheck.IsChecked == true) { loaderType = "neoforge"; picked = NeoForgeCombo.SelectedItem as string; }
                else if (QuiltCheck.IsChecked == true) { loaderType = "quilt"; picked = QuiltCombo.SelectedItem as string; }

                // 「自动」选项交给后端按版本选最新
                if (picked != null && picked != AutoLatest && picked != AutoStable) loaderVersion = picked;

                string? optifineType = null;
                string? optifinePatch = null;
                if (OptiFineCheck.IsChecked == true)
                {
                    var of = OptiFineCombo.SelectedItem as string;
                    if (of != null && of != AutoStable && of != AutoLatest)
                    {
                        var parts = of.Replace("（预览）", "").Split(' ', StringSplitOptions.RemoveEmptyEntries);
                        optifineType = parts.Length > 0 ? parts[0] : "HD_U";
                        optifinePatch = parts.Length > 1 ? parts[1] : "";
                    }
                    else
                    {
                        optifineType = "auto";
                        optifinePatch = "";
                    }
                }
                var optifine = optifineType == null ? null : new { type = optifineType, patch = optifinePatch! };

                using var doc = await AppState.Current.Api.PostJsonAsync("api/instances", new
                {
                    name,
                    mcVersion = mc,
                    loader = loaderType == null ? null : new { type = loaderType, version = loaderVersion ?? "" },
                    optifine,
                });

                if (doc.RootElement.Obj("instance") is { } instEl)
                {
                    var inst = InstanceItem.FromJson(instEl);
                    CreatedInstance = inst;

                    // 提交后走 prepare 开始下载游戏文件
                    try
                    {
                        await AppState.Current.Api.PostJsonAsync($"api/instances/{Uri.EscapeDataString(inst.Id)}/prepare",
                            new { optifine });
                    }
                    catch (ApiException ex)
                    {
                        Toast.Error("实例已创建，但准备文件失败：" + ex.Message);
                    }

                    _ = AppState.Current.RefreshInstancesAsync(true);
                    AppState.Current.RefreshJobsNow();
                    Close();
                }
                else
                {
                    ShowError("后端返回格式不正确。");
                }
            }
            catch (ApiException ex)
            {
                ShowError(ex.Message);
            }
            finally
            {
                CreateButton.IsEnabled = true;
                CreateText.Text = "创建实例";
            }
        }

        public Task ShowDialogAsync()
        {
            Show();
            return WaitCloseAsync();
        }

        private Task WaitCloseAsync()
        {
            var tcs = new TaskCompletionSource();
            Closed += (_, _) => tcs.TrySetResult();
            return tcs.Task;
        }
    }
}
