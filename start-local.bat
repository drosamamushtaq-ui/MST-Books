@echo off
title LedgerVoice Khata - Local Server
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing dependencies for first time...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies. Make sure Node.js v22+ is installed.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo Building app for local production hosting...
  call npm run build
  if errorlevel 1 (
    echo Build failed.
    pause
    exit /b 1
  )
)

echo.
echo Starting LedgerVoice Khata on http://localhost:3000
echo Data file: "%~dp0accounting.db"
echo Press Ctrl+C to stop the server.
echo.
start "" http://localhost:3000
call npm start
pause
