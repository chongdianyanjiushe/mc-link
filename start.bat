@echo off
chcp 65001 >nul
cd /d "%~dp0"
title MCLink
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  未找到 Node.js，请先安装 Node.js 18 或更高版本：
  echo  https://nodejs.org/
  echo.
  pause
  exit /b 1
)
node server.js
pause
