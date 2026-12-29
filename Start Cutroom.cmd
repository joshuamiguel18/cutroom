@echo off
title Cutroom
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org and try again. & pause & exit /b 1)
echo Starting Cutroom... keep this window open while you edit. Close it to stop.
node server.js --open
pause
