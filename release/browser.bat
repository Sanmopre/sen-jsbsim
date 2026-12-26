@echo off
rem Starts the fleet without its own window, and opens its page in the browser. Closing this window stops the fleet.
title Fleet
set ELECTRON_RUN_AS_NODE=1
"%~dp0..\app\Fleet.exe" "%~dp0..\app\resources\app\start.js" %*
if errorlevel 1 pause
