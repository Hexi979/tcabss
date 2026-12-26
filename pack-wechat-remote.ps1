# 远程包打包脚本（复刻 2026-11-29 upload-t45 口径）
# 默认口径（2026-12-26 起）：art-main / art-p1 / art-p2 / art-remote 全部为微信本地分包
#   subpackages/<b>；不再依赖 CDN（此前 art-remote 放 CDN 但云端从未上传新版，
#   config.<ver>.json 404，真机精英立绘与地图/篝火背景全部丢失）。
# 仍保留远程包分支：传 -RemoteBundle art-remote 时，
#   art-remote -> CDN 远程资源 remote/art-remote（不进微信包），
#   脚本壳放包内 src/bundle-scripts/art-remote/index[.<ver>].js
#
# 兼容两种 Cocos 构建：
#   * md5Cache=false：config.json / index.js，bundleVers 为空（运行时 version 为空）
#   * md5Cache=true ：config.<ver>.json / index.<ver>.js，bundleVers 记录版本
#
# 用法:
#   pwsh -File pack-wechat-remote.ps1
#   pwsh -File pack-wechat-remote.ps1 -WechatDir <path> -CdnBase <url>/
param(
  [string]$WechatDir   = "G:\Xcx\cocos\EscapeAbss\build\wechatgame",
  [string[]]$LocalBundles = @("art-main", "art-p1", "art-p2", "art-remote"),
  [string]$RemoteBundle  = "",
  [string]$CdnBase       = "https://cloud1-d8g73vasv3c6b1572-1538139679.tcloudbaseapp.com/escape-abss/",
  [string]$StagingRoot   = "G:\Xcx\cocos\EscapeAbss\build\_excluded_remote"
)

$ErrorActionPreference = "Stop"
function Step($m) { Write-Host "[pack-remote] $m" }
function Write-JsonNoBom($path, $obj, $depth = 30) {
  $json = $obj | ConvertTo-Json -Depth $depth
  [System.IO.File]::WriteAllText($path, $json, (New-Object System.Text.UTF8Encoding($false)))
}

if (-not (Test-Path $WechatDir)) { throw "构建目录不存在: $WechatDir" }
$CdnBase = $CdnBase.TrimEnd('/') + '/'

# ---------- 定位 settings（md5 构建为 src/settings.<hash>.json，否则 src/settings.json） ----------
$srcDir = Join-Path $WechatDir "src"
$settingsPath = Join-Path $srcDir "settings.json"
if (-not (Test-Path $settingsPath)) {
  $candidate = Get-ChildItem $srcDir -Filter "settings.*.json" -File -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $candidate) { throw "未找到 src/settings*.json" }
  $settingsPath = $candidate.FullName
}
Step "settings: $([System.IO.Path]::GetFileName($settingsPath))"

# 备份到微信工程外
$bakRoot = Join-Path (Split-Path $WechatDir -Parent) "_pack_backups"
$bak = Join-Path $bakRoot ("remote_" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Force -Path $bak | Out-Null
Copy-Item $settingsPath $bak -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $WechatDir "game.json") $bak -Force -ErrorAction SilentlyContinue
Copy-Item (Join-Path $WechatDir "project.config.json") $bak -Force -ErrorAction SilentlyContinue
Step "已备份 game/project/settings 到 $bak"

$settings = Get-Content $settingsPath -Raw | ConvertFrom-Json
if (-not $settings.assets) { throw "settings 中缺少 assets 段" }

function Get-BundleDir($b) {
  $a = Join-Path $WechatDir "assets\$b"
  $s = Join-Path $WechatDir "subpackages\$b"
  if (Test-Path $a) { return $a }
  if (Test-Path $s) { return $s }
  return $null
}

function Get-BundleVersion($dir, $settingsVer) {
  if ($settingsVer) { return [string]$settingsVer }
  $vc = Get-ChildItem -LiteralPath $dir -Filter "config.*.json" -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^config\.(.+)\.json$' } | Select-Object -First 1
  if ($vc -and $vc.Name -match '^config\.(.+)\.json$') { return $Matches[1] }
  return ""
}

# ---------- 1) 本地分包：移动到 subpackages/<b>，补无版本入口与 game.js ----------
$subRoot = Join-Path $WechatDir "subpackages"
New-Item -ItemType Directory -Force -Path $subRoot | Out-Null
$entrySource = "require('./index.js');`r`n"

foreach ($b in $LocalBundles) {
  $dir = Get-BundleDir $b
  if (-not $dir) { throw "找不到本地 bundle 源: $b（assets/$b 或 subpackages/$b）" }

  $to = Join-Path $subRoot $b
  if ($dir -ne $to) {
    if (Test-Path $to) { Remove-Item -LiteralPath $to -Recurse -Force }
    Move-Item -LiteralPath $dir -Destination $to -Force
    Step "移动 $b -> subpackages/$b"
  }

  $ver = Get-BundleVersion $to $settings.assets.bundleVers.$b
  if ($ver) {
    # md5 构建：补一份无版本 config/index，供 version 为空时的 wx 分包读取兜底
    $cfgV = Join-Path $to "config.$ver.json"
    if ((-not (Test-Path (Join-Path $to "config.json"))) -and (Test-Path $cfgV)) {
      Copy-Item $cfgV (Join-Path $to "config.json") -Force
    }
    $idxV = Join-Path $to "index.$ver.js"
    if ((-not (Test-Path (Join-Path $to "index.js"))) -and (Test-Path $idxV)) {
      Copy-Item $idxV (Join-Path $to "index.js") -Force
    }
  }
  if (-not (Test-Path (Join-Path $to "index.js"))) {
    throw "本地分包 $b 缺少 index.js，无法注册 prerequisite-imports"
  }
  [System.IO.File]::WriteAllText((Join-Path $to "game.js"), $entrySource, (New-Object System.Text.UTF8Encoding($false)))
  Step "本地分包就绪: $b (ver='$ver')"
}

# ---------- 2) 远程包：资源 -> remote/<b>，脚本壳 -> src/bundle-scripts/<b>，源移出微信工程 ----------
$remoteRoot = Join-Path $WechatDir "remote"
if ($RemoteBundle) {
$rDir = Get-BundleDir $RemoteBundle
if (-not $rDir) { throw "找不到远程 bundle 源: $RemoteBundle" }
$rVer = Get-BundleVersion $rDir $settings.assets.bundleVers.$RemoteBundle
Step "远程包 $RemoteBundle 版本: '$rVer'（空=无 hash）"

# 2a) CDN 资源目录（只放 config + import + native，不放 JS/game.js）
$rRemote = Join-Path $remoteRoot $RemoteBundle
if (Test-Path $rRemote) { Remove-Item -LiteralPath $rRemote -Recurse -Force }
New-Item -ItemType Directory -Force -Path $rRemote | Out-Null

if ($rVer) {
  $cfgName = "config.$rVer.json"
  $cfgSrc = Join-Path $rDir $cfgName
  if (-not (Test-Path $cfgSrc)) { $cfgSrc = Join-Path $rDir "config.json" }
} else {
  $cfgName = "config.json"
  $cfgSrc = Join-Path $rDir "config.json"
}
if (-not (Test-Path $cfgSrc)) { throw "远程 config 缺失: $cfgSrc" }
Copy-Item $cfgSrc (Join-Path $rRemote $cfgName) -Force
foreach ($folder in @("import", "native")) {
  $f = Join-Path $rDir $folder
  if (Test-Path $f) { Copy-Item $f (Join-Path $rRemote $folder) -Recurse -Force }
}
$rFiles = Get-ChildItem $rRemote -Recurse -File
$rBytes = ($rFiles | Measure-Object Length -Sum).Sum
$cfgHash = (Get-FileHash $cfgSrc -Algorithm SHA256).Hash.Substring(0, 12).ToLower()
$manifest = [pscustomobject]@{
  bundle      = $RemoteBundle
  version     = $rVer
  config      = $cfgName
  contentHash = $cfgHash
  generatedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
  fileCount   = $rFiles.Count
  bytes       = $rBytes
  cdnPath     = "remote/$RemoteBundle/"
}
Write-JsonNoBom (Join-Path $remoteRoot "manifest.json") $manifest 10
Step ("CDN 源 remote/{0}: {1} 文件 / {2:N2} MB / config={3}" -f $RemoteBundle, $rFiles.Count, ($rBytes/1MB), $cfgName)

# 2b) 包内脚本壳：src/bundle-scripts/<b>/index[.<ver>].js（微信不执行远程 JS，必须随包）
$bsDir = Join-Path $srcDir "bundle-scripts\$RemoteBundle"
if (Test-Path $bsDir) { Remove-Item -LiteralPath $bsDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $bsDir | Out-Null
if ($rVer) {
  $idxName = "index.$rVer.js"
  $idxSrc = Join-Path $rDir $idxName
  if (-not (Test-Path $idxSrc)) { $idxSrc = Join-Path $rDir "index.js"; $idxName = "index.$rVer.js" }
} else {
  $idxName = "index.js"
  $idxSrc = Join-Path $rDir "index.js"
}
if (-not (Test-Path $idxSrc)) { throw "远程脚本壳缺失: $RemoteBundle/index*.js" }
Copy-Item $idxSrc (Join-Path $bsDir $idxName) -Force
Step "包内脚本壳 src/bundle-scripts/$RemoteBundle/$idxName"

# 2c) 把远程 bundle 原始目录移出微信工程（避免被打进主包/分包），保留备份可回滚
New-Item -ItemType Directory -Force -Path $StagingRoot | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$stash = Join-Path $StagingRoot ("$RemoteBundle`_$stamp")
Move-Item -LiteralPath $rDir -Destination $stash -Force
Step "远程源目录已移出微信工程 -> $stash"
} else {
  Step "未配置远程包（-RemoteBundle 为空）：全部美术走本地分包，跳过 remote 拆分"
}

# ---------- 3) game.json：本地分包 ----------
$gameJsonPath = Join-Path $WechatDir "game.json"
$game = Get-Content $gameJsonPath -Raw | ConvertFrom-Json
$subs = $LocalBundles | ForEach-Object { [pscustomobject]@{ name = $_; root = "subpackages/$_" } }
if ($game.PSObject.Properties.Name -contains "subpackages") { $game.subpackages = $subs }
else { $game | Add-Member -NotePropertyName subpackages -NotePropertyValue $subs }
Write-JsonNoBom $gameJsonPath $game 20
Step "game.json 分包: $($LocalBundles -join ', ')"

# ---------- 4) project.config.json：include subpackages，ignore remote ----------
$pcPath = Join-Path $WechatDir "project.config.json"
if (Test-Path $pcPath) {
  $pc = Get-Content $pcPath -Raw | ConvertFrom-Json
  if (-not $pc.setting) { $pc | Add-Member -NotePropertyName setting -NotePropertyValue ([pscustomobject]@{}) }
  foreach ($flag in @("ignoreUploadUnusedFiles", "ignoreDevUnusedFiles")) {
    if ($pc.setting.PSObject.Properties.Name -contains $flag) { $pc.setting.$flag = $false }
    else { $pc.setting | Add-Member -NotePropertyName $flag -NotePropertyValue $false }
  }
  if (-not $pc.packOptions) { $pc | Add-Member -NotePropertyName packOptions -NotePropertyValue ([pscustomobject]@{}) }

  # include：保留其它规则，强制带整个 subpackages
  $inc = @()
  if ($pc.packOptions.PSObject.Properties.Name -contains "include") {
    $inc = @($pc.packOptions.include | Where-Object { -not ($_.type -eq "folder" -and $_.value -eq "subpackages") })
  }
  $inc += [pscustomobject]@{ type = "folder"; value = "subpackages" }
  if ($pc.packOptions.PSObject.Properties.Name -contains "include") { $pc.packOptions.include = $inc }
  else { $pc.packOptions | Add-Member -NotePropertyName include -NotePropertyValue $inc }

  # ignore：移除旧 remote 规则后重建（folder remote + file manifest）
  $ign = @()
  if ($pc.packOptions.PSObject.Properties.Name -contains "ignore") {
    $ign = @($pc.packOptions.ignore | Where-Object {
      -not ($_.value -eq "remote" -or $_.value -eq "remote/manifest.json" -or $_.value -like "remote/*")
    })
  }
  $ign += [pscustomobject]@{ type = "folder"; value = "remote" }
  $ign += [pscustomobject]@{ type = "file";   value = "remote/manifest.json" }
  if ($pc.packOptions.PSObject.Properties.Name -contains "ignore") { $pc.packOptions.ignore = $ign }
  else { $pc.packOptions | Add-Member -NotePropertyName ignore -NotePropertyValue $ign }

  Write-JsonNoBom $pcPath $pc 20
  Step "project.config: include=subpackages, ignore=remote(+manifest), 关闭未使用文件过滤"
}

# ---------- 5) settings：server / remoteBundles / subpackages，固化启动场景 ----------
$settings.assets.subpackages = @($LocalBundles)
if ($RemoteBundle) {
  $settings.assets.server = $CdnBase
  $settings.assets.remoteBundles = @($RemoteBundle)
} else {
  $settings.assets.server = ""
  $settings.assets.remoteBundles = @()
  Step "settings.assets.server 置空、remoteBundles=[]（无远程包）"
}

$launchSceneValue = "db://assets/scene.scene"
if ($settings.launch -and ($settings.launch.PSObject.Properties.Name -contains "launchScene")) {
  $settings.launch.launchScene = $launchSceneValue
} elseif ($settings.PSObject.Properties.Name -contains "launchScene") {
  $settings.launchScene = $launchSceneValue
} else {
  Step "警告: 未找到 launch.launchScene 字段，跳过启动场景固化（请确认已是 scene.scene）"
}
Write-JsonNoBom $settingsPath $settings 30
if ($RemoteBundle) { Step "settings.assets.server=$CdnBase" } else { Step "settings.assets.server=''（本地分包口径）" }
Step "settings.assets.remoteBundles=[$RemoteBundle] subpackages=[$($LocalBundles -join ',')]"

# ---------- 6) 体积统计 ----------
$allFiles = Get-ChildItem $WechatDir -Recurse -File -Force
$subBytes = ($allFiles | Where-Object { $_.FullName -like (Join-Path $subRoot "*") } | Measure-Object Length -Sum).Sum
$remoteBytesInPkg = ($allFiles | Where-Object { $_.FullName -like (Join-Path $remoteRoot "*") } | Measure-Object Length -Sum).Sum
$mainBytes = ($allFiles |
  Where-Object { $_.FullName -notlike (Join-Path $subRoot "*") -and $_.FullName -notlike (Join-Path $remoteRoot "*") } |
  Measure-Object Length -Sum).Sum
Write-Host ""
Step ("微信主包(不含分包/remote) {0:N2} MB" -f ($mainBytes/1MB))
Step ("本地分包合计 {0:N2} MB" -f ($subBytes/1MB))
Step ("remote 源(被 ignore，不进包) {0:N2} MB" -f ($remoteBytesInPkg/1MB))
Step "完成。CDN 上传目录: $remoteRoot  ->  $CdnBase"
