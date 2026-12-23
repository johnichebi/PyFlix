@echo off
echo Starting Scallywag...

echo Starting Jackett...
start "" "C:\ProgramData\Jackett\JackettConsole.exe"
timeout /t 3 /nobreak >nul

echo Starting qBittorrent...
start "" "C:\Program Files\qBittorrent\qbittorrent.exe"
timeout /t 2 /nobreak >nul

echo Starting backend...
cd /d "%~dp0"
set "PYFLIX_PYTHON=python"
python -c "import fastapi" >nul 2>&1
if errorlevel 1 (
    py -3.11 -c "import fastapi" >nul 2>&1
    if errorlevel 1 (
        echo FastAPI is not installed for Python. Install the backend requirements with:
        echo   py -m pip install -r app/requirements.txt
        pause
        exit /b 1
    )
    set "PYFLIX_PYTHON=py -3.11"
)
%PYFLIX_PYTHON% -m app.main

pause
