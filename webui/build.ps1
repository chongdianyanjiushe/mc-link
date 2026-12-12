# MCLink WPF 界面 — 一键构建脚本
#
# 用法：
#   pwsh -File webui/build.ps1                                        # framework-dependent（本地快速迭代）
#   pwsh -File webui/build.ps1 -SelfContained -Version 1.5.0          # 自包含单文件（发布用）
#   pwsh -File webui/build.ps1 -Clean                                 # 先清理再构建
#
# 输出：
#   framework-dependent : <repo>\webui\bin\Release\net8.0-windows\MCLink.App.exe
#   self-contained      : <repo>\webui\bin\Release\net8.0-windows\win-x64\publish\MCLink.App.exe
#   每次构建后写 webui\bin\last-build.json：{"version","configuration","selfContained","exePath","builtAt"}
#   **stdout 的最后一行永远是 exe 的绝对路径**（供打包器解析）
#
# 为什么需要这个脚本：
#   本机 `dotnet --list-sdks` 为空（只装了运行时），并且
#   %USERPROFILE%\.dotnet / %APPDATA%\NuGet / %TEMP%\MSBuildTemp 被 ACL 拒绝写入，
#   dotnet CLI 会在「首次运行配置」「NuGet.Config 读取」「MSBuild 临时目录」三处直接崩溃。
#   脚本会：
#     1. 依次查找 SDK：$env:DSH_DOTNET_ROOT → webui\.tools\dotnet → 系统 dotnet → 自动下载 zip 到 webui\.tools\dotnet（幂等）
#     2. 把 DOTNET_CLI_HOME / NUGET_PACKAGES / TEMP / APPDATA / LOCALAPPDATA 全部重定向到 webui\.tools
#     3. 调用 dotnet build / publish，产物路径固定
#
# 失败时：打印错误原因并以非 0 退出码结束。

[CmdletBinding()]
param(
    [string]$Version = "",
    [string]$Configuration = "Release",
    [switch]$SelfContained,
    [switch]$Clean,
    # 只在 stdout 输出一行 JSON（同 last-build.json 内容），供打包器解析
    [switch]$Json
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$exitCode = 1
$finalExe = $null

function Fail([string]$msg) {
    Write-Host ""
    Write-Host "[build] 失败：$msg" -ForegroundColor Red
    exit 1
}

try {
    $Here = $PSScriptRoot
    if (-not $Here) { $Here = Split-Path -Parent $MyInvocation.MyCommand.Path }
    $Here = (Resolve-Path $Here).Path

    $Tools = Join-Path $Here ".tools"
    $cliHome = Join-Path $Tools "clihome"
    $nugetDir = Join-Path $Tools "nuget"
    $tempDir = Join-Path $Tools "temp"
    $appdataDir = Join-Path $Tools "appdata"
    $localappdataDir = Join-Path $Tools "localappdata"
    foreach ($d in @($Tools, $cliHome, $nugetDir, $tempDir, $appdataDir, $localappdataDir)) {
        if (-not (Test-Path $d)) { New-Item -ItemType Directory -Force -Path $d | Out-Null }
    }

    # ------------------------------------------------------------ 1. 找 SDK
    function Test-DotnetSdk([string]$root) {
        if ([string]::IsNullOrWhiteSpace($root)) { return $false }
        return (Test-Path (Join-Path $root "dotnet.exe")) -and (Test-Path (Join-Path $root "sdk"))
    }

    $DotnetRoot = $null
    if (Test-DotnetSdk $env:DSH_DOTNET_ROOT) {
        $DotnetRoot = $env:DSH_DOTNET_ROOT
        Write-Host "[build] SDK 来源：DSH_DOTNET_ROOT ($DotnetRoot)" -ForegroundColor DarkGray
    }

    $localSdk = Join-Path $Tools "dotnet"
    if (-not $DotnetRoot -and (Test-DotnetSdk $localSdk)) {
        $DotnetRoot = $localSdk
        Write-Host "[build] SDK 来源：项目内 .tools\dotnet" -ForegroundColor DarkGray
    }

    if (-not $DotnetRoot) {
        # 系统 SDK 也可能存在（换到有 SDK 的机器时直接用）
        $sys = Join-Path $env:ProgramFiles "dotnet"
        if (Test-DotnetSdk $sys) {
            $DotnetRoot = $sys
            Write-Host "[build] SDK 来源：系统 $sys" -ForegroundColor DarkGray
        }
    }

    if (-not $DotnetRoot) {
        # 自动下载官方 SDK zip（含 WindowsDesktop 运行时），幂等：目录已存在就跳过
        $sdkVersion = "8.0.404"
        $zip = Join-Path $Tools "dotnet-sdk-$sdkVersion-win-x64.zip"
        Write-Host "[build] 未找到 .NET SDK，下载 dotnet-sdk-$sdkVersion-win-x64.zip ..." -ForegroundColor Yellow
        if (-not (Test-Path $zip)) {
            Invoke-WebRequest -Uri "https://dotnetcli.azureedge.net/dotnet/Sdk/$sdkVersion/dotnet-sdk-$sdkVersion-win-x64.zip" -OutFile $zip -UseBasicParsing -TimeoutSec 1800
        }
        Write-Host "[build] 解压到 $localSdk ..." -ForegroundColor Yellow
        Expand-Archive -Path $zip -DestinationPath $localSdk -Force
        Remove-Item $zip -Force -ErrorAction SilentlyContinue
        if (-not (Test-DotnetSdk $localSdk)) { Fail "SDK 解压后未找到 $localSdk\dotnet.exe" }
        $DotnetRoot = $localSdk
        Write-Host "[build] SDK 已就绪：$DotnetRoot" -ForegroundColor Green
    }

    # ------------------------------------------------------------ 2. 环境重定向
    $env:DOTNET_ROOT = $DotnetRoot
    $env:PATH = "$DotnetRoot;$env:PATH"
    $env:DOTNET_CLI_HOME = $cliHome
    $env:DOTNET_CLI_TELEMETRY_OPTOUT = "1"
    $env:DOTNET_NOLOGO = "1"
    $env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE = "1"
    $env:DOTNET_ADD_GLOBAL_TOOLS_TO_PATH = "false"
    $env:DOTNET_CLI_UI_LANGUAGE = "en"
    $env:NUGET_PACKAGES = $nugetDir
    $env:TEMP = $tempDir
    $env:TMP = $tempDir
    $env:APPDATA = $appdataDir
    $env:LOCALAPPDATA = $localappdataDir
    $env:MSBUILDDISABLENODEREUSE = "1"

    # ------------------------------------------------------------ 3. 构建
    $proj = Join-Path $Here "MCLink.App.csproj"
    if (-not (Test-Path $proj)) { Fail "找不到项目文件 $proj" }

    if ($Clean) {
        Write-Host "[build] 清理 bin\ obj\ ..." -ForegroundColor DarkGray
        foreach ($p in @((Join-Path $Here "bin"), (Join-Path $Here "obj"))) {
            if (Test-Path $p) { Remove-Item -Recurse -Force $p -ErrorAction SilentlyContinue }
        }
    }

    $dotnetExe = Join-Path $DotnetRoot "dotnet.exe"
    $versionArg = @()
    if (-not [string]::IsNullOrWhiteSpace($Version)) { $versionArg = @("-p:Version=$Version", "-p:FileVersion=$Version.0", "-p:AssemblyVersion=$Version.0") }

    if ($SelfContained) {
        $publishDir = Join-Path $Here "bin\$Configuration\net8.0-windows\win-x64\publish"
        Write-Host "[build] dotnet publish（self-contained / single-file / win-x64）..." -ForegroundColor Cyan
        & $dotnetExe publish $proj -c $Configuration -r win-x64 --self-contained true `
            -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true `
            -p:DebugType=none -o $publishDir -nologo --verbosity:minimal @versionArg
        if ($LASTEXITCODE -ne 0) { Fail "dotnet publish 返回 exit $LASTEXITCODE" }
        $finalExe = Join-Path $publishDir "MCLink.App.exe"
    }
    else {
        Write-Host "[build] dotnet build（framework-dependent）..." -ForegroundColor Cyan
        & $dotnetExe build $proj -c $Configuration -nologo --verbosity:minimal @versionArg
        if ($LASTEXITCODE -ne 0) { Fail "dotnet build 返回 exit $LASTEXITCODE" }
        $finalExe = Join-Path $Here "bin\$Configuration\net8.0-windows\MCLink.App.exe"
    }

    if (-not (Test-Path $finalExe)) { Fail "构建结束但未找到 $finalExe" }
    $finalExe = (Resolve-Path $finalExe).Path

    # ------------------------------------------------------------ 4. 写 last-build.json
    $meta = [ordered]@{
        version       = if ([string]::IsNullOrWhiteSpace($Version)) { "1.6.5" } else { $Version }
        configuration = $Configuration
        selfContained = [bool]$SelfContained
        exePath       = $finalExe
        builtAt       = (Get-Date).ToString("o")
    }
    $binDir = Join-Path $Here "bin"
    if (-not (Test-Path $binDir)) { New-Item -ItemType Directory -Force -Path $binDir | Out-Null }
    $meta | ConvertTo-Json | Set-Content -Path (Join-Path $binDir "last-build.json") -Encoding UTF8

    # ------------------------------------------------------------ 5. 汇报
    if ($Json) {
        Write-Host "[build] 构建成功：$finalExe" -ForegroundColor Green
        Write-Output ($meta | ConvertTo-Json -Compress)
        exit 0
    }

    $outDir = Split-Path -Parent $finalExe
    $files = @(Get-ChildItem $outDir -File | Sort-Object Name)
    $totalMB = [math]::Round((($files | Measure-Object Length -Sum).Sum / 1MB), 1)
    Write-Host ""
    Write-Host "[build] 构建成功" -ForegroundColor Green
    Write-Host ("  输出目录：{0}（{1} 个文件，合计 {2} MB）" -f $outDir, $files.Count, $totalMB) -ForegroundColor Green
    foreach ($f in $files) { Write-Host ("    {0,-46} {1,12:N0} B" -f $f.Name, $f.Length) -ForegroundColor DarkGray }
    Write-Host "  last-build.json：$(Join-Path $binDir 'last-build.json')" -ForegroundColor DarkGray
    Write-Host ""
}
catch {
    Fail ($_.Exception.Message)
}

# stdout 最后一行 = exe 绝对路径
Write-Output $finalExe
exit 0
