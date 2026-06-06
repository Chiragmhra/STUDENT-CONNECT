@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Virtual environment not found at .venv\Scripts\python.exe
    echo Please create it first: python -m venv .venv
    pause
    exit /b 1
)

echo Using Python: .venv\Scripts\python.exe
".venv\Scripts\python.exe" -m pip show flask >nul 2>nul
if errorlevel 1 (
    echo Flask not found in venv. Installing...
    ".venv\Scripts\python.exe" -m pip install flask
    if errorlevel 1 (
        echo [ERROR] Failed to install Flask.
        pause
        exit /b 1
    )
)

echo Starting backend server on http://127.0.0.1:5000
".venv\Scripts\python.exe" app.py
endlocal
