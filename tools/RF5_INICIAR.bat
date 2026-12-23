@echo off
setlocal
cd /d "%~dp0"
title Credvix RF5 - Metadados independentes
echo RF5 - Nao acessa o DNA nem altera o robo existente.
where python >nul 2>&1
if errorlevel 1 (
  echo Python 3.12 nao encontrado. Instale o Python antes de continuar.
  pause
  exit /b 1
)
set "OCR=tesseract"
where tesseract >nul 2>&1
if errorlevel 1 (
  if exist "%ProgramFiles%\Tesseract-OCR\tesseract.exe" (
    set "OCR=%ProgramFiles%\Tesseract-OCR\tesseract.exe"
  ) else (
    echo Tesseract OCR nao encontrado. Instale o Tesseract OCR e execute novamente.
    pause
    exit /b 1
  )
)
if not exist ".rf5_venv\Scripts\python.exe" (
  python -m venv .rf5_venv
  if errorlevel 1 goto :fail
)
".rf5_venv\Scripts\python.exe" -m pip install -r rf5_requirements.txt
if errorlevel 1 goto :fail
set /p "XLSX=Arraste a planilha original para esta janela e pressione Enter: "
set "XLSX=%XLSX:"=%"
if not exist "%XLSX%" goto :fail
".rf5_venv\Scripts\python.exe" rf5_enriquecer.py "%XLSX%" --ocr "%OCR%" --loop
pause
exit /b 0
:fail
echo Nao foi possivel iniciar. Confira os requisitos e o caminho da planilha.
pause
exit /b 1
