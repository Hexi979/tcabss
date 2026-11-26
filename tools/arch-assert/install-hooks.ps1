# 安装《逃出 Abss》提交前架构断言（T12）
#   .\tools\arch-assert\install-hooks.ps1              # 安装（git config core.hooksPath）
#   .\tools\arch-assert\install-hooks.ps1 -Remove      # 卸载（恢复默认 .git/hooks）
#   .\tools\arch-assert\install-hooks.ps1 -SelfTest    # 装完立刻跑 fixture 自测 + 全量断言
param(
  [switch]$Remove,
  [switch]$SelfTest,
  [string]$RepoRoot = ''
)

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if ([string]::IsNullOrWhiteSpace($RepoRoot)) {
  # tools\arch-assert → 上两级就是仓库根
  $RepoRoot = Split-Path -Parent (Split-Path -Parent $scriptDir)
}
Set-Location $RepoRoot

function Assert-GitRepo {
  git rev-parse --git-dir 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Write-Host "✖ 这里还不是 git 仓库：$RepoRoot" -ForegroundColor Red
    Write-Host "  先执行 git init，或把 -RepoRoot 指向真正的仓库根" -ForegroundColor Yellow
    exit 2
  }
}

Assert-GitRepo

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "✖ 找不到 node，钩子无法运行" -ForegroundColor Red
  exit 2
}
Write-Host ("node " + (node --version) + " · " + (git --version)) -ForegroundColor DarkGray

if ($Remove) {
  git config --unset core.hooksPath 2>$null
  Write-Host "✔ 已卸载 core.hooksPath，钩子不再生效" -ForegroundColor Green
  exit 0
}

# 钩子文件必须是 LF 且可执行位（Windows 上 git 靠 shebang + sh 执行）
git config core.hooksPath 'tools/arch-assert/hooks'
Write-Host "✔ 已挂载钩子：core.hooksPath = tools/arch-assert/hooks" -ForegroundColor Green
Write-Host "  钩子文件：tools/arch-assert/hooks/pre-commit（A1 静态扫描 + A2 依赖图 + A3 假平台 200 局）"

$check = Join-Path $scriptDir 'check.mjs'
if (-not (Test-Path $check)) { Write-Host "✖ 缺少 check.mjs" -ForegroundColor Red; exit 2 }

if ($SelfTest) {
  Write-Host "`n—— fixture 自测 ——"
  & node (Join-Path $scriptDir 'selftest.mjs')
  if ($LASTEXITCODE -ne 0) { Write-Host "✖ fixture 自测失败" -ForegroundColor Red; exit 1 }
  Write-Host "`n—— 真实仓库全量断言 ——"
  & node $check --root $RepoRoot
  if ($LASTEXITCODE -ne 0) { Write-Host "✖ 当前代码就过不了断言，先修再提交" -ForegroundColor Red; exit 1 }
  Write-Host "✔ 自测 + 全量断言通过" -ForegroundColor Green
}
