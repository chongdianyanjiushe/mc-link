namespace MCLink.App
{
    /// <summary>
    /// 启动期最小状态容器：Program 在 Boot 初始化之前解析 --log-dir 写到这里，
    /// 供 Boot 选择可写的日志目录（避免依赖工作目录与不可写的 %LOCALAPPDATA%）。
    /// </summary>
    internal static class CommandLine
    {
        /// <summary>--log-dir 指定的日志目录（可为空）。</summary>
        public static string? LogDirHint { get; set; }
    }
}
