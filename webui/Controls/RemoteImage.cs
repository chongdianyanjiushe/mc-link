using System;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using MCLink.App.Services;

namespace MCLink.App.Controls
{
    /// <summary>
    /// 异步图片控件：URL → 经后端代理加载 → 内存缓存；加载中/失败时显示占位图标或底色。
    /// 支持 CornerRadius（圆角裁剪）与 Stretch（Cover 时居中填满）。
    /// </summary>
    public sealed class RemoteImage : Control
    {
        private static readonly DependencyPropertyKey SourceKey =
            DependencyProperty.RegisterReadOnly(nameof(Source), typeof(ImageSource), typeof(RemoteImage), new PropertyMetadata(null));

        public static readonly DependencyProperty SourceProperty = SourceKey.DependencyProperty;

        public static readonly DependencyProperty UrlProperty = DependencyProperty.Register(
            nameof(Url), typeof(string), typeof(RemoteImage),
            new PropertyMetadata(null, OnUrlChanged));

        public static readonly DependencyProperty CornerRadiusProperty = DependencyProperty.Register(
            nameof(CornerRadius), typeof(CornerRadius), typeof(RemoteImage), new PropertyMetadata(new CornerRadius(0)));

        public static readonly DependencyProperty PlaceholderSizeProperty = DependencyProperty.Register(
            nameof(PlaceholderSize), typeof(double), typeof(RemoteImage), new PropertyMetadata(40.0));

        public static readonly DependencyProperty FillProperty = DependencyProperty.Register(
            nameof(Fill), typeof(Brush), typeof(RemoteImage), new PropertyMetadata(null));

        public static readonly DependencyProperty PlaceholderOpacityProperty = DependencyProperty.Register(
            nameof(PlaceholderOpacity), typeof(double), typeof(RemoteImage), new PropertyMetadata(1.0));

        public static readonly DependencyProperty ImageStretchProperty = DependencyProperty.Register(
            nameof(ImageStretch), typeof(Stretch), typeof(RemoteImage), new PropertyMetadata(Stretch.UniformToFill));

        public static readonly DependencyProperty FormatProperty = DependencyProperty.Register(
            nameof(Format), typeof(string), typeof(RemoteImage), new PropertyMetadata("png"));

        public ImageSource? Source => (ImageSource?)GetValue(SourceProperty);

        public string? Url { get => (string?)GetValue(UrlProperty); set => SetValue(UrlProperty, value); }
        public CornerRadius CornerRadius { get => (CornerRadius)GetValue(CornerRadiusProperty); set => SetValue(CornerRadiusProperty, value); }
        public double PlaceholderSize { get => (double)GetValue(PlaceholderSizeProperty); set => SetValue(PlaceholderSizeProperty, value); }
        public Brush? Fill { get => (Brush?)GetValue(FillProperty); set => SetValue(FillProperty, value); }
        public double PlaceholderOpacity { get => (double)GetValue(PlaceholderOpacityProperty); set => SetValue(PlaceholderOpacityProperty, value); }
        public Stretch ImageStretch { get => (Stretch)GetValue(ImageStretchProperty); set => SetValue(ImageStretchProperty, value); }
        public string Format { get => (string)GetValue(FormatProperty); set => SetValue(FormatProperty, value); }

        private CancellationTokenSource? _cts;
        private bool _attached;
        private int _generation;

        public RemoteImage()
        {
            SnapsToDevicePixels = true;
            BuildVisual();
            Loaded += (_, _) => { _attached = true; Kick(); };
            Unloaded += (_, _) =>
            {
                _attached = false;
                _cts?.Cancel();
                _cts = null;
            };
            IsVisibleChanged += (_, _) => { if (IsVisible && _attached) Kick(); };
        }

        // ---- 视觉树（不用 ControlTemplate：资源字典跨文件引用在 WPF 里极易解析失败） ----
        private readonly Border _clip = new() { Background = Brushes.Transparent };
        private readonly Path _ph = new()
        {
            StrokeThickness = 1.6,
            Stretch = Stretch.Uniform,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            Visibility = Visibility.Collapsed,
        };
        private readonly Image _img = new()
        {
            Stretch = Stretch.UniformToFill,
            Visibility = Visibility.Collapsed,
        };

        private void BuildVisual()
        {
            RenderOptions.SetBitmapScalingMode(_img, BitmapScalingMode.HighQuality);

            var grid = new Grid();
            grid.Children.Add(_ph);
            grid.Children.Add(_img);

            _clip.Child = grid;
            AddVisualChild(_clip);
            AddLogicalChild(_clip);

            _ph.SetResourceReference(Path.StrokeProperty, "TextFaintBrush");
            _ph.SetResourceReference(Path.DataProperty, "IconPackage");
            UpdateFill();
        }

        protected override int VisualChildrenCount => 1;

        protected override Visual GetVisualChild(int index) => _clip;

        protected override Size MeasureOverride(Size constraint)
        {
            _clip.Measure(constraint);
            return _clip.DesiredSize;
        }

        protected override Size ArrangeOverride(Size finalSize)
        {
            _clip.Arrange(new Rect(finalSize));
            return finalSize;
        }

        private void UpdateFill()
        {
            _clip.Background = Fill ?? Brushes.Transparent;
            _clip.CornerRadius = CornerRadius;
            _clip.ClipToBounds = true;
            _ph.Width = PlaceholderSize;
            _ph.Height = PlaceholderSize;
            _ph.Opacity = PlaceholderOpacity;
            _img.Stretch = ImageStretch;
        }

        private void ApplySourceCore(ImageSource? image)
        {
            _img.Source = image;
            _img.Visibility = image == null ? Visibility.Collapsed : Visibility.Visible;
            _ph.Visibility = image == null ? Visibility.Visible : Visibility.Collapsed;
        }

        private static void OnUrlChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
        {
            var c = (RemoteImage)d;
            if (c._attached) c.Kick();
        }

        private void Kick()
        {
            _cts?.Cancel();
            _cts = null;
            ApplySourceCore(null);

            var src = Url;
            if (string.IsNullOrWhiteSpace(src)) return;

            string url;
            var api = AppState.Current?.Api;
            if (src.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            {
                if (api == null) return;
                url = api.ImageUrl(src, Format);
            }
            else
            {
                url = src;
            }

            // 命中内存缓存则同步显示
            var cached = ImageCache.TryGet(url, out _);
            if (cached != null)
            {
                ApplySourceCore(cached);
                return;
            }

            var cts = new CancellationTokenSource();
            _cts = cts;
            int gen = ++_generation;
            _ = LoadAsync(url, gen, cts.Token);
        }

        private async System.Threading.Tasks.Task LoadAsync(string url, int generation, CancellationToken ct)
        {
            // 依赖属性只能在 UI 线程读取，先在这里取好
            var stretch = ImageStretch;
            var isHttp = url.StartsWith("http", StringComparison.OrdinalIgnoreCase);
            BitmapImage? img = null;
            try
            {
                // http 一律走后端 /api/image（支持 webp→png 与磁盘缓存）；本地文件直接读
                img = isHttp
                    ? await ImageCache.GetAsync(url, ct).ConfigureAwait(false)
                    : await System.Threading.Tasks.Task.Run(() => ImageCache.FromFile(url), ct).ConfigureAwait(false);
            }
            catch
            {
                img = null;
            }
            if (ct.IsCancellationRequested || generation != _generation) return;
            if (img == null) return;

            var cropped = stretch == Stretch.UniformToFill ? ImageCache.Cover(img, Math.Max(img.PixelWidth, 64)) : img;
            Ui.Post(() =>
            {
                if (generation != _generation || !_attached) return;
                ApplySourceCore(cropped);
            });
        }

        static RemoteImage()
        {
            // 显式指定外观，不需要 Themes/Generic.xaml
        }
    }
}
