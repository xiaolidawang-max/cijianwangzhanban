@echo off
setlocal
chcp 65001 >nul
set "PYTHONUTF8=1"
cd /d "%~dp0"

echo 正在生成增强词库、精简语音清单并打包可分发离线 ZIP ...
echo.

set "PY_CMD="
py -3 -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
if not errorlevel 1 (
  set "PY_CMD=py -3"
) else (
  python -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>nul
  if not errorlevel 1 set "PY_CMD=python"
)

if "%PY_CMD%"=="" (
  echo [错误] 未检测到 Python 3.10+，请先安装 Python 3 后再运行此脚本。
  echo （提示：若仅开启了 Windows 应用商店 Python 占位符，请从 python.org 安装正式版。）
  pause
  exit /b 1
)

%PY_CMD% scripts\build-offline.py --zip
if errorlevel 1 (
  echo.
  echo [失败] 打包失败，请检查上方报错信息。
  pause
  exit /b 1
)

echo.
%PY_CMD% scripts\build-offline.py --check
if errorlevel 1 (
  echo.
  echo [警告] 离线包已生成，但质量门禁存在未通过项，请检查上方日志。
  pause
  exit /b 1
)

echo.
echo [完成] 可分发离线包位于：dist\词间-雅思词汇真经-离线版.zip
echo 解压后双击 index.html 即可完全离线使用全部功能。
pause
