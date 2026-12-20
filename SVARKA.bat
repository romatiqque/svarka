@echo off
rem SVARKA — запуск одним двойным кликом. Нужен Node.js 22.5+.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Не найден Node.js. Установите Node.js 22.5 или новее: https://nodejs.org
  echo.
  pause
  exit /b 1
)
node server.js
if errorlevel 1 pause
