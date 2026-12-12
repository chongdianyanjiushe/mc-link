using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace MCLink.App.Views
{
    public partial class SideBar : UserControl
    {
        private readonly Dictionary<string, NavButton> _buttons = new();
        public event EventHandler<string>? Navigated;

        public SideBar()
        {
            InitializeComponent();
            CreateButton("discover", "发现", "IconCompass");
            CreateButton("instances", "实例", "IconBox");
            CreateButton("downloads", "下载", "IconDownload");
            CreateButton("settings", "设置", "IconSettings", topMargin: 8);

            VersionText.Text = $"MCLink v{App.AssemblyVersion()}";
        }

        private System.Windows.Media.ScaleTransform? _brandScale;

        /// <summary>主题切换时品牌块的轻微脉冲（1 → 1.12 → 1，约 220ms）。</summary>
        public void PulseBrand()
        {
            if (_brandScale == null)
            {
                _brandScale = new System.Windows.Media.ScaleTransform(1, 1);
                BrandMark.RenderTransform = _brandScale;
                BrandMark.RenderTransformOrigin = new Point(0.5, 0.5);
            }
            var anim = new DoubleAnimation(1, 1.12, TimeSpan.FromMilliseconds(110))
            {
                AutoReverse = true,
                EasingFunction = new System.Windows.Media.Animation.CubicEase
                {
                    EasingMode = System.Windows.Media.Animation.EasingMode.EaseOut,
                },
            };
            _brandScale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleXProperty, anim);
            _brandScale.BeginAnimation(System.Windows.Media.ScaleTransform.ScaleYProperty, anim);
        }

        /// <summary>主题切换后刷新导航项配色（选中态背景/图标/文字跟随新主题）。</summary>
        public void RefreshTheme()
        {
            foreach (var (_, b) in _buttons) b.RefreshTheme();
            // 侧栏底板与底部卡片走 DynamicResource，但主题是「整键替换」画刷，
            // 部分环境不会自动刷新已实例化的视觉树，这里显式重新取一次。
            if (ShellBorder != null && TryFindResource("SidebarBrush") is Brush sidebar) ShellBorder.Background = sidebar;
            if (InfoCard != null && TryFindResource("SurfaceBrush") is Brush card) InfoCard.Background = card;
        }

        private void CreateButton(string key, string label, string icon, double topMargin = 0)
        {
            var nav = new NavButton(key, label, icon) { Margin = new Thickness(0, topMargin, 0, 0) };
            nav.Clicked += (_, _) => Navigated?.Invoke(this, key);
            _buttons[key] = nav;
            NavPanel.Children.Add(nav);
        }

        public void SetActive(string key)
        {
            foreach (var (k, b) in _buttons) b.IsActive = k == key;
        }
    }

    /// <summary>单个导航项（自绘：左侧绿色竖条 + 渐变底 + 图标 + 文字）。</summary>
    public sealed class NavButton : Button
    {
        private readonly Border _bar;
        private readonly Border _bg;
        private readonly System.Windows.Shapes.Path _icon;
        private readonly TextBlock _text;
        private bool _active;

        public string Key { get; }
        public event EventHandler? Clicked;

        public NavButton(string key, string label, string iconKey)
        {
            Key = key;
            Height = 44;
            Cursor = System.Windows.Input.Cursors.Hand;
            Background = Brushes.Transparent;
            FocusVisualStyle = null;
            Click += (_, _) => Clicked?.Invoke(this, EventArgs.Empty);

            _bg = new Border
            {
                CornerRadius = new CornerRadius(12),
                Background = (Brush)Application.Current.Resources["NavActiveBrush"],
                BorderBrush = new SolidColorBrush(Color.FromArgb(0x24, 0x1B, 0xD9, 0x6A)),
                BorderThickness = new Thickness(1),
                Opacity = 0,
            };
            _bar = new Border
            {
                Width = 3,
                Height = 20,
                CornerRadius = new CornerRadius(2),
                Background = (Brush)Application.Current.Resources["AccentBrush"],
                HorizontalAlignment = HorizontalAlignment.Left,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(-14, 0, 0, 0),
                Opacity = 0,
            };

            var iconGeo = (Geometry)Application.Current.Resources[iconKey];
            _icon = new System.Windows.Shapes.Path
            {
                Data = iconGeo,
                Width = 19,
                Height = 19,
                Stretch = Stretch.Uniform,
                StrokeThickness = 1.8,
                StrokeStartLineCap = PenLineCap.Round,
                StrokeEndLineCap = PenLineCap.Round,
                StrokeLineJoin = PenLineJoin.Round,
                Stroke = new SolidColorBrush(((SolidColorBrush)Application.Current.Resources["TextMutedBrush"]).Color),
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(14, 0, 0, 0),
                RenderTransform = new TranslateTransform(0, 0),
                RenderTransformOrigin = new Point(0.5, 0.5),
            };

            _text = new TextBlock
            {
                Text = label,
                FontSize = 14,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(((SolidColorBrush)Application.Current.Resources["TextMutedBrush"]).Color),
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(12, 0, 0, 0),
            };
            TextOptions.SetTextFormattingMode(_text, TextFormattingMode.Ideal);

            var panel = new Grid();
            panel.Children.Add(_bg);
            var row = new StackPanel { Orientation = Orientation.Horizontal };
            row.Children.Add(_icon);
            row.Children.Add(_text);
            panel.Children.Add(row);
            panel.Children.Add(_bar);

            var content = new Border { Child = panel, Padding = new Thickness(0, 0, 0, 0) };
            Content = content;

            // 默认模板：仅内容
            Template = BuildTemplate();
        }

        private ControlTemplate BuildTemplate()
        {
            var ct = new ControlTemplate(typeof(Button));
            var fef = new FrameworkElementFactory(typeof(ContentPresenter));
            fef.SetValue(SnapsToDevicePixelsProperty, true);
            ct.VisualTree = fef;
            return ct;
        }

        private bool _hover;
        private bool _applied;

        /// <summary>主题切换后重新套用一次配色（不带动画）。</summary>
        public void RefreshTheme() => Apply(animate: false);

        public bool IsActive
        {
            get => _active;
            set
            {
                if (_active == value) return;
                _active = value;
                Apply(animate: _applied);
                _applied = true;
            }
        }

        protected override void OnMouseEnter(System.Windows.Input.MouseEventArgs e)
        {
            base.OnMouseEnter(e);
            _hover = true;
            AnimateBackground();
        }

        protected override void OnMouseLeave(System.Windows.Input.MouseEventArgs e)
        {
            base.OnMouseLeave(e);
            _hover = false;
            AnimateBackground();
        }

        /// <summary>背景透明度在 选中(1) / 悬停(0.42) / 常态(0) 之间平滑过渡。</summary>
        private void AnimateBackground()
        {
            var target = _active ? 1.0 : _hover ? 0.42 : 0.0;
            var anim = new DoubleAnimation(target, TimeSpan.FromMilliseconds(140))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
            };
            _bg.BeginAnimation(OpacityProperty, anim);

            var barTarget = _active ? 1.0 : 0.0;
            _bar.BeginAnimation(OpacityProperty, new DoubleAnimation(barTarget, TimeSpan.FromMilliseconds(150))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
            });

            // 悬停时图标右移 2px（≤240ms，CubicEase）
            if (_icon.RenderTransform is TranslateTransform tt)
            {
                tt.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(_hover ? 2 : 0, TimeSpan.FromMilliseconds(140))
                {
                    EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
                });
            }
        }

        private void Apply(bool animate)
        {
            var res = Application.Current.Resources;
            // 配色一律从主题资源取，浅色主题下才能保证可读（早期版本把选中文字写死成 #DCFFE9，浅色底上就是白字压白底）
            var normal = ColorOf(res, "TextMutedBrush", Color.FromRgb(0x95, 0xA1, 0xB1));
            var activeText = ColorOf(res, "AccentTextBrush", Color.FromRgb(0xA9, 0xF6, 0xC6));
            var accent = ColorOf(res, "AccentBrush", Color.FromRgb(0x1B, 0xD9, 0x6A));
            var textColor = _active ? activeText : normal;
            var iconColor = _active ? accent : normal;
            _text.FontWeight = _active ? FontWeights.SemiBold : FontWeights.Normal;
            // 选中态背景/竖条随主题更新（主题切换后重新取色）
            _bg.Background = (Brush)res["NavActiveBrush"];
            _bar.Background = new SolidColorBrush(accent);

            if (!animate)
            {
                _bg.Opacity = _active ? 1 : 0;
                _bar.Opacity = _active ? 1 : 0;
                ((SolidColorBrush)_text.Foreground).Color = textColor;
                ((SolidColorBrush)_icon.Stroke).Color = iconColor;
                return;
            }

            AnimateBackground();
            var duration = TimeSpan.FromMilliseconds(150);
            ((SolidColorBrush)_text.Foreground).BeginAnimation(SolidColorBrush.ColorProperty,
                new ColorAnimation(textColor, duration) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } });
            ((SolidColorBrush)_icon.Stroke).BeginAnimation(SolidColorBrush.ColorProperty,
                new ColorAnimation(iconColor, duration) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } });
        }

        /// <summary>从主题资源里取颜色；资源缺失时回落默认值（避免浅色/深色切换时抛异常）。</summary>
        private static Color ColorOf(ResourceDictionary res, string key, Color fallback)
            => res[key] is SolidColorBrush b ? b.Color : fallback;
    }
}
