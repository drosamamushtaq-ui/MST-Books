@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
set "APP_DIR=%cd%"
set "SERVICE_NAME=LedgerVoiceKhata"

:: Check Administrator privileges
net session >nul 2>&1
if errorlevel 1 (
  echo ERROR: Please right-click install-nssm-service.bat and choose "Run as administrator".
  pause
  exit /b 1
)

:: Locate nssm.exe
set "NSSM_EXE="
if exist "%APP_DIR%\nssm.exe" set "NSSM_EXE=%APP_DIR%\nssm.exe"
if not defined NSSM_EXE (
  for /f "delims=" %%I in ('where nssm 2^>nul') do (
    if not defined NSSM_EXE set "NSSM_EXE=%%I"
  )
)
if not defined NSSM_EXE (
  echo ERROR: nssm.exe not found in PATH or "%APP_DIR%".
  echo Download NSSM from https://nssm.cc/download and place nssm.exe in PATH or this folder.
  pause
  exit /b 1
)

:: Locate node.exe
set "NODE_EXE="
for /f "delims=" %%I in ('where node 2^>nul') do (
  if not defined NODE_EXE set "NODE_EXE=%%I"
)
if not defined NODE_EXE (
  echo ERROR: node.exe not found. Install Node.js LTS from https://nodejs.org/
  pause
  exit /b 1
)

echo App folder: %APP_DIR%
echo Node binary: %NODE_EXE%
echo NSSM binary: %NSSM_EXE%
echo.

if not exist "node_modules" (
  echo Installing npm dependencies...
  call npm install
  if errorlevel 1 (
    echo ERROR: npm install failed.
    pause
    exit /b 1
  )
)

echo Building frontend and dist\server.mjs...
call npm run build
if errorlevel 1 (
  echo ERROR: npm run build failed.
  pause
  exit /b 1
)

if not exist "logs" mkdir "logs"

:: Remove existing service if already installed
"%NSSM_EXE%" stop "%SERVICE_NAME%" >nul 2>&1
"%NSSM_EXE%" remove "%SERVICE_NAME%" confirm >nul 2>&1

echo Installing Windows service "%SERVICE_NAME%"...
"%NSSM_EXE%" install "%SERVICE_NAME%" "%NODE_EXE%" "dist\server.mjs"
"%NSSM_EXE%" set "%SERVICE_NAME%" AppDirectory "%APP_DIR%"
"%NSSM_EXE%" set "%SERVICE_NAME%" DisplayName "LedgerVoice Khata"
"%NSSM_EXE%" set "%SERVICE_NAME%" Description "Local Khata Accounting Web App on http://localhost:3000"
"%NSSM_EXE%" set "%SERVICE_NAME%" Start SERVICE_AUTO_START
"%NSSM_EXE%" set "%SERVICE_NAME%" AppEnvironmentExtra "NODE_ENV=production" "PORT=3000"
"%NSSM_EXE%" set "%SERVICE_NAME%" AppStdout "%APP_DIR%\logs\service-out.log"
"%NSSM_EXE%" set "%SERVICE_NAME%" AppStderr "%APP_DIR%\logs\service-err.log"
"%NSSM_EXE%" set "%SERVICE_NAME%" AppRotateFiles 1
"%NSSM_EXE%" set "%SERVICE_NAME%" AppRotateBytes 1048576

echo Starting "%SERVICE_NAME%"...
"%NSSM_EXE%" start "%SERVICE_NAME%"
if errorlevel 1 (
  echo WARNING: Service failed to start. Check "%APP_DIR%\logs\service-err.log".
  pause
  exit /b 1
)

echo.
echo SUCCESS! "%SERVICE_NAME%" is now running permanently at http://localhost:3000
echo Logs: "%APP_DIR%\logs\service-out.log" and service-err.log
pause
