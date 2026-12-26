@echo off
rem Bam dup de chay Moi Toi tren may nay. Dong cua so nay la tat web.
cd /d "%~dp0"
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:8600/app"
".venv\Scripts\python.exe" -m moi_toi serve
pause
