@echo off
cd /d "%~dp0"
start "" ".venv\Scripts\pythonw.exe" "goldwatch\launch_desktop.py" --chat
