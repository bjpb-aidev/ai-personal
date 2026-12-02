@echo off
rem Builds release\My-Compass-Setup-<version>.exe (same as: npm run package). Output is also written to build-installer.log.
cd /d "%~dp0"
call npm run package > build-installer.log 2>&1
echo Exit code %ERRORLEVEL% >> build-installer.log
type build-installer.log
echo.
echo Done. You can close this window.
pause
