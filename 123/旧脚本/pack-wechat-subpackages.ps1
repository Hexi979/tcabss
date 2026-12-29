# 将 Cocos 微信构建产物中的 art-* bundle 转为微信小游戏分包（复刻 2026-11-29 upload-0147 结构）。
# 用法: pwsh -File pack-wechat-subpackages.ps1 [-WechatDir <path>] [-ExcludedDir <path>]
param(
  [string]$WechatDir = "G:\Xcx\cocos\EscapeAbss\build\wechatgame",
  [string]$ExcludedDir = "G:\Xcx\cocos\EscapeAbss\build\_excluded_bundles_20261223",
  [string[]]$Bundles = @("art-main","art-p1","art-p2","art-remote")
)

$ErrorActionPreference = "Stop"
function Write-Step($m){ Write-Host "[pack] $m" }

# 1) 恢复之前临时移出的 bundle
foreach($b in $Bundles){
  $src = Join-Path $ExcludedDir $b
  $dst = Join-Path (Join-Path $WechatDir "assets") $b
  if((Test-Path $src) -and -not (Test-Path $dst)){
    Move-Item -LiteralPath $src -Destination $dst -Force
    Write-Step "恢复 $b"
  }
}

# 2) 备份 game.json / settings.json（必须在微信工程目录之外，避免被上传进主包）
$bakRoot = Join-Path (Split-Path $WechatDir -Parent) "_pack_backups"
$bak = Join-Path $bakRoot ("pack_" + (Get-Date -Format "yyyyMMdd-HHmmss"))
New-Item -ItemType Directory -Force -Path $bak | Out-Null
Copy-Item (Join-Path $WechatDir "game.json") $bak -Force -ErrorAction SilentlyContinue
$settingsPath = Join-Path $WechatDir "src\settings.json"
Copy-Item $settingsPath $bak -Force -ErrorAction SilentlyContinue
Write-Step "已备份到 $bak"

# 3) 移动 bundle 到 subpackages/<name>，并写微信分包占位入口
$subRoot = Join-Path $WechatDir "subpackages"
New-Item -ItemType Directory -Force -Path $subRoot | Out-Null
# 微信 wx.loadSubpackage 成功后只执行分包根目录的 game.js；必须由它执行 index.js，
# 让 SystemJS 注册 virtual:///prerequisite-imports/<bundle>，否则引擎会报
# "Unable to instantiate virtual:///prerequisite-imports/<bundle> from undefined"。
$entrySource = "require('./index.js');`r`n"
foreach($b in $Bundles){
  $from = Join-Path (Join-Path $WechatDir "assets") $b
  $to   = Join-Path $subRoot $b
  if(Test-Path $from){
    if(Test-Path $to){ Remove-Item $to -Recurse -Force }
    Move-Item -LiteralPath $from -Destination $to -Force
    Write-Step "移动 $b -> subpackages/$b"
  } elseif(-not (Test-Path $to)) {
    throw "找不到 bundle 源: $b"
  }
  # 命令行构建可能生成 config.<hash>.json / index.<hash>.js，但 settings.bundleVers 为空。
  # 统一补一份无版本号入口，避免引擎按 config.json 读取时真机文件不存在。
  if(-not (Test-Path (Join-Path $to "config.json"))){
    $versionedConfig = Get-ChildItem -LiteralPath $to -Filter "config.*.json" -File | Select-Object -First 1
    if($versionedConfig){
      Copy-Item -LiteralPath $versionedConfig.FullName -Destination (Join-Path $to "config.json") -Force
      Write-Step "补齐无版本 config.json：$b <- $($versionedConfig.Name)"
    }
  }
  if(-not (Test-Path (Join-Path $to "index.js"))){
    $versionedIndex = Get-ChildItem -LiteralPath $to -Filter "index.*.js" -File | Select-Object -First 1
    if($versionedIndex){
      Copy-Item -LiteralPath $versionedIndex.FullName -Destination (Join-Path $to "index.js") -Force
      Write-Step "补齐无版本 index.js：$b <- $($versionedIndex.Name)"
    }
  }
  if(-not (Test-Path (Join-Path $to "index.js"))){
    throw "分包 $b 缺少 index.js，无法注册 prerequisite-imports"
  }
  $entry = Join-Path $to "game.js"
  [System.IO.File]::WriteAllText($entry, $entrySource, (New-Object System.Text.UTF8Encoding($false)))
  Write-Step "写入分包入口 game.js：$b -> require('./index.js')"
}

# 3.1) 显式关闭微信开发者工具“过滤无依赖文件”，Cocos 分包资源由运行时动态读取，静态扫描可能误删。
$projectConfigPath = Join-Path $WechatDir "project.config.json"
if(Test-Path $projectConfigPath){
  $projectConfig = Get-Content $projectConfigPath -Raw | ConvertFrom-Json
  if(-not $projectConfig.setting){
    $projectConfig | Add-Member -NotePropertyName setting -NotePropertyValue ([pscustomobject]@{})
  }
  foreach($flag in @("ignoreUploadUnusedFiles","ignoreDevUnusedFiles")){
    if($projectConfig.setting.PSObject.Properties.Name -contains $flag){
      $projectConfig.setting.$flag = $false
    } else {
      $projectConfig.setting | Add-Member -NotePropertyName $flag -NotePropertyValue $false
    }
  }
  # 预览/上传时微信开发者工具会按静态依赖过滤“无依赖文件”；分包资源由 Cocos 运行时按 config.json 动态读取，
  # 容易被误删。官方建议用 packOptions.include 强制带上整个 subpackages 目录。
  if(-not $projectConfig.packOptions){
    $projectConfig | Add-Member -NotePropertyName packOptions -NotePropertyValue ([pscustomobject]@{})
  }
  $includeRule = [pscustomobject]@{ type = "folder"; value = "subpackages" }
  if($projectConfig.packOptions.PSObject.Properties.Name -contains "include"){
    $existing = @($projectConfig.packOptions.include | Where-Object { -not ($_.type -eq "folder" -and $_.value -eq "subpackages") })
    $projectConfig.packOptions.include = @($existing + $includeRule)
  } else {
    $projectConfig.packOptions | Add-Member -NotePropertyName include -NotePropertyValue @($includeRule)
  }
  $projectOut = $projectConfig | ConvertTo-Json -Depth 20 -Compress
  [System.IO.File]::WriteAllText($projectConfigPath, $projectOut, (New-Object System.Text.UTF8Encoding($false)))
  Write-Step "project.config.json 已关闭未使用文件过滤，并 packOptions.include=subpackages"
}

# 4) game.json 声明分包（root 带 subpackages/ 前缀，与 upload-0147 一致）
$gameJsonPath = Join-Path $WechatDir "game.json"
$game = Get-Content $gameJsonPath -Raw | ConvertFrom-Json
$subs = $Bundles | ForEach-Object { [pscustomobject]@{ name = $_; root = "subpackages/$_" } }
if($game.PSObject.Properties.Name -contains "subpackages"){
  $game.subpackages = $subs
} else {
  $game | Add-Member -NotePropertyName subpackages -NotePropertyValue $subs
}
$gameOut = $game | ConvertTo-Json -Depth 20
[System.IO.File]::WriteAllText($gameJsonPath, $gameOut, (New-Object System.Text.UTF8Encoding($false)))
Write-Step "game.json 已写入 $($Bundles.Count) 个分包"

# 5) settings.json: subpackages 名字数组；art-remote 本次按本地分包处理（不依赖 CDN）
$settings = Get-Content $settingsPath -Raw | ConvertFrom-Json
$settings.assets.subpackages = $Bundles
$settings.assets.remoteBundles = @()
$settings.assets.server = ""
# 命令行构建可能沿用编辑器当前打开的空模板 scene-001；正式包必须启动含 GameEntry 的 scene.scene。
$launchSceneValue = "db://assets/scene.scene"
if ($settings.launch -and ($settings.launch.PSObject.Properties.Name -contains "launchScene")) {
  $settings.launch.launchScene = $launchSceneValue
} elseif ($settings.PSObject.Properties.Name -contains "launchScene") {
  $settings.launchScene = $launchSceneValue
} elseif ($settings.assets -and ($settings.assets.PSObject.Properties.Name -contains "launchScene")) {
  $settings.assets.launchScene = $launchSceneValue
} else {
  throw "settings.json 中未找到 launchScene 字段，无法固化启动场景"
}
$setOut = $settings | ConvertTo-Json -Depth 30
[System.IO.File]::WriteAllText($settingsPath, $setOut, (New-Object System.Text.UTF8Encoding($false)))
Write-Step "settings.json subpackages=$($Bundles -join ',')"

# 6) 统计主包（不含 subpackages）体积
$mainFiles = Get-ChildItem $WechatDir -Recurse -File -Force | Where-Object { $_.FullName -notlike (Join-Path $subRoot "*") }
$mainMB = ($mainFiles | Measure-Object Length -Sum).Sum/1MB
$subMB  = (Get-ChildItem $subRoot -Recurse -File -Force | Measure-Object Length -Sum).Sum/1MB
Write-Step ("主包(不含分包) {0:N2} MB / 分包合计 {1:N2} MB" -f $mainMB,$subMB)
