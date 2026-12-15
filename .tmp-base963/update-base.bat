@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
rem ============================================================
rem  blend-heart 底座发布包引导脚本（三种用法）
rem   1) 老项目更新：双击运行，自动检测 D:\super-blend-heart\blend-heart
rem   2) 无项目新建：双击运行，D 盘无底座时自动从零创建（含 Node 运行时）
rem   3) 已有控制台「离线升级」的机器：直接用页面即可，无需本脚本
rem  高级：update-base.bat <目标目录> [--fresh|--trust-base|--dry-run|--no-restart]
rem ============================================================

echo ============================================================
echo  blend-heart 底座升级 / 安装脚本
echo ============================================================

if not exist "%~dp0bh-release.json" (
  echo [ERROR] 当前目录缺少 bh-release.json。
  echo         请先「右键 → 全部解压缩」完整解压本 zip，再进入解压后的文件夹运行本脚本。
  echo         不要直接在 zip 压缩包内双击运行。
  pause
  exit /b 1
)

set "TARGET=%~1"
if "%TARGET%"=="" set "TARGET=D:\super-blend-heart\blend-heart"

set "IS_NEW="
if exist "%TARGET%\registry\packs.yaml" if exist "%TARGET%\AGENTS.md" goto :have_base
set "IS_NEW=1"
echo [检测] %TARGET% 不存在或不是底座，将「从零新建」。
goto :checked

:have_base
echo [检测] 发现已有底座 %TARGET%，执行「增量升级」（保留本地工具与配置）。

:checked
if not exist "%~dp0tools\bh-base-update\apply-update.mjs" (
  echo [ERROR] 解压不完整：缺少 tools\bh-base-update\apply-update.mjs。
  echo         请用资源管理器右键「全部解压缩」完整解压本 zip 后再运行。
  pause
  exit /b 1
)

set "NODE=%~dp0runtime\node\node.exe"
if not exist "%NODE%" set "NODE=%TARGET%\..\.tools\node\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" --version >nul 2>nul
if not errorlevel 1 goto :node_done

rem 找不到 Node：尝试从包内 node.zip 解压（tar，Windows 10+ 自带；不依赖 PowerShell）
if not exist "%~dp0runtime\node.zip" goto :node_fail
echo [准备] 解压包内 Node 运行时...
if exist "%~dp0runtime\node" rmdir /s /q "%~dp0runtime\node"
tar -xf "%~dp0runtime\node.zip" -C "%~dp0runtime" >nul 2>nul
if exist "%~dp0runtime\node\node.exe" goto :node_ready
if not exist "%~dp0runtime\node\node.exe" goto :node_fail

:node_ready
set "NODE=%~dp0runtime\node\node.exe"
goto :node_done

:node_fail
echo [ERROR] 找不到 Node.js。
echo         若本包为精简升级包且目标机器无 Node：请改用 bh-base-<版本>-full.zip（全量包），
echo         或在目标机器安装 Node.js 后重试。
pause
exit /b 1

:node_done

if defined IS_NEW goto :fresh
"%NODE%" "%~dp0tools\bh-base-update\apply-update.mjs" --package "%~dp0." --target "%TARGET%" --allow-restart %1 %2 %3 %4 %5
set "EC=%ERRORLEVEL%"
goto :done

:fresh
echo [步骤 1/3] 从零创建底座 %TARGET% ...
if not exist "%TARGET%" mkdir "%TARGET%"
"%NODE%" "%~dp0tools\bh-base-update\apply-update.mjs" --package "%~dp0." --target "%TARGET%" --fresh --no-restart %1 %2 %3 %4 %5
set "EC=%ERRORLEVEL%"
if not "%EC%"=="0" (
  echo [ERROR] 新建失败（退出码 %EC%）
  pause
  exit /b %EC%
)
echo [步骤 2/3] 安装 Node 运行时 + 构建前端 ...
if exist "%~dp0runtime\node\node.exe" (
  if not exist "%TARGET%\..\.tools\node\node.exe" (
    if not exist "%TARGET%\..\.tools\node" mkdir "%TARGET%\..\.tools\node"
    xcopy /E /I /Y "%~dp0runtime\node" "%TARGET%\..\.tools\node" >nul
  )
)
if exist "%TARGET%\bh-web\node_modules\vite\bin\vite.js" (
  echo [构建] 构建前端 bh-web/dist（约 1 分钟）...
  pushd "%TARGET%\bh-web"
  "%NODE%" node_modules\vite\bin\vite.js build
  popd
) else (
  echo [提示] bh-web\node_modules 缺失，已跳过前端构建。
  echo         请从其他机器拷贝 bh-web\node_modules 后，在底座目录运行 bh-build-web.bat。
)
if not exist "%TARGET%\config\project_map.md" if exist "%TARGET%\config\project_map.example.md" (
  copy /Y "%TARGET%\config\project_map.example.md" "%TARGET%\config\project_map.md" >nul
)
echo [步骤 3/3] 全新底座已就绪：%TARGET%
set "EC=0"

:done
echo.
echo 退出码 %EC%（0=完成 2=有冲突需人工 3=已最新 4=合并完成但重建/重启失败 1=错误）
pause
exit /b %EC%
