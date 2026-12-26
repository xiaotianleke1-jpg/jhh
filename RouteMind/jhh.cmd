@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
set "JHH_INPUT=%~1"
set "JHH_SCRIPT=%~dp0skills\routemind\scripts\agent.mjs"
powershell.exe -NoProfile -STA -Command "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms; $file=$env:JHH_INPUT; if(!$file){$pick=New-Object System.Windows.Forms.OpenFileDialog; $pick.Title='jhh · 选择嘉立创工程或 PCB'; $pick.Filter='EasyEDA Pro (*.eprj3, *.epcb2)|*.eprj3;*.epcb2'; if($pick.ShowDialog() -ne 'OK'){exit 0}; $file=$pick.FileName}; $file=(Get-Item -LiteralPath $file).FullName; $out=Join-Path ([System.IO.Path]::GetTempPath()) ('jhh-'+[guid]::NewGuid().ToString('N')); $mode=[System.Windows.Forms.MessageBox]::Show('要在独立副本中尝试修复吗？选择“是”会试修并复检，选择“否”仅检查。原工程不会被改写。','jhh',[System.Windows.Forms.MessageBoxButtons]::YesNoCancel,[System.Windows.Forms.MessageBoxIcon]::Question,[System.Windows.Forms.MessageBoxDefaultButton]::Button2); if($mode -eq 'Cancel'){exit 0}; $extra=@(); if($mode -eq 'Yes'){$extra=@('--trial'); $pour=[System.Windows.Forms.MessageBox]::Show('若补线后没有飞线，是否再用独立副本重铺铜区并重新检查？这会额外打开两个离线工程。','jhh',[System.Windows.Forms.MessageBoxButtons]::YesNo,[System.Windows.Forms.MessageBoxIcon]::Question,[System.Windows.Forms.MessageBoxDefaultButton]::Button2); if($pour -eq 'Yes'){$extra+='--repour'}}; node $env:JHH_SCRIPT $file --out $out @extra; $code=$LASTEXITCODE; $page=Join-Path $out 'index.html'; if(Test-Path -LiteralPath $page){Invoke-Item -LiteralPath $page}; exit $code"
if errorlevel 1 pause
endlocal
