@echo off
setlocal DisableDelayedExpansion
set "JHH_OUTPUT_CONFIG=%~dp0.jhh-output.local"
chcp 65001 >nul
call "%~dp0jhh-runtime.cmd"
if errorlevel 1 (pause & exit /b 1)
set "JHH_SCRIPT=%~dp0skills\routemind\scripts\agent.mjs"
set "JHH_PROJECT=%~1"
set "JHH_CONFIG=%~2"
powershell.exe -NoProfile -STA -Command "$ErrorActionPreference='Stop'; if(Test-Path -LiteralPath $env:JHH_OUTPUT_CONFIG){$base=[IO.File]::ReadAllText($env:JHH_OUTPUT_CONFIG).Trim(); if($base -ceq './runs'){$base=Join-Path ([IO.Path]::GetDirectoryName($env:JHH_OUTPUT_CONFIG)) 'runs'}; if(![IO.Path]::IsPathRooted($base) -or ![IO.Directory]::Exists($base)){throw '请检查 .jhh-output.local 中的输出目录'}}else{$base=[IO.Path]::GetTempPath()}; Add-Type -AssemblyName System.Windows.Forms; function Select-JhhInputFile($file,$title,$filter){ if($file){return (Get-Item -LiteralPath $file).FullName}; $dialog=New-Object System.Windows.Forms.OpenFileDialog; try{$dialog.Title=$title; $dialog.Filter=$filter; if($dialog.ShowDialog() -eq 'OK'){return $dialog.FileName}}finally{$dialog.Dispose()}}; $board=Select-JhhInputFile $env:JHH_PROJECT '1 / 2  选择原始断路工程，仅在副本中试算' 'EasyEDA Pro (*.eprj3, *.epcb2)|*.eprj3;*.epcb2'; if(!$board){exit 0}; $config=Select-JhhInputFile $env:JHH_CONFIG '2 / 2  选择从复核页面导出的布线条件' 'jhh (*.json)|*.json'; if(!$config){exit 0}; $out=Join-Path $base ('jhh-manual-'+[guid]::NewGuid().ToString('N')); & $env:JHH_NODE $env:JHH_SCRIPT $board --draft --connect-only --constraints $config --out $out; $code=$LASTEXITCODE; $page=Join-Path $out 'index.html'; if(Test-Path -LiteralPath $page){Invoke-Item -LiteralPath $page}; exit $code"
if errorlevel 1 pause
endlocal
