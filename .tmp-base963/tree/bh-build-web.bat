@echo off
setlocal
cd /d "%~dp0"

set "NODE=%~dp0..\.tools\node\node.exe"
if not exist "%NODE%" set "NODE=node"

"%NODE%" --version >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js or add it to PATH.
  echo [ERROR] Expected node at: %~dp0..\.tools\node\node.exe
  exit /b 1
)

echo Building frontend (bh-web/dist)...
pushd "bh-web"
"%NODE%" node_modules\vite\bin\vite.js build
set "BUILD_EXIT=%errorlevel%"
popd

if not "%BUILD_EXIT%"=="0" (
  echo [ERROR] Frontend build failed. See output above.
  exit /b %BUILD_EXIT%
)

echo Frontend build OK.
echo Press Space to close this window.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown') | Out-Null"
exit /b 0
