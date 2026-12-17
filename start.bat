@echo off
rem Start the spell-check engine server (Windows).
rem Uses node.exe in this folder if present (offline package), otherwise the installed Node.js.
cd /d "%~dp0"
if "%PORT%"=="" set PORT=8090
if exist "%~dp0node.exe" (
  "%~dp0node.exe" server\server.js
) else (
  node server\server.js
)
pause
