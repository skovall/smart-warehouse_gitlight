@echo off
setlocal
cd /d "%~dp0"
py -3.13 --version || goto fail
call npm.cmd --version || goto fail
if not exist .venv_win\Scripts\python.exe py -3.13 -m venv .venv_win
if errorlevel 1 goto fail
.venv_win\Scripts\python.exe -m pip install -r server\requirements.txt
if errorlevel 1 goto fail
cd desktop
call npm.cmd install
if errorlevel 1 goto fail
if not exist node_modules\electron\dist\electron.exe node node_modules\electron\install.js
if not exist node_modules\electron\dist\electron.exe powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0electron-repair.ps1"
if not exist node_modules\electron\dist\electron.exe goto fail
if not exist node_modules\electron\path.txt echo electron.exe>node_modules\electron\path.txt
echo Setup complete. Run start.bat.
pause
exit /b 0
:fail
echo Setup failed. See START_HERE.md.
pause
exit /b 1
