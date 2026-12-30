@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
call "%~dp0jhh-runtime.cmd"
if errorlevel 1 (pause & exit /b 1)
if /I "%~1"=="--status" (
  "%JHH_NODE%" --max-old-space-size=6144 "%~dp0skills\routemind\scripts\inner-resume.mjs" "%~2" --status
  if errorlevel 1 exit /b 1
  exit /b 0
)
"%JHH_NODE%" --max-old-space-size=6144 "%~dp0skills\routemind\scripts\inner-resume-dialog.mjs" "%~1"
if errorlevel 1 (pause & exit /b 1)
endlocal
