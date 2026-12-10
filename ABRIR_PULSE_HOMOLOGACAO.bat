@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 tools\pulse_preview.py
) else (
  python tools\pulse_preview.py
)
if errorlevel 1 echo Falha ao iniciar. Verifique se Python 3 esta instalado.
pause
