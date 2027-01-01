@echo off
cd /d "%~dp0"
node dist\mirror.js
if errorlevel 1 pause
