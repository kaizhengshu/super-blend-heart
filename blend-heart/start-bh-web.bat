@echo off
setlocal
cd /d "%~dp0"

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

echo Starting console API (live mode)...
start "blend-heart console" /min "%NODE%" tools\bh-console-api\index.mjs --port 8787

echo Waiting for console to be ready...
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
echo Opening console at http://127.0.0.1:8787
start "" http://127.0.0.1:8787

where opencode >nul 2>nul
if errorlevel 1 (
  echo.
  echo [WARN] opencode not found. The console is running at http://127.0.0.1:8787,
  echo        but the OpenCode TUI was not started.
  echo        Install OpenCode and add it to PATH, then run `opencode` in this directory.
  pause
  exit /b 0
)

echo Starting OpenCode TUI...
opencode

echo.
echo OpenCode TUI exited. The console API is still running in the "blend-heart console" window.
pause
exit /b 0
