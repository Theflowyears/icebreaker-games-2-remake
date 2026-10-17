@echo off
chcp 65001 >nul 2>nul
title Icebreaker Games #2 - Local Server (close this window to stop)
cd /d "%~dp0"

echo.
echo   ============================================================
echo      RHODES ISLAND ICEBREAKER GAMES #2
echo      Arknights event remake - LOCAL SERVER
echo   ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   [ERROR] Node.js not found.
  echo   Install the LTS build from https://nodejs.org , then run this file again.
  echo.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set NODEV=%%v
echo   Node.js version: %NODEV%
echo.

echo   Cleaning up a leftover server on port 8899 ...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:"LISTENING" ^| findstr /r /c:":8899 "') do (
  taskkill /f /pid %%p >nul 2>&1
)
ping -n 2 127.0.0.1 >nul 2>nul
echo   done.
echo.

rem ---- Chinese help text lives in an ASCII-named UTF-8 file: a .bat containing
rem ---- non-ASCII bytes is decoded with the console code page (936 on zh-CN), which
rem ---- shreds the script itself. Keep THIS file pure ASCII.
if exist "%~dp0launcher-help.txt" type "%~dp0launcher-help.txt"

echo   Starting local server on port 8899 ...
echo   Close this window to stop the server.
echo.
node server.js 8899

echo.
echo   Server stopped. Press any key to close this window.
pause >nul
