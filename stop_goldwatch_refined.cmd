@echo off
cd /d "%~dp0"
set "GOLDWATCH_PORT=8877"
if exist ".venv\Scripts\python.exe" ".venv\Scripts\python.exe" "goldwatch\app.py" --stop
