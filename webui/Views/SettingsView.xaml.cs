using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using MCLink.App.Models;
using MCLink.App.Services;

namespace MCLink.App.Views
{
    public partial class SettingsView  : UserControl, IRefreshable
    {
        private bool _loaded;
        private bool _suppress;
        private List<JavaRuntime> _java = new();

        public SettingsView()
        {
            InitializeComponent();
            Loaded += async (_, _) =>
            {
                if (_loaded) return;
                _loaded = true;
                await LoadAsync();
            };
        }

        public async Task RefreshAsync()
        {
            await LoadAsync();
        }

        private async Task LoadAsync()
        {
            _draft = ThemeService.Current.Clone();
            BuildThemeSection();

            await AppState.Current.LoadSettingsAsync();
            _suppress = true;
            try
            {
                var s = AppState.Current.Settings ?? new AppSettings();
                MemorySlider.Value = Math.Clamp(s.MemoryMB, 512, 16384);
                MemoryBox.Text = s.MemoryMB.ToString();
                ConcurrentBox.Text = s.MaxConcurrent.ToString();
                ThreadsBox.Text = s.DownloadThreads.ToString();
                JavaPathBox.Text = s.JavaPath;
                UsernameBox.Text = s.Username;
                YggdrasilSwitch.IsChecked = s.UseYggdrasil;
                CfKeyBox.Text = s.CfApiKey;
            }
            finally
            {
                _suppress = false;
            }

            await LoadJavaAsync();
            await LoadCfStatusAsync();
        }

        private async Task LoadJavaAsync()
        {
            try
            {
                using var doc = await AppState.Current.Api.GetJsonAsync("api/java");
                var arr = doc.RootElement.Prop("java") ?? doc.RootElement;
                _java = arr.ValueKind == System.Text.Json.JsonValueKind.Array
                    ? arr.EnumerateArray().Select(JavaRuntime.FromJson).ToList()
                    : new List<JavaRuntime>();
            }
            catch (ApiException)
            {
                _java = new List<JavaRuntime>();
            }

            _suppress = true;
            JavaCombo.Items.Clear();
            JavaCombo.Items.Add(new JavaRuntime { Path = "", Version = "", Major = -1, Vendor = "手动输入完整路径" });
            foreach (var j in _java) JavaCombo.Items.Add(j);
            // 当前保存的 javaPath 若匹配到已检测到的运行时，则选中它
            var current = JavaPathBox.Text.Trim();
            var match = _java.FindIndex(j => string.Equals(j.Path, current, StringComparison.OrdinalIgnoreCase));
            JavaCombo.SelectedIndex = match >= 0 ? match + 1 : 0;
            _suppress = false;

            JavaHint.Text = _java.Count == 0
                ? "未检测到 Java 运行时，可手动填写完整路径。"
                : $"已检测到 {_java.Count} 个 Java 运行时，可从上方下拉选择，也可以手动填写完整路径。";
        }

        private async Task LoadCfStatusAsync()
        {
            try
            {
                using var doc = await AppState.Current.Api.GetJsonAsync("api/cf/status");
                var hasKey = doc.RootElement.Bool("hasKey");
                var viaKey = doc.RootElement.Bool("viaKey");
                var note = doc.RootElement.Str("note");
                CfStateText.Text = hasKey ? (viaKey ? "已启用" : "Key 无效") : "未配置";
                CfStatePill.Background = hasKey
                    ? new SolidColorBrush(Color.FromArgb(0x33, 0x1B, 0xD9, 0x6A))
                    : new SolidColorBrush(Color.FromArgb(0x33, 0xF1, 0x64, 0x36));
                CfStatePill.BorderBrush = hasKey
                    ? new SolidColorBrush(Color.FromArgb(0x66, 0x1B, 0xD9, 0x6A))
                    : new SolidColorBrush(Color.FromArgb(0x66, 0xF1, 0x64, 0x36));
                CfHint.Text = note;
            }
            catch (ApiException)
            {
                CfStateText.Text = "不可用";
                CfHint.Text = "无法获取 CurseForge 状态（服务未就绪）。";
            }
        }

        /* ------------------------------------------------------------- 事件 */
        private void OnMemorySliderChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
        {
            // XAML 初始化期间控件字段尚未赋值，必须判空
            if (_suppress || MemoryBox == null || MemorySlider == null) return;
            _suppress = true;
            MemoryBox.Text = ((int)Math.Round(e.NewValue / 256) * 256).ToString();
            _suppress = false;
        }

        private void OnMemoryBoxChanged(object sender, TextChangedEventArgs e)
        {
            if (_suppress || MemoryBox == null || MemorySlider == null) return;
            if (!int.TryParse(MemoryBox.Text, out var v)) return;
            _suppress = true;
            MemorySlider.Value = Math.Clamp(v, 512, 16384);
            _suppress = false;
        }

        private void OnJavaComboChanged(object sender, SelectionChangedEventArgs e)
        {
            if (_suppress || JavaCombo == null || JavaPathBox == null) return;
            if (JavaCombo.SelectedItem is JavaRuntime j && !string.IsNullOrWhiteSpace(j.Path)) JavaPathBox.Text = j.Path;
        }

        private void OnGetCfKey(object sender, RoutedEventArgs e)
        {
            try
            {
                Process.Start(new ProcessStartInfo("https://console.curseforge.com/") { UseShellExecute = true });
            }
            catch (Exception)
            {
                Toast.Error("无法打开浏览器");
            }
        }

        private async void OnSave(object sender, RoutedEventArgs e)
        {
            var patch = new Dictionary<string, object?>();
            if (int.TryParse(MemoryBox.Text, out var mem)) patch["memoryMB"] = Math.Clamp(mem, 512, 16384);
            if (int.TryParse(ConcurrentBox.Text, out var conc)) patch["maxConcurrent"] = Math.Clamp(conc, 1, 32);
            if (int.TryParse(ThreadsBox.Text, out var th)) patch["fileThreads"] = Math.Clamp(th, 1, 16);
            patch["javaPath"] = JavaPathBox.Text.Trim();
            patch["username"] = UsernameBox.Text.Trim();
            patch["authType"] = YggdrasilSwitch.IsChecked == true ? "yggdrasil" : "offline";
            patch["cfApiKey"] = CfKeyBox.Text.Trim();
            patch["theme"] = ThemePayload();

            SaveButton.IsEnabled = false;
            try
            {
                await AppState.Current.SaveSettingsAsync(patch);
                await LoadCfStatusAsync();
                Toast.Success("设置已保存");
            }
            catch (ApiException ex)
            {
                Toast.Error("保存失败：" + ex.Message);
            }
            finally
            {
                SaveButton.IsEnabled = true;
            }
        }

        /* ------------------------------------------------------------ 外观 / 主题 */

        private const int SwatchCount = 12;
        private static readonly string[] SwatchPalette =
        {
            "#1BD96A", "#3D9BFF", "#A97BFF", "#FFB347", "#FF6B6B", "#4CC9F0",
            "#F16436", "#F472B6", "#22D3EE", "#A3E635", "#8B5CF6", "#F59E0B",
        };

        private readonly List<Border> _presetCards = new();
        private readonly Dictionary<string, Border> _swatchBorders = new();
        private ThemeConfig _draft = ThemeService.Current.Clone();
        private bool _themeSuppress;

        /// <summary>构建预设卡片与色板按钮（只建一次）。</summary>
        private void BuildThemeSection()
        {
            if (_presetCards.Count > 0) return;

            foreach (var preset in ThemePresets.All)
            {
                _presetCards.Add(BuildPresetCard(preset));
            }
            foreach (var card in _presetCards) PresetList.Items.Add(card);

            // 自定义色板：强调色 / 背景色 / 卡片色 三行，每行 12 个色块
            AddSwatchRow("强调色", "accent");
            AddSwatchRow("背景色", "background");
            AddSwatchRow("卡片色", "surface");

            RefreshThemeControls();
        }

        private Border BuildPresetCard(ThemePresetInfo preset)
        {
            var swatch = new StackPanel { Orientation = Orientation.Horizontal };
            swatch.Children.Add(MakeDot(preset.AccentPreview));
            swatch.Children.Add(MakeDot(preset.BackgroundPreview));
            swatch.Children.Add(MakeDot(preset.SurfacePreview));

            var texts = new StackPanel { Margin = new Thickness(10, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
            var title = new TextBlock
            {
                Text = preset.Title,
                FontSize = 13,
                FontWeight = FontWeights.SemiBold,
            };
            // 用 SetResourceReference 而不是 FindResource：换主题时画刷是「整键替换」的，
            // 抓快照会让这些动态生成的元素停留在旧配色（浅色主题下卡片仍是黑块）。
            title.SetResourceReference(TextBlock.ForegroundProperty, "TextBrush");
            texts.Children.Add(title);
            var sub = new TextBlock
            {
                Text = preset.Subtitle,
                FontSize = 11,
                Margin = new Thickness(0, 2, 0, 0),
            };
            sub.SetResourceReference(TextBlock.ForegroundProperty, "TextFaintBrush");
            texts.Children.Add(sub);

            var content = new StackPanel { Orientation = Orientation.Horizontal };
            content.Children.Add(swatch);
            content.Children.Add(texts);

            var card = new Border
            {
                Child = content,
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(12, 10, 16, 10),
                Margin = new Thickness(0, 0, 10, 10),
                BorderThickness = new Thickness(1),
                Cursor = System.Windows.Input.Cursors.Hand,
                Tag = preset.Key,
            };
            card.SetResourceReference(Border.BackgroundProperty, "SurfaceBrush");
            card.SetResourceReference(Border.BorderBrushProperty, "BorderBrushSoft");
            card.MouseLeftButtonUp += (_, _) => ApplyPreset(preset.Key);
            return card;
        }

        private static Border MakeDot(Brush brush) => new()
        {
            Width = 16,
            Height = 16,
            CornerRadius = new CornerRadius(5),
            Background = brush,
            Margin = new Thickness(0, 0, 4, 0),
        };

        private void AddSwatchRow(string label, string field)
        {
            var row = new StackPanel { Margin = new Thickness(0, 0, 0, 6) };
            var rowLabel = new TextBlock
            {
                Text = label,
                FontSize = 11,
                Margin = new Thickness(0, 0, 0, 4),
            };
            rowLabel.SetResourceReference(TextBlock.ForegroundProperty, "TextFaintBrush");
            row.Children.Add(rowLabel);
            var wrap = new WrapPanel();
            for (int i = 0; i < SwatchCount; i++)
            {
                var hex = SwatchPalette[i % SwatchPalette.Length];
                var dot = new Border
                {
                    Width = 22,
                    Height = 22,
                    CornerRadius = new CornerRadius(7),
                    Background = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex)!),
                    Margin = new Thickness(0, 0, 6, 6),
                    BorderThickness = new Thickness(2),
                    BorderBrush = Brushes.Transparent,
                    Cursor = System.Windows.Input.Cursors.Hand,
                    Tag = (field, hex),
                };
                dot.MouseLeftButtonUp += (_, _) =>
                {
                    if (dot.Tag is (string f, string h)) ApplyCustomColor(f, h);
                };
                _swatchBorders[$"{field}:{hex}"] = dot;
                wrap.Children.Add(dot);
            }
            row.Children.Add(wrap);
            CustomColorRows.Children.Add(row);
        }

        private void ApplyPreset(string key)
        {
            if (_themeSuppress) return;
            _draft = ThemeConfig.ForPreset(key);
            ThemeService.Apply(_draft, animate: true);
            ThemeService.SaveCached(_draft);
            BumpPresetCards(key);
            PulseFeedback();
            RefreshThemeControls();
            _ = PersistThemeAsync();
        }

        private void ApplyCustomColor(string field, string hex)
        {
            if (_themeSuppress) return;
            var cfg = _draft.Clone();
            cfg.Preset = "custom";
            switch (field)
            {
                case "accent": cfg.Accent = ThemeService.Hex(Parse(hex)); break;
                case "background": cfg.Background = ThemeService.Hex(Parse(hex)); break;
                case "surface": cfg.Surface = ThemeService.Hex(Parse(hex)); break;
                default: return;
            }
            ThemeService.Apply(cfg, animate: true);
            _draft = cfg;
            ThemeService.SaveCached(cfg);
            BumpPresetCards(cfg.Preset);
            PulseFeedback();
            RefreshThemeControls();
            _ = PersistThemeAsync();
        }

        private void OnHexChanged(object sender, TextChangedEventArgs e)
        {
            if (_themeSuppress || !IsLoaded) return;
            if (AccentHexBox == null || BackgroundHexBox == null || SurfaceHexBox == null) return;
            if (!ColorUtil.TryParse(AccentHexBox.Text, out _)
                && !ColorUtil.TryParse(BackgroundHexBox.Text, out _)
                && !ColorUtil.TryParse(SurfaceHexBox.Text, out _)) return;

            var cfg = _draft.Clone();
            cfg.Preset = "custom";
            if (ColorUtil.TryParse(AccentHexBox.Text, out var a)) cfg.Accent = ThemeService.Hex(a);
            if (ColorUtil.TryParse(BackgroundHexBox.Text, out var b)) cfg.Background = ThemeService.Hex(b);
            if (ColorUtil.TryParse(SurfaceHexBox.Text, out var s)) cfg.Surface = ThemeService.Hex(s);
            if (cfg.Accent == _draft.Accent && cfg.Background == _draft.Background && cfg.Surface == _draft.Surface) return;
            _draft = cfg;
            ThemeService.Apply(cfg, animate: true);
            ThemeService.SaveCached(cfg);
            BumpPresetCards("custom");
            PulseFeedback();
            _ = PersistThemeAsync();
        }

        private void OnSwatchClick(object sender, System.Windows.Input.MouseButtonEventArgs e) => RefreshPickerPreview();

        private void OnHsvChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
        {
            if (PickerSwatch == null || HueSlider == null || SatSlider == null || ValSlider == null) return;
            RefreshPickerPreview();
        }

        private void RefreshPickerPreview()
        {
            var c = ColorUtil.FromHsv(HueSlider.Value, SatSlider.Value / 100.0, ValSlider.Value / 100.0);
            PickerSwatch.Background = new SolidColorBrush(c);
        }

        private void OnApplyPicker(object sender, RoutedEventArgs e)
        {
            var c = ColorUtil.FromHsv(HueSlider.Value, SatSlider.Value / 100.0, ValSlider.Value / 100.0);
            ApplyCustomColor("accent", ThemeService.Hex(c));
        }

        /// <summary>预设卡片选中反馈：先缩到 1.03 再弹回（≤240ms）。</summary>
        private void BumpPresetCards(string? activeKey)
        {
            foreach (var card in _presetCards)
            {
                var active = (card.Tag as string) == activeKey;
                // 走资源引用（而非 FindResource 快照），换主题后选中/未选中配色都能自动跟着变
                card.SetResourceReference(Border.BorderBrushProperty, active ? "AccentBrush" : "BorderBrushSoft");
                card.SetResourceReference(Border.BackgroundProperty, active ? "AccentSoftBrush" : "SurfaceBrush");

                if (!active) continue;
                var scale = card.RenderTransform as System.Windows.Media.ScaleTransform;
                if (scale == null)
                {
                    scale = new System.Windows.Media.ScaleTransform(1, 1);
                    card.RenderTransform = scale;
                    card.RenderTransformOrigin = new Point(0.5, 0.5);
                }
                var anim = new System.Windows.Media.Animation.DoubleAnimation(1, 1.03, TimeSpan.FromMilliseconds(110))
                {
                    AutoReverse = true,
                    EasingFunction = new System.Windows.Media.Animation.CubicEase
                    {
                        EasingMode = System.Windows.Media.Animation.EasingMode.EaseOut,
                    },
                };
                scale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleXProperty, anim);
                scale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleYProperty, anim);
            }
        }

        /// <summary>主题切换的品牌块 / 主按钮脉冲反馈。</summary>
        private void PulseFeedback()
        {
            if (Window.GetWindow(this) is MainWindow win)
            {
                win.PulseBrand();
            }
            var scale = SaveButton.RenderTransform as System.Windows.Media.ScaleTransform;
            if (scale == null)
            {
                scale = new System.Windows.Media.ScaleTransform(1, 1);
                SaveButton.RenderTransform = scale;
                SaveButton.RenderTransformOrigin = new Point(0.5, 0.5);
            }
            var anim = new System.Windows.Media.Animation.DoubleAnimation(1, 1.05, TimeSpan.FromMilliseconds(110))
            {
                AutoReverse = true,
                EasingFunction = new System.Windows.Media.Animation.CubicEase
                {
                    EasingMode = System.Windows.Media.Animation.EasingMode.EaseOut,
                },
            };
            scale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleXProperty, anim);
            scale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleYProperty, anim);
        }

        /// <summary>把当前配置回写到各控件（不再触发应用逻辑）。</summary>
        private void RefreshThemeControls()
        {
            _themeSuppress = true;
            try
            {
                AccentHexBox.Text = " " + _draft.Accent;
                BackgroundHexBox.Text = " " + _draft.Background;
                SurfaceHexBox.Text = " " + _draft.Surface;

                foreach (var (key, dot) in _swatchBorders)
                {
                    var parts = key.Split(':');
                    var field = parts[0];
                    var hex = parts[1];
                    var current = field switch
                    {
                        "accent" => _draft.Accent,
                        "background" => _draft.Background,
                        _ => _draft.Surface,
                    };
                    dot.BorderBrush = string.Equals(current, hex, StringComparison.OrdinalIgnoreCase)
                        ? (Brush)FindResource("TextBrush")
                        : Brushes.Transparent;
                }

                if (ColorUtil.TryParse(_draft.Accent, out var accent))
                {
                    var (h, s, v) = ColorUtil.ToHsv(accent);
                    HueSlider.Value = h;
                    SatSlider.Value = s * 100.0;
                    ValSlider.Value = v * 100.0;
                    PickerSwatch.Background = new SolidColorBrush(accent);
                }
                BumpPresetCards(_draft.Preset);
            }
            finally
            {
                _themeSuppress = false;
            }
        }

        private static Color Parse(string hex)
        {
            ColorUtil.TryParse(hex, out var c);
            return c;
        }

        private object ThemePayload() => new
        {
            preset = _draft.Preset,
            accent = _draft.Accent,
            background = _draft.Background,
            surface = _draft.Surface,
        };

        private async Task PersistThemeAsync()
        {
            try
            {
                await AppState.Current.Api.PutJsonAsync("api/settings", new { theme = ThemePayload() });
            }
            catch (Exception)
            {
                // 后端不可用时保留本地缓存，下次保存设置时会一并提交
            }
        }

        private async void OnResetMirrors(object sender, RoutedEventArgs e)
        {
            try
            {
                await AppState.Current.Api.PostJsonAsync("api/settings/mirrors/reset", new { });
                Toast.Success("镜像源已重置为默认值");
            }
            catch (ApiException ex)
            {
                Toast.Error("重置失败：" + ex.Message);
            }
        }

        private async void OnTestMirrors(object sender, RoutedEventArgs e)
        {
            MirrorResultPanel.Children.Clear();
            var tip = new TextBlock
            {
                Text = "正在测试镜像延迟…",
                FontSize = 12,
                Foreground = (Brush)FindResource("TextMutedBrush"),
            };
            MirrorResultPanel.Children.Add(tip);
            try
            {
                using var doc = await AppState.Current.Api.PostJsonAsync("api/mirrors/test", new { });
                MirrorResultPanel.Children.Clear();
                if (doc.RootElement.Obj("results") is not { } results)
                {
                    tip.Text = "没有返回测速结果。";
                    return;
                }
                foreach (var group in results.EnumerateObject())
                {
                    var header = new TextBlock
                    {
                        Text = group.Name,
                        FontSize = 11.5,
                        FontWeight = FontWeights.Bold,
                        Foreground = (Brush)FindResource("TextMutedBrush"),
                        Margin = new Thickness(0, 10, 0, 6),
                    };
                    MirrorResultPanel.Children.Add(header);

                    var wrap = new WrapPanel();
                    foreach (var r in group.Value.EnumerateArray())
                    {
                        var ok = r.Bool("ok");
                        var ms = r.Num("ms");
                        var name = r.Str("name");
                        wrap.Children.Add(MakeMirrorChip(name, ok, ms));
                    }
                    MirrorResultPanel.Children.Add(wrap);
                }
                if (MirrorResultPanel.Children.Count == 0) tip.Text = "没有返回测速结果。";
            }
            catch (ApiException ex)
            {
                tip.Text = "测速失败：" + ex.Message;
            }
        }

        private static Border MakeMirrorChip(string name, bool ok, double ms)
        {
            var fg = ok
                ? new SolidColorBrush(Color.FromRgb(0xA9, 0xF6, 0xC6))
                : new SolidColorBrush(Color.FromRgb(0xFF, 0x6B, 0x6B));
            var b = new Border
            {
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(999),
                Height = 26,
                Padding = new Thickness(10, 0, 10, 0),
                Margin = new Thickness(0, 0, 8, 8),
                Background = new SolidColorBrush(Color.FromArgb(0x14, 0xFF, 0xFF, 0xFF)),
                BorderBrush = (Brush)Application.Current.FindResource("BorderBrushSoft"),
            };
            var sp = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            sp.Children.Add(new TextBlock
            {
                Text = name,
                FontSize = 11.5,
                Foreground = (Brush)Application.Current.FindResource("TextSoftBrush"),
                VerticalAlignment = VerticalAlignment.Center,
            });
            sp.Children.Add(new TextBlock
            {
                Text = ok ? $"  {ms:0} ms" : "  超时",
                FontSize = 11.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = fg,
                VerticalAlignment = VerticalAlignment.Center,
            });
            b.Child = sp;
            return b;
        }
    }
}
