@echo off
cd /d "%~dp0"
node preview.mjs --browser
if errorlevel 1 pause
