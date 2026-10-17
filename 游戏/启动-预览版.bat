@echo off
chcp 65001 >nul 2>nul
title Icebreaker Games #2 - PREVIEW BUILD (clean, for sharing)
cd /d "%~dp0"

echo.
echo   ============================================================
echo      RHODES ISLAND ICEBREAKER GAMES #2
echo      Arknights event remake - PREVIEW BUILD (?preview=1)
echo      Everything dev / debug is hidden. Engineer mode is OFF.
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

echo   Cleaning up a leftover server on port 8899 ...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:"LISTENING" ^| findstr /r /c:":8899 "') do (
  taskkill /f /pid %%p >nul 2>&1
)
ping -n 2 127.0.0.1 >nul 2>nul
echo   done.
echo.

rem ---- Keep THIS file pure ASCII: a .bat holding non-ASCII bytes is decoded with the
rem ---- console code page (936 on zh-CN) and shreds itself. Chinese text lives in
rem ---- launcher-help.txt (UTF-8).
if exist "%~dp0launcher-help.txt" type "%~dp0launcher-help.txt"

echo   Starting PREVIEW server on port 8899 and opening the clean page ...
echo   Close this window to stop the server.
echo.
node server.js 8899 --preview --open

echo.
echo   Server stopped. Press any key to close this window.
pause >nul
