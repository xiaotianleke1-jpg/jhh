@echo off
setlocal DisableDelayedExpansion
set "JHH_OUTPUT_CONFIG=%~dp0.jhh-output.local"
chcp 65001 >nul
call "%~dp0jhh-runtime.cmd"
if errorlevel 1 (pause & exit /b 1)
set "JHH_INPUT=%~1"
set "JHH_SCRIPT=%~dp0skills\routemind\scripts\agent.mjs"
powershell.exe -NoProfile -STA -Command "$ErrorActionPreference='Stop'; if(Test-Path -LiteralPath $env:JHH_OUTPUT_CONFIG){$base=[IO.File]::ReadAllText($env:JHH_OUTPUT_CONFIG).Trim(); if($base -ceq './runs'){$base=Join-Path ([IO.Path]::GetDirectoryName($env:JHH_OUTPUT_CONFIG)) 'runs'}; if(![IO.Path]::IsPathRooted($base) -or ![IO.Directory]::Exists($base)){throw '请检查 .jhh-output.local 中的输出目录'}}else{$base=[IO.Path]::GetTempPath()}; Add-Type -AssemblyName System.Windows.Forms; $file=$env:JHH_INPUT; if(!$file){$pick=New-Object System.Windows.Forms.OpenFileDialog; $pick.Title='jhh · 连续试算 · 选择嘉立创目录工程或 PCB'; $pick.Filter='EasyEDA Pro (*.eprj3, *.epcb2)|*.eprj3;*.epcb2'; if($pick.ShowDialog() -ne 'OK'){exit 0}; $file=$pick.FileName}; $file=(Get-Item -LiteralPath $file).FullName; $out=Join-Path $base ('jhh-draft-'+[guid]::NewGuid().ToString('N')); $prompt='仅在独立副本中自动试算。根据现有连接，可能恢复芯片位置、排列电阻、连线或补地孔。每轮会重铺并重开。'+[Environment]::NewLine+[Environment]::NewLine+'是否还要尝试移动过孔与调整邻线？'+[Environment]::NewLine+'是 = 包含移孔，最多四轮'+[Environment]::NewLine+'否 = 只修复连接'+[Environment]::NewLine+'取消 = 退出'; $mode=[System.Windows.Forms.MessageBox]::Show($prompt,'jhh · 选择试算范围',[System.Windows.Forms.MessageBoxButtons]::YesNoCancel,[System.Windows.Forms.MessageBoxIcon]::Question,[System.Windows.Forms.MessageBoxDefaultButton]::Button3); if($mode -eq 'Cancel'){exit 0}; $extra=@(); if($mode -eq 'No'){$extra=@('--connect-only')}; & $env:JHH_NODE $env:JHH_SCRIPT $file --draft --out $out @extra; $code=$LASTEXITCODE; $page=Join-Path $out 'index.html'; if(Test-Path -LiteralPath $page){Invoke-Item -LiteralPath $page}; exit $code"
if errorlevel 1 pause
endlocal
