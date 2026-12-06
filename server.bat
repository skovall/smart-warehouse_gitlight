@echo off
cd /d "%~dp0"
if not defined WAREHOUSE_BIND_HOST set "WAREHOUSE_BIND_HOST=127.0.0.1"
.venv_win\Scripts\python.exe -m uvicorn main:app --app-dir server --host %WAREHOUSE_BIND_HOST% --port 8000
pause
