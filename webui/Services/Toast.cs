using System;
using System.Collections.ObjectModel;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;

namespace MCLink.App.Services
{
    public enum ToastKind { Info, Success, Error }

    /// <summary>右上角轻量提示（替代网页版的 toast）。</summary>
    public static class Toast
    {
        private static Panel? _host;

        public static void Attach(Panel host) => _host = host;

        public static void Info(string message) => Show(message, ToastKind.Info);
        public static void Success(string message) => Show(message, ToastKind.Success);
        public static void Error(string message) => Show(message, ToastKind.Error);

        public static void Show(string message, ToastKind kind)
        {
            if (string.IsNullOrWhiteSpace(message)) return;
            var host = _host;
            if (host == null) return;
            if (!host.Dispatcher.CheckAccess())
            {
                host.Dispatcher.BeginInvoke(() => Show(message, kind));
                return;
            }

            var (bg, border, fg, icon) = kind switch
            {
                ToastKind.Success => ("#12281B", "#2A7B4C", (Color)ColorConverter.ConvertFromString("#B6F7CF"), "check"),
                ToastKind.Error => ("#2A1416", "#5E2A2E", (Color)ColorConverter.ConvertFromString("#FFB3B3"), "alert"),
                _ => ("#161C23", "#2F3743", (Color)ColorConverter.ConvertFromString("#C8D2DD"), "info"),
            };

            var iconGeo = kind switch
            {
                ToastKind.Success => (Geometry)Application.Current.Resources["IconCheck"],
                ToastKind.Error => (Geometry)Application.Current.Resources["IconAlert"],
                _ => (Geometry)Application.Current.Resources["IconInfo"],
            };

            var borderEl = new Border
            {
                Background = new SolidColorBrush((Color)ColorConverter.ConvertFromString(bg)),
                BorderBrush = new SolidColorBrush((Color)ColorConverter.ConvertFromString(border)),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(14, 11, 16, 11),
                Margin = new Thickness(0, 0, 0, 8),
                MaxWidth = 460,
                Opacity = 0,
                RenderTransform = new TranslateTransform(0, 16),
                Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 22, ShadowDepth = 4, Opacity = 0.45, Color = Colors.Black },
            };

            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            var path = new System.Windows.Shapes.Path
            {
                Data = iconGeo,
                Stroke = new SolidColorBrush(fg),
                StrokeThickness = 1.9,
                Width = 15,
                Height = 15,
                Stretch = Stretch.Uniform,
                Margin = new Thickness(0, 0, 10, 0),
                VerticalAlignment = VerticalAlignment.Center,
            };
            Grid.SetColumn(path, 0);

            var text = new TextBlock
            {
                Text = message,
                Foreground = new SolidColorBrush(fg),
                FontSize = 12.5,
                TextWrapping = TextWrapping.Wrap,
                VerticalAlignment = VerticalAlignment.Center,
            };
            Grid.SetColumn(text, 1);

            grid.Children.Add(path);
            grid.Children.Add(text);
            borderEl.Child = grid;

            host.Children.Add(borderEl);

            var timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(kind == ToastKind.Error ? 6 : 3.2) };
            timer.Tick += (_, _) =>
            {
                timer.Stop();
                // 淡出 + 轻微上移后移除，避免瞬间消失
                var fadeOut = new System.Windows.Media.Animation.DoubleAnimation(1, 0, TimeSpan.FromMilliseconds(160))
                {
                    EasingFunction = new System.Windows.Media.Animation.CubicEase { EasingMode = System.Windows.Media.Animation.EasingMode.EaseIn },
                };
                fadeOut.Completed += (_, _) => host.Children.Remove(borderEl);
                borderEl.BeginAnimation(UIElement.OpacityProperty, fadeOut);
                ((TranslateTransform)borderEl.RenderTransform).BeginAnimation(
                    TranslateTransform.YProperty,
                    new System.Windows.Media.Animation.DoubleAnimation(0, -8, TimeSpan.FromMilliseconds(160)));
            };
            timer.Start();

            // 入场动画：从下方滑入 + 淡入
            var fade = new System.Windows.Media.Animation.DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(180))
            {
                EasingFunction = new System.Windows.Media.Animation.CubicEase { EasingMode = System.Windows.Media.Animation.EasingMode.EaseOut },
            };
            var slide = new System.Windows.Media.Animation.DoubleAnimation(16, 0, TimeSpan.FromMilliseconds(220))
            {
                EasingFunction = new System.Windows.Media.Animation.CubicEase { EasingMode = System.Windows.Media.Animation.EasingMode.EaseOut },
            };
            borderEl.BeginAnimation(UIElement.OpacityProperty, fade);
            ((TranslateTransform)borderEl.RenderTransform).BeginAnimation(TranslateTransform.YProperty, slide);
        }
    }
}
