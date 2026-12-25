$ErrorActionPreference = 'Continue'
$log = 'G:\Xcx\preview-v4.log'
$qr = 'G:\Xcx\preview-qr-20261223-v4.png'
$proj = 'G:\Xcx\cocos\EscapeAbss\build\wechatgame'
$cli = 'D:\RuanJian\微信web开发者工具\cli.bat'

function Log($m) {
    $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m
    Add-Content -LiteralPath $log -Value $line -Encoding UTF8
}

Set-Content -LiteralPath $log -Value "=== preview v4 start ===" -Encoding UTF8

try {
    $icpDir = 'G:\Xcx\IAA备案材料'
    if (-not (Test-Path -LiteralPath $icpDir)) { New-Item -ItemType Directory -Path $icpDir -Force | Out-Null }
    $icp = Join-Path $icpDir '01-ICP核准承诺书-个人-20261223.jpg'
    if (-not (Test-Path -LiteralPath $icp)) {
        & curl.exe -L --retry 2 -sS -o $icp 'https://aka.doubaocdn.com/s/cXPmpAZaft'
        Log "ICP saved: $icp exists=$(Test-Path -LiteralPath $icp) size=$((Get-Item -LiteralPath $icp -ErrorAction SilentlyContinue).Length)"
    } else {
        Log "ICP already exists: $icp"
    }
} catch { Log "ICP download failed: $($_.Exception.Message)" }

try {
    $gameJs = Join-Path $proj 'game.js'
    & node --check $gameJs 2>&1 | ForEach-Object { Log "node-check: $_" }
    Log "node-check exit=$LASTEXITCODE"
} catch { Log "node-check failed: $($_.Exception.Message)" }

if (Test-Path -LiteralPath $qr) { Remove-Item -LiteralPath $qr -Force }

try {
    Log 'cli quit...'
    & $cli quit 2>&1 | ForEach-Object { Log "quit: $_" }
    Start-Sleep -Seconds 4

    Log 'cli preview...'
    $out = & $cli preview --project $proj --qr-format image --qr-output $qr 2>&1
    $out | ForEach-Object { Log "preview: $_" }
    Log "preview exit=$LASTEXITCODE"
} catch {
    Log "preview exception: $($_.Exception.Message)"
}

Log "QR exists=$(Test-Path -LiteralPath $qr) size=$((Get-Item -LiteralPath $qr -ErrorAction SilentlyContinue).Length)"
Log '=== preview v4 end ==='
