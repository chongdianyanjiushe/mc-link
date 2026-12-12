using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Windows;
using System.Windows.Data;
using System.Windows.Markup;
using System.Windows.Media;
using MCLink.App.Services;

namespace MCLink.App.Controls
{
    /// <summary>数字 → 中文紧凑格式（2.9亿 / 3.7万）。</summary>
    [ValueConversion(typeof(long), typeof(string))]
    public sealed class CountConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        {
            long n = value switch
            {
                long l => l,
                int i => i,
                double d => (long)d,
                _ => 0,
            };
            return Fmt.Count(n);
        }

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }

    /// <summary>多值转换器基类。</summary>
    public abstract class MultiConverterBase : IMultiValueConverter
    {
        public abstract object Convert(object[] values, Type targetType, object? parameter, CultureInfo culture);
        public object[] ConvertBack(object value, Type[] targetTypes, object? parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }

    /// <summary>多值求「全部为真」/「任一为真」，参数 invert 取反。</summary>
    public sealed class MultiBoolToVis : MultiConverterBase
    {
        public override object Convert(object[] values, Type targetType, object? parameter, CultureInfo culture)
        {
            bool all = values.All(v => v is true);
            bool invert = parameter is string p && p.Equals("invert", StringComparison.OrdinalIgnoreCase);
            return (all ^ invert) ? Visibility.Visible : Visibility.Collapsed;
        }
    }

    /// <summary>state == 参数 → Visible（可见性按枚举名匹配）。</summary>
    public sealed class StateEqualsToVis : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        {
            var s = value as string ?? "";
            var ps = (parameter as string ?? "").Split('|');
            return ps.Contains(s, StringComparer.OrdinalIgnoreCase) ? Visibility.Visible : Visibility.Collapsed;
        }

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => throw new NotSupportedException();
    }

    /// <summary>state == 参数 → true。</summary>
    public sealed class EqualsConverter : IValueConverter
    {
        public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        {
            var s = value as string ?? "";
            return string.Equals(s, parameter as string, StringComparison.OrdinalIgnoreCase);
        }

        public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
            => value is true ? parameter ?? "" : Binding.DoNothing;
    }
}
