# Запуск SmartWarehouse V4 (Windows PowerShell)

Распакуйте в новую папку. Все шесть папок проекта находятся непосредственно в корне архива. Откройте PowerShell в распакованном корне.

Сервер:
```powershell
py -3.13 -m venv .venv_win
.\.venv_win\Scripts\python.exe -m pip install -r .\server\requirements.txt
.\.venv_win\Scripts\python.exe -m uvicorn main:app --app-dir server --host 0.0.0.0 --port 8000
```
Десктоп (новое окно, из корня):
```powershell
cd desktop
npm.cmd install
npm.cmd start
```
Android (новое окно, из корня):
```powershell
cd mobile
$env:GRADLE_USER_HOME="D:\Android\Gradle"
$env:JAVA_HOME="D:\Android\jdk17"
.\gradlew.bat assembleDebug
& "D:\Android\Sdk\platform-tools\adb.exe" install -r ".\app\build\outputs\apk\debug\app-debug.apk"
& "D:\Android\Sdk\platform-tools\adb.exe" reverse tcp:8000 tcp:8000
```
Адрес приложения: http://127.0.0.1:8000.

База данных сохранена из предоставленного архива V2; более свежие локальные изменения в неё не входят. Исходные CSV и этикетки не изменены. node_modules, кэши, виртуальные окружения и старые APK исключены; npm.cmd install и сборка APK обязательны. Gradle wrapper включён.

Если npm блокирует Electron: npm.cmd install-scripts approve electron, затем npm.cmd rebuild electron. Если ZIP скачан, но не распакован, распакуйте electron-v35.7.5-win32-x64.zip из %LOCALAPPDATA%\electron\Cache в desktop\node_modules\electron\dist и создайте path.txt в desktop\node_modules\electron со строкой electron.exe (без перевода строки).
