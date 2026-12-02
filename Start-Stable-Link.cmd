@echo off
cd /d "%~dp0"
if exist "%~dp0private\runtime\tools\node24\node.exe" (
  "%~dp0private\runtime\tools\node24\node.exe" "scripts\stable-link.mjs"
) else (
  node "scripts\stable-link.mjs"
)
