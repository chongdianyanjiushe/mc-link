using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Linq;
using System.Text.Json;
using System.Windows.Media;
using System.Windows.Media.Animation;

namespace MCLink.App.Services
{
    /// <summary>
    /// 错误分析：负责调用后端分析接口，并在启动失败时去重触发崩溃对话框。
    /// 触发器来源有两处：
    ///   1) /api/instances 里实例对象的 lastExit（code != 0）；
    ///   2) /api/jobs 里 launch 任务的日志出现 "[进程退出] 退出码=N"（N != 0）。
    /// 同一实例 + 同一退出时刻（去重键 = instanceId + lastExit.Key 或 job 的 finishedAt）只自动弹一次。
    /// </summary>
    public static class CrashService
    {
        private static readonly HashSet<string> _shown = new(StringComparer.OrdinalIgnoreCase);

        /// <summary>是否允许自动弹出（用户关闭上次弹窗后仍可为下一个实例弹出）。</summary>
        public static bool AutoPopupEnabled { get; set; } = true;

        /// <summary>从日志文本里提取 "退出码=N"（不存在返回 0）。</summary>
        public static int ParseExitCode(string? log)
        {
            if (string.IsNullOrEmpty(log)) return 0;
            var marker = "[进程退出] 退出码=";
            int at = log.LastIndexOf(marker, StringComparison.Ordinal);
            if (at < 0) return 0;
            int i = at + marker.Length;
            int start = i;
            while (i < log.Length && (char.IsDigit(log[i]) || (log[i] == '-' && i == start))) i++;
            if (i <= start) return 0;
            return int.TryParse(log.AsSpan(start, i - start), out var code) ? code : 0;
        }

        /// <summary>找出实例最近一次非 0 退出，返回去重键（无则 null）。</summary>
        public static string? DetectExitKey(Models.InstanceItem inst)
        {
            // 1) 后端给的 lastExit
            if (inst.LastExit is { Code: not 0 } le && le.At.Length > 0) return $"{inst.Id}|{le.Key}";

            // 2) launch 任务日志里的退出码
            foreach (var job in AppState.Current.Jobs)
            {
                if (job.Type != "launch") continue;
                if (job.InstanceId != inst.Id) continue;
                if (job.IsActive) continue; // 还在跑，不算失败
                var code = ParseExitCode(job.LogText);
                if (code == 0) continue;
                var stamp = string.IsNullOrWhiteSpace(job.FinishedAt) ? job.Id : job.FinishedAt!;
                return $"{inst.Id}|{stamp}|{code}";
            }
            return null;
        }

        /// <summary>扫描全部实例，若有新的一次非 0 退出则返回该实例（调用方负责弹窗）。</summary>
        public static Models.InstanceItem? PickPendingFailure()
        {
            if (!AutoPopupEnabled) return null;
            foreach (var inst in AppState.Current.Instances)
            {
                if (inst.IsInstalling) continue;
                var key = DetectExitKey(inst);
                if (key == null || _shown.Contains(key)) continue;
                _shown.Add(key);
                return inst;
            }
            return null;
        }

        /// <summary>手动标记已展示（避免再次自动弹）。</summary>
        public static void MarkShown(Models.InstanceItem inst)
        {
            var key = DetectExitKey(inst);
            if (key != null) _shown.Add(key);
        }

        /// <summary>分析实例（GET 最近一次结果，没有则 POST 触发一次，带 exitCode）。</summary>
        public static async System.Threading.Tasks.Task<Models.CrashResult?> AnalyzeInstanceAsync(Models.InstanceItem inst)
        {
            var api = AppState.Current.Api;
            var id = Uri.EscapeDataString(inst.Id);
            try
            {
                using var doc = await api.GetJsonAsync($"api/instances/{id}/crash");
                var r = Models.CrashResult.FromJson(doc.RootElement);
                if (r.Available) return r;
            }
            catch (ApiException)
            {
                // 忽略：下面再尝试主动分析
            }

            try
            {
                using var doc = await api.PostJsonAsync($"api/instances/{id}/analyze", new { exitCode = inst.LastExit?.Code ?? 1 });
                return Models.CrashResult.FromJson(doc.RootElement);
            }
            catch (ApiException ex)
            {
                Toast.Error("分析失败：" + ex.Message);
                return null;
            }
        }

        /// <summary>分析一段粘贴的日志文本。</summary>
        public static async System.Threading.Tasks.Task<Models.CrashResult?> AnalyzeTextAsync(string text)
        {
            try
            {
                using var doc = await AppState.Current.Api.PostJsonAsync("api/crash/analyze", new { text });
                return Models.CrashResult.FromJson(doc.RootElement);
            }
            catch (ApiException ex)
            {
                Toast.Error("分析失败：" + ex.Message);
                return null;
            }
        }
    }
}
