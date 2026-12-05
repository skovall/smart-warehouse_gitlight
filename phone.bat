@echo off
setlocal
cd /d "%~dp0"
if not defined ANDROID_HOME if defined ANDROID_SDK_ROOT set "ANDROID_HOME=%ANDROID_SDK_ROOT%"
if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not defined ANDROID_HOME set /p "ANDROID_HOME=Android SDK folder (without quotes): "
if not exist "%ANDROID_HOME%\platform-tools\adb.exe" goto fail
if not exist "%ANDROID_HOME%\platforms\android-35\android.jar" goto fail
if not defined JAVA_HOME if exist "%ProgramFiles%\Android\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
if not defined JAVA_HOME set /p "JAVA_HOME=JDK 17 folder (without quotes): "
if not exist "%JAVA_HOME%\bin\java.exe" goto fail
set "ANDROID_SDK_ROOT=%ANDROID_HOME%"
cd mobile
call gradlew.bat assembleDebug
if errorlevel 1 goto fail
"%ANDROID_HOME%\platform-tools\adb.exe" devices
"%ANDROID_HOME%\platform-tools\adb.exe" install -r app\build\outputs\apk\debug\app-debug.apk
if errorlevel 1 goto fail
"%ANDROID_HOME%\platform-tools\adb.exe" reverse tcp:8000 tcp:8000
if errorlevel 1 goto fail
echo Open app: http://127.0.0.1:8000
pause
exit /b 0
:fail
echo Check SDK 35, JDK, USB debugging and build output.
pause
exit /b 1
