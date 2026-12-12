using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace MCLink.App.Services
{
    /// <summary>
    /// 图片加载 + 内存缓存。
    /// 所有远程图片都经后端 /api/image 代理取（后端有磁盘缓存、魔数校验，并把 webp 转成 png）。
    /// 失败时返回 null，由界面显示矢量占位图标。
    /// </summary>
    public static class ImageCache
    {
        private static readonly object Gate = new();
        private static readonly Dictionary<string, BitmapImage?> Done = new(StringComparer.Ordinal);
        private static readonly Dictionary<string, Task<BitmapImage?>> Pending = new(StringComparer.Ordinal);
        private static readonly HttpClient Http = new(new HttpClientHandler
        {
            AutomaticDecompression = System.Net.DecompressionMethods.All,
            UseProxy = false,
        })
        { Timeout = TimeSpan.FromSeconds(30) };

        private const int MaxEntries = 600;
        private static int _approxBytes;
        private const int MaxBytes = 160 * 1024 * 1024;

        /// <summary>已缓存（成功或失败）则立即返回；否则返回 null 并说明是否在加载中。</summary>
        public static BitmapImage? TryGet(string url, out bool loading)
        {
            loading = false;
            if (string.IsNullOrWhiteSpace(url)) return null;
            lock (Gate)
            {
                if (Done.TryGetValue(url, out var img))
                {
                    loading = false;
                    return img;
                }
                loading = Pending.ContainsKey(url);
                return null;
            }
        }

        /// <summary>异步获取图片（并发相同 URL 会合并）。永不抛异常。</summary>
        public static Task<BitmapImage?> GetAsync(string url, CancellationToken ct = default)
        {
            if (string.IsNullOrWhiteSpace(url)) return Task.FromResult<BitmapImage?>(null);
            lock (Gate)
            {
                if (Done.TryGetValue(url, out var cached)) return Task.FromResult(cached);
                if (Pending.TryGetValue(url, out var running)) return running;
                var task = LoadInternalAsync(url);
                Pending[url] = task;
                return task;
            }
        }

        private static async Task<BitmapImage?> LoadInternalAsync(string url)
        {
            BitmapImage? result = null;
            try
            {
                var bytes = await Http.GetByteArrayAsync(url).ConfigureAwait(false);
                if (bytes.Length > 0)
                {
                    result = FromBytes(bytes);
                }
            }
            catch
            {
                result = null;
            }

            lock (Gate)
            {
                Pending.Remove(url);
                Done[url] = result;
                if (result != null) _approxBytes += ApproximateSize(result);
                if (Done.Count > MaxEntries || _approxBytes > MaxBytes) Trim();
            }
            return result;
        }

        private static int ApproximateSize(BitmapImage img)
            => Math.Max(16 * 1024, img.PixelWidth * img.PixelHeight * 4);

        private static void Trim()
        {
            // 简单策略：超过上限时清空失败项和一半成功项（UI 会按需重新加载）
            var keys = new List<string>(Done.Keys);
            int remove = Math.Max(1, keys.Count / 2);
            for (int i = 0; i < remove && i < keys.Count; i++) Done.Remove(keys[i]);
            _approxBytes = 0;
            foreach (var v in Done.Values) if (v != null) _approxBytes += ApproximateSize(v);
        }

        public static BitmapImage? FromBytes(byte[] bytes)
        {
            try
            {
                var bmp = new BitmapImage();
                bmp.BeginInit();
                bmp.CacheOption = BitmapCacheOption.OnLoad;
                bmp.CreateOptions = BitmapCreateOptions.IgnoreColorProfile;
                bmp.StreamSource = new MemoryStream(bytes);
                bmp.EndInit();
                bmp.Freeze();
                return bmp;
            }
            catch
            {
                return null;
            }
        }

        /// <summary>从本地文件加载（例如内置资源）。</summary>
        public static BitmapImage? FromFile(string path)
        {
            try
            {
                if (!File.Exists(path)) return null;
                return FromBytes(File.ReadAllBytes(path));
            }
            catch
            {
                return null;
            }
        }

        /// <summary>把任意 BitmapSource 裁成正方形缩略图（居中裁剪），用于非正方形图标。</summary>
        public static ImageSource Cover(BitmapSource? src, int size)
        {
            if (src == null) return PlaceholderIcon(size);
            double s = Math.Min(src.PixelWidth, src.PixelHeight);
            if (s <= 0) return PlaceholderIcon(size);
            var rect = new System.Windows.Int32Rect(
                (int)((src.PixelWidth - s) / 2),
                (int)((src.PixelHeight - s) / 2),
                Math.Max(1, (int)s),
                Math.Max(1, (int)s));
            try
            {
                var cropped = new CroppedBitmap(src, rect);
                cropped.Freeze();
                return cropped;
            }
            catch
            {
                return src;
            }
        }

        /// <summary>矢量占位图标（盒子形状，与网页版占位一致），带绿色调。</summary>
        public static ImageSource PlaceholderIcon(int size = 74)
        {
            var visual = new DrawingVisual();
            using (var dc = visual.RenderOpen())
            {
                var bg = new SolidColorBrush(Color.FromRgb(0x1a, 0x21, 0x1b));
                var border = new Pen(new SolidColorBrush(Color.FromRgb(0x2a, 0x33, 0x2c)), 1);
                dc.DrawRoundedRectangle(bg, border, new System.Windows.Rect(0, 0, size, size), size * 0.24, size * 0.24);

                double cx = size / 2.0, cy = size / 2.0, r = size * 0.24;
                var geo = new StreamGeometry();
                using (var g = geo.Open())
                {
                    g.BeginFigure(new System.Windows.Point(cx, cy - r), true, true);
                    g.LineTo(new System.Windows.Point(cx + r, cy - r / 2), true, false);
                    g.LineTo(new System.Windows.Point(cx + r, cy + r / 2), true, false);
                    g.LineTo(new System.Windows.Point(cx, cy + r), true, false);
                    g.LineTo(new System.Windows.Point(cx - r, cy + r / 2), true, false);
                    g.LineTo(new System.Windows.Point(cx - r, cy - r / 2), true, false);
                }
                geo.Freeze();
                var stroke = new Pen(new SolidColorBrush(Color.FromRgb(0x3d, 0xd9, 0x7a)), size * 0.055)
                {
                    LineJoin = PenLineJoin.Round,
                    StartLineCap = PenLineCap.Round,
                    EndLineCap = PenLineCap.Round,
                };
                dc.DrawGeometry(null, stroke, geo);
                dc.DrawLine(stroke, new System.Windows.Point(cx - r, cy - r / 2), new System.Windows.Point(cx, cy));
                dc.DrawLine(stroke, new System.Windows.Point(cx + r, cy - r / 2), new System.Windows.Point(cx, cy));
                dc.DrawLine(stroke, new System.Windows.Point(cx, cy), new System.Windows.Point(cx, cy + r));
            }
            var rtb = new RenderTargetBitmap(size, size, 96, 96, PixelFormats.Pbgra32);
            rtb.Render(visual);
            rtb.Freeze();
            return rtb;
        }
    }
}
