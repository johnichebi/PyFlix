@echo off
setlocal
cd /d "%~dp0"
set "PYFLIX_DATA=%LOCALAPPDATA%\PyFlix"
if not exist "%PYFLIX_DATA%\logs" mkdir "%PYFLIX_DATA%\logs" >nul 2>&1
set "PYFLIX_LOG=%PYFLIX_DATA%\logs\startup.log"
echo [%date% %time%] Development startup requested.>>"%PYFLIX_LOG%"

set "PYFLIX_BACKEND_RUNNING=0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://127.0.0.1:8000/health; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 set "PYFLIX_BACKEND_RUNNING=1"

set "PYFLIX_PACKAGED_BACKEND=%~dp0backend\pyflix-backend.exe"
if exist "%PYFLIX_PACKAGED_BACKEND%" (
    if "%PYFLIX_BACKEND_RUNNING%"=="1" (
        "%PYFLIX_PACKAGED_BACKEND%" --ensure-services
    ) else (
        "%PYFLIX_PACKAGED_BACKEND%" --startup
    )
    exit /b %errorlevel%
)

set "PYFLIX_PYTHON=python"
python -c "import fastapi" >nul 2>&1
if errorlevel 1 (
    py -3.11 -c "import fastapi" >nul 2>&1
    if errorlevel 1 (
        echo [%date% %time%] Python 3.11 or the FastAPI requirements are unavailable.>>"%PYFLIX_LOG%"
        exit /b 1
    )
    set "PYFLIX_PYTHON=py -3.11"
)

if "%PYFLIX_BACKEND_RUNNING%"=="1" (
    %PYFLIX_PYTHON% -m scripts.pyflix_runtime --ensure-services >>"%PYFLIX_LOG%" 2>&1
) else (
    %PYFLIX_PYTHON% -m scripts.pyflix_runtime --startup >>"%PYFLIX_LOG%" 2>&1
)
exit /b %errorlevel%
