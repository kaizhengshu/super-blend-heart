# 一键说明见各目录 README。本脚本启动本机 MySQL（若未起）+ 两后端需另开窗。
# 用法（PowerShell）：
#   .\scripts\start-mysql.ps1

$ErrorActionPreference = "Stop"
$mysqlBin = "C:\Program Files\MySQL\MySQL Server 8.4\bin"
$ini = Join-Path $PSScriptRoot "..\..\tools\my.ini" | Resolve-Path
if (-not (Get-Process mysqld -ErrorAction SilentlyContinue)) {
  Start-Process -FilePath "$mysqlBin\mysqld.exe" -ArgumentList "--defaults-file=$ini" -WindowStyle Hidden
  Start-Sleep -Seconds 4
}
& "$mysqlBin\mysql.exe" -uroot --protocol=tcp -P3306 -e "SELECT 'mysql-ok' AS status;"
Write-Host "然后分别运行:"
Write-Host "  cd test-project/mallstock && mvn spring-boot:run"
Write-Host "  cd test-project/mallgoods && mvn spring-boot:run"
Write-Host "  cd test-project/mall-admin && npm run dev"
Write-Host "浏览器: http://localhost:5173/"
