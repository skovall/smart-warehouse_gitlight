@echo off
setlocal
cd /d "%~dp0"
set "WAREHOUSE_BIND_HOST=0.0.0.0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0show_network.ps1"
call server.bat
