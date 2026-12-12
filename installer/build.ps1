# 构建 MCLink Windows 安装包（自研安装程序，不依赖 Inno Setup）
# 用法：powershell -ExecutionPolicy Bypass -File installer\build.ps1
#       powershell -ExecutionPolicy Bypass -File installer\build.ps1 -SkipUi    # 复用上次的原生界面产物，只换后端
# 依赖：.NET Framework csc、7-Zip（打包 payload；没有则回退 Compress-Archive）、Node.js 运行时、.NET SDK（webui/build.ps1 会自动下载）

[CmdletBinding()]
param(
    [string]$Version = '1.7.2',
    [switch]$SkipUi
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$installer = $PSScriptRoot
$build = Join-Path $installer 'build'
$payloadRoot = Join-Path $build 'payload'
$payloadApp = Join-Path $payloadRoot 'app'
$payloadRuntime = Join-Path $payloadRoot 'runtime'
$dist = Join-Path $root 'dist'

Write-Host '== MCLink 安装包构建 ==' -ForegroundColor Cyan

# 1) csc
$cscCandidates = @(
    'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe',
    'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
)
$csc = $cscCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $csc) { throw '未找到 csc.exe（需要 .NET Framework 4.x）' }
Write-Host "csc: $csc"

# 2) Node 运行时（可用环境变量 MCLINK_NODE 指定 node.exe 路径）
$nodeCandidates = @(
    $env:MCLINK_NODE,
    (Get-Command node -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
)
$nodeExe = $nodeCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $nodeExe) { throw '未找到 node.exe' }
Write-Host "Node: $nodeExe"

# 3) 清理并准备 payload
if (Test-Path $build) { Remove-Item $build -Recurse -Force }
New-Item -ItemType Directory -Force $payloadApp, $payloadRuntime | Out-Null

Copy-Item (Join-Path $root 'server.js') $payloadApp
Copy-Item (Join-Path $root 'package.json') $payloadApp
Copy-Item (Join-Path $root 'README.md') $payloadApp
Copy-Item (Join-Path $root 'lib') (Join-Path $payloadApp 'lib') -Recurse
Copy-Item (Join-Path $root 'web') (Join-Path $payloadApp 'web') -Recurse
Copy-Item (Join-Path $root 'tools') (Join-Path $payloadApp 'tools') -Recurse
Copy-Item $nodeExe (Join-Path $payloadRuntime 'node.exe')

$nodeLicense = Join-Path (Split-Path (Split-Path $nodeExe)) 'LICENSE'
if (Test-Path $nodeLicense) {
    Copy-Item $nodeLicense (Join-Path $payloadRuntime 'NODE-LICENSE.txt')
} else {
    @'
Node.js is licensed under the MIT license.
Copyright Node.js contributors. All rights reserved.
Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:
The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
'@ | Set-Content (Join-Path $payloadRuntime 'NODE-LICENSE.txt') -Encoding UTF8
}

# 4) 构建原生 WPF 界面（self-contained 单文件，目标机器无需安装 .NET）
$uiPublish = Join-Path $root 'webui\bin\Release\net8.0-windows\win-x64\publish'
$uiExe = Join-Path $uiPublish 'MCLink.App.exe'
if ($SkipUi -and (Test-Path $uiExe)) {
    Write-Host "跳过界面构建，复用 $uiExe" -ForegroundColor DarkYellow
} else {
    $uiBuild = Join-Path $root 'webui\build.ps1'
    Write-Host '构建原生界面（self-contained）...' -ForegroundColor Cyan
    # 注意：本机可能只有 Windows PowerShell（没有 pwsh），用当前宿主进程的 powershell.exe 调子脚本
    $psExe = (Get-Process -Id $PID).Path
    if (-not $psExe -or -not (Test-Path $psExe)) { $psExe = Join-Path $PSHOME 'powershell.exe' }
    $uiOut = & $psExe -NoProfile -ExecutionPolicy Bypass -File $uiBuild -SelfContained -Version $Version -Json
    if ($LASTEXITCODE -ne 0) { throw '原生界面构建失败' }
    $lastLine = ($uiOut | Where-Object { $_ -match '\S' } | Select-Object -Last 1)
    if ($lastLine -and (Test-Path $lastLine.Trim())) { $uiExe = $lastLine.Trim() }
}
if (-not (Test-Path $uiExe)) { throw "找不到原生界面产物：$uiExe" }
$uiPublish = Split-Path -Parent $uiExe
Write-Host ("原生界面: {0:N1} MB  ({1})" -f ((Get-Item $uiExe).Length / 1MB), $uiExe)
Copy-Item (Join-Path $uiPublish '*') $payloadApp -Recurse -Force
Copy-Item (Join-Path $installer 'mclink.ico') (Join-Path $payloadApp 'app.ico') -Force

# 5) 编译启动器（含中文，指定 UTF-8 代码页）
$launcherOut = Join-Path $build 'MCLink.exe'
Remove-Item $launcherOut -Force -ErrorAction SilentlyContinue
& $csc /nologo /codepage:65001 /target:winexe /optimize+ "/out:$launcherOut" `
    "/win32icon:$(Join-Path $installer 'mclink.ico')" `
    /r:System.dll /r:System.Windows.Forms.dll /r:System.Core.dll `
    (Join-Path $installer 'launcher.cs')
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $launcherOut)) { throw '启动器编译失败' }
Copy-Item $launcherOut $payloadRoot
Copy-Item (Join-Path $installer 'mclink.ico') $payloadRoot
Write-Host ("启动器: {0:N0} KB" -f ((Get-Item $launcherOut).Length / 1KB))

# 5b) 瘦身卸载器：同一个 setup.cs 不嵌 payload 再编一份（只是几百 KB），
#     避免安装后 Uninstall.exe 是 90 MB 的 setup 副本
$slimUninstaller = Join-Path $build 'Uninstall.exe'
Remove-Item $slimUninstaller -Force -ErrorAction SilentlyContinue
& $csc /nologo /codepage:65001 /target:winexe /optimize+ "/out:$slimUninstaller" `
    "/win32icon:$(Join-Path $installer 'mclink.ico')" `
    /r:System.dll /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll `
    /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
    (Join-Path $installer 'setup.cs')
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $slimUninstaller)) { throw '卸载器编译失败' }
Copy-Item $slimUninstaller $payloadRoot
Write-Host ("卸载器: {0:N0} KB" -f ((Get-Item $slimUninstaller).Length / 1KB))

# 6) 打包 payload.zip
$payloadZip = Join-Path $build 'payload.zip'
$sevenZip = @('C:\Program Files\7-Zip\7z.exe', 'C:\Program Files (x86)\7-Zip\7z.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($sevenZip) {
    Push-Location $payloadRoot
    try { & $sevenZip a -tzip -mx=9 $payloadZip '*' | Out-Null } finally { Pop-Location }
} else {
    Compress-Archive -Path (Join-Path $payloadRoot '*') -DestinationPath $payloadZip -CompressionLevel Optimal
}
if (-not (Test-Path $payloadZip)) { throw 'payload.zip 生成失败' }
Write-Host ("payload.zip: {0:N1} MB" -f ((Get-Item $payloadZip).Length / 1MB))

# 7) 编译安装程序（payload 作为资源内嵌）
New-Item -ItemType Directory -Force $dist | Out-Null
$setupOut = Join-Path $dist "MCLink-Setup-$Version.exe"
Remove-Item $setupOut -Force -ErrorAction SilentlyContinue
& $csc /nologo /codepage:65001 /target:winexe /optimize+ "/out:$setupOut" `
    "/win32icon:$(Join-Path $installer 'mclink.ico')" `
    "/resource:$payloadZip,payload.zip" `
    /r:System.dll /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll `
    /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
    (Join-Path $installer 'setup.cs')
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $setupOut)) { throw '安装程序编译失败' }

# 当前工作区是低完整性（Low IL）目录，产物会继承低完整性标签；
# 若从工作区直接运行安装程序，会被限制无法写入用户目录。这里把最终安装包提升为 Medium。
& icacls $setupOut /setintegritylevel Medium | Out-Null

Write-Host ''
Write-Host ("完成：{0}  ({1:N1} MB)" -f $setupOut, ((Get-Item $setupOut).Length / 1MB)) -ForegroundColor Green
