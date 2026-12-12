using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace MCLink.App.Services
{
    /// <summary>与网页版 app.js 一致的格式化工具（数字 / 时间 / 字节 / 文本清洗）。</summary>
    public static class Fmt
    {
        private static readonly CultureInfo Ci = CultureInfo.InvariantCulture;

        /// <summary>2.9亿 / 3.7万 / 1,234</summary>
        public static string Count(long n)
        {
            if (n < 0) n = 0;
            if (n >= 100_000_000) return Trim((double)n / 100_000_000.0, 1) + "亿";
            if (n >= 10_000) return Trim((double)n / 10_000.0, 1) + "万";
            return n.ToString("N0", Ci);
        }

        public static string Bytes(long bytes)
        {
            if (bytes <= 0) return "0 B";
            string[] units = { "B", "KB", "MB", "GB", "TB" };
            double v = bytes;
            int i = 0;
            while (v >= 1024 && i < units.Length - 1) { v /= 1024; i++; }
            return (i == 0 ? ((long)v).ToString(Ci) : Trim(v, 1)) + " " + units[i];
        }

        public static string Speed(double bytesPerSecond)
        {
            if (bytesPerSecond <= 0) return "";
            return Bytes((long)bytesPerSecond) + "/s";
        }

        private static string Trim(double v, int decimals)
        {
            var s = Math.Round(v, decimals, MidpointRounding.AwayFromZero).ToString("0.##", Ci);
            return s;
        }

        /// <summary>2026-10-30 → 2026年10月30日；无法解析时原样返回。</summary>
        public static string Date(string iso)
        {
            if (string.IsNullOrWhiteSpace(iso)) return "";
            if (DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var dt))
            {
                return dt.ToLocalTime().ToString("yyyy年M月d日", CultureInfo.GetCultureInfo("zh-CN"));
            }
            return iso;
        }

        /// <summary>相对时间：刚刚 / 3 分钟前 / 2 小时前 / 12 小时前 / 5 天前 / 日期</summary>
        public static string Relative(string iso)
        {
            if (string.IsNullOrWhiteSpace(iso)) return "未知";
            if (!DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var dt)) return iso;
            var span = DateTimeOffset.Now - dt.ToLocalTime();
            if (span.TotalSeconds < 0) span = TimeSpan.Zero;
            if (span.TotalMinutes < 1) return "刚刚";
            if (span.TotalHours < 1) return $"{(int)span.TotalMinutes} 分钟前";
            if (span.TotalDays < 1) return $"{(int)span.TotalHours} 小时前";
            if (span.TotalDays < 30) return $"{(int)span.TotalDays} 天前";
            return Date(iso);
        }

        /// <summary>MM-dd HH:mm（任务卡片用）</summary>
        public static string ShortTime(string iso)
        {
            if (string.IsNullOrWhiteSpace(iso)) return "—";
            if (!DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var dt)) return "—";
            return dt.ToLocalTime().ToString("MM-dd HH:mm", CultureInfo.GetCultureInfo("zh-CN"));
        }

        /// <summary>HTML / Markdown 简介 → 纯文本（一次性清洗，展示前调用）。</summary>
        public static string PlainText(string? html, int maxLength = 0)
        {
            if (string.IsNullOrWhiteSpace(html)) return "";
            var s = html;
            s = System.Text.RegularExpressions.Regex.Replace(s, "<script[\\s\\S]*?</script>", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            s = System.Text.RegularExpressions.Regex.Replace(s, "<style[\\s\\S]*?</style>", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            s = System.Text.RegularExpressions.Regex.Replace(s, "<br\\s*/?>", "\n", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            s = System.Text.RegularExpressions.Regex.Replace(s, "</(p|div|li|h[1-6]|tr|blockquote)>", "\n", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            s = System.Text.RegularExpressions.Regex.Replace(s, "<li[^>]*>", "• ", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            s = System.Text.RegularExpressions.Regex.Replace(s, "<h[1-6][^>]*>", "\n", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            s = System.Text.RegularExpressions.Regex.Replace(s, "<[^>]+>", "");
            s = System.Net.WebUtility.HtmlDecode(s);
            // Markdown 常见标记
            s = System.Text.RegularExpressions.Regex.Replace(s, "!\\[[^\\]]*\\]\\([^)]*\\)", "");
            s = System.Text.RegularExpressions.Regex.Replace(s, "\\[([^\\]]+)\\]\\([^)]*\\)", "$1");
            s = System.Text.RegularExpressions.Regex.Replace(s, "(?m)^\\s{0,3}#{1,6}\\s*", "");
            s = System.Text.RegularExpressions.Regex.Replace(s, "\\*\\*(.+?)\\*\\*", "$1");
            s = System.Text.RegularExpressions.Regex.Replace(s, "__([^_]+)__", "$1");
            s = System.Text.RegularExpressions.Regex.Replace(s, "```[\\s\\S]*?```", "");
            s = s.Replace("\r\n", "\n").Replace('\u00a0', ' ');
            s = System.Text.RegularExpressions.Regex.Replace(s, "[ \\t]+\n", "\n");
            s = System.Text.RegularExpressions.Regex.Replace(s, "\n{3,}", "\n\n").Trim();
            if (maxLength > 0 && s.Length > maxLength) s = s.Substring(0, maxLength).TrimEnd() + "…";
            return s;
        }

        /// <summary>加载器类型 → 展示名</summary>
        public static string LoaderName(string? type)
        {
            return (type ?? "").ToLowerInvariant() switch
            {
                "fabric" => "Fabric",
                "forge" => "Forge",
                "neoforge" => "NeoForge",
                "quilt" => "Quilt",
                "optifine" => "OptiFine",
                "vanilla" => "原版",
                "" => "原版",
                _ => type ?? "",
            };
        }

        /// <summary>内容类型 → 展示名</summary>
        public static string TypeName(string? t)
        {
            return (t ?? "").ToLowerInvariant() switch
            {
                "mod" => "模组",
                "modpack" => "整合包",
                "resourcepack" => "资源包",
                "shader" => "光影",
                "datapack" => "数据包",
                "world" => "世界",
                "customization" => "定制内容",
                "vanilla" => "原版",
                _ => t ?? "",
            };
        }

        public static string JoinDistinct(IEnumerable<string>? items, int max = 4)
        {
            if (items == null) return "";
            var list = items.Where(x => !string.IsNullOrWhiteSpace(x)).Distinct().ToList();
            if (list.Count == 0) return "";
            if (list.Count <= max) return string.Join(" · ", list);
            return string.Join(" · ", list.Take(max)) + $" 等 {list.Count} 项";
        }

        /// <summary>把名称安全化，作为实例默认名（去掉非法文件名字符）。</summary>
        public static string SafeName(string? s, int max = 48)
        {
            if (string.IsNullOrWhiteSpace(s)) return "新实例";
            var sb = new StringBuilder();
            foreach (var ch in s.Trim())
            {
                if (ch < 32 || "<>:\"/\\|?*".IndexOf(ch) >= 0) continue;
                sb.Append(ch);
            }
            var r = sb.ToString().Trim();
            if (r.Length == 0) r = "新实例";
            return r.Length > max ? r.Substring(0, max) : r;
        }
    }
}
