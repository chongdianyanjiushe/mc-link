using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Media;
using System.Windows.Media.Animation;
using MCLink.App.Models;
using MCLink.App.Services;

namespace MCLink.App.Views
{
    /// <summary>右侧详情抽屉（无边框窗口，贴主窗口右侧，宽 62%）。</summary>
    public partial class DetailDrawer : Window
    {
        private readonly ProjectItem _item;
        private ProjectDetail? _detail;
        private readonly List<ProjectVersion> _versions = new();
        private readonly EventHandler _instancesHandler;

        public DetailDrawer(ProjectItem item)
        {
            InitializeComponent();
            _item = item;
            DataContext = item;

            SiteText.Text = $"在 {(item.IsCurseForge ? "CurseForge" : "Modrinth")} 查看";
            // 注意：不要在 xaml 或代码里再给 TargetCombo 设 DisplayMemberPath ——
            // 自定义 ComboBox 模板已经用 ContentPresenter 绑定 SelectionBoxItem，叠加 DisplayMemberPath 会显示类型名。
            TargetCombo.ItemsSource = InstancesOrPlaceholder();
            TargetCombo.SelectedIndex = 0;
            SourceBtn.Visibility = Visibility.Collapsed;
            IssuesBtn.Visibility = Visibility.Collapsed;

            Loaded += (_, _) => _ = OnLoadedAsync();
            SizeChanged += (_, _) => Reposition();
            _instancesHandler = (_, _) => OnInstancesChanged();
            AppState.Current.InstancesChanged += _instancesHandler;
        }

        /// <summary>目标实例下拉：还没有实例时给一条不可选的占位项，避免下拉空白。</summary>
        private static List<InstanceItem> InstancesOrPlaceholder()
        {
            var list = AppState.Current.Instances.ToList();
            if (list.Count == 0) list.Add(InstanceItem.Placeholder("（还没有实例，请先在「实例」中创建）"));
            return list;
        }

        private void OnInstancesChanged()
        {
            Ui.Post(() =>
            {
                var sel = TargetCombo.SelectedItem as InstanceItem;
                TargetCombo.ItemsSource = InstancesOrPlaceholder();
                if (sel != null && !sel.IsPlaceholder)
                {
                    TargetCombo.SelectedItem = AppState.Current.Instances.FirstOrDefault(i => i.Id == sel.Id);
                }
                if (TargetCombo.SelectedIndex < 0) TargetCombo.SelectedIndex = 0;
                UpdateInstallButtons();
            });
        }

        /// <summary>把抽屉贴到 owner 窗口的右侧，窗口本身覆盖整个 owner（左段为压暗遮罩）。</summary>
        public void Reposition()
        {
            var owner = Owner;
            if (owner == null) return;
            var drawerWidth = Math.Min(owner.ActualWidth, Math.Max(620, owner.ActualWidth * 0.62));
            Width = owner.ActualWidth;
            Height = owner.ActualHeight;
            Left = owner.Left;
            Top = owner.Top;
            DrawerPanel.Width = drawerWidth;
            Scrim.Width = Math.Max(0, owner.ActualWidth - drawerWidth);
            Scrim.Visibility = Scrim.Width > 1 ? Visibility.Visible : Visibility.Collapsed;
        }

        private void OnScrimClick(object sender, System.Windows.Input.MouseButtonEventArgs e) => Close();

        private async Task OnLoadedAsync()
        {
            Reposition();
            AnimateOpen();
            UpdateInstallButtons();
            // 详情与版本列表并行加载：版本区不必等详情请求回来才开始
            await Task.WhenAll(LoadDetailAsync(), LoadVersionsAsync());
        }

        /// <summary>抽屉从右侧滑入，遮罩同时淡入。</summary>
        private void AnimateOpen()
        {
            var width = Math.Max(1, DrawerPanel.Width);
            var slideFrom = width;
            var tt = new TranslateTransform(slideFrom, 0);
            DrawerPanel.RenderTransform = tt;
            Scrim.Opacity = 0;
            var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
            tt.BeginAnimation(TranslateTransform.XProperty,
                new DoubleAnimation(slideFrom, 0, TimeSpan.FromMilliseconds(200)) { EasingFunction = ease });
            Scrim.BeginAnimation(OpacityProperty,
                new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(200))
                {
                    EasingFunction = new QuadraticEase { EasingMode = EasingMode.EaseOut },
                });
        }

        protected override void OnClosed(EventArgs e)
        {
            AppState.Current.InstancesChanged -= _instancesHandler;
            base.OnClosed(e);
        }

        private async Task LoadDetailAsync()
        {
            try
            {
                if (_item.IsCurseForge)
                {
                    using var doc = await AppState.Current.Api.GetJsonAsync($"api/cf/mod/{Uri.EscapeDataString(_item.Id)}");
                    if (doc.RootElement.Obj("project") is { } p) _detail = ProjectDetail.FromCurseForge(p);
                }
                else
                {
                    using var doc = await AppState.Current.Api.GetJsonAsync($"api/project/{Uri.EscapeDataString(_item.Id)}");
                    if (doc.RootElement.Obj("project") is { } p)
                    {
                        _detail = ProjectDetail.FromModrinth(p, doc.RootElement.Prop("members") is { } m ? m : default);
                    }
                }
            }
            catch (ApiException ex)
            {
                Toast.Error(ex.Message);
            }

            if (_detail == null) return;

            // 用详情数据补全头部（标题/图标等以详情为准）
            TitleText.Text = _detail.Title;
            CategoryList.ItemsSource = _detail.Categories.Concat(_detail.Loaders).Distinct().Take(12).ToList();

            var statsVm = new DetailHeaderVm(_item, _detail);
            DataContext = statsVm;

            SetLink(SiteBtn, _detail.IsCurseForge ? "在 CurseForge 查看" : "在 Modrinth 查看", !string.IsNullOrWhiteSpace(_detail.SourceUrl) || true);
            SetLink(SourceBtn, "源代码", !string.IsNullOrWhiteSpace(_detail.SourceUrl));
            SetLink(IssuesBtn, "问题反馈", !string.IsNullOrWhiteSpace(_detail.IssuesUrl));

            var compat = new List<string>();
            if (_detail.GameVersions.Count > 0) compat.Add("游戏版本 " + Fmt.JoinDistinct(_detail.GameVersions.Take(6)));
            if (_detail.Loaders.Count > 0) compat.Add("加载器 " + Fmt.JoinDistinct(_detail.Loaders.Select(Fmt.LoaderName)));
            if (compat.Count > 0) CompatText.Text = "兼容版本 " + string.Join(" · ", compat);

            RenderBody(string.IsNullOrWhiteSpace(_detail.BodyText) ? _detail.Description : _detail.BodyText);
            UpdateInstallButtons();
        }

        private static void SetLink(Button btn, string text, bool visible)
        {
            btn.Visibility = visible ? Visibility.Visible : Visibility.Collapsed;
            if (!visible || btn.Content is not StackPanel sp) return;
            var tb = sp.Children.OfType<TextBlock>().FirstOrDefault();
            if (tb != null) tb.Text = text;
        }

        /// <summary>把纯文本简介渲染成带段落 / 圆点列表的 TextBlock。</summary>
        private void RenderBody(string text)
        {
            BodyHost.Inlines.Clear();
            if (string.IsNullOrWhiteSpace(text))
            {
                BodyHost.Inlines.Add(new Run("该项目没有提供简介。") { Foreground = (Brush)FindResource("TextFaintBrush") });
                return;
            }

            var lines = text.Replace("\r\n", "\n").Split('\n');
            bool prevBlank = true;
            foreach (var raw in lines)
            {
                var line = raw.TrimEnd();
                if (line.Trim().Length == 0)
                {
                    prevBlank = true;
                    continue;
                }
                if (!prevBlank) BodyHost.Inlines.Add(new LineBreak());

                var trimmed = line.TrimStart();
                if (trimmed.StartsWith("- ", StringComparison.Ordinal) || trimmed.StartsWith("* ", StringComparison.Ordinal)
                    || trimmed.StartsWith("• ", StringComparison.Ordinal))
                {
                    var bullet = new Run("•  ") { Foreground = (Brush)FindResource("AccentBrush"), FontWeight = FontWeights.Bold };
                    BodyHost.Inlines.Add(bullet);
                    BodyHost.Inlines.Add(new Run(trimmed[2..].Trim()));
                }
                else
                {
                    BodyHost.Inlines.Add(new Run(line));
                }
                prevBlank = false;
            }
            BodyHost.Inlines.Add(new LineBreak());
        }

        private void UpdateInstallButtons()
        {
            var hasInstance = TargetCombo.SelectedItem is InstanceItem { IsPlaceholder: false };
            var isWorld = string.Equals(_item.ProjectType, "world", StringComparison.OrdinalIgnoreCase) ||
                          string.Equals(_detail?.ProjectType, "world", StringComparison.OrdinalIgnoreCase);
            // 没有任何实例时收起下拉框，改成一行说明，避免出现「只有一个占位项的空下拉」
            TargetCombo.Visibility = hasInstance ? Visibility.Visible : Visibility.Collapsed;
            NoInstanceHint.Visibility = hasInstance ? Visibility.Collapsed : Visibility.Visible;
            InstallBtn.IsEnabled = hasInstance;
            InstallText.Text = hasInstance ? (isWorld ? "安装到实例 saves" : "安装到实例") : "还没有可用实例";
            // 世界存档必须装进已有实例，不支持「新建实例并安装」
            CreateBtn.Visibility = isWorld ? Visibility.Collapsed : Visibility.Visible;
        }

        /// <summary>加载中的版本区用「骨架 + 呼吸」表现，避免长时间只有一行静态文字。</summary>
        private void SetVersionLoading(bool loading)
        {
            VersionSkeleton.Visibility = loading ? Visibility.Visible : Visibility.Collapsed;
            if (loading)
            {
                // 有骨架时不再显示静态的「正在加载版本…」，避免两套加载态叠在一起
                VersionEmpty.Visibility = Visibility.Collapsed;
                VersionSkeleton.BeginAnimation(OpacityProperty,
                    new DoubleAnimation(0.9, 0.4, TimeSpan.FromMilliseconds(750))
                    {
                        AutoReverse = true,
                        RepeatBehavior = RepeatBehavior.Forever,
                        EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut },
                    });
            }
            else
            {
                VersionSkeleton.BeginAnimation(OpacityProperty, null);
                VersionSkeleton.Opacity = 1;
            }
        }

        private async Task LoadVersionsAsync()
        {
            VersionEmpty.Text = "正在加载版本…";
            SetVersionLoading(true);
            try
            {
                if (_item.IsCurseForge)
                {
                    using var doc = await AppState.Current.Api.GetJsonAsync(
                        $"api/cf/mod/{Uri.EscapeDataString(_item.Id)}/files",
                        ApiClient.Query(("pageSize", 20)));
                    foreach (var f in doc.RootElement.Arr("files"))
                    {
                        _versions.Add(new ProjectVersion
                        {
                            Source = "curseforge",
                            Id = f.Str("id", "fileId"),
                            Name = f.Str("displayName"),
                            FileName = f.Str("fileName"),
                            ReleaseType = f.Str("releaseType"),
                            Downloads = f.Num("downloadCount"),
                            FileSize = f.Num("fileLength"),
                            DatePublished = f.Str("datePublished", "fileDate"),
                            GameVersions = f.StrList("gameVersions"),
                        });
                    }
                }
                else
                {
                    using var doc = await AppState.Current.Api.GetJsonAsync(
                        $"api/project/{Uri.EscapeDataString(_item.Id)}/versions");
                    var arr = doc.RootElement.ValueKind == JsonValueKind.Array
                        ? doc.RootElement
                        : doc.RootElement.Prop("versions") ?? default;
                    if (arr.ValueKind == JsonValueKind.Array)
                    {
                        foreach (var v in arr.EnumerateArray().Take(20))
                        {
                            var pv = new ProjectVersion
                            {
                                Source = "modrinth",
                                Id = v.Str("id"),
                                Name = v.Str("name"),
                                VersionNumber = v.Str("versionNumber"),
                                ReleaseType = v.Str("versionType", "release"),
                                Downloads = v.Num("downloads"),
                                DatePublished = v.Str("datePublished"),
                                GameVersions = v.StrList("gameVersions"),
                                Loaders = v.StrList("loaders"),
                            };
                            var files = v.Arr("files");
                            if (files.Count > 0)
                            {
                                pv.FileName = files[0].Str("filename");
                                pv.FileSize = files[0].Num("size");
                            }
                            _versions.Add(pv);
                        }
                    }
                }
            }
            catch (ApiException ex)
            {
                VersionEmpty.Text = ex.Message;
            }

            VersionList.ItemsSource = _versions;
            SetVersionLoading(false);
            VersionEmpty.Visibility = _versions.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            if (_versions.Count == 0) VersionEmpty.Text = "暂无版本数据。";
            VersionCountText2.Text = _versions.Count > 0 ? $"最近 {_versions.Count} 个" : "";
        }

        /* ------------------------------------------------------------- 操作 */
        private void OnClose(object sender, RoutedEventArgs e) => Close();

        private void OnOpenSite(object sender, RoutedEventArgs e) => OpenUrl(_detail?.SourceUrl, _item.SourceUrl);

        private void OnOpenSource(object sender, RoutedEventArgs e) => OpenUrl(_detail?.SourceUrl, "");

        private void OnOpenIssues(object sender, RoutedEventArgs e) => OpenUrl(_detail?.IssuesUrl, "");

        private static void OpenUrl(string? url, string? fallback)
        {
            var u = !string.IsNullOrWhiteSpace(url) ? url : fallback;
            if (string.IsNullOrWhiteSpace(u)) return;
            try
            {
                Process.Start(new ProcessStartInfo(u) { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                Toast.Error("无法打开链接：" + ex.Message);
            }
        }

        private async void OnInstall(object sender, RoutedEventArgs e) => await InstallToSelectedAsync(null);

        private async Task InstallToSelectedAsync(ProjectVersion? version)
        {
            if (TargetCombo.SelectedItem is not InstanceItem inst || inst.IsPlaceholder)
            {
                Toast.Error("请先在「实例」中创建一个实例");
                return;
            }

            try
            {
                if (_item.IsCurseForge)
                {
                    var body = new Dictionary<string, object>
                    {
                        ["instanceId"] = inst.Id,
                        ["type"] = string.IsNullOrWhiteSpace(_item.ProjectType) ? "mod" : _item.ProjectType,
                        ["withDependencies"] = true,
                    };
                    if (version != null) body["fileId"] = version.Id;
                    var apiPath = string.Equals(_item.ProjectType, "world", StringComparison.OrdinalIgnoreCase)
                        ? $"api/cf/world/{Uri.EscapeDataString(_item.Id)}/install"
                        : $"api/cf/mod/{Uri.EscapeDataString(_item.Id)}/install";
                    await AppState.Current.Api.PostJsonAsync(apiPath, body);
                }
                else
                {
                    var body = new Dictionary<string, object> { ["instanceId"] = inst.Id };
                    if (version != null) body["versionId"] = version.Id;
                    await AppState.Current.Api.PostJsonAsync($"api/instances/{Uri.EscapeDataString(inst.Id)}/install-mod",
                        new { projectId = _item.Id, versionId = version?.Id ?? "", title = _detail?.Title ?? _item.Title });
                }

                Toast.Success($"已开始安装「{_detail?.Title ?? _item.Title}」到「{inst.Name}」");
                AppState.Current.RefreshJobsNow();
                Close();
            }
            catch (ApiException ex)
            {
                Toast.Error(ex.Message);
            }
        }

        private async void OnInstallVersion(object sender, RoutedEventArgs e)
        {
            if (sender is not FrameworkElement fe || fe.Tag is not ProjectVersion v) return;
            await InstallToSelectedAsync(v);
        }

        private async void OnCreateInstance(object sender, RoutedEventArgs e)
        {
            var dlg = new CreateInstanceDialog("") { Owner = Owner };
            await dlg.ShowDialogAsync();
            if (dlg.CreatedInstance == null) return;
            Toast.Success($"实例「{dlg.CreatedInstance.Name}」已创建，准备完成后即可安装");
            _ = AppState.Current.RefreshInstancesAsync(true);
            var match = AppState.Current.Instances.FirstOrDefault(i => i.Id == dlg.CreatedInstance.Id);
            if (match != null)
            {
                TargetCombo.ItemsSource = InstancesOrPlaceholder();
                TargetCombo.SelectedItem = match;
                UpdateInstallButtons();
            }
        }
    }

    /// <summary>详情抽屉头部数据（把 ProjectItem 与 ProjectDetail 合并给界面用）。</summary>
    public sealed class DetailHeaderVm
    {
        public DetailHeaderVm(ProjectItem item, ProjectDetail detail)
        {
            Icon = detail.IconUrl.Length > 0 ? detail.IconUrl : item.IconUrl;
            Title = detail.Title.Length > 0 ? detail.Title : item.Title;
            Description = detail.Description.Length > 0 ? detail.Description : item.Description;
            Source = detail.Source;
            SourceLabel = detail.SourceLabel;
            TypeLabel = detail.TypeLabel;
            AuthorText = detail.AuthorText;
            DownloadsText = Fmt.Count(detail.Downloads > 0 ? detail.Downloads : item.Downloads);
            FollowsText = Fmt.Count(detail.Follows > 0 ? detail.Follows : item.Follows);
            VersionCountText = detail.VersionCount > 0 ? detail.VersionCount.ToString() : (detail.GameVersions.Count > 0 ? detail.GameVersions.Count.ToString() : "—");            LicenseText = string.IsNullOrWhiteSpace(detail.LicenseText) ? "未标注" : detail.LicenseText;
            UpdatedText = string.IsNullOrWhiteSpace(detail.UpdatedText) ? "未知" : detail.UpdatedText;
        }

        public string Icon { get; }
        public string Title { get; }
        public string Description { get; }
        public string Source { get; }
        public string SourceLabel { get; }
        public string TypeLabel { get; }
        public string AuthorText { get; }
        public string DownloadsText { get; }
        public string FollowsText { get; }
        public string VersionCountText { get; }
        public string LicenseText { get; }
        public string UpdatedText { get; }
    }
}
