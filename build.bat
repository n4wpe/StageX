@echo off
setlocal enabledelayedexpansion

:: Change directory to script's own folder
cd /d "%~dp0"

echo ========================================================
echo        StageX CS2 GSI Broadcast HUD & Tournament
echo               One-Click Build and Launch
echo ========================================================
echo.

if "%CD:~3%"=="" (
    echo [ERROR] Cannot run npm install directly from a drive root (%CD%^).
    echo Please move StageX into a subfolder like %CD%StageX\ and run build.bat again.
    echo.
    pause
    exit /b 1
)

:: Step 1: Install dependencies
echo [Step 1/3] Installing npm dependencies...
call npm install
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Failed to install npm dependencies.
    echo Please ensure Node.js and npm are installed and accessible in PATH.
    echo.
    pause
    exit /b %ERRORLEVEL%
)
echo [Step 1/3] Dependencies installed successfully.
echo.

:: Step 2: Build the production application
echo [Step 2/3] Building production assets (Vite)...
call npm run build
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Application build failed.
    echo Please check the error output above.
    echo.
    pause
    exit /b %ERRORLEVEL%
)
echo [Step 2/3] Application built successfully.
echo.

:: Step 3: Start the StageX Server
echo [Step 3/3] Starting StageX Server on port 3000...
echo.
echo --------------------------------------------------------
echo  - Broadcast HUD:  http://localhost:3000/hud
echo  - OBS Cutout HUD: http://localhost:3000/hud?obs=true
echo  - Director Panel: http://localhost:3000/director
echo  - CS2 GSI Bridge: http://localhost:3000/gsi
echo --------------------------------------------------------
echo.
call npm start
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] StageX server exited with error code: %ERRORLEVEL%
    echo.
    pause
    exit /b %ERRORLEVEL%
)

endlocal
