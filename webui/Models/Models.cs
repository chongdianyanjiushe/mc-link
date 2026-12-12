using System;
using System.Collections.Generic;
using System.Text.Json;
using MCLink.App.Services;

namespace MCLink.App.Models
{
    /// <summary>搜索结果 / 项目卡片（Modrinth 与 CurseForge 已由后端合并为统一结构）。</summary>
    public sealed class ProjectItem
    {
        public string Source { get; set; } = "modrinth"; // modrinth | curseforge
        public string Id { get; set; } = "";
        public string ProjectId { get; set; } = "";
        public string Slug { get; set; } = "";
        public string Title { get; set; } = "";
        public string Description { get; set; } = "";
        public string IconUrl { get; set; } = "";
        public long Downloads { get; set; }
        public long Follows { get; set; }
        public string Author { get; set; } = "";
        public List<string> Categories { get; set; } = new();
        public List<string> Loaders { get; set; } = new();
        public List<string> GameVersions { get; set; } = new();
        public string ProjectType { get; set; } = "mod";
        public string DateModified { get; set; } = "";
        public string License { get; set; } = "";
        public string SourceUrl { get; set; } = "";

        // ---- 展示属性 ----
        public bool IsCurseForge => string.Equals(Source, "curseforge", StringComparison.OrdinalIgnoreCase);
        public string SourceLabel => IsCurseForge ? "CurseForge" : "Modrinth";
        public string DownloadsText => Fmt.Count(Downloads);
        public string FollowsText => Fmt.Count(Follows);
        public string TypeLabel => Fmt.TypeName(ProjectType);
        public string AuthorText => string.IsNullOrWhiteSpace(Author) ? "未知作者" : Author;
        public string UpdatedText => Fmt.Relative(DateModified);
        public string DescriptionText => string.IsNullOrWhiteSpace(Description) ? "暂无简介" : Description;
        public string StableKey => Source + ":" + Id;

        public static ProjectItem FromJson(JsonElement e)
        {
            var p = new ProjectItem
            {
                Source = e.Str("source", "modrinth"),
                Id = e.Str("id"),
                ProjectId = e.Str("projectId", "id"),
                Slug = e.Str("slug"),
                Title = e.Str("title", "name"),
                Description = e.Str("description", "summary"),
                IconUrl = e.Str("iconUrl", "icon_url"),
                Downloads = e.Num("downloads"),
                Follows = e.Num("follows") is var f0 && f0 > 0 ? f0 : e.Num("followers"),
                Author = e.Str("author"),
                Categories = e.StrList("categories"),
                Loaders = e.StrList(new[] { "loaders", "categories" }),
                GameVersions = e.StrList("gameVersions"),
                ProjectType = e.Str("projectType", "project_type", def: "mod"),
                DateModified = e.Str("dateModified", "updated"),
                License = e.Str("license"),
                SourceUrl = e.Str("sourceUrl"),
            };
            if (p.ProjectId.Length == 0) p.ProjectId = p.Id;
            if (string.IsNullOrWhiteSpace(p.Author) && e.Prop("authors") is { } authors && authors.ValueKind == JsonValueKind.Array)
            {
                var names = new List<string>();
                foreach (var a in authors.EnumerateArray())
                {
                    var n = a.Str("name", "username");
                    if (n.Length > 0) names.Add(n);
                }
                p.Author = string.Join("、", names);
            }
            if (p.GameVersions.Count == 0) p.GameVersions = e.StrList("supportedVersions");
            if (p.Loaders.Count == 0)
            {
                // modrinth 的 loaders 有时混在 categories 里
                foreach (var c in p.Categories)
                {
                    var l = c.ToLowerInvariant();
                    if (l is "fabric" or "forge" or "neoforge" or "quilt") p.Loaders.Add(l);
                }
            }
            return p;
        }
    }

    /// <summary>合并搜索的返回结果。</summary>
    public sealed class SearchResult
    {
        public List<ProjectItem> Hits { get; } = new();
        public int Offset { get; set; }
        public int Limit { get; set; }
        public long Total { get; set; }
        public long TotalModrinth { get; set; }
        public long TotalCurseforge { get; set; }
        public bool HasMoreModrinth { get; set; }
        public bool HasMoreCurseforge { get; set; }
        public string Source { get; set; } = "all";
        public string? Error { get; set; }

        public bool CurseForgeUnavailable => TotalCurseforge <= 0 && !HasMoreCurseforge;

        public static SearchResult FromJson(JsonElement e, string source)
        {
            var r = new SearchResult { Source = source };
            foreach (var h in e.Arr("hits")) r.Hits.Add(ProjectItem.FromJson(h));
            r.Offset = (int)e.Num("offset");
            r.Limit = (int)e.Num("limit");
            r.Total = e.Num("total");
            r.TotalModrinth = e.Num("totalModrinth");
            r.TotalCurseforge = e.Num("totalCurseforge");
            r.HasMoreModrinth = e.Bool("hasMoreModrinth");
            r.HasMoreCurseforge = e.Bool("hasMoreCurseforge");
            if (e.Obj("errors") is { } errs)
            {
                var cf = errs.Str("curseforge");
                if (cf.Length > 0) r.Error = "CurseForge：" + cf;
                var mr = errs.Str("modrinth");
                if (mr.Length > 0) r.Error = (r.Error ?? "") + (r.Error != null ? "；" : "") + "Modrinth：" + mr;
            }
            // 兼容旧版 total 为数字的结构
            return r;
        }
    }

    /// <summary>项目详情（抽屉面板）。</summary>
    public sealed class ProjectDetail
    {
        public string Source { get; set; } = "modrinth";
        public string Id { get; set; } = "";
        public string Slug { get; set; } = "";
        public string Title { get; set; } = "";
        public string Description { get; set; } = "";
        public string Body { get; set; } = "";
        public string IconUrl { get; set; } = "";
        public long Downloads { get; set; }
        public long Follows { get; set; }
        public List<string> Categories { get; set; } = new();
        public List<string> Loaders { get; set; } = new();
        public List<string> GameVersions { get; set; } = new();
        public List<string> Authors { get; set; } = new();
        public string ProjectType { get; set; } = "mod";
        public string DateModified { get; set; } = "";
        public string DatePublished { get; set; } = "";
        public string License { get; set; } = "";
        public string SourceUrl { get; set; } = "";
        public string IssuesUrl { get; set; } = "";
        public string WikiUrl { get; set; } = "";
        public string WebsiteUrl { get; set; } = "";
        public long VersionCount { get; set; }
        public List<ProjectVersion> Versions { get; } = new();

        public bool IsCurseForge => string.Equals(Source, "curseforge", StringComparison.OrdinalIgnoreCase);
        public string SourceLabel => IsCurseForge ? "CurseForge" : "Modrinth";
        public string TypeLabel => Fmt.TypeName(ProjectType);
        public string DownloadsText => Fmt.Count(Downloads);
        public string FollowsText => Fmt.Count(Follows);
        public string UpdatedText => Fmt.Relative(DateModified);
        public string AuthorText => Authors.Count == 0 ? "未知作者" : (Authors.Count == 1 ? Authors[0] : $"{Authors[0]} · 共 {Authors.Count} 位作者");
        public string BodyText => Fmt.PlainText(Body);
        public string VersionCountText => VersionCount > 0 ? VersionCount.ToString() : "—";
        public string LicenseText => string.IsNullOrWhiteSpace(License) ? "未知" : License;

        public static ProjectDetail FromModrinth(JsonElement p, JsonElement members)
        {
            var d = new ProjectDetail
            {
                Source = "modrinth",
                Id = p.Str("id"),
                Slug = p.Str("slug"),
                Title = p.Str("title"),
                Description = p.Str("description"),
                Body = p.Str("body"),
                IconUrl = p.Str("iconUrl"),
                Downloads = p.Num("downloads"),
                Follows = p.Num("followers"),
                Categories = p.StrList("categories"),
                Loaders = p.StrList("loaders"),
                GameVersions = p.StrList("gameVersions"),
                ProjectType = p.Str("projectType", def: "mod"),
                DateModified = p.Str("updated"),
                DatePublished = p.Str("published"),
                SourceUrl = p.Str("sourceUrl"),
                IssuesUrl = p.Str("issuesUrl"),
                WikiUrl = p.Str("wikiUrl"),
                WebsiteUrl = p.Str("wikiUrl"),
            };
            if (p.Obj("license") is { } lic)
            {
                d.License = lic.Str("id", "name");
            }
            else
            {
                d.License = p.Str("license");
            }
            foreach (var m in members.ValueKind == JsonValueKind.Array ? AstToArr(members) : new List<JsonElement>())
            {
                var n = m.Str("name", "username");
                if (n.Length > 0) d.Authors.Add(n);
            }
            foreach (var v in p.Arr("versions")) d.VersionCount++;
            return d;
        }

        public static ProjectDetail FromCurseForge(JsonElement p)
        {
            var d = new ProjectDetail
            {
                Source = "curseforge",
                Id = p.Str("id"),
                Slug = p.Str("slug"),
                Title = p.Str("title"),
                Description = p.Str("description"),
                IconUrl = p.Str("iconUrl"),
                Downloads = p.Num("downloads"),
                Follows = p.Num("followers"),
                Categories = p.StrList("categories"),
                ProjectType = p.Str("projectType", def: "mod"),
                DateModified = p.Str("dateModified"),
                DatePublished = p.Str("dateCreated"),
                SourceUrl = p.Str("sourceUrl"),
                IssuesUrl = p.Str("issuesUrl"),
                WikiUrl = p.Str("wikiUrl"),
                License = p.Str("license"),
            };
            var bodyText = p.Str("bodyText");
            d.Body = bodyText.Length > 0 ? bodyText : p.Str("bodyHtml");
            foreach (var a in p.Arr("authors"))
            {
                var n = a.Str("name");
                if (n.Length > 0) d.Authors.Add(n);
            }
            if (p.Obj("links") is { } links)
            {
                d.WebsiteUrl = links.Str("websiteUrl", "website");
                d.IssuesUrl = links.Str("issuesUrl", "issues", d.IssuesUrl);
                d.WikiUrl = links.Str("wikiUrl", "wiki", d.WikiUrl);
                d.SourceUrl = links.Str("sourceUrl", "source", d.SourceUrl);
            }
            d.VersionCount = p.Arr("latestFilesIndexes").Count;
            return d;
        }

        private static List<JsonElement> AstToArr(JsonElement arr)
        {
            var l = new List<JsonElement>();
            foreach (var x in arr.EnumerateArray()) l.Add(x);
            return l;
        }
    }

    /// <summary>项目的一个版本 / 文件。</summary>
    public sealed class ProjectVersion
    {
        public string Source { get; set; } = "modrinth";
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public string VersionNumber { get; set; } = "";
        public string FileName { get; set; } = "";
        public string ReleaseType { get; set; } = ""; // release | beta | alpha
        public long Downloads { get; set; }
        public long FileSize { get; set; }
        public string DatePublished { get; set; } = "";
        public List<string> GameVersions { get; set; } = new();
        public List<string> Loaders { get; set; } = new();
        public bool IsCurseForge => string.Equals(Source, "curseforge", StringComparison.OrdinalIgnoreCase);
        public string Title => string.IsNullOrWhiteSpace(Name) ? VersionNumber : Name;
        public string SizeText => FileSize > 0 ? Fmt.Bytes(FileSize) : "";
        public string DateText => Fmt.Date(DatePublished);
        public string ReleaseLabel => ReleaseType.ToLowerInvariant() switch
        {
            "release" or "1" => "正式版",
            "beta" or "2" => "Beta",
            "alpha" or "3" => "Alpha",
            _ => "版本",
        };
        public bool IsRelease => ReleaseType is "release" or "1";
    }

    /// <summary>原版 Minecraft 版本。</summary>
    public sealed class McVersion
    {
        public string Id { get; set; } = "";
        public string Type { get; set; } = "release"; // release | snapshot | old_beta | old_alpha
        public string ReleaseTime { get; set; } = "";
        public string DateText => Fmt.Date(ReleaseTime);
        public bool IsRelease => Type == "release";
        public string TypeLabel => Type switch
        {
            "release" => "正式版",
            "snapshot" => "快照",
            "old_beta" => "旧 Beta",
            "old_alpha" => "旧 Alpha",
            _ => Type,
        };
    }

    /// <summary>一条新闻。</summary>
    public sealed class NewsItem
    {
        public string Title { get; set; } = "";
        public string Tag { get; set; } = "News";
        public string Category { get; set; } = "Minecraft";
        public string Date { get; set; } = "";
        public string Text { get; set; } = "";
        public string ImageUrl { get; set; } = "";
        public string Link { get; set; } = "";
        public string DateText => Fmt.Date(Date);
    }

    /// <summary>下载 / 安装任务。</summary>
    public sealed class JobItem : ObservableObject
    {
        public string Id { get; set; } = "";
        public string Type { get; set; } = "download";
        public string Title { get; set; } = "";
        public string Status { get; set; } = "queued"; // queued | running | done | error | cancelled
        public double Progress { get; set; }
        public long TotalBytes { get; set; }
        public long DoneBytes { get; set; }
        public int TotalFiles { get; set; }
        public int DoneFiles { get; set; }
        public double Speed { get; set; }
        public string Message { get; set; } = "";
        public string? Error { get; set; }
        public List<string> Logs { get; set; } = new();
        public string CreatedAt { get; set; } = "";
        public string? StartedAt { get; set; }
        public string? FinishedAt { get; set; }
        public string InstanceId { get; set; } = "";
        public string ProgressMessage { get; set; } = "";

        public bool IsActive => Status is "queued" or "running";
        /// <summary>任务是否刚刚完成（用于下载页进度条的闪光动画触发）。</summary>
        public bool IsCompleted => Status == "done";
        public bool IsRunning => Status == "running";
        public bool IsDone => Status == "done";
        public bool CanCancel => IsActive;

        public string StatusLabel => Status switch
        {
            "queued" => "排队中",
            "running" => "进行中",
            "done" => "已完成",
            "error" => "失败",
            "cancelled" => "已取消",
            _ => Status,
        };

        public string TypeLabel => Type switch
        {
            "download" => "下载",
            "install" => "安装",
            "launch" => "启动",
            "prepare" => "准备",
            "test" => "测试",
            "modpack" => "整合包",
            _ => string.IsNullOrWhiteSpace(Type) ? "任务" : Type,
        };

        public string PercentText => IsDone ? "100%" : Progress.ToString("0.0") + "%";
        public double PercentValue => IsDone ? 100 : Math.Clamp(Progress, 0, 100);
        public string FilesText => TotalFiles > 0 ? $"{DoneFiles} / {TotalFiles}" : "";
        /// <summary>是否需要显示「文件 N / M」这一项（没有文件数时不显示，避免出现孤零零的占位符）。</summary>
        public bool HasFilesText => TotalFiles > 0;
        public string SizeText => TotalBytes > 0 ? $"{Fmt.Bytes(DoneBytes)} / {Fmt.Bytes(TotalBytes)}" : (DoneBytes > 0 ? Fmt.Bytes(DoneBytes) : "");
        public bool HasSizeText => TotalBytes > 0 || DoneBytes > 0;
        public string SpeedText => Speed > 1 ? Fmt.Speed(Speed) : "";
        // 前缀统一由 XAML 的 StringFormat 添加，模型层只给纯时间，避免出现「创建于 创建于 ...」
        public string CreatedText => Fmt.ShortTime(CreatedAt);
        public string FinishedText => string.IsNullOrWhiteSpace(FinishedAt) ? "" : Fmt.ShortTime(FinishedAt);
        public string MainMessage => !string.IsNullOrWhiteSpace(ProgressMessage) ? ProgressMessage : Message;
        public string LogText => Logs.Count == 0 ? "（暂无日志）" : string.Join("\n", Logs);

        private bool _logsOpen;
        /// <summary>下载卡片里的「查看日志」展开状态。</summary>
        public bool LogsOpen
        {
            get => _logsOpen;
            set
            {
                if (_logsOpen == value) return;
                _logsOpen = value;
                Raise(nameof(LogsOpen));
                Raise(nameof(LogsChevron));
                Raise(nameof(LogToggleText));
            }
        }

        public string LogsChevron => LogsOpen ? "\uE70D" : "\uE76C";
        public string LogToggleText => LogsOpen ? "收起日志" : "查看日志";

        public void ToggleLogs() => LogsOpen = !LogsOpen;

        public void CopyFrom(JobItem o)
        {
            Type = o.Type; Title = o.Title; Status = o.Status; Progress = o.Progress;
            TotalBytes = o.TotalBytes; DoneBytes = o.DoneBytes; TotalFiles = o.TotalFiles; DoneFiles = o.DoneFiles;
            Speed = o.Speed; Message = o.Message; Error = o.Error; Logs = o.Logs;
            CreatedAt = o.CreatedAt; StartedAt = o.StartedAt; FinishedAt = o.FinishedAt;
            InstanceId = o.InstanceId; ProgressMessage = o.ProgressMessage;

            Raise(nameof(Type), nameof(TypeLabel), nameof(Title), nameof(Status), nameof(Progress));
            Raise(nameof(TotalBytes), nameof(DoneBytes), nameof(TotalFiles), nameof(DoneFiles), nameof(Speed));
            Raise(nameof(Error), nameof(LogText), nameof(Logs));
            Raise(nameof(CreatedAt), nameof(FinishedText));
            Raise(nameof(IsActive), nameof(IsRunning), nameof(IsDone), nameof(IsCompleted), nameof(CanCancel));
            Raise(nameof(StatusLabel), nameof(PercentText), nameof(PercentValue), nameof(FilesText));
            Raise(nameof(SizeText), nameof(SpeedText), nameof(CreatedText), nameof(MainMessage));
        }

        public static JobItem FromJson(JsonElement e)
        {
            var j = new JobItem
            {
                Id = e.Str("id"),
                Type = e.Str("type", "download"),
                Title = e.Str("title"),
                Status = e.Str("status", "queued"),
                Progress = e.Dbl("progress"),
                TotalBytes = e.Num("totalBytes"),
                DoneBytes = e.Num("doneBytes"),
                TotalFiles = (int)e.Num("totalFiles"),
                DoneFiles = (int)e.Num("doneFiles"),
                Speed = e.Dbl("speed"),
                Message = e.Str("message"),
                Error = e.Prop("error") is { } err ? (err.ValueKind == JsonValueKind.String ? err.GetString() : err.GetRawText()) : null,
                CreatedAt = e.Str("createdAt"),
                StartedAt = e.Prop("startedAt") is { } st && st.ValueKind == JsonValueKind.String ? st.GetString() : null,
                FinishedAt = e.Prop("finishedAt") is { } ft && ft.ValueKind == JsonValueKind.String ? ft.GetString() : null,
            };
            if (e.Obj("progressInfo") is { } pi)
            {
                j.ProgressMessage = pi.Str("message");
                if (pi.Num("percent") > 0) j.Progress = pi.Dbl("percent");
                if (pi.Num("bytes") > 0) j.DoneBytes = pi.Num("bytes");
                if (pi.Num("totalBytes") > 0) j.TotalBytes = pi.Num("totalBytes");
                if (pi.Num("files") > 0) j.DoneFiles = (int)pi.Num("files");
                if (pi.Num("totalFiles") > 0) j.TotalFiles = (int)pi.Num("totalFiles");
            }
            if (e.Obj("meta") is { } meta)
            {
                j.InstanceId = meta.Str("instanceId");
            }
            foreach (var l in e.Arr("logs"))
            {
                if (l.ValueKind == JsonValueKind.String) j.Logs.Add(l.GetString() ?? "");
            }
            return j;
        }
    }

    /// <summary>一个游戏实例。</summary>
    public sealed class InstanceItem : ObservableObject
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";

        /// <summary>下拉框等控件走 ToString 时的显示文本（避免出现类型名）。</summary>
        public override string ToString() => Name;
        public string McVersion { get; set; } = "";
        public string LoaderType { get; set; } = "";
        public string LoaderVersion { get; set; } = "";
        public string OptiFineLabel { get; set; } = "";
        public string InstallState { get; set; } = "new"; // new | installing | ready | error
        public double InstallProgress { get; set; }
        public string SizeText { get; set; } = "";
        public string LastPlayed { get; set; } = "";
        public string Dir { get; set; } = "";
        public string SourceLabel { get; set; } = "";
        public string IconUrl { get; set; } = "";
        public string RunningJobId { get; set; } = "";
        public string InstallMessage { get; set; } = "";

        /// <summary>最近一次启动的退出信息（后端 lastExit 字段）；null 表示从未启动或未记录。</summary>
        public LastExitInfo? LastExit { get; set; }

        /// <summary>是否最近一次启动异常退出（用于实例卡上的「错误分析」入口高亮）。</summary>
        public bool HasCrash => LastExit is { Code: not 0 };

        public string CrashHint => HasCrash ? (LastExit!.Headline ?? "") : "";

        /// <summary>是否为下拉框占位项（"还没有实例…"），不参与真实操作。</summary>
        public bool IsPlaceholder { get; set; }

        /// <summary>生成一条下拉占位项（当本地还没有任何实例时使用）。</summary>
        public static InstanceItem Placeholder(string text) => new() { IsPlaceholder = true, Name = text };

        public bool HasLoader => !string.IsNullOrWhiteSpace(LoaderType) && LoaderType != "vanilla";
        public bool HasOptifine => !string.IsNullOrWhiteSpace(OptiFineLabel);
        public string LoaderLabel => HasLoader
            ? (string.IsNullOrWhiteSpace(LoaderVersion) ? Fmt.LoaderName(LoaderType) : $"{Fmt.LoaderName(LoaderType)} {LoaderVersion}")
            : "原版";
        public string McVersionLabel => string.IsNullOrWhiteSpace(McVersion) ? "未指定" : McVersion;
        public string LoaderShort => HasLoader ? Fmt.LoaderName(LoaderType).ToUpperInvariant() : "MC";
        public string LastPlayedText => string.IsNullOrWhiteSpace(LastPlayed) ? "从未" : Fmt.Relative(LastPlayed);
        public string SizeTextSafe => string.IsNullOrWhiteSpace(SizeText) ? "—" : SizeText;
        public string SourceText => string.IsNullOrWhiteSpace(SourceLabel) ? "本地创建" : SourceLabel;

        /// <summary>图标占位用的首字母（加载器缩写，例如 FO）。</summary>
        public string Initials
        {
            get
            {
                if (HasLoader)
                {
                    var parts = Fmt.LoaderName(LoaderType).Split(' ', StringSplitOptions.RemoveEmptyEntries);
                    var s = string.Concat(parts.Take(2).Select(p => char.ToUpperInvariant(p[0])));
                    if (s.Length > 0) return s;
                }
                return "MC";
            }
        }

        public string InstallPercentText => $"{InstallProgress:0}%";

        /// <summary>游戏进程是否在运行（由 /api/jobs 里该实例的 launch 任务推断）。</summary>
        public bool IsRunning
        {
            get
            {
                if (!string.IsNullOrWhiteSpace(RunningJobId)) return true;
                foreach (var job in AppState.Current.Jobs)
                {
                    if (!job.IsActive || job.Type != "launch") continue;
                    if (job.InstanceId.Length > 0 && job.InstanceId == Id) return true;
                }
                return false;
            }
        }

        /// <summary>待安装 / 异常：显示「准备文件」。</summary>
        public bool IsBusy => InstallState is "new" or "error";

        /// <summary>让绑定在任务轮询后刷新状态相关属性。</summary>
        public void RaiseStateVisuals()
        {
            Raise(nameof(IsRunning));
            Raise(nameof(IsBusy));
            Raise(nameof(IsInstalling));
            Raise(nameof(IsReady));
            Raise(nameof(IsError));
            Raise(nameof(CanLaunch));
            Raise(nameof(StateLabel));
            Raise(nameof(InstallPercentText));
            Raise(nameof(InstallMessage));
        }

        public string StateLabel => InstallState switch
        {
            "ready" => "就绪",
            // 100% 还显示「安装中」会让人以为卡住：满进度直接显示「安装完成」
            "installing" when InstallProgress >= 100 => "安装完成",
            "installing" => InstallProgress > 0 ? $"安装中 {InstallProgress:0}%" : "安装中",
            "error" => "异常",
            _ => "待安装",
        };

        public bool IsReady => InstallState == "ready";
        public bool IsInstalling => InstallState == "installing";
        public bool IsError => InstallState == "error";
        public bool CanLaunch => InstallState is "ready" or "new" or "error";

        public static InstanceItem FromJson(JsonElement e)
        {
            var inst = new InstanceItem
            {
                Id = e.Str("id"),
                Name = e.Str("name"),
                McVersion = e.Str("mcVersion"),
                InstallState = e.Str("installState", "new"),
                InstallProgress = e.Dbl("installProgress"),
                SizeText = e.Str("sizeText"),
                LastPlayed = e.Str("lastPlayed"),
                Dir = e.Str("dir"),
                IconUrl = e.Str("iconUrl", "icon"),
            };
            if (e.Obj("loader") is { } loader)
            {
                inst.LoaderType = loader.Str("type");
                inst.LoaderVersion = loader.Str("version");
            }
            if (e.Obj("optifine") is { } of)
            {
                var t = of.Str("type");
                var p = of.Str("patch");
                inst.OptiFineLabel = string.Join(" ", new[] { t, p }.Where(x => !string.IsNullOrWhiteSpace(x)));
                if (inst.OptiFineLabel.Length == 0) inst.OptiFineLabel = "OptiFine";
            }
            else if (e.Prop("optifine") is { } ofStr && ofStr.ValueKind == JsonValueKind.String)
            {
                inst.OptiFineLabel = ofStr.GetString() ?? "";
            }
            if (e.Obj("source") is { } src)
            {
                var s = src.Str("source");
                var title = src.Str("title", "name");
                inst.SourceLabel = string.Equals(s, "curseforge", StringComparison.OrdinalIgnoreCase) ? "CurseForge" : "Modrinth";
                if (title.Length > 0) inst.SourceLabel = title;
            }
            else
            {
                inst.SourceLabel = e.Str("source");
            }
            inst.LastExit = LastExitInfo.FromJson(e.Obj("lastExit"));
            return inst;
        }
    }

    /// <summary>设置页需要的 Java 运行时条目。</summary>
    public sealed class JavaRuntime : ObservableObject
    {
        public string Path { get; set; } = "";
        public string Version { get; set; } = "";
        public int Major { get; set; }
        public string Vendor { get; set; } = "";

        /// <summary>用于下拉框展示文本（ComboBox 的 ToString 走这里，兼容所有模板）。</summary>
        public override string ToString() => Name;

        /// <summary>下拉框显示文本。</summary>
        public string Name => Display;
        /// <summary>用于下拉框展示：Java 版本 + 家目录（避免过宽撑破布局）。</summary>
        public string Display
        {
            get
            {
                var dir = Path;
                try
                {
                    var bin = System.IO.Path.GetDirectoryName(dir);
                    if (!string.IsNullOrEmpty(bin)) dir = System.IO.Path.GetDirectoryName(bin) ?? dir;
                }
                catch
                {
                    // 忽略非法路径
                }
                var head = Major < 0
                    ? Vendor
                    : $"Java {Major}" + (string.IsNullOrWhiteSpace(Vendor) ? "" : $" · {Vendor}");
                return string.IsNullOrEmpty(dir) ? head : head + "   " + dir;
            }
        }

        public static JavaRuntime FromJson(JsonElement e) => new()
        {
            Path = e.Str("path"),
            Version = e.Str("version"),
            Major = (int)e.Num("major"),
            Vendor = e.Str("vendor"),
        };
    }

    /// <summary>应用设置（与后端 settings 对象一致的子集）。</summary>
    public sealed class AppSettings
    {
        public int MemoryMB { get; set; } = 4096;
        public int MaxConcurrent { get; set; } = 4;
        public int DownloadThreads { get; set; } = 4;
        public string JavaPath { get; set; } = "";
        public string Username { get; set; } = "Steve";
        public string AuthType { get; set; } = "offline";
        public string CfApiKey { get; set; } = "";
        public string MirrorMode { get; set; } = "auto";
        public bool AutoJava { get; set; } = true;
        public bool UseYggdrasil => string.Equals(AuthType, "yggdrasil", StringComparison.OrdinalIgnoreCase);

        public static AppSettings FromJson(JsonElement s) => new()
        {
            MemoryMB = (int)s.Num("memoryMB", 4096),
            MaxConcurrent = (int)s.Num("maxConcurrent", 4),
            DownloadThreads = (int)(s.Prop("fileThreads") is { } ft ? s.Num("fileThreads") : s.Num("downloadThreads", 4)),
            JavaPath = s.Str("javaPath"),
            Username = s.Str("username", "offlineName", "Steve"),
            AuthType = s.Str("authType", "offline"),
            CfApiKey = s.Str("cfApiKey"),
            MirrorMode = s.Str("mirrorMode", "auto"),
            AutoJava = s.Bool("autoJava", true),
        };
    }
}
