// MCLink 安装程序（自研，无 Inno Setup 依赖）
// 功能：图形界面向导、原生界面/网页界面选择、桌面与开始菜单快捷方式、
//       开始菜单「停止 MCLink / 卸载 MCLink」、卸载时保留用户数据。
// 编译：csc /target:winexe /resource:payload.zip,payload.zip setup.cs
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class Program
{
    internal const string PayloadResource = "payload.zip";
    internal const string Version = "1.7.2";

    [STAThread]
    static int Main(string[] args)
    {
        string mode = "web";
        string dir = null;
        bool silent = false;
        bool noLaunch = false;
        string cleanupDir = null;
        bool uninstall = false;

        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i].Trim();
            string lower = a.ToLowerInvariant();
            if (lower == "/s" || lower == "/silent" || lower == "--silent") silent = true;
            else if (lower == "/nolaunch") noLaunch = true;
            else if (lower == "--uninstall") uninstall = true;
            else if (lower == "--cleanup" && i + 1 < args.Length) { cleanupDir = args[++i].Trim('"'); }
            else if (lower.StartsWith("/mode=")) mode = a.Substring(6).Trim('"').ToLowerInvariant();
            else if (lower.StartsWith("/dir=")) dir = a.Substring(5).Trim('"');
            else if (lower.StartsWith("--dir=")) dir = a.Substring(6).Trim('"');
        }

        if (cleanupDir != null)
        {
            Uninstaller.Cleanup(cleanupDir);
            return 0;
        }

        bool isUninstaller = string.Equals(
            Path.GetFileNameWithoutExtension(Application.ExecutablePath), "Uninstall", StringComparison.OrdinalIgnoreCase);
        if (uninstall || isUninstaller)
        {
            string target = dir ?? Path.GetDirectoryName(Application.ExecutablePath);
            Uninstaller.Run(target, silent);
            return 0;
        }

        if (mode != "app") mode = "web";
        if (string.IsNullOrWhiteSpace(dir)) dir = Installer.DefaultDir();

        if (silent)
        {
            try
            {
                Installer.Install(dir, mode, true, null);
                if (!noLaunch) Installer.Launch(dir);
                return 0;
            }
            catch (Exception ex)
            {
                try { Console.Error.WriteLine("安装失败: " + ex.ToString()); } catch { }
                try
                {
                    string log = Path.Combine(Path.GetTempPath(), "mclink-install-error.log");
                    File.WriteAllText(log, ex.ToString(), new UTF8Encoding(false));
                }
                catch { }
                return 1;
            }
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var form = new SetupForm(dir, mode, noLaunch))
        {
            Application.Run(form);
            return form.ExitCode;
        }
    }
}

static class Installer
{
    internal static string DefaultDir()
    {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "MCLink");
    }

    internal static void Install(string dir, string mode, bool desktopShortcut, Action<int, string> progress)
    {
        if (string.IsNullOrWhiteSpace(dir)) throw new ArgumentException("安装目录不能为空");
        dir = Path.GetFullPath(dir);
        if (mode != "app") mode = "web";

        Report(progress, 0, "准备安装...");
        Directory.CreateDirectory(dir);
        StopMclink(dir);

        var installed = ExtractPayload(dir, progress);

        Report(progress, 88, "整理旧版本文件...");
        RemoveStaleFiles(dir, installed);

        Report(progress, 92, "写入启动方式...");
        File.WriteAllText(Path.Combine(dir, "mode.txt"), mode, new UTF8Encoding(false));

        Report(progress, 93, "写入文件清单...");
        installed.Sort(StringComparer.OrdinalIgnoreCase);
        installed.Add("mode.txt");
        installed.Add("mclink.ico");
        installed.Add("files.txt");
        File.WriteAllLines(Path.Combine(dir, "files.txt"), installed, new UTF8Encoding(false));

        Report(progress, 94, "创建快捷方式...");
        CreateShortcuts(dir, desktopShortcut);

        Report(progress, 97, "写入卸载信息...");
        CopyUninstaller(dir);
        WriteRegistry(dir);

        Report(progress, 100, "安装完成");
    }

    /// <summary>找出目录里不属于本次安装、且不属于用户数据的文件，升级安装时删掉（避免旧版本残留）</summary>
    static void RemoveStaleFiles(string dir, List<string> installed)
    {
        try
        {
            var keep = new HashSet<string>(installed.Select((s) => s.Replace('/', '\\')), StringComparer.OrdinalIgnoreCase);
            keep.Add("Uninstall.exe");
            keep.Add("mode.txt");
            keep.Add("files.txt");
            string root = Path.GetFullPath(dir);
            foreach (string file in Directory.GetFiles(root, "*", SearchOption.AllDirectories))
            {
                string rel = file.Substring(root.Length).TrimStart('\\', '/').Replace('/', '\\');
                if (Uninstaller.IsPreserved(rel)) continue;
                if (rel.StartsWith("runtime_", StringComparison.OrdinalIgnoreCase)) continue;
                if (keep.Contains(rel)) continue;
                try { File.Delete(file); } catch { }
            }
            // 删除空目录（保留用户数据）
            foreach (string sub in Directory.GetDirectories(root, "*", SearchOption.AllDirectories).OrderByDescending((p) => p.Length))
            {
                string rel = sub.Substring(root.Length).TrimStart('\\', '/').Replace('/', '\\');
                if (Uninstaller.IsPreserved(rel)) continue;
                try
                {
                    if (Directory.GetFileSystemEntries(sub).Length == 0) Directory.Delete(sub);
                }
                catch { }
            }
        }
        catch { }
    }

    /// <summary>原生界面 exe（仅用于图标/兜底；它需要后端服务在运行，不能直接做快捷方式目标）。</summary>
    internal static string MainExe(string dir)
    {
        string app = Path.Combine(dir, "app", "MCLink.App.exe");
        if (File.Exists(app)) return app;
        return Path.Combine(dir, "MCLink.exe");
    }

    /// <summary>快捷方式指向启动器 MCLink.exe：由它拉起 node 服务，再按 mode.txt 打开原生界面或浏览器。</summary>
    internal static string LauncherExe(string dir)
    {
        string launcher = Path.Combine(dir, "MCLink.exe");
        if (File.Exists(launcher)) return launcher;
        return MainExe(dir);
    }

    internal static void Launch(string dir)
    {
        string exe = LauncherExe(dir);
        if (!File.Exists(exe)) return;
        string workdir = Path.GetDirectoryName(exe);
        if (string.IsNullOrEmpty(workdir)) workdir = dir;
        Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = workdir, UseShellExecute = true });
    }

    static void Report(Action<int, string> progress, int percent, string text)
    {
        if (progress != null) progress(percent, text);
    }

    static List<string> ExtractPayload(string dir, Action<int, string> progress)
    {
        var written = new List<string>();
        Assembly asm = Assembly.GetExecutingAssembly();
        using (Stream stream = asm.GetManifestResourceStream(Program.PayloadResource))
        {
            if (stream == null) throw new InvalidOperationException("安装包数据缺失（payload.zip）");
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                int total = 0;
                foreach (var entry in zip.Entries) if (!string.IsNullOrEmpty(entry.Name)) total++;
                int index = 0;
                string root = Path.GetFullPath(dir);
                foreach (var entry in zip.Entries)
                {
                    if (string.IsNullOrEmpty(entry.Name)) continue;
                    string rel = entry.FullName.Replace('/', Path.DirectorySeparatorChar);
                    string dest = Path.GetFullPath(Path.Combine(root, rel));
                    if (!dest.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) &&
                        !string.Equals(dest, root, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidOperationException("安装包路径非法: " + entry.FullName);
                    string folder = Path.GetDirectoryName(dest);
                    if (!string.IsNullOrEmpty(folder)) Directory.CreateDirectory(folder);
                    entry.ExtractToFile(dest, true);
                    written.Add(rel);
                    index++;
                    int pct = total == 0 ? 85 : (int)(85.0 * index / total);
                    Report(progress, pct, "正在安装: " + entry.Name);
                }
            }
        }
        return written;
    }

    /// <summary>结束占用安装目录的程序（旧版 node 服务、新版 WPF 界面）</summary>
    internal static void StopMclink(string dir)
    {
        string root = Path.GetFullPath(dir).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        foreach (string name in new[] { "node", "MCLink.App", "MCLink" })
        {
            foreach (Process p in Process.GetProcessesByName(name))
            {
                try
                {
                    string path = p.MainModule.FileName;
                    if (path != null && path.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                    {
                        p.Kill();
                        p.WaitForExit(5000);
                    }
                }
                catch { }
                finally { try { p.Dispose(); } catch { } }
            }
        }
        Thread.Sleep(400);
    }

    static void CreateShortcuts(string dir, bool desktopShortcut)
    {
        // 快捷方式指向启动器：先起 node 服务，再按 mode.txt 打开原生界面（MCLink.App.exe）或浏览器
        string exe = LauncherExe(dir);
        string workdir = Path.GetDirectoryName(exe);
        if (string.IsNullOrEmpty(workdir)) workdir = dir;
        string icon = Path.Combine(dir, "mclink.ico");
        string about = "MCLink - Modrinth / CurseForge 下载器与 Minecraft 启动器";

        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);

        if (desktopShortcut) CreateShortcut(Path.Combine(desktop, "MCLink.lnk"), exe, "", icon, workdir, about);
        CreateShortcut(Path.Combine(programs, "MCLink.lnk"), exe, "", icon, workdir, about);
        CreateShortcut(Path.Combine(programs, "停止 MCLink.lnk"), exe, "--stop", icon, workdir, "停止 MCLink 后台服务");
        CreateShortcut(Path.Combine(programs, "卸载 MCLink.lnk"), Path.Combine(dir, "Uninstall.exe"), "", icon, dir, "卸载 MCLink");
    }

    static void CreateShortcut(string path, string target, string arguments, string icon, string workdir, string description)
    {
        object shell = null;
        object link = null;
        try
        {
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return;
            shell = Activator.CreateInstance(shellType);
            link = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { path });
            if (link == null) return;
            Type linkType = link.GetType();
            linkType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { target });
            linkType.InvokeMember("Arguments", BindingFlags.SetProperty, null, link, new object[] { arguments });
            linkType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { workdir });
            linkType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, link, new object[] { icon + ",0" });
            linkType.InvokeMember("Description", BindingFlags.SetProperty, null, link, new object[] { description });
            linkType.InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
        }
        catch { }
        finally
        {
            if (link != null) Marshal.ReleaseComObject(link);
            if (shell != null) Marshal.ReleaseComObject(shell);
        }
    }

    static void CopyUninstaller(string dir)
    {
        string target = Path.Combine(dir, "Uninstall.exe");
        // payload 里已经带了瘦身卸载器（几百 KB）：优先保留它，
        // 只有缺失/异常时才把安装程序自身（内嵌了整个 payload，90 MB）复制过去。
        try
        {
            if (File.Exists(target) && new FileInfo(target).Length < 10L * 1024 * 1024) return;
        }
        catch { }
        string source = Application.ExecutablePath;
        if (!string.Equals(Path.GetFullPath(source), Path.GetFullPath(target), StringComparison.OrdinalIgnoreCase))
            File.Copy(source, target, true);
    }

    static void WriteRegistry(string dir)
    {
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\MCLink"))
        {
            if (key == null) return;
            key.SetValue("DisplayName", "MCLink");
            key.SetValue("DisplayVersion", Program.Version);
            key.SetValue("Publisher", "MCLink");
            key.SetValue("DisplayIcon", Path.Combine(dir, "mclink.ico"));
            key.SetValue("InstallLocation", dir);            key.SetValue("UninstallString", "\"" + Path.Combine(dir, "Uninstall.exe") + "\" --uninstall");
            key.SetValue("QuietUninstallString", "\"" + Path.Combine(dir, "Uninstall.exe") + "\" --uninstall /S");
            key.SetValue("URLInfoAbout", "http://127.0.0.1:23777");
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            try
            {
                long size = 0;
                foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
                    try { size += new FileInfo(f).Length; } catch { }
                key.SetValue("EstimatedSize", (int)(size / 1024), RegistryValueKind.DWord);
            }
            catch { }
        }

        WriteExtraRegistry(dir);
    }

    // App Paths / 开机自启 / .mrpack 文件关联（全部在 HKCU，无需管理员权限）
    static void WriteExtraRegistry(string dir)
    {
        string exe = LauncherExe(dir);

        // 1) App Paths：Win+R 输入 mclink 即可启动
        try
        {
            using (RegistryKey ap = Registry.CurrentUser.CreateSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\App Paths\mclink.exe"))
            {
                if (ap != null)
                {
                    ap.SetValue(null, exe);
                    ap.SetValue("Path", dir);
                }
            }
        }
        catch { }

        // 2) 开机自启
        try
        {
            using (RegistryKey run = Registry.CurrentUser.CreateSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\Run"))
            {
                if (run != null) run.SetValue("MCLink", "\"" + exe + "\"");
            }
        }
        catch { }

        // 3) .mrpack 双击用 MCLink 安装（备份原有关联，卸载时恢复）
        try
        {
            string backupName = "MCLink_backup";
            using (RegistryKey dot = Registry.CurrentUser.CreateSubKey(@"Software\Classes\.mrpack"))
            {
                if (dot != null)
                {
                    string current = dot.GetValue(null) as string;
                    bool hasBackup = dot.GetValue(backupName) != null;
                    if (!hasBackup)
                    {
                        // 第一次安装：记录原有默认值（没有则记空串表示「原本无关联」）
                        dot.SetValue(backupName, current ?? string.Empty);
                    }
                    dot.SetValue(null, "MCLink.mrpack");
                }
            }
            using (RegistryKey cmd = Registry.CurrentUser.CreateSubKey(
                @"Software\Classes\MCLink.mrpack\shell\open\command"))
            {
                if (cmd != null) cmd.SetValue(null, "\"" + exe + "\" --mrpack \"%1\"");
            }
            using (RegistryKey icon = Registry.CurrentUser.CreateSubKey(
                @"Software\Classes\MCLink.mrpack\DefaultIcon"))
            {
                if (icon != null) icon.SetValue(null, Path.Combine(dir, "mclink.ico"));
            }
        }
        catch { }
    }

    // 卸载时移除 App Paths / 自启 / 文件关联，并恢复 .mrpack 原有默认值
    internal static void RemoveExtraRegistry()
    {
        try
        {
            Registry.CurrentUser.DeleteSubKeyTree(
                @"Software\Microsoft\Windows\CurrentVersion\App Paths\mclink.exe", false);
        }
        catch { }
        try
        {
            using (RegistryKey run = Registry.CurrentUser.OpenSubKey(
                @"Software\Microsoft\Windows\CurrentVersion\Run", true))
            {
                if (run != null) run.DeleteValue("MCLink", false);
            }
        }
        catch { }
        try
        {
            Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\MCLink.mrpack", false);
        }
        catch { }
        try
        {
            using (RegistryKey dot = Registry.CurrentUser.OpenSubKey(@"Software\Classes\.mrpack", true))
            {
                if (dot != null)
                {
                    object backup = dot.GetValue("MCLink_backup");
                    dot.DeleteValue("MCLink_backup", false);
                    string origin = backup as string;
                    if (!string.IsNullOrEmpty(origin)) dot.SetValue(null, origin);
                    else dot.DeleteValue(null, false);
                }
            }
        }
        catch { }
    }
}

static class Uninstaller
{
    // 安装器写入的完整清单（安装目录下 files.txt，UTF-8 每行一个相对路径）；
    // 卸载时按清单删除，同时保留用户数据目录。
    internal static readonly string[] PreserveDirs =
    {
        @"app\data", @"app\instances", @"app\downloads", "instances", "downloads"
    };

    internal static readonly string[] LegacyFiles =
    {
        @"app\server.js", @"app\package.json", @"app\README.md", @"app\MCLink.App.exe",
        "MCLink.exe", "mclink.ico", "mode.txt", "Uninstall.exe", "files.txt"
    };

    internal static readonly string[] LegacyDirs =
    {
        @"app\lib", @"app\web", @"app\runtime", @"app\tools", @"app\webui", @"app\docs", "runtime", "webui"
    };

    internal static void Run(string dir, bool silent)
    {
        if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir))
        {
            if (!silent) MessageBox.Show("找不到 MCLink 安装目录。", "卸载 MCLink", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        dir = Path.GetFullPath(dir);

        if (!silent)
        {
            DialogResult r = MessageBox.Show(
                "确定要卸载 MCLink 吗？\n\n实例、存档、下载文件等用户数据会保留在：\n" + dir,
                "卸载 MCLink", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
            if (r != DialogResult.Yes) return;
        }

        Installer.StopMclink(dir);
        RemoveShortcuts();
        try { Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\MCLink", false); } catch { }
        Installer.RemoveExtraRegistry();

        // 复制自身到临时目录，由临时副本完成文件清理与自删除
        string temp = Path.Combine(Path.GetTempPath(), "mclink-uninstall-" + Guid.NewGuid().ToString("N") + ".exe");
        try
        {
            File.Copy(Application.ExecutablePath, temp, true);
            Process.Start(new ProcessStartInfo(temp, "--cleanup \"" + dir + "\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            });
        }
        catch { }
    }

    internal static void Cleanup(string dir)
    {
        Thread.Sleep(1500);
        dir = Path.GetFullPath(dir);
        StopNode(dir);

        // 1) 按安装清单删除（新格式安装）
        string listFile = Path.Combine(dir, "files.txt");
        bool usedManifest = false;
        try
        {
            if (File.Exists(listFile))
            {
                foreach (string line in File.ReadAllLines(listFile, Encoding.UTF8))
                {
                    string rel = (line ?? "").Trim().TrimStart('/', '\\');
                    if (rel.Length == 0) continue;
                    if (IsPreserved(rel)) continue;
                    SafeDeleteFile(Path.Combine(dir, rel));
                }
                usedManifest = true;
            }
        }
        catch { }

        // 2) 兜底：老版本安装器没有清单，按固定列表清理；清单完整时也要清这些「安装器额外生成」的目录
        if (!usedManifest || !ManifestComplete(dir))
        {
            foreach (string rel in LegacyFiles) SafeDeleteFile(Path.Combine(dir, rel));
        }
        // 目录无论清单是否完整都要清（空目录 / 老版本目录 / 卸载器自身）
        foreach (string rel in LegacyDirs) SafeDeleteDir(Path.Combine(dir, rel));
        SafeDeleteFile(Path.Combine(dir, "Uninstall.exe"));
        SafeDeleteFile(listFile);
        // 用户数据目录保留，但清掉可重建的缓存与日志
        SafeDeleteDir(Path.Combine(dir, "app", "data", "cache"));
        SafeDeleteDir(Path.Combine(dir, "app", "data", "logs"));
        SafeDeleteDir(Path.Combine(dir, "data", "cache"));
        SafeDeleteDir(Path.Combine(dir, "data", "logs"));
        RemoveEmptyDirs(dir, 0);

        // 自删除临时副本
        try
        {
            Process.Start(new ProcessStartInfo("cmd.exe", "/c ping 127.0.0.1 -n 3 >nul & del /f /q \"" + Application.ExecutablePath + "\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            });
        }
        catch { }
    }

    static bool ManifestComplete(string dir)
    {
        // 清单存在但服务器文件仍在（老版本升级过来的目录）时，也要跑一遍固定列表
        return !File.Exists(Path.Combine(dir, "app", "server.js")) && !File.Exists(Path.Combine(dir, "MCLink.exe"));
    }

    internal static bool IsPreserved(string rel)
    {
        string r = rel.Replace('/', '\\').TrimEnd('\\');
        foreach (string p in PreserveDirs)
        {
            if (r.Equals(p, StringComparison.OrdinalIgnoreCase)) return true;
            if (r.StartsWith(p + "\\", StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    static void StopNode(string dir)
    {
        try { Installer.StopMclink(dir); } catch { }
    }

    static void RemoveShortcuts()
    {
        try
        {
            string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            SafeDeleteFile(Path.Combine(desktop, "MCLink.lnk"));
            SafeDeleteFile(Path.Combine(programs, "MCLink.lnk"));
            SafeDeleteFile(Path.Combine(programs, "停止 MCLink.lnk"));
            SafeDeleteFile(Path.Combine(programs, "卸载 MCLink.lnk"));
        }
        catch { }
    }

    static void SafeDeleteFile(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { }
    }

    static void SafeDeleteDir(string path)
    {
        try { if (Directory.Exists(path)) Directory.Delete(path, true); } catch { }
    }

    static void RemoveEmptyDirs(string dir, int depth)
    {
        try
        {
            if (!Directory.Exists(dir)) return;
            // Directory.GetDirectories(AllDirectories) 是「父在前、子在后」的顺序，
            // 单趟遍历时父目录还没变空 —— 必须按路径长度倒序（深的先删）并多跑几轮。
            for (int pass = 0; pass < 16; pass++)
            {
                List<string> subs;
                try { subs = Directory.GetDirectories(dir, "*", SearchOption.AllDirectories).ToList(); }
                catch { break; }
                subs.Sort((a, b) => b.Length.CompareTo(a.Length));
                int removed = 0;
                foreach (string sub in subs)
                {
                    try
                    {
                        if (Directory.GetFileSystemEntries(sub).Length == 0) { Directory.Delete(sub); removed++; }
                    }
                    catch { }
                }
                if (removed == 0) break;
            }
            if (Directory.GetFileSystemEntries(dir).Length != 0) return;
            // 用户数据目录（实例、下载）还在时保留安装目录本身
            foreach (string p in Uninstaller.PreserveDirs)
                if (Directory.Exists(Path.Combine(dir, p))) return;
            Directory.Delete(dir);
        }
        catch { }
    }
}

sealed class SetupForm : Form
{
    readonly string initialMode;
    readonly bool noLaunch;
    readonly TextBox dirBox = new TextBox();
    readonly RadioButton webRadio = new RadioButton();
    readonly RadioButton appRadio = new RadioButton();
    readonly CheckBox desktopCheck = new CheckBox();
    readonly Button installButton = new Button();
    readonly Button cancelButton = new Button();
    readonly ProgressBar progress = new ProgressBar();
    readonly Label status = new Label();
    readonly Label modeHint = new Label();

    internal int ExitCode { get; private set; }

    internal SetupForm(string dir, string mode, bool noLaunch)
    {
        this.initialMode = mode;
        this.noLaunch = noLaunch;
        BuildUi(dir);
    }

    void BuildUi(string dir)
    {
        Text = "MCLink 安装程序";
        ClientSize = new Size(620, 470);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        Font = new Font("Microsoft YaHei UI", 9F);
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

        var title = new Label
        {
            Text = "安装 MCLink",
            Font = new Font("Microsoft YaHei UI", 18F, FontStyle.Bold),
            AutoSize = true,
            Location = new Point(24, 20)
        };
        var subtitle = new Label
        {
            Text = "Modrinth 整合包 / 模组下载器与 Minecraft 启动器",
            AutoSize = true,
            ForeColor = Color.DimGray,
            Location = new Point(26, 62)
        };

        var dirLabel = new Label { Text = "安装目录", AutoSize = true, Location = new Point(26, 100) };
        dirBox.Text = dir;
        dirBox.Location = new Point(26, 124);
        dirBox.Width = 480;
        var browse = new Button { Text = "浏览...", Location = new Point(514, 122), Width = 80 };
        browse.Click += (s, e) =>
        {
            using (var dialog = new FolderBrowserDialog())
            {
                dialog.Description = "选择 MCLink 安装目录";
                dialog.SelectedPath = dirBox.Text;
                if (dialog.ShowDialog(this) == DialogResult.OK) dirBox.Text = dialog.SelectedPath;
            }
        };

        var group = new GroupBox
        {
            Text = "界面",
            Location = new Point(24, 166),
            Size = new Size(570, 128)
        };
        webRadio.Text = "原生桌面界面（MCLink.App.exe，.NET 内建，无需额外安装组件）";
        webRadio.Location = new Point(16, 26);
        webRadio.AutoSize = true;
        appRadio.Text = "网页界面：启动后用默认浏览器打开 http://127.0.0.1:23777";
        appRadio.Location = new Point(16, 60);
        appRadio.AutoSize = true;
        modeHint.Text = "默认为原生桌面界面；网页界面保留给需要多设备/远程访问的场景，功能与桌面版一致。";
        modeHint.ForeColor = Color.DimGray;
        modeHint.AutoSize = true;
        modeHint.Location = new Point(34, 92);
        group.Controls.AddRange(new Control[] { webRadio, appRadio, modeHint });
        if (initialMode == "web") appRadio.Checked = true; else webRadio.Checked = true;

        desktopCheck.Text = "创建桌面快捷方式（开始菜单快捷方式始终创建）";
        desktopCheck.Checked = true;
        desktopCheck.AutoSize = true;
        desktopCheck.Location = new Point(26, 306);

        status.Text = "准备就绪";
        status.AutoSize = true;
        status.ForeColor = Color.DimGray;
        status.Location = new Point(26, 340);
        progress.Location = new Point(26, 362);
        progress.Size = new Size(568, 16);

        installButton.Text = "安装";
        installButton.Location = new Point(408, 400);
        installButton.Size = new Size(90, 32);
        installButton.Click += (s, e) => BeginInstall();
        cancelButton.Text = "取消";
        cancelButton.Location = new Point(504, 400);
        cancelButton.Size = new Size(90, 32);
        cancelButton.Click += (s, e) => Close();
        AcceptButton = installButton;
        CancelButton = cancelButton;

        Controls.AddRange(new Control[]
        {
            title, subtitle, dirLabel, dirBox, browse, group, desktopCheck, status, progress, installButton, cancelButton
        });
    }

    void BeginInstall()
    {
        string dir = dirBox.Text.Trim();
        if (string.IsNullOrWhiteSpace(dir))
        {
            MessageBox.Show(this, "请填写安装目录。", "MCLink", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        try { dir = Path.GetFullPath(dir); }
        catch
        {
            MessageBox.Show(this, "安装目录路径无效。", "MCLink", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        if (Directory.Exists(dir) && Directory.GetFileSystemEntries(dir).Length > 0)
        {
            DialogResult r = MessageBox.Show(this,
                "目录已存在且不为空，继续将覆盖其中的 MCLink 文件（用户数据会保留）。\n\n" + dir + "\n\n是否继续？",
                "MCLink", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
            if (r != DialogResult.Yes) return;
        }

        string mode = appRadio.Checked ? "web" : "app";
        bool desktop = desktopCheck.Checked;
        SetBusy(true);
        status.Text = "正在安装...";
        progress.Value = 0;

        Exception failure = null;
        var thread = new Thread(() =>
        {
            try
            {
                Installer.Install(dir, mode, desktop, (pct, text) =>
                {
                    if (IsDisposed) return;
                    try
                    {
                        BeginInvoke((Action)(() =>
                        {
                            progress.Value = Math.Max(0, Math.Min(100, pct));
                            status.Text = text;
                        }));
                    }
                    catch { }
                });
            }
            catch (Exception ex) { failure = ex; }

            try
            {
                BeginInvoke((Action)(() =>
                {
                    SetBusy(false);
                    if (failure != null)
                    {
                        MessageBox.Show(this, "安装失败：\n" + failure.Message, "MCLink", MessageBoxButtons.OK, MessageBoxIcon.Error);
                        ExitCode = 1;
                        return;
                    }
                    status.Text = "安装完成";
                    progress.Value = 100;
                    DialogResult r = MessageBox.Show(this,
                        "MCLink 安装完成！\n\n" +
                        (mode == "app" ? "启动方式：原生桌面界面（MCLink.App.exe）\n" : "启动方式：网页界面（http://127.0.0.1:23777）\n") +
                        "快捷方式已创建在桌面和开始菜单。\n\n是否立即启动 MCLink？",
                        "安装完成", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
                    if (r == DialogResult.Yes && !noLaunch) Installer.Launch(dir);
                    ExitCode = 0;
                    Close();
                }));
            }
            catch { }
        });
        thread.IsBackground = true;
        thread.Start();
    }

    void SetBusy(bool busy)
    {
        dirBox.Enabled = !busy;
        webRadio.Enabled = !busy;
        appRadio.Enabled = !busy;
        desktopCheck.Enabled = !busy;
        installButton.Enabled = !busy;
        cancelButton.Enabled = !busy;
        Cursor = busy ? Cursors.WaitCursor : Cursors.Default;
    }
}
