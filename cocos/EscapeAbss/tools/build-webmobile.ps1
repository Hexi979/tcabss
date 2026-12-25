<#
  一键构建 web-mobile 并做图集/体积校验。
  用法： pwsh -File tools/build-webmobile.ps1
         pwsh -File tools/build-webmobile.ps1 -Clean       # 先清空 build/web-mobile
  关键：packAutoAtlas=true 必须带，否则自动图集不生效（碎图照旧单独出包）。
#>
param(
    [switch]$Clean,
    [string]$ProjectRoot = (Split-Path $PSScriptRoot -Parent),
    [string]$CreatorExe = "C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe"
)

$buildDir = Join-Path $ProjectRoot "build\web-mobile"
if ($Clean -and (Test-Path $buildDir)) { Remove-Item $buildDir -Recurse -Force }

$log = Join-Path $ProjectRoot "build-webmobile.log"
& $CreatorExe --project $ProjectRoot --build "platform=web-mobile;debug=true;packAutoAtlas=true" 2>&1 |
    Tee-Object -FilePath $log | Out-Null

$assets = Join-Path $buildDir "assets"
if (-not (Test-Path $assets)) { Write-Error "构建失败，见 $log"; exit 1 }

foreach ($b in @("main", "p1", "p2", "remote")) {
    $d = Join-Path $assets $b
    if (-not (Test-Path $d)) { continue }
    $png = Get-ChildItem $d -Recurse -Filter *.png -File
    $texKb = [math]::Round((($png | Measure-Object Length -Sum).Sum) / 1KB)
    $allKb = [math]::Round(((Get-ChildItem $d -Recurse -File | Measure-Object Length -Sum).Sum) / 1KB)
    "{0,-7} 贴图 {1,3} 张 {2,7} KB   合计 {3,7} KB" -f $b, $png.Count, $texKb, $allKb
}
Write-Host "日志：$log"
