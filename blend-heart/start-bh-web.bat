@echo off
setlocal
cd /d "%~dp0"

echo.
echo ==========================================
echo Blend-Heart Console Starter
echo Working directory: %CD%
echo ==========================================

rem Use the bundled Node if present, otherwise fall back to node on PATH.
set "NODE=%~dp0..\.tools\node\node.exe"
if not exist "%NODE%" set "NODE=node"

"%NODE%" --version >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js and add it to PATH,
  echo         or make sure the bundled Node exists at:
  echo         %~dp0..\.tools\node\node.exe
  pause
  exit /b 1
)

set BH_BATCH_STUB=0

echo [1/5] Stopping existing console on port 8787 (if any)...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":8787" ^| findstr "LISTENING"') do (
  taskkill /F /T /PID %%p >nul 2>nul && echo        stopped old PID %%p
)
timeout /t 1 /nobreak >nul

echo [2/5] Starting console API (live mode)...
start "blend-heart console" /min "%NODE%" tools\bh-console-api\index.mjs --port 8787

echo [3/5] Waiting for console to be ready...
set /a tries=0
:waitloop
if %tries% geq 30 (
  echo [ERROR] Console API did not become ready within 30s. Check the "blend-heart console" window log.
  pause
  exit /b 1
)
"%NODE%" -e "fetch('http://127.0.0.1:8787/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >nul 2>nul
if not errorlevel 1 goto ready
set /a tries+=1
timeout /t 1 /nobreak >nul
goto waitloop

:ready
echo [OK] Console API is ready.
echo [4/5] Opening console at http://127.0.0.1:8787
start "" http://127.0.0.1:8787

where opencode >nul 2>nul
if errorlevel 1 (
  echo.
  echo [WARN] opencode not found. The console is running at http://127.0.0.1:8787,
  echo        but the OpenCode TUI was not started.
  echo        Install OpenCode and add it to PATH, then run `node tools\bh-opencode.mjs` in this directory.
  echo.
  echo [DONE] Backend started in background. Close this window when done.
  pause
  exit /b 0
)

echo.
echo [5/5] Starting OpenCode TUI ...
"%NODE%" tools\bh-opencode.mjs

echo.
echo [INFO] OpenCode TUI exited. The console API is still running in the "blend-heart console" window.
echo [DONE] You can keep this window open or close it safely.
pause
exit /b 0
