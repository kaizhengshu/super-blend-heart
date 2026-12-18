@echo off
cd /d "%~dp0"
node preview.mjs --v4 --browser
if errorlevel 1 pause
