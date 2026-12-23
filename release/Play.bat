@echo off
rem Starts the fleet and opens its page in the browser.
title Fleet
if not exist "%~dp0bin\node.exe" (
  echo Please extract the whole zip first, then start Play.bat from the extracted folder.
  pause
  exit /b 1
)
"%~dp0bin\node.exe" "%~dp0tools\start.js" %*
if errorlevel 1 pause
