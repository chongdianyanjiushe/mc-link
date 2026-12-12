using System;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace MCLink.App
{
    /// <summary>把窗口内容渲染成 PNG（用于 --screenshot 自动化验证）。</summary>
    public static class Screenshot
    {
        public static void Capture(Window window, string path)
        {
            var dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);

            // 先把当前 dispatcher 队列排空，保证渲染最新状态
            window.Dispatcher.Invoke(() => { }, DispatcherPriority.Background);
            window.UpdateLayout();

            var content = (FrameworkElement)window.Content;
            // 按 WPF 逻辑像素（DIP）1:1 输出：内容在 96 DPI 下渲染时 1 DIP = 1 px，
            // 这样 1440x920 的窗口截出来就是完整画面，不会被 DPI 缩放后留下黑边。
            int pw = (int)Math.Round(content.ActualWidth), ph = (int)Math.Round(content.ActualHeight);
            int vw = pw, vh = ph;

            var rtb = new RenderTargetBitmap(Math.Max(1, vw), Math.Max(1, vh), 96, 96, PixelFormats.Pbgra32);
            // 先铺一层窗口自己的底色（透明窗口截遮罩时避免白底），再把内容直接渲染进位图。
            // 早期版本用 VisualBrush 间接绘制，但 VisualBrush 会缓存上一帧内容，
            // 导致主题切换后的截图仍是旧配色 —— 这里改为直接 Render。
            var dv0 = new DrawingVisual();
            using (var dc0 = dv0.RenderOpen())
            {
                var bgBrush = window.Background ?? new SolidColorBrush(Color.FromRgb(0x0B, 0x0E, 0x12));
                dc0.DrawRectangle(bgBrush, null, new Rect(0, 0, content.ActualWidth, content.ActualHeight));
            }
            rtb.Render(dv0);
            // 连续渲染两次：第一次把待更新区域刷进位图，第二次确保拿到最新内容
            rtb.Render(content);
            rtb.Render(content);

            // 备用通道：若直接渲染几乎全空（透明/近似纯色），改走 VisualBrush
            if (IsBlank(rtb))
            {
                rtb = new RenderTargetBitmap(Math.Max(1, vw), Math.Max(1, vh), 96, 96, PixelFormats.Pbgra32);
                var dv1 = new DrawingVisual();
                using (var dc1 = dv1.RenderOpen())
                {
                    var vb = new VisualBrush(content)
                    {
                        Stretch = Stretch.None,
                        AlignmentX = AlignmentX.Left,
                        AlignmentY = AlignmentY.Top,
                        ViewboxUnits = BrushMappingMode.Absolute,
                        Viewbox = new Rect(0, 0, content.ActualWidth, content.ActualHeight),
                        ViewportUnits = BrushMappingMode.Absolute,
                        Viewport = new Rect(0, 0, content.ActualWidth, content.ActualHeight),
                    };
                    dc1.DrawRectangle(vb, null, new Rect(0, 0, content.ActualWidth, content.ActualHeight));
                }
                rtb.Render(dv1);
            }

            BitmapSource bit = rtb;

            var encoder = new PngBitmapEncoder();
            encoder.Frames.Add(BitmapFrame.Create(bit));
            using var fs = File.Create(path);
            encoder.Save(fs);
        }

        /// <summary>粗判一张图是否基本空白（抽样 64x64 像素，统计不透明像素数）。</summary>
        private static bool IsBlank(BitmapSource src)
        {
            try
            {
                var conv = new FormatConvertedBitmap(src, PixelFormats.Bgra32, null, 0);
                int stepX = Math.Max(1, conv.PixelWidth / 64), stepY = Math.Max(1, conv.PixelHeight / 64);
                var buf = new byte[4];
                int opaque = 0, total = 0;
                for (int y = 0; y < conv.PixelHeight; y += stepY)
                {
                    for (int x = 0; x < conv.PixelWidth; x += stepX)
                    {
                        conv.CopyPixels(new Int32Rect(x, y, 1, 1), buf, 4, 0);
                        total++;
                        if (buf[3] > 8) opaque++;
                    }
                }
                return total > 0 && opaque * 100 / total < 5;
            }
            catch
            {
                return false;
            }
        }
    }
}
