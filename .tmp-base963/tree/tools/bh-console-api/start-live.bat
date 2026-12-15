@echo off
setlocal
rem 控制台 API · 实连 OpenCode（非 stub），等价原 start-live.ps1（不依赖 PowerShell）
cd /d "%~dp0..\.."
set BH_BATCH_STUB=0
node "%~dp0index.mjs" %*
