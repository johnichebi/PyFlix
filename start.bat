@echo off
setlocal
cd /d "%~dp0"
set "PYFLIX_DATA=%LOCALAPPDATA%\PyFlix"
if not exist "%PYFLIX_DATA%" mkdir "%PYFLIX_DATA%" >nul 2>&1
set "PYFLIX_LOG=%PYFLIX_DATA%\startup.log"
echo [%date% %time%] Starting PyFlix local services.>>"%PYFLIX_LOG%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:8000/openapi.json; exit 0 } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 set "PYFLIX_BACKEND_RUNNING=1"

set "PYFLIX_PACKAGED_BACKEND=%~dp0backend\pyflix-backend.exe"
if exist "%PYFLIX_PACKAGED_BACKEND%" goto packaged_runtime

set "PYFLIX_PYTHON=python"
python -c "import fastapi" >nul 2>&1
if errorlevel 1 (
    py -3.11 -c "import fastapi" >nul 2>&1
    if errorlevel 1 (
        echo [%date% %time%] FastAPI is unavailable. Install Python 3.11 and app requirements.>>"%PYFLIX_LOG%"
        exit /b 1
    )
    set "PYFLIX_PYTHON=py -3.11"
)

rem Start Jackett quietly if it is not already responding.
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:9117/UI/Dashboard; exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 if exist "C:\ProgramData\Jackett\JackettConsole.exe" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath 'C:\ProgramData\Jackett\JackettConsole.exe' -WindowStyle Hidden" >nul 2>&1
)

rem Provision PyFlix's isolated qBittorrent profile and discover Jackett's key.
%PYFLIX_PYTHON% scripts\bootstrap_local_services.py >>"%PYFLIX_LOG%" 2>&1
if errorlevel 1 (
    echo [%date% %time%] Automatic local credential setup failed.>>"%PYFLIX_LOG%"
    exit /b 1
)

rem Start qBittorrent with its PyFlix-only profile, minimized to the tray.
if exist "C:\Program Files\qBittorrent\qbittorrent.exe" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$qbitProfile=Join-Path $env:LOCALAPPDATA 'PyFlix\qBittorrent-profile'; $argument='--profile=' + [char]34 + $qbitProfile + [char]34; Start-Process -FilePath 'C:\Program Files\qBittorrent\qbittorrent.exe' -ArgumentList $argument -WindowStyle Hidden" >nul 2>&1
)

if defined PYFLIX_BACKEND_RUNNING exit /b 0

%PYFLIX_PYTHON% -m app.main >>"%PYFLIX_LOG%" 2>&1
exit /b %errorlevel%

:packaged_runtime
rem Start Jackett quietly if it is not already responding.
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:9117/UI/Dashboard; exit 0 } catch { exit 1 }" >nul 2>&1
if errorlevel 1 if exist "C:\ProgramData\Jackett\JackettConsole.exe" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath 'C:\ProgramData\Jackett\JackettConsole.exe' -WindowStyle Hidden" >nul 2>&1
)

if defined PYFLIX_BACKEND_RUNNING exit /b 0

"%PYFLIX_PACKAGED_BACKEND%" --bootstrap >>"%PYFLIX_LOG%" 2>&1
if errorlevel 1 (
    echo [%date% %time%] Automatic local credential setup failed.>>"%PYFLIX_LOG%"
    exit /b 1
)

if exist "C:\Program Files\qBittorrent\qbittorrent.exe" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$qbitProfile=Join-Path $env:LOCALAPPDATA 'PyFlix\qBittorrent-profile'; $argument='--profile=' + [char]34 + $qbitProfile + [char]34; Start-Process -FilePath 'C:\Program Files\qBittorrent\qbittorrent.exe' -ArgumentList $argument -WindowStyle Hidden" >nul 2>&1
)

"%PYFLIX_PACKAGED_BACKEND%" --serve >>"%PYFLIX_LOG%" 2>&1
