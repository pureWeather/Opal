param(
  [string]$Version = '',
  [string]$Notes = '',
  [string]$Repo = 'pureWeather/Opal',
  [switch]$SkipAndroid,
  [switch]$SkipWindows
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
if (-not $env:JAVA_HOME) {
  $javaExe = (Get-Command java -ErrorAction SilentlyContinue).Source
  if ($javaExe) { $env:JAVA_HOME = Split-Path (Split-Path $javaExe -Parent) -Parent }
}
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = 'D:\Android\Sdk' }
if (-not $env:NDK_HOME) { $env:NDK_HOME = 'D:\Android\Sdk\ndk\27.2.12479018' }

$tauriConfPath = Join-Path $root 'src-tauri\tauri.conf.json'
$pkgJsonPath = Join-Path $root 'package.json'
$cargoTomlPath = Join-Path $root 'Cargo.toml'

$tauriConfRaw = Get-Content -Raw -Encoding UTF8 $tauriConfPath
$currentVersion = ([regex]::Match($tauriConfRaw, '"version"\s*:\s*"([^"]+)"')).Groups[1].Value

if ([string]::IsNullOrWhiteSpace($Version)) {
  $Version = $currentVersion
} else {
  $Version = $Version.TrimStart('v', 'V')
  if ($Version -notmatch '^\d+\.\d+\.\d+$') {
    throw "无效的版本号：$Version（请使用 x.y.z 格式，例如 0.1.1）"
  }
  if ($Version -ne $currentVersion) {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)

    $pkgRaw = Get-Content -Raw -Encoding UTF8 $pkgJsonPath
    $pkgNew = [regex]::Replace($pkgRaw, '("version"\s*:\s*")[^"]+(")', "`${1}$Version`${2}", 1)
    [System.IO.File]::WriteAllText($pkgJsonPath, $pkgNew, $utf8NoBom)

    $tauriNew = [regex]::Replace($tauriConfRaw, '("version"\s*:\s*")[^"]+(")', "`${1}$Version`${2}", 1)
    [System.IO.File]::WriteAllText($tauriConfPath, $tauriNew, $utf8NoBom)

    $cargoRaw = Get-Content -Raw -Encoding UTF8 $cargoTomlPath
    $cargoNew = [regex]::Replace($cargoRaw, '(\[workspace\.package\][\s\S]*?version\s*=\s*")[^"]+(")', "`${1}$Version`${2}", 1)
    [System.IO.File]::WriteAllText($cargoTomlPath, $cargoNew, $utf8NoBom)

    Write-Host "已同步版本号：$currentVersion -> $Version"
  }
}

$releaseDir = Join-Path $root 'release'
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null

$tag = "v$Version"
$baseDownload = "https://github.com/$Repo/releases/download/$tag"
$manifest = [ordered]@{
  version     = $Version
  notes       = $Notes
  publishedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
}

if (-not $SkipWindows) {
  Write-Host '==> 构建 Windows Release（NSIS 安装包 + 便携版）...'
  $procs = Get-Process -Name 'musicpe-app' -ErrorAction SilentlyContinue
  if ($procs) {
    $procs | Stop-Process -Force
    $procs | Wait-Process -Timeout 5 -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 600
  }
  $prevOffline = $env:CARGO_NET_OFFLINE
  $env:CARGO_NET_OFFLINE = 'true'
  try {
    & pnpm tauri build --bundles nsis
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    if ($null -eq $prevOffline) { Remove-Item Env:CARGO_NET_OFFLINE -ErrorAction SilentlyContinue }
    else { $env:CARGO_NET_OFFLINE = $prevOffline }
  }

  $portableSrc = Join-Path $root 'target\release\musicpe-app.exe'
  if (-not (Test-Path -LiteralPath $portableSrc)) { throw "未找到 Windows 可执行文件：$portableSrc" }

  $nsisDir = Join-Path $root 'target\release\bundle\nsis'
  $setupSrc = Get-ChildItem -LiteralPath $nsisDir -Filter '*setup.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
  if (-not $setupSrc) { throw "未找到 NSIS 安装包：$nsisDir" }

  $winInstallerFile = "Opal-$tag-windows-x64-setup.exe"
  $winInstallerOut = Join-Path $releaseDir $winInstallerFile
  Copy-Item -Force -LiteralPath $setupSrc.FullName -Destination $winInstallerOut
  $winInstallerHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $winInstallerOut).Hash.ToLowerInvariant()
  $manifest['windowsInstaller'] = [ordered]@{
    url    = "$baseDownload/$winInstallerFile"
    sha256 = $winInstallerHash
  }

  $winFile = "Opal-$tag-windows-x64-portable.exe"
  $winOut = Join-Path $releaseDir $winFile
  Copy-Item -Force -LiteralPath $portableSrc -Destination $winOut
  $winHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $winOut).Hash.ToLowerInvariant()
  $manifest['windows'] = [ordered]@{
    url    = "$baseDownload/$winFile"
    sha256 = $winHash
  }

  $zipFile = "Opal-$tag-windows-x64-portable.zip"
  $zipOut = Join-Path $releaseDir $zipFile
  $tmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("opal-portable-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null
  try {
    Copy-Item -Force -LiteralPath $portableSrc -Destination (Join-Path $tmpDir 'Opal.exe')
    New-Item -ItemType File -Force -Path (Join-Path $tmpDir 'portable') | Out-Null
    Compress-Archive -Path (Join-Path $tmpDir '*') -DestinationPath $zipOut -Force
  } finally {
    Remove-Item -LiteralPath $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
  }

  Write-Host ("Windows 安装版：{0} ({1:N2} MB)" -f $winInstallerOut, ((Get-Item -LiteralPath $winInstallerOut).Length / 1MB))
  Write-Host ("Windows 便携版：{0} ({1:N2} MB)" -f $winOut, ((Get-Item -LiteralPath $winOut).Length / 1MB))
  Write-Host ("Windows 便携包：{0} ({1:N2} MB)" -f $zipOut, ((Get-Item -LiteralPath $zipOut).Length / 1MB))
}

if (-not $SkipAndroid) {
  Write-Host '==> 构建 Android ARM64 签名 APK...'
  & (Join-Path $PSScriptRoot 'build-android.ps1') -Target aarch64
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  $rawApk = Join-Path $root 'src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk'
  $apksigner = Join-Path $env:ANDROID_HOME 'build-tools\37.0.0\apksigner.bat'
  if (Test-Path $apksigner) {
    & $apksigner verify $rawApk
    if ($LASTEXITCODE -ne 0) { throw 'APK 签名校验失败' }
  }

  $apkFile = "Opal-$tag-arm64.apk"
  $apkOut = Join-Path $releaseDir $apkFile
  Copy-Item -Force $rawApk $apkOut
  $apkHash = (Get-FileHash -Algorithm SHA256 $apkOut).Hash.ToLowerInvariant()
  $manifest['android'] = [ordered]@{
    url    = "$baseDownload/$apkFile"
    sha256 = $apkHash
  }
  Write-Host ("Android 产物：{0} ({1:N2} MB)" -f $apkOut, ((Get-Item $apkOut).Length / 1MB))
}

$manifestPath = Join-Path $releaseDir 'latest.json'
$json = $manifest | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($manifestPath, $json, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ''
Write-Host "发版文件已生成在：$releaseDir"
Write-Host "上传到 GitHub Release（Tag: $tag）：https://github.com/$Repo/releases/new?tag=$tag"
