@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Creating a local Python 3.12 environment...
  py -3.12 -m venv .venv
  if errorlevel 1 goto fail
)
".venv\Scripts\python.exe" -c "import fastapi, uvicorn, pandas, pyarrow, MetaTrader5, requests, cryptography, websocket" >nul 2>&1
if errorlevel 1 (
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 goto fail
)
echo Open http://127.0.0.1:8877/ when the server starts.
set "GOLDWATCH_PORT=8877"
".venv\Scripts\python.exe" "goldwatch\app.py" --open
if errorlevel 1 goto fail
exit /b 0
:fail
echo Startup failed. Check the error above.
pause
exit /b 1
