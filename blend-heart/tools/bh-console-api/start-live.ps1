# 控制台 API · 实连 OpenCode（非 stub）
# Console API 将自动启动专用 opencode serve（动态端口，与用户 IDE 实例隔离）
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$blendRoot = Resolve-Path (Join-Path $here "../..")

$env:BH_BATCH_STUB = "0"
Write-Host "BH_BATCH_STUB=0 (实连 · 控制台自管 opencode serve)"
Write-Host "启动后将自动 spawn 专用 OpenCode 客户端（动态端口）"
Write-Host ""

Set-Location $blendRoot
node (Join-Path $here "index.mjs") @args
