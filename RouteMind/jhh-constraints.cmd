@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
set "JHH_SCRIPT=%~dp0skills\routemind\scripts\agent.mjs"
set "JHH_PROJECT=%~1"
set "JHH_CONFIG=%~2"
powershell.exe -NoProfile -STA -Command "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms; function Select-JhhInputFile($file,$title,$filter){ if($file){return (Get-Item -LiteralPath $file).FullName}; $dialog=New-Object System.Windows.Forms.OpenFileDialog; try{$dialog.Title=$title; $dialog.Filter=$filter; if($dialog.ShowDialog() -eq 'OK'){return $dialog.FileName}}finally{$dialog.Dispose()}}; $board=Select-JhhInputFile $env:JHH_PROJECT '1 / 2  选择原始断路工程，仅在副本中试算' 'EasyEDA Pro (*.eprj3, *.epcb2)|*.eprj3;*.epcb2'; if(!$board){exit 0}; $config=Select-JhhInputFile $env:JHH_CONFIG '2 / 2  选择从复核页面导出的布线条件' 'jhh (*.json)|*.json'; if(!$config){exit 0}; $out=Join-Path ([System.IO.Path]::GetTempPath()) ('jhh-manual-'+[guid]::NewGuid().ToString('N')); node $env:JHH_SCRIPT $board --draft --connect-only --constraints $config --out $out; $code=$LASTEXITCODE; $page=Join-Path $out 'index.html'; if(Test-Path -LiteralPath $page){Invoke-Item -LiteralPath $page}; exit $code"
if errorlevel 1 pause
endlocal
