$ErrorActionPreference = 'Stop'
$Project = 'G:\Xcx\cocos\EscapeAbss'
$Cocos = 'D:\RuanJian\CocosCreator\3.8.8\CocosCreator.exe'
$PackScript = 'G:\Xcx\pack-wechat-subpackages.ps1'
$LogDir = Join-Path $Project 'temp'
$Log = Join-Path $LogDir 'cli-v13.log'
if (-not (Test-Path -LiteralPath $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }

function Write-Step([string]$Message) {
    $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
    Add-Content -LiteralPath $Log -Value $line -Encoding UTF8
    Write-Host $line
}

Set-Content -LiteralPath $Log -Value "=== v13 build start ===" -Encoding UTF8
Write-Step "Cocos build start"
# CocosCreator.exe 是 GUI 启动器；通过既有 cmd 批处理调用，避免 PowerShell 提前关闭重定向管道导致 EPIPE。
& cmd.exe /c "G:\Xcx\build-wechat-cli.bat"
$buildExit = $LASTEXITCODE
Write-Step "Cocos build exit=$buildExit"
$builderLog = Get-ChildItem (Join-Path $Project 'temp\builder\log') -Filter 'wechatgame*.log' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($builderLog) {
    Write-Step "builder log: $($builderLog.FullName) lastWrite=$($builderLog.LastWriteTime)"
    Get-Content $builderLog.FullName -Tail 20 | ForEach-Object { Add-Content -LiteralPath $Log -Value $_ -Encoding UTF8 }
}
if ($buildExit -ne 0) { exit $buildExit }
if (-not $builderLog -or $builderLog.LastWriteTime -lt (Get-Date).AddMinutes(-2)) {
    throw 'Cocos builder did not finish recently; see temp/cli-admin.log and temp/builder/log'
}

Write-Step "Pack wechat subpackages"
& pwsh -NoProfile -ExecutionPolicy Bypass -File $PackScript
$packExit = $LASTEXITCODE
Write-Step "Pack exit=$packExit"
if ($packExit -ne 0) { exit $packExit }

$GameDir = Join-Path $Project 'build\wechatgame'
foreach ($name in @('art-main','art-p1','art-p2','art-remote')) {
    $config = Join-Path $GameDir "subpackages\$name\config.json"
    if (-not (Test-Path -LiteralPath $config)) {
        throw "missing $config"
    }
}
$gameJson = Get-Content (Join-Path $GameDir 'game.json') -Raw | ConvertFrom-Json
if ($gameJson.subpackages.Count -ne 4) { throw "game.json subpackages count=$($gameJson.subpackages.Count)" }
$settings = Get-Content (Join-Path $GameDir 'src\settings.json') -Raw | ConvertFrom-Json
if ($settings.launch.launchScene -ne 'db://assets/scene.scene') { throw 'launch scene mismatch' }
Write-Step "Verify passed: 4 subpackages and correct launch scene"

$mainSize = (Get-ChildItem $GameDir -Recurse -File -Force | Where-Object { $_.FullName -notlike (Join-Path $GameDir 'subpackages*') } | Measure-Object Length -Sum).Sum
$subSize = (Get-ChildItem (Join-Path $GameDir 'subpackages') -Recurse -File -Force | Measure-Object Length -Sum).Sum
Write-Step ("Main={0:N2} MB Subpackages={1:N2} MB" -f ($mainSize/1MB), ($subSize/1MB))
Write-Step "=== v13 build done ==="
