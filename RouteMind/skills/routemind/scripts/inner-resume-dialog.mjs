// Windows launcher. Pass file names as data, never as PowerShell source.
import {execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {progressInfo,recoverInner} from './inner-resume.mjs'
import {outputBase} from './agent-host.mjs'

const prompt=(script,value='')=>execFileSync('powershell.exe',
 ['-NoProfile','-STA','-NonInteractive','-Command',
  "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -AssemblyName System.Windows.Forms; "+script],
 {encoding:'utf8',windowsHide:true,env:{...process.env,JHH_VALUE:value}}).trim()
const browse=project=>prompt(
 "$dlg=[System.Windows.Forms.OpenFileDialog]::new(); $dlg.CheckFileExists=$true; "+
 (project?"$dlg.Title='选择与原请求完全一致的目录工程'; $dlg.Filter='嘉立创目录工程|*.eprj3'; ":
  "$dlg.InitialDirectory=$env:JHH_VALUE; $dlg.Title='在上次结果目录中选择 selected.json'; $dlg.Filter='已确认的补线请求|selected.json'; ")+
 "if($dlg.ShowDialog() -eq 'OK'){[Console]::WriteLine($dlg.FileName)}",project?'':outputBase())
const ask=value=>prompt(
 "[System.Windows.Forms.MessageBox]::Show($env:JHH_VALUE,'jhh · 恢复内存补线复检',[System.Windows.Forms.MessageBoxButtons]::YesNo,[System.Windows.Forms.MessageBoxIcon]::Question,[System.Windows.Forms.MessageBoxDefaultButton]::Button2)",value)==='Yes'
const open=path=>prompt('Invoke-Item -LiteralPath $env:JHH_VALUE',path)

export function resumeDialog(path,ui={browse,ask,open,status:progressInfo,recover:recoverInner}){
 const selected=path||ui.browse(false)
 if(!selected)return
 const v=ui.status(selected)
 const prefix='内存组 '+v.group+'，已有 '+v.saved.length+' / 5 次采集记录。\n板图指纹 '+v.source.slice(0,12)+'\n'
 let opts={}
 if(!v.remaining.length){
  if(!ui.ask(prefix+'将在新目录离线重算并生成报告，不启动嘉立创。继续吗？'))return
 }else{
  const incomplete=v.unfinished?'不会复用没有完成记录的步骤。\n':''
  if(!ui.ask(prefix+incomplete+'从「'+v.next+'」继续，最多补做 '+v.remaining.length+' 次后台检查或重铺。\n'+
   '请选择原先保存的工程。程序会核对原板和请求，只在新副本上运行。允许继续吗？'))return
  const input=ui.browse(true)
  if(!input)return
  opts={finish:true,repour:true,input}
 }
 const result=ui.recover(selected,{...opts,log:console.log})
 ui.open(join(result.dir,'index.html'))
 return result
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{resumeDialog(process.argv[2])}
 catch(e){console.error('未完成恢复。'+String(e.message).slice(0,350));process.exitCode=1}
}
