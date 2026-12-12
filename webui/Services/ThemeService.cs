using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace MCLink.App.Services
{
    /// <summary>主题配置：预设名 + 三个基色（强调色 / 背景色 / 卡片色）。</summary>
    public sealed class ThemeConfig
    {
        public string Preset { get; set; } = "green";
        public string Accent { get; set; } = "#1BD96A";
        public string Background { get; set; } = "#0B0E12";
        public string Surface { get; set; } = "#12171E";

        public ThemeConfig Clone() => new() { Preset = Preset, Accent = Accent, Background = Background, Surface = Surface };

        /// <summary>取预设的默认配置（预设名未知时返回绿色）。</summary>
        public static ThemeConfig ForPreset(string preset)
        {
            var p = ThemePresets.All.FirstOrDefault(x => x.Key == preset) ?? ThemePresets.All[0];
            return new ThemeConfig { Preset = p.Key, Accent = ThemeService.Hex(p.Accent), Background = ThemeService.Hex(p.Background), Surface = ThemeService.Hex(p.Surface) };
        }

        public static ThemeConfig FromJson(System.Text.Json.JsonElement e, ThemeConfig fallback)
        {
            var c = fallback.Clone();
            if (e.ValueKind != System.Text.Json.JsonValueKind.Object) return c;
            var preset = e.Str("preset");
            // 预设主题（非 custom）一律用预设的权威配色，避免后端里残留旧自定义色
            if (!string.IsNullOrWhiteSpace(preset) && preset != "custom")
            {
                var fp = ThemeConfig.ForPreset(preset);
                if (ThemePresets.All.Any(x => x.Key == preset)) return fp;
            }
            if (!string.IsNullOrWhiteSpace(preset)) c.Preset = preset;
            var acc = e.Str("accent");
            var bg = e.Str("background");
            var sf = e.Str("surface");
            if (ColorUtil.TryParse(acc, out _)) c.Accent = Normalize(acc);
            if (ColorUtil.TryParse(bg, out _)) c.Background = Normalize(bg);
            if (ColorUtil.TryParse(sf, out _)) c.Surface = Normalize(sf);
            return c;
        }

        private static string Normalize(string hex)
        {
            ColorUtil.TryParse(hex, out var c);
            return ThemeService.Hex(c);
        }
    }

    /// <summary>一个预设主题的外观数据（含设置页卡片预览用的三个色块）。</summary>
    public sealed class ThemePresetInfo
    {
        public string Key { get; init; } = "green";
        public string Title { get; init; } = "绿色";
        public string Subtitle { get; init; } = "MCLink 默认";
        public Color Accent { get; init; }
        public Color Background { get; init; }
        public Color Surface { get; init; }
        public string AccentHex => ThemeService.Hex(Accent);
        public string BackgroundHex => ThemeService.Hex(Background);
        public string SurfaceHex => ThemeService.Hex(Surface);
        public SolidColorBrush AccentPreview { get; init; } = Brushes.Transparent;
        public SolidColorBrush BackgroundPreview { get; init; } = Brushes.Transparent;
        public SolidColorBrush SurfacePreview { get; init; } = Brushes.Transparent;
    }

    public static class ThemePresets
    {
        private static ThemePresetInfo P(string key, string title, string subtitle, string accent, string bg, string surface) => new()
        {
            Key = key,
            Title = title,
            Subtitle = subtitle,
            Accent = (Color)ColorConverter.ConvertFromString(accent)!,
            Background = (Color)ColorConverter.ConvertFromString(bg)!,
            Surface = (Color)ColorConverter.ConvertFromString(surface)!,
            AccentPreview = Freeze(accent),
            BackgroundPreview = Freeze(bg),
            SurfacePreview = Freeze(surface),
        };

        private static SolidColorBrush Freeze(string hex)
        {
            var b = new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex)!);
            b.Freeze();
            return b;
        }

        /// <summary>全部预设（顺序即设置页展示顺序）。</summary>
        public static readonly IReadOnlyList<ThemePresetInfo> All = new List<ThemePresetInfo>
        {
            P("green", "绿色", "MCLink 默认", "#1BD96A", "#0B0E12", "#12171E"),
            P("blue", "蓝色", "冷静 · 深海", "#3D9BFF", "#0A0F16", "#111823"),
            P("purple", "紫色", "霓虹 · 夜色", "#A97BFF", "#0D0B14", "#16131F"),
            P("amber", "琥珀", "暖光 · 黄昏", "#FFB347", "#120F0A", "#1B1710"),
            P("light", "浅色", "明亮 · 白昼", "#0E9E4E", "#F4F6F8", "#FFFFFF"),
        };
    }

    /// <summary>颜色工具：解析 / 生成 hex / 明暗混合 / 亮度判定 / HSV 转换。</summary>
    public static class ColorUtil
    {
        public static bool TryParse(string? text, out Color color)
        {
            color = Colors.Transparent;
            if (string.IsNullOrWhiteSpace(text)) return false;
            var s = text.Trim();
            if (s.StartsWith('#')) s = s[1..];
            if (s.Length == 3)
            {
                s = string.Concat(s.Select(c => new string(c, 2)));
            }
            if (s.Length != 6) return false;
            if (!int.TryParse(s, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var v)) return false;
            color = Color.FromRgb((byte)((v >> 16) & 0xFF), (byte)((v >> 8) & 0xFF), (byte)(v & 0xFF));
            return true;
        }

        public static string Hex(Color c) => $"#{c.R:X2}{c.G:X2}{c.B:X2}";

        public static byte R(Color c) => c.R;
        public static double Luminance(Color c) => (0.2126 * c.R + 0.7152 * c.G + 0.0722 * c.B) / 255.0;

        public static bool IsLight(Color c) => Luminance(c) > 0.62;

        /// <summary>把颜色往目标色混合 amount（0..1）。</summary>
        public static Color Mix(Color a, Color b, double amount)
        {
            amount = Math.Clamp(amount, 0, 1);
            return Color.FromRgb(
                (byte)Math.Round(a.R + (b.R - a.R) * amount),
                (byte)Math.Round(a.G + (b.G - a.G) * amount),
                (byte)Math.Round(a.B + (b.B - a.B) * amount));
        }

        public static Color Lighten(Color c, double amount) => Mix(c, Colors.White, amount);
        public static Color Darken(Color c, double amount) => Mix(c, Colors.Black, amount);
        public static Color WithAlpha(Color c, byte a) => Color.FromArgb(a, c.R, c.G, c.B);

        /// <summary>按 WCAG 相对亮度求黑/白文字色（用于主按钮上的标题）。</summary>
        public static Color ReadableOn(Color background)
        {
            double lum = Luminance(background);
            return lum > 0.55 ? Color.FromRgb(0x05, 0x12, 0x08) : Color.FromRgb(0xFF, 0xFF, 0xFF);
        }

        /* ------------------------------------------------------------ HSV */
        public static (double H, double S, double V) ToHsv(Color c)
        {
            double r = c.R / 255.0, g = c.G / 255.0, b = c.B / 255.0;
            double max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b));
            double d = max - min;
            double h = 0;
            if (d > 1e-9)
            {
                if (Math.Abs(max - r) < 1e-9) h = 60 * (((g - b) / d) % 6);
                else if (Math.Abs(max - g) < 1e-9) h = 60 * ((b - r) / d + 2);
                else h = 60 * ((r - g) / d + 4);
            }
            if (h < 0) h += 360;
            double s = max <= 0 ? 0 : d / max;
            return (h, s, max);
        }

        public static Color FromHsv(double h, double s, double v)
        {
            h = (h % 360 + 360) % 360;
            s = Math.Clamp(s, 0, 1);
            v = Math.Clamp(v, 0, 1);
            double c = v * s;
            double x = c * (1 - Math.Abs((h / 60.0) % 2 - 1));
            double m = v - c;
            double r, g, b;
            if (h < 60) (r, g, b) = (c, x, 0);
            else if (h < 120) (r, g, b) = (x, c, 0);
            else if (h < 180) (r, g, b) = (0, c, x);
            else if (h < 240) (r, g, b) = (0, x, c);
            else if (h < 300) (r, g, b) = (x, 0, c);
            else (r, g, b) = (c, 0, x);
            return Color.FromRgb(
                (byte)Math.Round((r + m) * 255),
                (byte)Math.Round((g + m) * 255),
                (byte)Math.Round((b + m) * 255));
        }
    }

    /// <summary>
    /// 运行时主题引擎：把主题配置换算成整套派生画刷，写进 Application.Resources，
    /// 所有 XAML 通过 DynamicResource 引用，切换即时生效；颜色变化用 200ms ColorAnimation 过渡。
    /// </summary>
    public static class ThemeService
    {
        public static ThemeConfig Current { get; private set; } = ThemeConfig.ForPreset("green");

        /// <summary>主题应用完成（供设置页同步选中态）。</summary>
        public static event EventHandler<ThemeConfig>? Applied;

        public static string Hex(Color c) => ColorUtil.Hex(c);

        /// <summary>由背景色推导「是否浅色主题」。</summary>
        public static bool IsLight(ThemeConfig cfg) => ColorUtil.TryParse(cfg.Background, out var bg) && ColorUtil.IsLight(bg);

        /// <summary>
        /// 应用主题。animate=true 时对每个画刷做 200ms 颜色过渡（窗口未加载时立即赋值，避免启动闪一下默认色）。
        /// </summary>
        public static void Apply(ThemeConfig cfg, bool animate = true)
        {
            if (cfg == null) return;
            Current = cfg.Clone();
            _colorCache = null;
            _colorCacheFor = null;
            var res = Application.Current?.Resources;
            if (res == null) return;

            var palette = BuildPalette(Current);
            bool animateNow = animate && Application.Current?.MainWindow is { IsLoaded: true };
            foreach (var (key, color) in palette)
            {
                SetBrush(res, key, color, animateNow);
            }
            // 同一份资源也可能被合并字典各持一份（Tokens.xaml 里的画刷会以独立实例分发到每个字典）。
            // 逐层写入所有合并字典，保证所有查找路径拿到同一套颜色。
            foreach (var dict in EnumerateDictionaries(res))
            {
                foreach (var (key, color) in palette)
                {
                    if (ReferenceEquals(dict, res)) continue;
                    var brushKey = key.EndsWith("Color", StringComparison.Ordinal) ? key[..^5] + "Brush" : key;
                    if (dict.Contains(brushKey)) SetBrush(dict, brushKey, color, animateNow);
                }
            }
            // 渐变必须整体替换（GradientStop 不是依赖属性）——否则浅色主题下卡片/页面仍是深色
            ReplaceGradients(
                ParseOr(Current.Background, Color.FromRgb(0x0B, 0x0E, 0x12)),
                ParseOr(Current.Surface, Color.FromRgb(0x12, 0x17, 0x1E)),
                ParseOr(Current.Accent, Color.FromRgb(0x1B, 0xD9, 0x6A)),
                IsLight(Current));
            Applied?.Invoke(null, Current);
        }

        /// <summary>递归枚举资源字典本身与它的所有合并字典。</summary>
        private static IEnumerable<ResourceDictionary> EnumerateDictionaries(ResourceDictionary root)
        {
            yield return root;
            foreach (var d in root.MergedDictionaries)
            {
                foreach (var sub in EnumerateDictionaries(d)) yield return sub;
            }
        }

        private static Color ParseOr(string? hex, Color fallback)
            => ColorUtil.TryParse(hex, out var c) ? c : fallback;

        /* ------------------------------------------------------------ 本地缓存
         * 启动时后端还没返回设置，先用上次保存的主题直接上色，避免窗口先闪一次默认绿色。
         * 缓存写在 %LOCALAPPDATA%\MCLink\theme.json，失败退到 %TEMP%；
         * 读取失败一律回落默认主题（不抛异常、不改动任何主题状态）。
         */

        private static string? CachePath()
        {
            try
            {
                string dir = System.IO.Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MCLink");
                System.IO.Directory.CreateDirectory(dir);
                return System.IO.Path.Combine(dir, "theme.json");
            }
            catch
            {
                try { return System.IO.Path.Combine(System.IO.Path.GetTempPath(), "MCLink.theme.json"); }
                catch { return null; }
            }
        }

        /// <summary>读取本地上次保存的主题；没有缓存或解析失败时返回 null。</summary>
        public static ThemeConfig? LoadCached()
        {
            var path = CachePath();
            if (path == null || !System.IO.File.Exists(path)) return null;
            try
            {
                var text = System.IO.File.ReadAllText(path);
                // 外部工具写入的文件可能带 UTF-8 BOM，JsonDocument 不接受它
                text = text.TrimStart('\uFEFF', '\u200B').Trim();
                if (string.IsNullOrWhiteSpace(text)) return null;
                using var doc = System.Text.Json.JsonDocument.Parse(text);
                var cfg = ThemeConfig.FromJson(doc.RootElement, ThemeConfig.ForPreset("green"));
                return cfg;
            }
            catch
            {
                return null;
            }
        }

        /// <summary>把当前主题写进本地缓存（失败忽略）。</summary>
        public static void SaveCached(ThemeConfig? cfg = null)
        {
            var path = CachePath();
            if (path == null) return;
            try
            {
                var c = cfg ?? Current;
                var json = System.Text.Json.JsonSerializer.Serialize(new
                {
                    preset = c.Preset,
                    accent = c.Accent,
                    background = c.Background,
                    surface = c.Surface,
                });
                System.IO.File.WriteAllText(path, json, new System.Text.UTF8Encoding(false));
            }
            catch
            {
                // 缓存失败不影响功能
            }
        }

        /// <summary>从 /api/settings 返回的 settings.theme 应用主题（缺字段时保留当前值）。</summary>
        public static void ApplyFromSettings(System.Text.Json.JsonElement settingsRoot)
        {
            var theme = settingsRoot.Prop("theme");
            if (theme is not { ValueKind: System.Text.Json.JsonValueKind.Object } t) return;
            var cfg = ThemeConfig.FromJson(t, Current);
            if (cfg.Preset == Current.Preset
                && string.Equals(cfg.Accent, Current.Accent, StringComparison.OrdinalIgnoreCase)
                && string.Equals(cfg.Background, Current.Background, StringComparison.OrdinalIgnoreCase)
                && string.Equals(cfg.Surface, Current.Surface, StringComparison.OrdinalIgnoreCase))
            {
                return;
            }
            Apply(cfg, animate: true);
            SaveCached(cfg);
        }

        /// <summary>把主题配置展开成「资源键 → 颜色」。</summary>
        public static List<(string Key, Color Color)> BuildPalette(ThemeConfig cfg)
        {
            ColorUtil.TryParse(cfg.Accent, out var accent);
            if (accent == default) accent = (Color)ColorConverter.ConvertFromString("#1BD96A")!;
            ColorUtil.TryParse(cfg.Background, out var bg);
            if (bg == default) bg = (Color)ColorConverter.ConvertFromString("#0B0E12")!;
            ColorUtil.TryParse(cfg.Surface, out var surface);
            if (surface == default) surface = ColorUtil.Lighten(bg, 0.05);

            bool light = ColorUtil.IsLight(bg);

            // 先重建渐变画刷（整体替换资源），再逐键替换实体画刷；两者都走这里，避免部分主题只改了一半
            ReplaceGradients(bg, surface, accent, light);

            // 背景层级：背景 → 微亮 → 卡片 → 卡片2 → 卡片3
            Color bgSoft = light ? ColorUtil.Darken(bg, 0.035) : ColorUtil.Lighten(bg, 0.022);
            Color surface1 = surface;
            Color surface2 = light ? ColorUtil.Darken(surface, 0.03) : ColorUtil.Lighten(surface, 0.035);
            Color surface3 = light ? ColorUtil.Darken(surface, 0.06) : ColorUtil.Lighten(surface, 0.075);
            Color border = light ? ColorUtil.Mix(bg, Colors.Black, 0.13) : ColorUtil.Lighten(surface, 0.11);
            Color borderStrong = light ? ColorUtil.Mix(bg, Colors.Black, 0.26) : ColorUtil.Lighten(surface, 0.22);

            // 文本：浅色主题用深字，深色主题用亮字
            Color text = light ? ColorUtil.Mix(bg, Colors.Black, 0.86) : ColorUtil.Mix(bg, Colors.White, 0.88);
            Color textSoft = light ? ColorUtil.Mix(bg, Colors.Black, 0.74) : ColorUtil.Mix(bg, Colors.White, 0.76);
            Color textMuted = light ? ColorUtil.Mix(bg, Colors.Black, 0.58) : ColorUtil.Mix(bg, Colors.White, 0.58);
            Color textFaint = light ? ColorUtil.Mix(bg, Colors.Black, 0.44) : ColorUtil.Mix(bg, Colors.White, 0.42);

            // 强调色派生
            Color accentDeep = light ? ColorUtil.Darken(accent, 0.22) : ColorUtil.Darken(accent, 0.18);
            Color accentSoft = light ? ColorUtil.Mix(surface, accent, 0.18) : ColorUtil.Mix(surface, accent, 0.12);
            Color accentSoftEnd = light ? ColorUtil.Mix(surface, accent, 0.05) : ColorUtil.Mix(surface, accent, 0.03);
            Color accentLine = light ? ColorUtil.Mix(accent, Colors.Black, 0.34) : ColorUtil.Mix(accent, bg, 0.28);
            Color accentText = light ? ColorUtil.Mix(accent, Colors.Black, 0.56) : ColorUtil.Mix(accent, Colors.White, 0.52);
            Color accentFaint = ColorUtil.WithAlpha(accent, light ? (byte)0x22 : (byte)0x26);
            Color onAccent = ColorUtil.ReadableOn(accent);

            // 语义色按主题明暗微调
            Color danger = light ? Color.FromRgb(0xD1, 0x3A, 0x44) : Color.FromRgb(0xFF, 0x6B, 0x6B);
            Color warn = light ? Color.FromRgb(0xB2, 0x79, 0x00) : Color.FromRgb(0xFF, 0xC8, 0x57);
            Color info = light ? Color.FromRgb(0x0E, 0x7E, 0xB8) : Color.FromRgb(0x4C, 0xC9, 0xF0);
            Color curse = light ? Color.FromRgb(0xD1, 0x53, 0x22) : Color.FromRgb(0xF1, 0x64, 0x36);

            // 侧栏 / 顶栏 / 页面 / hero / 卡片渐变
            Color sidebarTop = light ? ColorUtil.Darken(bg, 0.02) : ColorUtil.Mix(surface, bg, 0.35);
            Color sidebarBottom = light ? bg : ColorUtil.Darken(bg, 0.05);
            Color topbar = light ? bg : bg;
            Color pageTop = light ? bg : ColorUtil.Lighten(bg, 0.012);
            Color pageBottom = bg;
            Color heroTop = light ? surface : ColorUtil.Lighten(surface, 0.02);
            Color heroMid = light ? ColorUtil.Mix(surface, bg, 0.35) : ColorUtil.Mix(surface, bg, 0.45);
            Color heroBottom = light ? bg : bg;
            Color cardTop = surface;
            Color cardBottom = light ? ColorUtil.Darken(surface, 0.015) : ColorUtil.Darken(surface, 0.012);
            Color scrollThumb = light ? ColorUtil.Mix(bg, Colors.Black, 0.22) : ColorUtil.Lighten(surface, 0.2);
            Color progressTrack = light ? ColorUtil.Darken(bg, 0.07) : ColorUtil.Lighten(bg, 0.06);
            Color hoverSurface = light ? ColorUtil.Mix(surface, accent, 0.07) : ColorUtil.Lighten(surface, 0.05);
            Color popup = light ? surface : ColorUtil.Lighten(surface, 0.04);
            Color tooltip = light ? ColorUtil.Mix(surface, Colors.Black, 0.06) : ColorUtil.Lighten(surface, 0.08);
            Color dangerSoft = light ? ColorUtil.Mix(surface, danger, 0.14) : ColorUtil.Mix(surface, danger, 0.1);
            Color dangerLine = light ? ColorUtil.Mix(danger, bg, 0.45) : ColorUtil.Mix(danger, bg, 0.55);

            // 次级按钮底色：#0B0E13（用户指定），悬停略亮；浅色主题用略深于卡片的浅灰
            Color buttonBg = light ? ColorUtil.Darken(surface, 0.045) : Color.FromRgb(0x0B, 0x0E, 0x13);
            Color buttonBgHover = light ? ColorUtil.Darken(surface, 0.09) : Color.FromRgb(0x14, 0x19, 0x22);
            Color buttonBorder = light ? ColorUtil.Mix(bg, Colors.Black, 0.2) : ColorUtil.Lighten(surface, 0.13);

            return new List<(string, Color)>
            {
                ("BgColor", bg),
                ("BgSoftColor", bgSoft),
                ("SurfaceColor", surface1),
                ("Surface2Color", surface2),
                ("Surface3Color", surface3),
                ("BorderColor", border),
                ("BorderStrongColor", borderStrong),
                ("TextColor", text),
                ("TextSoftColor", textSoft),
                ("TextMutedColor", textMuted),
                ("TextFaintColor", textFaint),
                ("AccentColor", accent),
                ("AccentDeepColor", accentDeep),
                ("AccentSoftColor", accentSoft),
                ("AccentLineColor", accentLine),
                ("AccentTextColor", accentText),
                ("OnAccentColor", onAccent),
                ("DangerColor", danger),
                ("WarnColor", warn),
                ("InfoColor", info),
                ("CurseColor", curse),
                ("ScrollThumbColor", scrollThumb),
                ("ProgressTrackColor", progressTrack),
                ("HoverSurfaceColor", hoverSurface),
                ("PopupColor", popup),
                ("TooltipColor", tooltip),
                ("DangerSoftColor", dangerSoft),
                ("DangerLineColor", dangerLine),
                ("ButtonBgColor", buttonBg),
                ("ButtonBgHoverColor", buttonBgHover),
                ("ButtonBorderColor", buttonBorder),
                // 渐变色（多段）
                ("SidebarTopColor", sidebarTop),
                ("SidebarBottomColor", sidebarBottom),
                ("TopbarColor", topbar),
                ("PageTopColor", pageTop),
                ("PageBottomColor", pageBottom),
                ("HeroTopColor", heroTop),
                ("HeroMidColor", heroMid),
                ("HeroBottomColor", heroBottom),
                ("CardTopColor", cardTop),
                ("CardBottomColor", cardBottom),
                ("AccentSoftEndColor", accentSoftEnd),
                ("AccentFaintColor", accentFaint),
            };
        }

        private static void SetBrush(ResourceDictionary res, string key, Color to, bool animate)
        {
            var brushKey = key.EndsWith("Color", StringComparison.Ordinal) ? key[..^5] + "Brush" : key;
            // 只有「资源里本来就是未冻结的 SolidColorBrush」才做原地改色 + 动画；
            // 冻结画刷无法改色，必须整体替换（DynamicResource 引用会自动重新求值）。
            if (res[brushKey] is SolidColorBrush existing && !existing.IsFrozen)
            {
                var from = existing.Color;
                if (animate && from != to)
                {
                    var anim = new ColorAnimation(to, TimeSpan.FromMilliseconds(200))
                    {
                        EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
                        FillBehavior = FillBehavior.Stop,
                    };
                    existing.BeginAnimation(SolidColorBrush.ColorProperty, anim, HandoffBehavior.SnapshotAndReplace);
                }
                // 动画以 HoldEnd=Stop + 基值赋值收尾：动画结束后保持新值，且不残留动画时钟
                existing.Color = to;
                return;
            }
            res[brushKey] = new SolidColorBrush(to);
        }

        /// <summary>
        /// 渐变画刷单独重建（GradientStop 不是依赖属性对象，改色只能整体替换画刷）。
        /// 键：SidebarBrush / TopbarBrush / PageBrush / HeroBrush / CardBrush / NavActiveBrush / HeroGlowBrush。
        /// </summary>
        private static void ReplaceGradients(Color bg, Color surface, Color accent, bool light)
        {
            var res = Application.Current?.Resources;
            if (res == null) return;
            var gradients = new (string Key, Brush Brush)[]
            {
                ("SidebarBrush", Grad(90, light ? ColorUtil.Darken(bg, 0.02) : ColorUtil.Mix(surface, bg, 0.4), light ? bg : ColorUtil.Darken(bg, 0.06))),
                ("TopbarBrush", Grad(90, ColorUtil.WithAlpha(bg, 0xD1), ColorUtil.WithAlpha(bg, 0xEE))),
                ("PageBrush", Grad(115, light ? bg : ColorUtil.Lighten(bg, 0.014), bg)),
                ("HeroBrush", Grad(160, light ? surface : ColorUtil.Lighten(surface, 0.02), light ? ColorUtil.Mix(surface, bg, 0.5) : ColorUtil.Mix(surface, bg, 0.55))),
                ("CardBrush", Grad(90, surface, light ? ColorUtil.Darken(surface, 0.02) : ColorUtil.Darken(surface, 0.01))),
                ("NavActiveBrush", Grad(0, light ? ColorUtil.Mix(surface, accent, 0.18) : ColorUtil.Mix(surface, accent, 0.13),
                    light ? ColorUtil.Mix(surface, accent, 0.04) : ColorUtil.Mix(surface, accent, 0.03))),
                ("HeroGlowBrush", Radial(accent, light ? (byte)0x22 : (byte)0x2A)),
                // 半透明叠层也随主题翻转（深色底上浅色叠层 / 浅色底上深色叠层）
                ("HoverOverlayBrush", new SolidColorBrush(light
                    ? Color.FromArgb(0x14, 0x00, 0x00, 0x00)
                    : Color.FromArgb(0x14, 0xFF, 0xFF, 0xFF))),
            };
            foreach (var (key, brush) in gradients)
            {
                res[key] = brush;
                // 合并字典里若各自持有一份同名画刷，也一并替换（DynamicResource 走的是最近的字典）
                foreach (var dict in EnumerateDictionaries(res))
                {
                    if (ReferenceEquals(dict, res)) continue;
                    if (dict.Contains(key)) dict[key] = brush;
                }
            }
            // DynamicResource 对「整键替换」的刷新依赖资源变更通知：替换后强制所有窗口重绘一次，
            // 保证浅色/深色切换立即反映到已加载的视觉树上。
            var app = Application.Current;
            if (app == null) return;
            foreach (Window w in app.Windows)
            {
                try
                {
                    w.InvalidateVisual();
                    if (w.Content is FrameworkElement fe) fe.InvalidateVisual();
                }
                catch
                {
                    // 窗口正在关闭时忽略
                }
            }
        }

        private static LinearGradientBrush Grad(double angle, Color a, Color b)
        {
            // angle: 0=左→右，90=上→下；转成相对起点终点
            double rad = angle * Math.PI / 180.0;
            var brush = new LinearGradientBrush
            {
                StartPoint = new Point(0.5 - Math.Cos(rad) / 2, 0.5 - Math.Sin(rad) / 2),
                EndPoint = new Point(0.5 + Math.Cos(rad) / 2, 0.5 + Math.Sin(rad) / 2),
            };
            brush.GradientStops.Add(new GradientStop(a, 0));
            brush.GradientStops.Add(new GradientStop(b, 1));
            brush.Freeze();
            return brush;
        }

        private static RadialGradientBrush Radial(Color accent, byte alpha)
        {
            var brush = new RadialGradientBrush
            {
                GradientOrigin = new Point(0.1, 0.05),
                Center = new Point(0.1, 0.05),
                RadiusX = 0.62,
                RadiusY = 0.95,
            };
            brush.GradientStops.Add(new GradientStop(ColorUtil.WithAlpha(accent, alpha), 0));
            brush.GradientStops.Add(new GradientStop(ColorUtil.WithAlpha(accent, 0x00), 1));
            brush.Freeze();
            return brush;
        }

        /// <summary>把当前主题换算成纯色快照（供代码里需要具体 Brush 的地方使用）。</summary>
        public static Brush Brush(string key)
        {
            if (Application.Current?.TryFindResource(key) is Brush b) return b;
            return Brushes.Transparent;
        }

        /// <summary>取当前主题里某个颜色（key 可以是 "Accent" / "AccentColor" / "AccentBrush"）。</summary>
        public static Color Find(string key)
        {
            if (string.IsNullOrWhiteSpace(key)) return Colors.Transparent;
            var baseKey = key;
            if (baseKey.EndsWith("Color", StringComparison.Ordinal)) baseKey = baseKey[..^5];
            else if (baseKey.EndsWith("Brush", StringComparison.Ordinal)) baseKey = baseKey[..^5];
            if (FindColor(baseKey + "Color") is { } c) return c;
            if (Application.Current?.TryFindResource(key) is SolidColorBrush b) return b.Color;
            return Colors.Transparent;
        }

        // 颜色快照缓存：BuildPalette 会重建渐变，不适合在绑定时反复调用
        private static Dictionary<string, Color>? _colorCache;
        private static ThemeConfig? _colorCacheFor;

        private static Color? FindColor(string colorKey)
        {
            var palette = PaletteSnapshot();
            return palette.TryGetValue(colorKey, out var c) ? c : null;
        }

        private static Dictionary<string, Color> PaletteSnapshot()
        {
            if (_colorCache != null && ReferenceEquals(_colorCacheFor, Current)) return _colorCache;
            var dict = new Dictionary<string, Color>(StringComparer.Ordinal);
            foreach (var (k, c) in BuildPalette(Current)) dict[k] = c;
            _colorCache = dict;
            _colorCacheFor = Current;
            return dict;
        }
    }
}
