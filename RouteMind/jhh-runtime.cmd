@echo off
rem Called by the launchers inside their own SETLOCAL. No registry or PATH changes.
set "JHH_NODE="
for /f "usebackq delims=" %%N in (`powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); function Find-JhhNode($path){if($path -and [IO.File]::Exists($path)){try{$v=& $path -p 'process.versions.node' 2>$null; if($LASTEXITCODE -eq 0 -and ([version]$v).Major -ge 22){[Console]::WriteLine($path);exit 0}}catch{}}}; foreach($x in @(Get-Command -Name node.exe -CommandType Application -All -ErrorAction SilentlyContinue)){Find-JhhNode $x.Source}; try{$apps=Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' -ErrorAction Stop | Where-Object {$_.PublisherId -ceq '3k8sg7r9htsxt' -and $_.InstallLocation} | Sort-Object -Property Version -Descending; foreach($app in $apps){Find-JhhNode (Join-Path $app.InstallLocation 'dependencies\node\bin\node.exe')}}catch{}; exit 1"`) do set "JHH_NODE=%%N"
if not defined JHH_NODE (
  echo Cannot find Node.js 22 or newer. Install Node.js and reopen the launcher.
  exit /b 1
)
exit /b 0
