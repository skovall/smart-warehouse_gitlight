@echo off
setlocal
cd /d "%~dp0"
if not defined ANDROID_HOME if defined ANDROID_SDK_ROOT set "ANDROID_HOME=%ANDROID_SDK_ROOT%"
if not defined ANDROID_HOME set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not exist "%ANDROID_HOME%\platform-tools\adb.exe" goto fail
"%ANDROID_HOME%\platform-tools\adb.exe" reverse tcp:8000 tcp:8000
if errorlevel 1 goto fail
echo USB forwarding restored. On phone use http://127.0.0.1:8000 and refresh tasks.
pause
exit /b 0
:fail
echo Check SDK, cable, USB debugging and phone authorization.
pause
exit /b 1
