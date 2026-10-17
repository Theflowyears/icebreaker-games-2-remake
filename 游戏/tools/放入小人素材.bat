@echo off
chcp 65001 >nul
title 放入小人素材
setlocal enabledelayedexpansion
cd /d "%~dp0.."

echo.
echo   ============================================
echo      促融共竞 #2  -  Q版小人素材归位
echo   ============================================
echo.
echo   请先在 SuperSpineViewer 里把动画导成 PNG 序列，
echo   每个动画一个子文件夹（Idle / Attack / Skill）。
echo.
set /p UNIT=  请输入单位 id（例如 char_103_angel）:
if "%UNIT%"=="" ( echo   [错误] 未输入 id & pause & exit /b 1 )
set /p SRC=  请输入导出目录（例如 D:\ak\out\char_103_angel）:
if "%SRC%"=="" ( echo   [错误] 未输入目录 & pause & exit /b 1 )
if not exist "%SRC%" ( echo   [错误] 目录不存在: %SRC% & pause & exit /b 1 )

set DEST=assets\chibi\%UNIT%
if not exist "%DEST%" mkdir "%DEST%"

set FOUND=0
for /d %%D in ("%SRC%\*") do (
  set NAME=%%~nxD
  echo.
  echo   处理动画: !NAME!
  if not exist "%DEST%\!NAME!" mkdir "%DEST%\!NAME!"
  set CNT=0
  for %%F in ("%%D\*.png") do (
    copy /y "%%F" "%DEST%\!NAME!\" >nul
    set /a CNT+=1
  )
  echo     已拷贝 !CNT! 帧
  set /a FOUND+=1
)

if "%FOUND%"=="0" (
  echo.
  echo   [提示] 没在 %SRC% 下找到子文件夹。
  echo          请确认导出结构是  %SRC%\Idle\*.png  这种。
)

echo.
echo   ============================================
echo   归位完成：%DEST%
echo   现在告诉我「素材放好了」，我会执行导入。
echo   ============================================
echo.
pause
