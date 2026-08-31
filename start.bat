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
python -m app.main

pause