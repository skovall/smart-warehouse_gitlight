@echo off
cd /d "%~dp0"
if not exist .venv_win\Scripts\python.exe goto setup
if not exist desktop\node_modules\electron\dist\electron.exe goto setup
start "Warehouse server" cmd /c server.bat
powershell -NoProfile -Command "$ok=$false; for($i=0;$i -lt 20;$i++){try{$null=Invoke-RestMethod http://127.0.0.1:8000/state -TimeoutSec 2; $ok=$true; break}catch{Start-Sleep -Seconds 1}}; if(-not $ok){exit 1}"
if errorlevel 1 goto fail
cd desktop
call npm.cmd start
pause
exit /b
:setup
echo Run setup.bat first.
pause
exit /b 1
:fail
echo Server unavailable. Check server window.
pause
