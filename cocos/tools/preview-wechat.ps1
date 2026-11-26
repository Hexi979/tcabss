# 用配置文件构建微信小游戏并出预览码（Windows / PowerShell）
# 用法：pwsh -File G:\Xcx\cocos\tools\preview-wechat.ps1

$ErrorActionPreference = 'Stop'

$Creator   = 'D:\RuanJian\CocosCreator\3.8.8\CocosCreator.exe'
$Project   = 'G:\Xcx\cocos\EscapeAbss'
$BuildCfg  = 'G:\Xcx\cocos\buildcfg-wechat.json'
$DevTool   = 'D:\RuanJian\微信web开发者工具\cli.bat'   # 微信开发者工具路径
$BuildOut  = Join-Path $Project 'build\wechatgame'
$QrOut     = 'G:\Xcx\cocos\preview-qr.png'

if (-not (Test-Path $Creator)) { throw "Cocos Creator 不存在: $Creator" }
if (-not (Test-Path $DevTool)) { throw "微信开发者工具不存在: $DevTool" }

# 1) 构建（debug=false，release 模式；引擎模块已在 settings/v2/packages/engine.json 裁剪为纯 2D）
& $Creator --project $Project --build "configPath=$($BuildCfg -replace '\\','/')"

if (-not (Test-Path (Join-Path $BuildOut 'game.json'))) {
    throw "构建失败：$BuildOut\game.json 不存在"
}

# 2) 生成预览二维码（需微信开发者工具已登录且服务端口已开启）
& $DevTool islogin
& $DevTool preview --project $BuildOut --qr-format image --qr-output $QrOut

Write-Host "构建产物: $BuildOut"
Write-Host "预览二维码: $QrOut"
