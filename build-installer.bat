@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title StageX HUD - Windows Installer Builder

echo.
echo ============================================================================
echo   StageX HUD - Windows Setup.exe + Chinese Setup Guide Builder
echo ============================================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed on this machine.
  echo         Install Node.js 22+ from https://nodejs.org/ and run this again.
  pause
  exit /b 1
)

if not exist "node_modules\electron" (
  echo [1/4] Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
) else (
  echo [1/4] Dependencies already installed.
)

echo.
echo [2/4] Building frontend, GSI server bundle, and Windows Setup.exe...
call npm run electron:build:win
if errorlevel 1 (
  echo [ERROR] Electron Windows build failed.
  pause
  exit /b 1
)

echo.
echo [3/4] Copying Chinese Beginner Setup Guide PDF next to the installer...
if exist "public\docs\StageX-Setup-Guide-ZH.pdf" (
  copy /Y "public\docs\StageX-Setup-Guide-ZH.pdf" "release\StageX-Setup-Guide-ZH.pdf" >nul
  echo       Copied: release\StageX-Setup-Guide-ZH.pdf
) else (
  echo [WARN] public\docs\StageX-Setup-Guide-ZH.pdf not found.
  echo        Run "npm run build:docs:zh" to generate it.
)

echo.
echo [4/4] Done! Send BOTH files inside "release\" to your friend:
echo       - StageX-HUD-Setup-1.0.0.exe
echo       - StageX-Setup-Guide-ZH.pdf
echo.
if exist "release" (
  explorer "release"
)
pause
