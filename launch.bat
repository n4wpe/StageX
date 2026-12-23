@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
TITLE StageX CS2 Broadcast HUD Manager
COLOR 0B
cls

echo ======================================================================
echo                     STAGEX CS2 BROADCAST HUD
echo ======================================================================
echo.

if "%CD:~3%"=="" (
    echo [ERROR] Cannot run npm install directly from a drive root (%CD%^).
    echo Please move StageX into a subfolder like %CD%StageX\ and run launch.bat again.
    echo.
    pause
    exit /b 1
)

REM Check if node_modules exists
if not exist "node_modules\.bin\vite.cmd" (
    echo [INFO] Dependencies not found. Running npm install...
    call npm install
    if !errorlevel! neq 0 (
        echo [ERROR] npm install failed ^(exit code !errorlevel!^). Please verify your Node.js installation.
        pause
        exit /b 1
    )
    echo [OK] Dependencies installed successfully.
) else (
    echo [OK] node_modules detected. Skipping npm install.
)

echo.
echo ======================================================================
echo STARTING STAGEX GSI RELAY & WEBSERVER ON http://127.0.0.1:3000...
echo ======================================================================
echo.
echo  - Director Control Panel : http://127.0.0.1:3000/
echo  - OBS Browser Source     : http://127.0.0.1:3000/hud?obs=true
echo  - Standalone Minimap     : http://127.0.0.1:3000/minimap
echo  - Live Spectate View     : http://127.0.0.1:3000/live
echo.
echo Press Ctrl+C at any time to terminate the server.
echo ======================================================================
echo.

REM Open Director Control Panel in default browser after 2 seconds
start "" http://127.0.0.1:3000/

REM Start the server (dev script runs tsx server/gsi-server.ts --port=3000 --dev)
npm run dev
pause
