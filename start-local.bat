@echo off
title LedgerVoice Khata - Local Server
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing dependencies for first time...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies. Make sure Node.js is installed.
    pause
    exit /b 1
  )
)

if not exist "dist\server.mjs" (
  echo Building app and server bundle for local hosting...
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
set NODE_ENV=production
start "" http://localhost:3000
node dist\server.mjs
pause
