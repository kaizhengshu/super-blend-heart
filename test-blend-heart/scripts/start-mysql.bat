@echo off
setlocal
rem 一键说明见各目录 README。本脚本启动本机 MySQL（若未起）+ 两后端需另开窗。
rem 用法（cmd）：
rem   scripts\start-mysql.bat
set "MYSQL_BIN=C:\Program Files\MySQL\MySQL Server 8.4\bin"
set "INI=%~dp0..\..\tools\my.ini"
if not exist "%MYSQL_BIN%\mysqld.exe" (
  echo [ERROR] MySQL not found at %MYSQL_BIN%
  exit /b 1
)
tasklist /fi "imagename eq mysqld.exe" | find /i "mysqld.exe" >nul
if errorlevel 1 (
  start "" "%MYSQL_BIN%\mysqld.exe" --defaults-file="%INI%"
  timeout /t 4 /nobreak >nul
)
"%MYSQL_BIN%\mysql.exe" -uroot --protocol=tcp -P3306 -e "SELECT 'mysql-ok' AS status;"
echo 然后分别运行:
echo   cd test-project/storegoods-test ^&^& mvn spring-boot:run
echo   cd test-project/storestock-test ^&^& mvn spring-boot:run
echo   cd test-project/storeweb-test ^&^& npm run dev
echo 浏览器: http://localhost:5173/

