using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using MCLink.App.Models;
using MCLink.App.Services;

namespace MCLink.App.Views
{
    /// <summary>发现页：hero + 搜索 + 新闻 + 内容类型 tab + 来源筛选 + 结果网格 + 原版版本。</summary>
    public partial class DiscoverView  : UserControl, IRefreshable
    {
        private readonly ObservableCollection<ProjectItem> _projects = new();
        private readonly ObservableCollection<McVersion> _vanilla = new();
        private readonly ObservableCollection<NewsItem> _news = new();
        private readonly Debouncer _searchDebounce = new(420);

        private string _type = "mod";
        private string _source = "all";
        private string _query = "";
        private int _offset;
        private bool _loading;
        private bool _hasMore;
        private bool _vanillaLoaded;
        private bool _suppressFilterEvents;
        private bool _cfHasKey;

        private static readonly string[] Loaders = { "fabric", "forge", "neoforge", "quilt" };

        public DiscoverView()
        {
            InitializeComponent();
            ProjectGrid.ItemsSource = _projects;
            VanillaGrid.ItemsSource = _vanilla;
            NewsList.ItemsSource = _news;

            ProjectGrid.MouseLeftButtonUp += OnProjectClicked;

            BuildFilterCombos();
            ApplyInitialType();
            Loaded += async (_, _) => await EnsureLoadedAsync();
            SizeChanged += (_, _) => UpdateGridColumns();
            _searchDebounce.Run(() => { });
        }

        /// <summary>--discover-type：按启动参数选中初始内容类型 tab（主要用于自动化截图/深链接）。</summary>
        private void ApplyInitialType()
        {
            var want = App.Options.DiscoverType;
            if (string.IsNullOrWhiteSpace(want)) return;
            RadioButton? target = want!.Trim().ToLowerInvariant() switch
            {
                "mod" or "mods" => TabMod,
                "modpack" or "modpacks" => TabModpack,
                "resourcepack" or "resource" => TabResource,
                "shader" or "shaders" => TabShader,
                "datapack" or "datapacks" => TabDatapack,
                "world" or "worlds" => TabWorld,
                "vanilla" => TabVanilla,
                _ => null,
            };
            if (target == null || target.IsChecked == true) return;
            _suppressFilterEvents = false;
            target.IsChecked = true;
        }

        private async Task EnsureLoadedAsync()
        {
            if (_news.IsEmpty()) _ = LoadNewsAsync();
            if (_projects.Count == 0 && !_loading) await SearchAsync(reset: true);
            _ = LoadCfStatusAsync();
        }

        public async Task RefreshAsync()
        {
            await LoadNewsAsync();
            if (_type == "vanilla") await LoadVanillaAsync(force: true);
            else await SearchAsync(reset: true);
        }

        /* ------------------------------------------------------------- 筛选控件 */
        private void BuildFilterCombos()
        {
            _suppressFilterEvents = true;
            GameVersionCombo.Items.Add("全部版本");
            foreach (var v in new[] { "26.1.2", "1.21.11", "1.21.10", "1.21.9", "1.21.8", "1.21.7", "1.21.6", "1.21.5", "1.21.4", "1.21.1", "1.20.6", "1.20.4", "1.20.1", "1.19.4", "1.19.2", "1.18.2", "1.17.1", "1.16.5", "1.12.2", "1.8.9" })
                GameVersionCombo.Items.Add(v);
            GameVersionCombo.SelectedIndex = 0;

            LoaderCombo.Items.Add("全部加载器");
            foreach (var l in Loaders) LoaderCombo.Items.Add(Fmt.LoaderName(l));
            LoaderCombo.SelectedIndex = 0;

            CategoryCombo.Items.Add("全部分类");
            foreach (var c in DefaultCategories(_type)) CategoryCombo.Items.Add(c);
            CategoryCombo.SelectedIndex = 0;

            SortCombo.Items.Add("相关度");
            SortCombo.Items.Add("下载量");
            SortCombo.Items.Add("关注数");
            SortCombo.Items.Add("最新发布");
            SortCombo.Items.Add("最近更新");
            SortCombo.SelectedIndex = 0;
            _suppressFilterEvents = false;
        }

        private static IEnumerable<string> DefaultCategories(string type) => type switch
        {
            "modpack" => new[] { "冒险", "优化", "科技", "魔法", "轻量", "挑战" },
            "resourcepack" => new[] { "写实", "卡通", "中世纪", "极简", "奇幻" },
            "shader" => new[] { "写实", "卡通", "恐怖", "梦幻", "极简" },
            "datapack" => new[] { "功能", "冒险", "实用", "世界生成" },
            "world" => new[] { "冒险", "生存", "空岛", "跑酷", "解谜", "建筑" },
            _ => new[] { "优化", "科技", "魔法", "冒险", "装饰", "工具", "存储", "世界生成" },
        };

        private string SelectedLoader => LoaderCombo.SelectedIndex <= 0 ? "" : Loaders[LoaderCombo.SelectedIndex - 1];
        private string SelectedGameVersion => GameVersionCombo.SelectedIndex <= 0 ? "" : GameVersionCombo.SelectedItem as string ?? "";
        private string SelectedCategory
        {
            get
            {
                var s = CategoryCombo.SelectedItem as string;
                return string.IsNullOrWhiteSpace(s) || s == "全部分类" ? "" : s;
            }
        }
        private string SelectedSort => SortCombo.SelectedIndex switch
        {
            1 => "downloads",
            2 => "follows",
            3 => "newest",
            4 => "updated",
            _ => "relevance",
        };

        /* ------------------------------------------------------------- 事件 */
        private async void OnTypeChecked(object sender, RoutedEventArgs e)
        {
            if (_suppressFilterEvents) return;
            if (SourceRow == null || ProjectGrid == null || CategoryCombo == null) return;
            if (sender is not RadioButton rb) return;
            _type = rb.Tag as string ?? "mod";
            ApplyHeroText();
            BuildCategoryItems();

            bool vanilla = _type == "vanilla";
            bool world = _type == "world";
            SourceRow.Visibility = vanilla ? Visibility.Collapsed : Visibility.Visible;
            FilterRow.Visibility = Visibility.Visible;
            ProjectGrid.Visibility = vanilla ? Visibility.Collapsed : Visibility.Visible;
            VanillaGrid.Visibility = vanilla ? Visibility.Visible : Visibility.Collapsed;
            GameVersionCombo.IsEnabled = !vanilla;
            LoaderCombo.IsEnabled = !vanilla && _type != "resourcepack" && _type != "datapack" && _type != "world";
            CategoryCombo.IsEnabled = !vanilla;

            // Modrinth 没有「世界」类型：世界只走 CurseForge
            SrcModrinth.IsEnabled = !world;
            if (world)
            {
                SrcModrinth.ToolTip = "Modrinth 没有世界类型，世界的搜索与下载来自 CurseForge";
                if (_source == "modrinth")
                {
                    _source = "all";
                    _suppressFilterEvents = true;
                    SrcAll.IsChecked = true;
                    _suppressFilterEvents = false;
                }
            }

            if (vanilla) await LoadVanillaAsync();
            else await SearchAsync(reset: true);
        }

        private async void OnSourceChecked(object sender, RoutedEventArgs e)
        {
            if (_suppressFilterEvents) return;
            if (ProjectGrid == null) return;
            if (sender is not RadioButton rb) return;
            _source = rb.Tag as string ?? "all";
            await SearchAsync(reset: true);
        }

        private async void OnFilterChanged(object sender, SelectionChangedEventArgs e)
        {
            if (_suppressFilterEvents) return;
            if (ProjectGrid == null || CategoryCombo == null) return;
            if (_type == "vanilla") return;
            await SearchAsync(reset: true);
        }

        private async void OnResetFilters(object sender, RoutedEventArgs e)
        {
            _suppressFilterEvents = true;
            GameVersionCombo.SelectedIndex = 0;
            LoaderCombo.SelectedIndex = 0;
            CategoryCombo.SelectedIndex = 0;
            SortCombo.SelectedIndex = 0;
            _suppressFilterEvents = false;
            await SearchAsync(reset: true);
            Toast.Info("筛选已重置");
        }

        private async void OnSearchClick(object sender, RoutedEventArgs e) => await SubmitSearchAsync();

        private async void OnSearchKeyDown(object sender, KeyEventArgs e)
        {
            if (e.Key == Key.Enter) await SubmitSearchAsync();
        }

        private async Task SubmitSearchAsync()
        {
            _query = SearchBox.Text.Trim();
            if (_type == "vanilla")
            {
                await LoadVanillaAsync(force: true);
                return;
            }
            await SearchAsync(reset: true);
        }

        private void OnSearchTextChanged(object sender, TextChangedEventArgs e)
        {
            SearchHint.Visibility = string.IsNullOrEmpty(SearchBox.Text) ? Visibility.Visible : Visibility.Collapsed;
            var text = SearchBox.Text.Trim();
            if (text == _query) return;
            _searchDebounce.Run(async () =>
            {
                _query = SearchBox.Text.Trim();
                if (_type == "vanilla") await LoadVanillaAsync(force: true);
                else await SearchAsync(reset: true);
            });
        }

        private async void OnScrollChanged(object sender, ScrollChangedEventArgs e)
        {
            // 接近底部时自动加载更多
            if (!_hasMore || _loading) return;
            if (e.VerticalOffset + e.ViewportHeight >= e.ExtentHeight - 320)
            {
                await SearchAsync(reset: false);
            }
        }

        private void OnWheel(object sender, MouseWheelEventArgs e)
        {
            // 新闻横向滚动
            if (NewsScroller.IsMouseOver)
            {
                NewsScroller.ScrollToHorizontalOffset(NewsScroller.HorizontalOffset - e.Delta);
                e.Handled = true;
            }
        }

        private void OnScrollerLoaded(object sender, RoutedEventArgs e)
        {
            UpdateGridColumns();
        }

        /// <summary>按可用宽度决定结果网格列数（卡片不再固定 282px）。</summary>
        private void UpdateGridColumns()
        {
            var width = ResultsHost.ActualWidth > 0 ? ResultsHost.ActualWidth : Scroller.ViewportWidth - 64;
            if (width <= 0) return;

            var projects = FindUniformGrid(ProjectGrid);
            if (projects != null)
            {
                projects.Columns = Math.Max(2, Math.Min(6, (int)Math.Floor((width + 14) / (252 + 14))));
            }

            var vanilla = FindUniformGrid(VanillaGrid);
            if (vanilla != null)
            {
                vanilla.Columns = Math.Max(2, Math.Min(8, (int)Math.Floor((width + 14) / (200 + 14))));
            }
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

        private async void OnLoadMore(object sender, RoutedEventArgs e) => await SearchAsync(reset: false);

        private async void OnReloadNews(object sender, RoutedEventArgs e) => await LoadNewsAsync();

        private async void OnVanillaCreate(object sender, RoutedEventArgs e)
        {
            if (sender is not FrameworkElement fe || fe.Tag is not McVersion v) return;
            var dlg = new CreateInstanceDialog(v.Id) { Owner = Window.GetWindow(this) };
            await dlg.ShowDialogAsync();
            if (dlg.CreatedInstance != null)
            {
                Toast.Success($"已创建实例「{dlg.CreatedInstance.Name}」，正在后台准备文件");
                _ = AppState.Current.RefreshInstancesAsync(true);
            }
        }

        private void OnProjectClicked(object sender, MouseButtonEventArgs e)
        {
            if (e.OriginalSource is DependencyObject src)
            {
                var fe = FindAncestorWithData<FrameworkElement>(src, ProjectGrid);
                if (fe?.DataContext is ProjectItem item)
                {
                    OpenDetail(item);
                    e.Handled = true;
                }
            }
        }

        /// <summary>当前已加载的第一个搜索结果（--dialog detail 截图时复用）。</summary>
        public ProjectItem? FirstProject => _projects.Count > 0 ? _projects[0] : null;

        public void OpenDetail(ProjectItem item)
        {
            var drawer = new DetailDrawer(item);
            var host = Window.GetWindow(this);
            if (host != null) drawer.Owner = host;
            drawer.Show();
        }

        private static T? FindAncestorWithData<T>(DependencyObject start, DependencyObject stop) where T : FrameworkElement
        {
            var cur = start;
            while (cur != null && cur != stop)
            {
                if (cur is T t && t.DataContext is ProjectItem) return t;
                cur = VisualTreeHelper.GetParent(cur);
            }
            return null;
        }

        /* ------------------------------------------------------------- hero 文案 */
        private void ApplyHeroText()
        {
            HeroAccent.Text = Fmt.TypeName(_type);
            switch (_type)
            {
                case "vanilla":
                    Eyebrow.Text = "MCLINK · MINECRAFT 原版";
                    HeroTitle.Inlines.Clear();
                    HeroTitle.Inlines.Add(new System.Windows.Documents.Run("安装 ") { Foreground = (Brush)FindResource("TextBrush") });
                    HeroTitle.Inlines.Add(new System.Windows.Documents.Run("原版 Minecraft") { Foreground = (Brush)FindResource("AccentBrush") });
                    HeroTitle.Inlines.Add(new System.Windows.Documents.Run(" 并创建实例") { Foreground = (Brush)FindResource("TextBrush") });
                    HeroSub.Text = "选择任意正式版或快照版本，一键创建实例；创建时也可继续搭配 Forge / Fabric / Quilt 与 OptiFine。";
                    SetHint("搜索版本号，例如 1.20.1…");
                    break;
                case "modpack":
                    SetTitle("整合包");
                    HeroSub.Text = "搜索 Modrinth 与 CurseForge 上的整合包，一键新建实例并自动下载全部内容。";
                    SetHint("搜索整合包……");
                    break;
                case "resourcepack":
                    SetTitle("资源包");
                    HeroSub.Text = "为你的实例挑选材质包，查看兼容版本后直接安装到本地实例。";
                    SetHint("搜索资源包……");
                    break;
                case "shader":
                    SetTitle("光影");
                    HeroSub.Text = "安装光影包，让方块世界的光线变得真实。需要 Iris 或 OptiFine 支持。";
                    SetHint("搜索光影……");
                    break;
                case "datapack":
                    SetTitle("数据包");
                    HeroSub.Text = "为世界添加新的玩法内容，下载后放入实例 datapacks 目录。";
                    SetHint("搜索数据包……");
                    break;
                case "world":
                    SetTitle("世界");
                    HeroSub.Text = "下载 CurseForge 上的成品世界存档（冒险地图、空岛、跑酷等），一键解压安装到实例的 saves 目录。";
                    SetHint("搜索世界、地图……");
                    break;
                default:
                    SetTitle("模组");
                    HeroSub.Text = "搜索 Modrinth 与 CurseForge 上海量的 Minecraft 内容，查看版本与依赖，一键安装到本地实例。";
                    SetHint("搜索模组、整合包、资源包……");
                    break;
            }
        }

        private void SetTitle(string word)
        {
            HeroTitle.Inlines.Clear();
            HeroTitle.Inlines.Add(new System.Windows.Documents.Run("发现新的 ") { Foreground = (Brush)FindResource("TextBrush") });
            HeroTitle.Inlines.Add(new System.Windows.Documents.Run(word) { Foreground = (Brush)FindResource("AccentBrush") });
            HeroTitle.Inlines.Add(new System.Windows.Documents.Run(" 与更多内容") { Foreground = (Brush)FindResource("TextBrush") });
        }

        private void SetHint(string hint) => SearchHint.Text = hint;

        private void BuildCategoryItems()
        {
            if (CategoryCombo == null) return;
            _suppressFilterEvents = true;
            CategoryCombo.Items.Clear();
            CategoryCombo.Items.Add("全部分类");
            foreach (var c in DefaultCategories(_type)) CategoryCombo.Items.Add(c);
            CategoryCombo.SelectedIndex = 0;
            _suppressFilterEvents = false;
        }

        private void ShowStatus(string text, string iconKey, bool visible = true)
        {
            StatusText.Text = text;
            StatusIcon.Data = (Geometry)FindResource(iconKey);
            StatusPanel.Visibility = visible ? Visibility.Visible : Visibility.Collapsed;
        }

        /* ------------------------------------------------------------- 数据加载 */
        private async Task LoadCfStatusAsync()
        {
            try
            {
                using var doc = await AppState.Current.Api.GetJsonAsync("api/cf/status");
                _cfHasKey = doc.RootElement.Bool("hasKey");
                CfStatusPill.Visibility = _cfHasKey ? Visibility.Collapsed : Visibility.Visible;
                CfStatusText.Text = doc.RootElement.Bool("viaKey") ? "已配置" : "无 Key";
                if (!_cfHasKey)
                {
                    var note = doc.RootElement.Str("note");
                    CfStatusPill.ToolTip = note.Length > 0 ? note : "未配置 CurseForge API Key，使用公开镜像";
                }
            }
            catch
            {
                CfStatusPill.Visibility = Visibility.Visible;
                CfStatusText.Text = "不可用";
            }
        }

        private async Task SearchAsync(bool reset)
        {
            if (_loading) return;
            if (_type == "vanilla")
            {
                await LoadVanillaAsync();
                return;
            }

            _loading = true;
            if (reset)
            {
                _offset = 0;
                _projects.Clear();
                ShowStatus(_query.Length > 0 ? $"正在搜索「{_query}」…" : "正在加载内容…", "IconSearch");
                ResultCount.Text = "";
            }

            try
            {
                var q = ApiClient.Query(
                    ("type", _type),
                    ("q", _query),
                    ("gameVersion", SelectedGameVersion),
                    ("loader", SelectedLoader),
                    ("category", SelectedCategory),
                    ("sort", SelectedSort),
                    ("limit", 24),
                    ("offset", _offset),
                    ("source", _source));

                using var doc = await AppState.Current.Api.GetJsonAsync("api/search", q);
                var result = SearchResult.FromJson(doc.RootElement, _source);

                foreach (var hit in result.Hits)
                {
                    if (_projects.Any(p => p.StableKey == hit.StableKey)) continue;
                    _projects.Add(hit);
                }

                _offset += result.Hits.Count;
                _hasMore = (_source == "all" && (result.HasMoreModrinth || result.HasMoreCurseforge))
                           || (_source == "modrinth" && result.HasMoreModrinth)
                           || (_source == "curseforge" && result.HasMoreCurseforge)
                           || (_source == "curseforge" && result.HasMoreCurseforge && result.TotalCurseforge > 0);

                UpdateResultCount(result);
                UpdateStatusAfterSearch(result);
                MoreButton.Visibility = _hasMore && !_loading ? Visibility.Visible : Visibility.Collapsed;

                // 首屏结果淡入，避免网格「啪」地整块出现（翻页时不做，防止无限滚动闪烁）
                if (reset && _projects.Count > 0)
                {
                    ProjectGrid.Opacity = 1;
                    ProjectGrid.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(180))
                    {
                        FillBehavior = FillBehavior.Stop,
                        EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
                    });
                }
            }
            catch (ApiException e)
            {
                if (_projects.Count == 0) ShowStatus(e.Message, "IconAlert");
                Toast.Error(e.Message);
            }
            finally
            {
                _loading = false;
                RefreshIdleVisual();
            }
        }

        private void UpdateStatusAfterSearch(SearchResult r)
        {
            if (_projects.Count > 0)
            {
                ShowStatus("", "IconPackage", false);
                return;
            }
            // CurseForge 无 Key / 不可用时优雅降级
            if (_source == "curseforge" && r.TotalCurseforge <= 0 && r.Hits.Count == 0)
            {
                ShowStatus(_cfHasKey
                    ? "CurseForge 暂无数据，可稍后重试或检查网络。"
                    : "CurseForge 暂无数据（未配置 API Key，且公开镜像暂时不可用）。\n可在「设置 → CurseForge」中填入 API Key 后重试。", "IconAlert");
                return;
            }
            ShowStatus(_query.Length > 0 ? $"没有找到与「{_query}」匹配的结果，换个关键词试试。" : "这个分类下暂时没有内容。", "IconSearch");
        }

        private void UpdateResultCount(SearchResult r)
        {
            long total = r.Total;
            if (r.TotalModrinth > 0 || r.TotalCurseforge > 0) total = r.TotalModrinth + r.TotalCurseforge;
            if (total <= 0)
            {
                ResultCount.Text = _projects.Count > 0 ? $"已显示 {_projects.Count} 个结果" : "";
                return;
            }
            // 与网页版一致：已显示 N / 共 M 个结果（来源分布不额外展示，避免过长）
            ResultCount.Text = _projects.Count > 0 && total > _projects.Count
                ? $"已显示 {_projects.Count} / 共 {total:N0} 个结果"
                : $"共 {total:N0} 个结果";
        }

        private void RefreshIdleVisual()
        {
            MoreButton.Visibility = _hasMore ? Visibility.Visible : Visibility.Collapsed;
        }

        private async Task LoadNewsAsync()
        {
            try
            {
                using var doc = await AppState.Current.Api.GetJsonAsync("api/news", ApiClient.Query(("limit", 12)));
                var items = doc.RootElement.Arr("items");
                if (items.Count == 0) items = doc.RootElement.Arr("news");
                _news.Clear();
                foreach (var it in items.Take(10))
                {
                    var image = it.Str("imageUrl");
                    if (image.Length == 0) image = it.Str("image");
                    if (image.Length == 0) image = it.Str("thumbnail");
                    _news.Add(new NewsItem
                    {
                        Title = it.Str("title"),
                        Tag = it.Str("tag"),
                        Category = it.Str("category", it.Str("tag", "Minecraft")),
                        Date = it.Str("date"),
                        Text = it.Str("text"),
                        ImageUrl = image,
                        Link = it.Str("readMoreLink", "link"),
                    });
                }
                NewsPanel.Visibility = _news.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
            }
            catch
            {
                NewsPanel.Visibility = Visibility.Collapsed;
            }
        }

        private async Task LoadVanillaAsync(bool force = false)
        {
            if (_vanillaLoaded && !force) return;
            _vanillaLoaded = true;
            ShowStatus("正在加载原版版本列表…", "IconGamepad");

            try
            {
                var q = ApiClient.Query(("type", "release"), ("limit", 400));
                using var doc = await AppState.Current.Api.GetJsonAsync("api/minecraft/versions", q);
                var list = new List<McVersion>();
                foreach (var it in doc.RootElement.Arr("versions"))
                {
                    list.Add(new McVersion
                    {
                        Id = it.Str("id"),
                        Type = it.Str("type", "release"),
                        ReleaseTime = it.Str("releaseTime"),
                    });
                }

                // 版本号搜索
                if (_query.Length > 0)
                {
                    list = list.Where(v => v.Id.StartsWith(_query, StringComparison.OrdinalIgnoreCase)
                                           || v.Id.Contains(_query, StringComparison.OrdinalIgnoreCase)).ToList();
                }

                _vanilla.Clear();
                foreach (var v in list) _vanilla.Add(v);

                ResultCount.Text = list.Count > 0 ? $"共 {list.Count} 个原版版本" : "";
                ShowStatus(list.Count == 0 ? "没有匹配的版本。" : "", "IconGamepad", list.Count == 0);
            }
            catch (ApiException e)
            {
                ShowStatus(e.Message, "IconAlert");
            }
        }
    }

    internal static class CollectionExtensions
    {
        public static bool IsEmpty<T>(this IEnumerable<T> e) => !e.Any();
    }
}
