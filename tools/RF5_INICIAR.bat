@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
title Credvix RF5.1 - Conferencia de documentos
echo RF5.1 - OCR integrado. Nao acessa o DNA nem altera o robo.
set "PY=.rf5_venv\Scripts\python.exe"
set "PYTHONUTF8=1"
set "PIP_DISABLE_PIP_VERSION_CHECK=1"
if exist "%PY%" goto :dependencias
echo [1/3] Preparando ambiente isolado...
py -3.12 -c "import sys" >nul 2>&1
if not errorlevel 1 (
  py -3.12 -m venv .rf5_venv
  if errorlevel 1 goto :falha_python
  goto :dependencias
)
python -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>&1
if not errorlevel 1 (
  python -m venv .rf5_venv
  if errorlevel 1 goto :falha_python
  goto :dependencias
)
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" >nul 2>&1
if errorlevel 1 goto :falha_python
py -3 -m venv .rf5_venv
if errorlevel 1 goto :falha_python
:dependencias
echo [2/3] Conferindo bibliotecas do auxiliar...
"%PY%" -m pip install --only-binary=:all: --quiet -r rf5_requirements.txt
if errorlevel 1 goto :falha_pip
echo [3/3] Testando leitura local antes do login...
if /i "%~1"=="--testar-ocr" goto :teste
"%PY%" -u rf5_enriquecer.py --assistido --loop
if errorlevel 1 goto :falha
pause
exit /b 0
:teste
"%PY%" -u rf5_enriquecer.py --testar-ocr
exit /b %errorlevel%
:falha_python
echo Nao foi possivel criar o ambiente. Confira se o Python 3.12 de 64 bits esta instalado e se a pasta permite gravacao.
goto :falha
:falha_pip
echo Nao foi possivel instalar as bibliotecas. Confira a internet e o Python 3.12 de 64 bits. Nao e preciso instalar o Tesseract.
:falha
if /i "%~1"=="--testar-ocr" exit /b 1
pause
exit /b 1
