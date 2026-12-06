@echo off
cd /d "%~dp0"
if not exist release\SmartWarehouse.exe (
 echo Run setup.bat and build.bat first.
 pause
 exit /b 1
)
start "" "%~dp0release\SmartWarehouse.exe"
