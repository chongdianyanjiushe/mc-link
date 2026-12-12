using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using MCLink.App.Services;

namespace MCLink.App.Models
{
    /// <summary>日志里的一行（由后端粗排好：normal / error / warn / stack）。</summary>
    public sealed class CrashLine
    {
        public int N { get; set; }
        public string Text { get; set; } = "";
        public string Level { get; set; } = "normal";
        public bool Highlight { get; set; }

        public bool IsError => string.Equals(Level, "error", StringComparison.OrdinalIgnoreCase);
        public bool IsWarn => string.Equals(Level, "warn", StringComparison.OrdinalIgnoreCase) || string.Equals(Level, "warning", StringComparison.OrdinalIgnoreCase);
        public bool IsStack => string.Equals(Level, "stack", StringComparison.OrdinalIgnoreCase);

        /// <summary>行号文本（右对齐显示）。</summary>
        public string NumberText => N > 0 ? N.ToString() : "";

        public static CrashLine FromJson(JsonElement e) => new()
        {
            N = (int)e.Num("n"),
            Text = e.Str("text"),
            Level = e.Str("level", "normal"),
            Highlight = e.Bool("highlight"),
        };
    }

    /// <summary>一条崩溃原因卡片。</summary>
    public sealed class CrashCause
    {
        public string Id { get; set; } = "";
        public string Severity { get; set; } = "error"; // fatal | error | warning
        public string Title { get; set; } = "";
        public string Detail { get; set; } = "";
        public string Suggestion { get; set; } = "";

        public bool IsFatal => string.Equals(Severity, "fatal", StringComparison.OrdinalIgnoreCase);
        public bool IsWarning => string.Equals(Severity, "warning", StringComparison.OrdinalIgnoreCase);

        public string SeverityLabel => Severity.ToLowerInvariant() switch
        {
            "fatal" => "致命",
            "warning" => "警告",
            _ => "错误",
        };

        public static CrashCause FromJson(JsonElement e) => new()
        {
            Id = e.Str("id"),
            Severity = e.Str("severity", "error"),
            Title = e.Str("title"),
            Detail = e.Str("detail"),
            Suggestion = e.Str("suggestion"),
        };
    }

    /// <summary>涉及的模组条目。</summary>
    public sealed class CrashMod
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public string Hint { get; set; } = "";

        public static CrashMod FromJson(JsonElement e) => new()
        {
            Id = e.Str("id"),
            Name = e.Str("name"),
            Hint = e.Str("hint"),
        };
    }

    /// <summary>日志片段（崩溃对话框左栏展示这一段）。</summary>
    public sealed class CrashExcerpt
    {
        public int StartLine { get; set; }
        public int EndLine { get; set; }
        public List<CrashLine> Lines { get; } = new();

        /// <summary>第一条 error 行在 Lines 里的下标（没有则 -1），用于自动滚动。</summary>
        public int FirstErrorIndex
        {
            get
            {
                for (int i = 0; i < Lines.Count; i++)
                {
                    if (Lines[i].IsError) return i;
                }
                return -1;
            }
        }

        public static CrashExcerpt FromJson(JsonElement e)
        {
            var ex = new CrashExcerpt { StartLine = (int)e.Num("startLine"), EndLine = (int)e.Num("endLine") };
            if (e.Arr("lines") is { } lines)
            {
                foreach (var l in lines) ex.Lines.Add(CrashLine.FromJson(l));
            }
            return ex;
        }
    }

    /// <summary>一次崩溃分析结果（POST /api/instances/:id/analyze、GET /api/instances/:id/crash、POST /api/crash/analyze）。</summary>
    public sealed class CrashResult
    {
        public bool Available { get; set; }
        public bool Crashed { get; set; }
        public int ExitCode { get; set; }
        public string Headline { get; set; } = "";
        public CrashExcerpt? Excerpt { get; set; }
        public List<CrashCause> Causes { get; } = new();
        public List<CrashMod> Mods { get; } = new();
        public List<string> Suggestions { get; } = new();
        public string RawTail { get; set; } = "";
        public string LogPath { get; set; } = "";
        public string GeneratedAt { get; set; } = "";

        public bool HasCauses => Causes.Count > 0;
        public bool HasMods => Mods.Count > 0;
        public bool HasSuggestions => Suggestions.Count > 0;
        public bool HasLog => Excerpt is { Lines.Count: > 0 };

        /// <summary>最严重级别（用于结论色块）。</summary>
        public string TopSeverity
        {
            get
            {
                if (Causes.Any(c => c.IsFatal)) return "fatal";
                if (Causes.Any(c => !c.IsWarning)) return "error";
                return Causes.Count > 0 ? "warning" : "info";
            }
        }

        public string SeverityLabel => TopSeverity switch
        {
            "fatal" => "游戏崩溃",
            "error" => "运行异常",
            "warning" => "轻微问题",
            _ => "未发现问题",
        };

        public string ExitCodeText => ExitCode != 0 ? $"退出码 {ExitCode}" : "退出码 0";

        public string GeneratedText => string.IsNullOrWhiteSpace(GeneratedAt) ? "" : $"分析于 {Fmt.ShortTime(GeneratedAt)}";

        /// <summary>分析结果的纯文本摘要（复制分析报告按钮用）。</summary>
        public string ToReport()
        {
            var sb = new System.Text.StringBuilder();
            sb.AppendLine("MCLink 崩溃分析报告");
            if (!string.IsNullOrWhiteSpace(GeneratedAt)) sb.AppendLine(GeneratedText);
            sb.AppendLine(new string('-', 48));
            sb.AppendLine("结论：" + (string.IsNullOrWhiteSpace(Headline) ? SeverityLabel : Headline));
            sb.AppendLine(ExitCodeText);
            if (Causes.Count > 0)
            {
                sb.AppendLine();
                sb.AppendLine("可能原因：");
                int i = 1;
                foreach (var c in Causes)
                {
                    sb.AppendLine($"{i++}. [{c.SeverityLabel}] {c.Title}");
                    if (!string.IsNullOrWhiteSpace(c.Detail)) sb.AppendLine("   " + c.Detail);
                    if (!string.IsNullOrWhiteSpace(c.Suggestion)) sb.AppendLine("   建议：" + c.Suggestion);
                }
            }
            if (Mods.Count > 0)
            {
                sb.AppendLine();
                sb.AppendLine("相关模组：" + string.Join("、", Mods.Select(m => string.IsNullOrWhiteSpace(m.Hint) ? m.Name : $"{m.Name}（{m.Hint}）")));
            }
            if (Suggestions.Count > 0)
            {
                sb.AppendLine();
                sb.AppendLine("修复建议：");
                foreach (var s in Suggestions) sb.AppendLine("· " + s);
            }
            if (Excerpt is { Lines.Count: > 0 })
            {
                sb.AppendLine();
                sb.AppendLine($"日志片段（第 {Excerpt.StartLine}-{Excerpt.EndLine} 行）：");
                foreach (var l in Excerpt.Lines) sb.AppendLine($"{l.NumberText,6} | {l.Text}");
            }
            if (!string.IsNullOrWhiteSpace(LogPath))
            {
                sb.AppendLine();
                sb.AppendLine("日志文件：" + LogPath);
            }
            return sb.ToString();
        }

        public static CrashResult FromJson(JsonElement e)
        {
            var r = new CrashResult
            {
                Available = e.Bool("available"),
                Crashed = e.Bool("crashed"),
                ExitCode = (int)e.Num("exitCode"),
                Headline = e.Str("headline"),
                RawTail = e.Str("rawTail"),
                LogPath = e.Str("logPath"),
                GeneratedAt = e.Str("generatedAt"),
            };
            if (e.Obj("excerpt") is { } ex) r.Excerpt = CrashExcerpt.FromJson(ex);
            if (e.Arr("causes") is { } causes)
            {
                foreach (var c in causes) r.Causes.Add(CrashCause.FromJson(c));
            }
            if (e.Arr("mods") is { } mods)
            {
                foreach (var m in mods) r.Mods.Add(CrashMod.FromJson(m));
            }
            if (e.Arr("suggestions") is { } sugs)
            {
                foreach (var s in sugs)
                {
                    var text = s.ValueKind == JsonValueKind.String ? s.GetString() : null;
                    if (!string.IsNullOrWhiteSpace(text)) r.Suggestions.Add(text!);
                }
            }
            return r;
        }
    }

    /// <summary>实例最近一次非 0 退出（后端实例对象的 lastExit 字段）。</summary>
    public sealed class LastExitInfo
    {
        public int Code { get; set; }
        public string At { get; set; } = "";
        public string Headline { get; set; } = "";

        /// <summary>去重键：同一实例同一时刻只自动弹一次。</summary>
        public string Key => $"{At}|{Code}";

        public static LastExitInfo? FromJson(JsonElement? e)
        {
            if (e is not { ValueKind: JsonValueKind.Object } o) return null;
            var info = new LastExitInfo
            {
                Code = (int)o.Num("code"),
                At = o.Str("at"),
                Headline = o.Str("headline"),
            };
            return info.At.Length == 0 && info.Code == 0 ? null : info;
        }
    }
}
