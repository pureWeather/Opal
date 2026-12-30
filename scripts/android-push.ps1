param(
  [string]$Endpoint = '',
  [string]$ApkPath = '',
  [switch]$SkipBuild,
  [switch]$NoLaunch
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = 'D:\Android\Sdk' }
$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $adb)) {
  throw "未找到 adb：$adb"
}

if (-not [string]::IsNullOrWhiteSpace($Endpoint)) {
  Write-Host "==> 连接设备：$Endpoint"
  & $adb connect $Endpoint
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

$devices = (& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '\sdevice$' })
if (-not $devices) {
  throw '当前没有已连接的 Android 设备；请传 -Endpoint <IP:端口> 连接无线调试，或插入 USB 数据线。'
}

if ([string]::IsNullOrWhiteSpace($ApkPath)) {
  if (-not $SkipBuild) {
    Write-Host '==> 构建 Android ARM64 签名 APK...'
    & (Join-Path $PSScriptRoot 'build-android.ps1') -Target aarch64
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }
  $ApkPath = Join-Path $root 'src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk'
}

if (-not (Test-Path -LiteralPath $ApkPath)) {
  throw "未找到 APK：$ApkPath"
}

Write-Host ("==> 覆盖安装（保留账号与缓存）：{0} ({1:N2} MB)" -f $ApkPath, ((Get-Item -LiteralPath $ApkPath).Length / 1MB))
& $adb install -r -d $ApkPath
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (-not $NoLaunch) {
  Write-Host '==> 自动拉起 Opal...'
  & $adb shell am start -W -n com.musicpe.app/.MainActivity
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host '完成！'
