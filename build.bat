
@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

title SmartWarehouse - Build

echo ========================================
echo       SmartWarehouse EXE Builder
echo ========================================
echo.

echo [1/4] Checking required files...

if not exist ".venv_win\Scripts\python.exe" goto error
if not exist "server\run_server.py" goto error

if not exist "desktop\assets\warehouse_icon.ico" goto error
if not exist "desktop\electron-builder.json" goto error

if not exist "desktop\node_modules\.bin\electron-builder.cmd" goto error

echo.
echo [2/4] Building Android APK...
if not defined JAVA_HOME goto error
if not defined ANDROID_HOME set "ANDROID_HOME=%ANDROID_SDK_ROOT%"
if not defined ANDROID_HOME goto error
set "ANDROID_SDK_ROOT=%ANDROID_HOME%"
if not exist "%JAVA_HOME%\bin\java.exe" goto error
if not exist "%ANDROID_HOME%\platform-tools\adb.exe" goto error
set "PATH=%JAVA_HOME%\bin;%PATH%"
if not exist "platform-tools" mkdir "platform-tools"
xcopy "%ANDROID_HOME%\platform-tools\*" "platform-tools\" /E /I /Y >nul
if errorlevel 1 goto error
".venv_win\Scripts\python.exe" -m pip install pyinstaller
if errorlevel 1 goto error
".venv_win\Scripts\python.exe" server\init_demo_db.py
if errorlevel 1 goto error
powershell -NoProfile -Command "[IO.File]::WriteAllText((Join-Path (Get-Location) 'mobile/local.properties'), ('sdk.dir=' + $env:ANDROID_HOME.Replace('\','/')), (New-Object Text.UTF8Encoding($false)))"
if errorlevel 1 goto error
cd mobile
call gradlew.bat assembleDebug
if errorlevel 1 goto error
cd ..
if not exist "android-apk" mkdir "android-apk"
copy /Y "mobile\app\build\outputs\apk\debug\app-debug.apk" "android-apk\SmartWarehouse.apk"
if errorlevel 1 goto error

echo [3/4] Building Python server...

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
echo [4/4] Building portable application...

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
