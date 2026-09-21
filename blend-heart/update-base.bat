@echo off
setlocal
cd /d "%~dp0"

rem ============================================================
rem  blend-heart 底座更新入口（同事端）
rem  用法: update-base.bat --package <zip或发布目录> [--target <底座目录>] [--fresh|--trust-base|--dry-run|--no-restart]
rem  示例: update-base.bat --package D:\share\bh-base-0.9.1.zip
rem ============================================================

rem Use the bundled Node if present, otherwise fall back to node on PATH.
set "NODE=%~dp0..\.tools\node\node.exe"
if not exist "%NODE%" set "NODE=node"

"%NODE%" --version >nul 2>nul
if errorlevel 1 (
  echo [ERROR] 找不到 Node.js。请安装 Node.js 并加入 PATH，
  echo         或在 ..\.tools\node\node.exe 放置 Node。
  pause
  exit /b 1
)

"%NODE%" "%~dp0tools\bh-base-update\apply-update.mjs" %*
set "EC=%ERRORLEVEL%"
echo.
echo 退出码 %EC%（0=完成 2=有冲突需人工 3=已最新 4=合并完成但重建/重启失败 1=错误）
pause
exit /b %EC%
