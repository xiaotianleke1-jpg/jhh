@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
call "%~dp0jhh-runtime.cmd"
if errorlevel 1 (pause & exit /b 1)
if /I "%~1"=="--help" (
  "%JHH_NODE%" "%~dp0skills\routemind\scripts\inner-diff-dialog.mjs" --help
  if errorlevel 1 exit /b 1
  exit /b 0
)
"%JHH_NODE%" --max-old-space-size=6144 "%~dp0skills\routemind\scripts\inner-diff-dialog.mjs"
if errorlevel 1 (pause & exit /b 1)
endlocal
