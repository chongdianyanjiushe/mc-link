' 以隐藏窗口方式启动 MCLink（后台运行 node server.js，并自动打开浏览器）
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
base = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = base
sh.Run "node server.js", 0, False
WScript.Sleep 1200
