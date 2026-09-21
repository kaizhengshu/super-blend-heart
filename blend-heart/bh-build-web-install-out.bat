@echo off
setlocal
cd /d "%~dp0"

rem Install bh-web dependencies and rebuild frontend.
rem Print each step so no-response is easier to diagnose.

set "ROOT=%~dp0"
echo [INFO] Working directory: %ROOT%

set "NODE=%ROOT%..\.tools\node\node.exe"
if not exist "%NODE%" set "NODE=node"
echo [INFO] node: %NODE%

set "NPM=%ROOT%..\.tools\node\npm.cmd"
if not exist "%NPM%" set "NPM=npm"
echo [INFO] npm: %NPM%
set "NPM_CACHE=%TEMP%\\blend-heart\\npm-cache"

"%NODE%" --version >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js and add it to PATH, or ensure %ROOT%..\.tools\node\node.exe exists.
  exit /b 1
)

if not exist "%NPM%" (
  where npm >nul 2>nul
  if errorlevel 1 (
    echo [ERROR] npm not found. Ensure npm is available.
    exit /b 1
  )
) 

echo [INFO] Installing frontend dependencies...
if not exist "%NPM_CACHE%" mkdir "%NPM_CACHE%"
pushd "bh-web"
"%NPM%" install --cache "%NPM_CACHE%"
set "INSTALL_EXIT=%errorlevel%"
if not "%INSTALL_EXIT%"=="0" (
  echo [ERROR] npm install failed. exit=%INSTALL_EXIT%
  popd
  exit /b %INSTALL_EXIT%
)
popd

echo [INFO] Building frontend...
pushd "bh-web"
"%NODE%" node_modules\vite\bin\vite.js build
set "BUILD_EXIT=%errorlevel%"
if not "%BUILD_EXIT%"=="0" (
  echo [ERROR] Frontend build failed. exit=%BUILD_EXIT%
  popd
  exit /b %BUILD_EXIT%
)
popd

echo [INFO] Frontend build with install OK.
exit /b 0
