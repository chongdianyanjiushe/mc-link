using System;
using System.Globalization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Media.Animation;

namespace MCLink.App.Controls
{
    /// <summary>
    /// 值变化时做平滑过渡的进度条：真正显示的是 <see cref="SmoothValue"/>，
    /// 由 <see cref="ProgressBar.Value"/> 的变化驱动一段 280ms 的缓出动画。
    /// 模板不再使用 PART_Indicator（避免 ProgressBar 内部直接赋值宽度造成跳变）。
    /// </summary>
    public class SmoothProgressBar : ProgressBar
    {
        public static readonly DependencyProperty SmoothValueProperty = DependencyProperty.Register(
            nameof(SmoothValue), typeof(double), typeof(SmoothProgressBar),
            new FrameworkPropertyMetadata(0d, FrameworkPropertyMetadataOptions.AffectsRender));

        public double SmoothValue
        {
            get => (double)GetValue(SmoothValueProperty);
            set => SetValue(SmoothValueProperty, value);
        }

        public SmoothProgressBar()
        {
            Loaded += (_, _) =>
            {
                BeginAnimation(SmoothValueProperty, null);
                SmoothValue = Value;
            };
        }

        protected override void OnValueChanged(double oldValue, double newValue)
        {
            base.OnValueChanged(oldValue, newValue);

            if (!IsLoaded)
            {
                SmoothValue = newValue;
                return;
            }

            var from = SmoothValue;
            if (Math.Abs(from - newValue) < 0.01) return;

            var animation = new DoubleAnimation(from, newValue, TimeSpan.FromMilliseconds(280))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
                FillBehavior = FillBehavior.HoldEnd,
            };
            BeginAnimation(SmoothValueProperty, animation);
        }
    }

    /// <summary>把进度百分比与控件宽度换算成指示条像素宽度（供 ProgressBar 模板 MultiBinding 使用）。</summary>
    public sealed class PercentOfWidthConverter : IMultiValueConverter
    {
        public object Convert(object[] values, Type targetType, object parameter, CultureInfo culture)
        {
            if (values.Length < 2) return 0d;
            var percent = values[0] is double p ? p : 0d;
            var width = values[1] is double w ? w : 0d;
            return Math.Max(0d, Math.Min(width, width * percent / 100d));
        }

        public object[] ConvertBack(object value, Type[] targetTypes, object parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }
}
