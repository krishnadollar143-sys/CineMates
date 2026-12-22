@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install Node.js 20 or newer first.
  pause
  exit /b 1
)
if not exist .env copy .env.example .env >nul
 echo Starting CineMates...
node server\server.js
pause
