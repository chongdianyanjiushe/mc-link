// MCLink 启动器：启动本地 Node 服务，再打开原生界面（app\MCLink.App.exe）或网页界面
// 用法：MCLink.exe            按 mode.txt 的界面方式启动（已在运行则直接打开界面）
//       MCLink.exe --app      强制原生桌面界面
//       MCLink.exe --web      强制默认浏览器打开
//       MCLink.exe --stop     停止后台服务（含界面进程）
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

static class MCLinkLauncher
{
    private const int PortStart = 23777;
    private const int PortEnd = 23797;

    [STAThread]
    static int Main(string[] args)
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
        string appDir = Path.Combine(baseDir, "app");
        string nodeExe = Path.Combine(baseDir, "runtime", "node.exe");
        string serverJs = Path.Combine(appDir, "server.js");
        string uiExe = Path.Combine(appDir, "MCLink.App.exe");

        bool stop = false;
        string forcedMode = null;
        string mrpackPath = null;
        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i].Trim().ToLowerInvariant();
            if (a == "--stop" || a == "/stop") stop = true;
            else if (a == "--web") forcedMode = "web";
            else if (a == "--app") forcedMode = "app";
            else if ((a == "--mrpack" || a == "--import") && i + 1 < args.Length) mrpackPath = args[++i];
            else if (a.StartsWith("--mrpack=")) mrpackPath = args[i].Substring("--mrpack=".Length);
            else if (a.StartsWith("--import=")) mrpackPath = args[i].Substring("--import=".Length);
        }

        if (stop)
        {
            StopApp(uiExe);
            StopServers(nodeExe);
            return 0;
        }

        string mode = forcedMode ?? ReadMode(baseDir);
        if (mode == "app" && !File.Exists(uiExe)) mode = "web";
        Log(baseDir, "启动器模式: " + mode + (forcedMode != null ? "（命令行覆盖）" : "（mode.txt）"));

        int running = FindRunning();
        if (running > 0)
        {
            Log(baseDir, "检测到已运行的服务，端口 " + running);
            if (!string.IsNullOrEmpty(mrpackPath)) ImportPack(running, mrpackPath, baseDir);
            OpenUi(running, mode, baseDir, uiExe);
            return 0;
        }

        if (!File.Exists(nodeExe) || !File.Exists(serverJs))
        {
            MessageBox.Show(
                "MCLink 安装文件不完整，请重新安装。\n\n缺少：" + (!File.Exists(nodeExe) ? nodeExe : serverJs),
                "MCLink", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        ProcessStartInfo psi = new ProcessStartInfo();
        psi.FileName = nodeExe;
        psi.Arguments = "\"" + serverJs + "\"";
        psi.WorkingDirectory = appDir;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.WindowStyle = ProcessWindowStyle.Hidden;
        try { psi.EnvironmentVariables["MCLINK_NO_OPEN"] = "1"; } catch { }

        Process proc = null;
        try
        {
            Log(baseDir, "启动 Node 服务...");
            proc = Process.Start(psi);
        }
        catch (Exception ex)
        {
            MessageBox.Show("无法启动 MCLink 服务：\n" + ex.Message, "MCLink", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        Stopwatch sw = Stopwatch.StartNew();
        int port = 0;
        while (sw.ElapsedMilliseconds < 45000)
        {
            port = FindRunning();
            if (port > 0) break;
            if (proc != null && proc.HasExited) break;
            Thread.Sleep(300);
        }
        if (port == 0) port = FindRunning();

        if (port > 0)
        {
            Log(baseDir, "服务就绪，端口 " + port + "，等待界面启动");
            if (!string.IsNullOrEmpty(mrpackPath)) ImportPack(port, mrpackPath, baseDir);
            OpenUi(port, mode, baseDir, uiExe);
            return 0;
        }

        string logPath = Path.Combine(appDir, "data", "logs", "launcher.log");
        MessageBox.Show(
            "MCLink 服务启动失败或超时。\n\n请检查 23777-23797 端口是否被占用，或查看日志：\n" + logPath,
            "MCLink", MessageBoxButtons.OK, MessageBoxIcon.Error);
        return 1;
    }

    // 双击 .mrpack 时（注册表关联调用 MCLink.exe --mrpack "%1"）把文件提交给后端导入
    static void ImportPack(int port, string file, string baseDir)
    {
        try
        {
            string full = Path.GetFullPath(file);
            if (!File.Exists(full))
            {
                Log(baseDir, "找不到整合包文件: " + full);
                return;
            }
            string json = "{\"path\":\"" + JsonEscape(full) + "\"}";
            byte[] data = Encoding.UTF8.GetBytes(json);
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/modpacks/import");
            req.Method = "POST";
            req.ContentType = "application/json; charset=utf-8";
            req.Proxy = null;
            req.Timeout = 15000;
            req.ReadWriteTimeout = 15000;
            req.ContentLength = data.Length;
            using (Stream s = req.GetRequestStream()) s.Write(data, 0, data.Length);
            using (HttpWebResponse res = (HttpWebResponse)req.GetResponse())
            using (StreamReader sr = new StreamReader(res.GetResponseStream()))
            {
                Log(baseDir, "已提交导入: " + Path.GetFileName(full) + " → " + sr.ReadToEnd());
            }
        }
        catch (Exception ex)
        {
            Log(baseDir, "导入整合包失败: " + ex.Message);
        }
    }

    static string JsonEscape(string s)
    {
        StringBuilder sb = new StringBuilder();
        foreach (char c in s)
        {
            if (c == '\\') sb.Append("\\\\");
            else if (c == '"') sb.Append("\\\"");
            else if (c < ' ') sb.Append("\\u").Append(((int)c).ToString("x4"));
            else sb.Append(c);
        }
        return sb.ToString();
    }

    static void OpenUi(int port, string mode, string baseDir, string uiExe)
    {
        string url = "http://127.0.0.1:" + port;

        if (mode == "app")
        {
            if (File.Exists(uiExe))
            {
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo(uiExe, "--url " + url);
                    psi.UseShellExecute = false;
                    psi.WorkingDirectory = Path.GetDirectoryName(uiExe);
                    // .NET 单文件 exe 默认解包到 %TEMP%\.net\...，在某些受限环境中不可写；
                    // 显式指定到 LOCALAPPDATA 下的可写目录，避免「Failure processing application bundle」。
                    try
                    {
                        string bundleDir = Path.Combine(
                            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                            "MCLink", "bundle");
                        Directory.CreateDirectory(bundleDir);
                        psi.EnvironmentVariables["DOTNET_BUNDLE_EXTRACT_BASE_DIR"] = bundleDir;
                    }
                    catch { }
                    Process.Start(psi);
                    Log(baseDir, "原生界面: " + uiExe);
                    return;
                }
                catch (Exception ex)
                {
                    Log(baseDir, "原生界面启动失败: " + ex.Message + "，回退网页界面");
                }
            }
            else
            {
                Log(baseDir, "未找到原生界面 MCLink.App.exe，回退网页界面");
            }
        }

        try
        {
            ProcessStartInfo psi = new ProcessStartInfo(url);
            psi.UseShellExecute = true;
            Process.Start(psi);
            Log(baseDir, "默认浏览器: " + url);
        }
        catch (Exception ex)
        {
            Log(baseDir, "打开浏览器失败: " + ex.Message);
            MessageBox.Show("无法打开浏览器：\n" + ex.Message + "\n\n请手动访问 " + url,
                "MCLink", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    static string ReadMode(string baseDir)
    {
        try
        {
            string file = Path.Combine(baseDir, "mode.txt");
            if (File.Exists(file))
            {
                string text = File.ReadAllText(file).Trim().ToLowerInvariant();
                if (text == "web") return "web";
            }
        }
        catch { }
        return "app";
    }

    static int FindRunning()
    {
        for (int p = PortStart; p <= PortEnd; p++)
        {
            if (IsMclink(p)) return p;
        }
        return 0;
    }

    static bool IsMclink(int port)
    {
        try
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/health");
            req.Timeout = 700;
            req.ReadWriteTimeout = 700;
            req.Proxy = null;
            using (HttpWebResponse res = (HttpWebResponse)req.GetResponse())
            using (StreamReader sr = new StreamReader(res.GetResponseStream()))
            {
                string body = sr.ReadToEnd();
                return body.Contains("\"name\":\"MCLink\"");
            }
        }
        catch
        {
            return false;
        }
    }

    static void Log(string baseDir, string message)
    {
        try
        {
            string dir = Path.Combine(baseDir, "app", "data", "logs");
            Directory.CreateDirectory(dir);
            File.AppendAllText(Path.Combine(dir, "launcher.log"),
                "[" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "] " + message + Environment.NewLine, Encoding.UTF8);
        }
        catch { }
    }

    static void StopApp(string uiExe)
    {
        foreach (Process p in Process.GetProcessesByName("MCLink.App"))
        {
            try
            {
                string path = p.MainModule.FileName;
                if (!string.Equals(path, uiExe, StringComparison.OrdinalIgnoreCase)) continue;
                p.Kill();
                p.WaitForExit(5000);
            }
            catch { }
            finally
            {
                try { p.Dispose(); } catch { }
            }
        }
    }

    static int StopServers(string nodeExe)
    {
        int killed = 0;
        foreach (Process p in Process.GetProcessesByName("node"))
        {
            try
            {
                string path = p.MainModule.FileName;
                if (!string.Equals(path, nodeExe, StringComparison.OrdinalIgnoreCase)) continue;
                p.Kill();
                p.WaitForExit(5000);
                killed++;
            }
            catch { }
            finally
            {
                try { p.Dispose(); } catch { }
            }
        }
        return killed;
    }
}
