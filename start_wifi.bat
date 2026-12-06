@echo off
setlocal
cd /d "%~dp0"
set "WAREHOUSE_BIND_HOST=0.0.0.0"
echo Wi-Fi mode. Stop the previous server before launching this mode.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0show_network.ps1"
call start.bat
