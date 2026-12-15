@echo off
cd /d "%~dp0"
".venv\Scripts\python.exe" "goldwatch\app.py" --open
if errorlevel 1 pause
