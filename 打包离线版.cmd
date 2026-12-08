@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"

echo 正在生成增强词库、精简语音清单并打包可分发离线 ZIP ...
echo.

where python >nul 2>nul
if %errorlevel%==0 (
  python scripts\build-offline.py --zip
  goto :done
)

where py >nul 2>nul
if %errorlevel%==0 (
  py -3 scripts\build-offline.py --zip
  goto :done
)

echo [错误] 未检测到 Python 3，请先安装 Python 3 后再运行此脚本。
pause
exit /b 1

:done
if errorlevel 1 (
  echo.
  echo 打包失败，请检查上方报错信息。
  pause
  exit /b 1
)

echo.
echo 完成！可分发离线包位于：dist\词间-雅思词汇真经-离线版.zip
echo 解压后双击 index.html 即可完全离线使用全部功能。
pause
