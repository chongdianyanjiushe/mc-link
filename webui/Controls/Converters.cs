using System;
using System.Collections.Generic;
using System.Globalization;
using System.Windows;
using System.Windows.Data;
using System.Windows.Media;

namespace MCLink.App.Controls
{
    /// <summary>非空字符串 → Visible（可选反转：参数 "invert"）。</summary>
    public sealed class StringToVisibilityConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        {
            bool has = value is string s ? !string.IsNullOrWhiteSpace(s) : value != null;
            bool invert = parameter is string p && p.Equals("invert", StringComparison.OrdinalIgnoreCase);
            return (has ^ invert) ? Visibility.Visible : Visibility.Collapsed;
        }

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }

    public sealed class BoolToVisibilityConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
            => value is true ? Visibility.Visible : Visibility.Collapsed;

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => value is Visibility.Visible;
    }

    public sealed class InvBoolToVisibilityConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
            => value is true ? Visibility.Collapsed : Visibility.Visible;

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => value is Visibility.Collapsed;
    }

    public sealed class NullToVisibilityConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
            => value == null ? Visibility.Visible : Visibility.Collapsed;

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }

    public sealed class NotNullToVisibilityConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
            => value == null ? Visibility.Collapsed : Visibility.Visible;

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }

    /// <summary>数值 > 0 → Visible。</summary>
    public sealed class ZeroToVisibilityConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        {
            double d = value switch
            {
                int i => i,
                long l => l,
                double x => x,
                _ => 0,
            };
            return d > 0 ? Visibility.Visible : Visibility.Collapsed;
        }

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }

    /// <summary>来源徽标配色：Modrinth 绿 / CurseForge 橙。</summary>
    public sealed class SourceBadgeBrushConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        {
            bool cf = value is string s && s.Equals("curseforge", StringComparison.OrdinalIgnoreCase);
            string prop = parameter as string ?? "bg";
            if (cf)
            {
                return prop switch
                {
                    "fg" => new SolidColorBrush(Color.FromRgb(0xFF, 0xB4, 0x8A)),
                    "border" => new SolidColorBrush(Color.FromArgb(0x66, 0xF1, 0x64, 0x36)),
                    _ => new SolidColorBrush(Color.FromArgb(0x33, 0xF1, 0x64, 0x36)),
                };
            }
            return prop switch
            {
                "fg" => new SolidColorBrush(Color.FromRgb(0x9A, 0xF5, 0xBC)),
                "border" => new SolidColorBrush(Color.FromArgb(0x66, 0x1B, 0xD9, 0x6A)),
                _ => new SolidColorBrush(Color.FromArgb(0x2E, 0x1B, 0xD9, 0x6A)),
            };
        }

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }

    /// <summary>实例状态徽标配色：ready 绿 / installing 黄 / error 红 / new 灰。</summary>
    public sealed class StateBadgeBrushConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        {
            var state = value as string ?? "new";
            string prop = parameter as string ?? "bg";
            (byte r, byte g, byte b) = state switch
            {
                "ready" => ((byte)0x1B, (byte)0xD9, (byte)0x6A),
                "installing" => ((byte)0xFF, (byte)0xC8, (byte)0x57),
                "error" => ((byte)0xFF, (byte)0x6B, (byte)0x6B),
                _ => ((byte)0x95, (byte)0xA1, (byte)0xB1),
            };
            return prop switch
            {
                "fg" => state switch
                {
                    "ready" => new SolidColorBrush(Color.FromRgb(0x9A, 0xF5, 0xBC)),
                    "installing" => new SolidColorBrush(Color.FromRgb(0xFF, 0xE3, 0x9E)),
                    "error" => new SolidColorBrush(Color.FromRgb(0xFF, 0xB3, 0xB3)),
                    _ => new SolidColorBrush(Color.FromRgb(0xC8, 0xD2, 0xDD)),
                },
                "bar" => state switch
                {
                    "error" => new SolidColorBrush(Color.FromRgb(0xFF, 0x6B, 0x6B)),
                    "installing" => new SolidColorBrush(Color.FromRgb(0x1B, 0xD9, 0x6A)),
                    "running" => new SolidColorBrush(Color.FromRgb(0x1B, 0xD9, 0x6A)),
                    "queued" => new SolidColorBrush(Color.FromRgb(0x7A, 0x8A, 0x9A)),
                    "cancelled" => new SolidColorBrush(Color.FromRgb(0x7A, 0x8A, 0x9A)),
                    _ => new SolidColorBrush(Color.FromRgb(0x1B, 0xD9, 0x6A)),
                },
                "border" => new SolidColorBrush(Color.FromArgb(0x80, r, g, b)),
                _ => new SolidColorBrush(Color.FromArgb(0x2A, r, g, b)),
            };
        }

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }

    /// <summary>百分比 → 像素宽度（参数为进度条总宽）。</summary>
    public sealed class PercentToWidthConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        {
            double pct = value is double d ? d : 0;
            double total = 0;
            if (parameter is string s) double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out total);
            return Math.Max(0, Math.Min(total, total * pct / 100.0));
        }

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }
}
