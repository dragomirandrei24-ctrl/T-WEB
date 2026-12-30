@echo off
cd /d "%~dp0.."
node scripts/start-all.js
if %ERRORLEVEL% NEQ 0 pause
