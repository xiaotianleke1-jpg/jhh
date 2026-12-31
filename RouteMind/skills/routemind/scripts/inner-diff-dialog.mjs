import {randomUUID} from 'node:crypto'
import {basename,dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {open,prompt} from './inner-dialog.mjs'
import {outputBase} from './agent-host.mjs'
import {compareTrials} from './inner-diff.mjs'

const browse=(first,folder)=>prompt(
 "$dlg=[System.Windows.Forms.OpenFileDialog]::new(); $dlg.CheckFileExists=$true; "+
 "$dlg.InitialDirectory=$env:JHH_VALUE; $dlg.Filter='已完成的内层补线复检|recheck.json'; "+
 (first?"$dlg.Title='第一份 • 选择原方案结果目录中的 recheck.json'; ":
  "$dlg.Title='第二份 • 选择对照方案结果目录中的 recheck.json'; ")+
 "if($dlg.ShowDialog() -eq 'OK'){[Console]::WriteLine($dlg.FileName)}",folder)

export function diffDialog(ui={browse,open,base:outputBase,compare:compareTrials,log:console.log}){
 const base=ui.base(),roots=[]
 for(const first of [true,false]){
  const file=ui.browse(first,first?base:dirname(roots[0]))
  if(!file)return
  if(basename(file)!=='recheck.json')throw Error('请选择补线结果目录里的 recheck.json')
  roots.push(dirname(file))
 }
 const out=join(base,'jhh-diff-'+randomUUID())
 ui.log('正在离线复算两份补线和制版记录。大型工程可能需要几分钟，请保留此窗口。')
 const summary=ui.compare([...roots,'--out',out])
 const index=join(out,'index.html')
 ui.log('共同比较 '+summary.sharedRoutes+' 条，'+summary.changed.length+' 条路径不同。报告位于 '+index)
 ui.open(index)
 return summary
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  if(process.argv[2]==='--help')console.log('依次选择两份内层补线复检的 recheck.json。仅离线复算并在新目录生成对照页。')
  else diffDialog()
 }catch(e){console.error('未能打开对照。'+String(e.message).slice(0,300));process.exitCode=1}
}
