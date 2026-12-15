@echo off
setlocal
rem 启动一个"调研专用" Chrome：独立 profile + 调试端口。
rem 登录一次后，这个 profile 会一直保留登录态；不碰你的主 Chrome profile。
set "PORT=9333"
set "PROFILE=%~dp0..\chrome-profile"
set "CHROME="

for %%P in (
  "%ProgramFiles%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
  "%LocalAppData%\Google\Chrome\Application\chrome.exe"
) do (
  if not defined CHROME if exist %%P set "CHROME=%%~P"
)

if not defined CHROME (
  echo Chrome not found. Install Chrome or edit this file.
  pause
  exit /b 1
)

echo Starting research Chrome...
echo   profile: %PROFILE%
echo   debug:   http://127.0.0.1:%PORT%
start "" "%CHROME%" --remote-debugging-port=%PORT% --user-data-dir="%PROFILE%" --no-first-run --no-default-browser-check https://www.xiaohongshu.com
echo.
echo Log in once in this window. Keep it open while asking the agent to read pages.
