using System;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;

namespace MCLink.App.Views
{
    public partial class MainWindow : Window
    {
        // Windows 10 19041+ / Windows 11：让系统标题栏跟随深色
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE_OLD = 19;
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        // Windows 11 起可以自定义标题栏底色与文字色
        private const int DWMWA_CAPTION_COLOR = 35;
        private const int DWMWA_TEXT_COLOR = 36;
        private const int DWMWA_BORDER_COLOR = 34;

        [DllImport("dwmapi.dll", PreserveSig = true)]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

        public MainWindow()
        {
            InitializeComponent();
            Loaded += OnLoaded;
            SourceInitialized += (_, _) => ApplyDarkTitleBar();
        }

        private void OnLoaded(object sender, RoutedEventArgs e)
        {
            // InitializeComponent 之后 Side / Host 一定有值（x:Name 字段由 XAML 生成）
            Host.Initialize(Side);
        }

        /// <summary>供 --view 参数切换初始页面（discover / instances / downloads / settings）。</summary>
        public void NavigateTo(string view) => Host.NavigateTo(view);

        /// <summary>主题切换时给侧栏品牌块一次脉冲反馈。</summary>
        public void PulseBrand()
        {
            try
            {
                Side?.PulseBrand();
                Side?.RefreshTheme();
            }
            catch
            {
                // 动画只是锦上添花，失败不影响功能
            }
        }

        /// <summary>标题栏改深色：优先 Win11 的自定义底色，失败再退回沉浸式深色。</summary>
        private void ApplyDarkTitleBar()
        {
            try
            {
                var hwnd = new WindowInteropHelper(this).Handle;
                if (hwnd == IntPtr.Zero) return;

                int dark = 1;
                int rc = DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
                if (rc != 0) DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE_OLD, ref dark, sizeof(int));

                // COLORREF 是 0x00BBGGRR：#0B0E12 → 0x00120E0B；文字 #E8F2EC → 0x00ECF2E8
                int caption = 0x00120E0B;
                DwmSetWindowAttribute(hwnd, DWMWA_CAPTION_COLOR, ref caption, sizeof(int));
                int captionText = 0x00ECF2E8;
                DwmSetWindowAttribute(hwnd, DWMWA_TEXT_COLOR, ref captionText, sizeof(int));
                int border = 0x00120E0B;
                DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, ref border, sizeof(int));
            }
            catch
            {
                // 老系统上没有这些 DWM 属性时静默跳过（标题栏保持系统默认）
            }
        }
    }
}
