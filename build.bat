
@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

title SmartWarehouse - Build

echo ========================================
echo       SmartWarehouse EXE Builder
echo ========================================
echo.

echo [1/3] Checking required files...

if not exist ".venv_win\Scripts\python.exe" goto error
if not exist "server\run_server.py" goto error
if not exist "server\warehouse_v2.db" goto error
if not exist "desktop\assets\warehouse_icon.ico" goto error
if not exist "desktop\electron-builder.json" goto error
if not exist "platform-tools\adb.exe" goto error
if not exist "desktop\node_modules\.bin\electron-builder.cmd" goto error

echo.
echo [2/3] Building Python server...

".venv_win\Scripts\python.exe" -m PyInstaller ^
    --noconfirm ^
    --onedir ^
    --noconsole ^
    --name warehouse-server ^
    --collect-all uvicorn ^
    --collect-all fastapi ^
    --collect-all pydantic ^
    server\run_server.py

if errorlevel 1 goto error

echo.
echo [3/3] Building portable application...

cd desktop

call npx --no-install electron-builder --config electron-builder.json --win portable --x64

if errorlevel 1 goto error

cd ..

if not exist "release\SmartWarehouse.exe" goto error

echo.
echo ========================================
echo          BUILD SUCCESSFUL
echo ========================================
echo.
echo File: release\SmartWarehouse.exe
echo.

explorer "%~dp0release"

pause
exit /b 0

:error
echo.
echo ========================================
echo             BUILD FAILED
echo ========================================
echo.
echo Check required files and errors above.
pause
exit /b 1
