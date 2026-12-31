// Only supply static dialog code. All dynamic text and paths travel as data.
import {execFileSync} from 'node:child_process'

export const prompt=(script,value='')=>execFileSync('powershell.exe',
 ['-NoProfile','-STA','-NonInteractive','-Command',
  "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; "+script],
 {encoding:'utf8',windowsHide:true,env:{...process.env,JHH_VALUE:value}}).trim()
export const open=path=>prompt('Invoke-Item -LiteralPath $env:JHH_VALUE',path)
