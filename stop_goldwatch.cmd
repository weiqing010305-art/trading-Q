@echo off
cd /d "%~dp0"
".venv\Scripts\python.exe" "goldwatch\app.py" --stop
if errorlevel 1 pause
