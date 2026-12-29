@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
call "%~dp0jhh-runtime.cmd"
if errorlevel 1 (pause & exit /b 1)
set "JHH_SELECTION=%~dp0skills\routemind\scripts\selection.mjs"
powershell.exe -NoProfile -STA -Command "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $OutputEncoding=[Console]::OutputEncoding; $s=& $env:JHH_NODE $env:JHH_SELECTION --list; if($LASTEXITCODE -ne 0){exit 1}; $windows=@($s | ConvertFrom-Json | ForEach-Object {$_}); if(!$windows.Count){throw '请先在嘉立创专业版打开 PCB，在画布中选中 1 至 32 个直线段或过孔。'}; $i=0; if($windows.Count -gt 1){for($j=0;$j -lt $windows.Count;$j++){Write-Host ($j+1) $windows[$j].label}; $n=Read-Host '请输入对应的窗口序号，回车退出'; if(!$n){exit 0}; if($n -notmatch '^[0-9]+$' -or [int]$n -lt 1 -or [int]$n -gt $windows.Count){throw '窗口序号无效'}; $i=[int]$n-1}; Write-Host '正在只读检查选区，请暂时保持图页和选区不变。'; $page=& $env:JHH_NODE $env:JHH_SELECTION --session $windows[$i].id; if($LASTEXITCODE -ne 0){exit 1}; if(!(Test-Path -LiteralPath $page -PathType Leaf) -or [IO.Path]::GetFileName($page) -ne 'index.html'){throw '没有生成预期报告'}; Write-Host $page; Invoke-Item -LiteralPath $page"
if errorlevel 1 pause
endlocal
