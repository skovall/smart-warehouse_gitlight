@echo off
cd /d "%~dp0"
.venv_win\Scripts\python.exe -m uvicorn main:app --app-dir server --host 127.0.0.1 --port 8000
pause
