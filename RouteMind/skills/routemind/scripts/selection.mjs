// Inspect only the selection already made by the designer. No board is
// opened, activated or closed and no editor mutations are sent.
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import {readFileSync} from 'node:fs'
import {workspace,write} from './agent-host.mjs'

const check=(ok,m)=>{if(!ok)throw Error(m)}
const text=(s,cap=512)=>typeof s==='string'&&s.length<=cap&&!/[\u0000-\u001f]/.test(s)
const name=s=>text(s)&&s.trim().length>0
const xy=p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<1e7)
const positive=x=>Number.isFinite(x)&&x>0&&x<=1e5
const via=q=>q.type==='Via'
const line=q=>q.type==='Line'
function validItem(t){
 return name(t?.id)&&text(t.net)&&typeof t.locked==='boolean'&&positive(t.width)&&xy(t.a)&&
  (via(t)&&positive(t.hole)&&t.hole<t.width&&t.family===0||
  line(t)&&xy(t.b)&&Number.isInteger(t.layer)&&([1,2].includes(t.layer)||t.layer>=15&&t.layer<=46))
}
function help(row){
 if(row.kind==='Hole to Hole')return '核对两个孔的孔径和孔边净距。锁定孔请先确认用途。可在整板报告里按工程 ID 搜索密集孔组。'
 if(row.kind==='Slot Region to Track')return '先在板上定位连接器的机械孔和槽边。保留接点，向外绕开槽孔后重查间距和回流路径。'
 if(/Copper Region|Pour/.test(row.kind))return '确认网络和铺铜状态后，在副本中重新铺铜。复查剩余报错和局部铜面变化。'
 if(/Netlist|Connection|Unrouted/.test(row.type+' '+row.kind))return '对照原理图、焊盘网络及飞线，核实两端连接和器件引脚。'
 if(row.type==='Clearance Error')return '定位两个对象，核对层别和间距规则。优先移动未锁定的走线，再检查邻近网络。'
 return '在嘉立创的设计规则检查中核对此项及关联图元，修改后重新检查。'
}
export function selectionReport(capture){
 const {target,selected,peers,lengths,findings,total}=capture??{}
 check(target?.documentType===3&&[target.uuid,target.tabId,target.parentProjectUuid].every(name),'当前页必须是已打开的 PCB')
 check(Array.isArray(selected)&&selected.length>=1&&selected.length<=32&&selected.every(validItem),'请选择 1 至 32 个铜层直线或普通过孔')
 check(Array.isArray(peers)&&peers.length<=2400&&peers.every(validItem),'关联线孔数据不完整或类型暂不支持')
 const wanted=new Set(selected.map(t=>t.id)),all=[...selected,...peers]
 check(new Set(all.map(t=>t.id)).size===all.length,'选区或关联图元编号重复')
 const nets=new Set(selected.map(t=>t.net).filter(Boolean))
 check(Array.isArray(lengths)&&lengths.length===nets.size&&new Set(lengths.map(t=>t?.net)).size===nets.size&&
  lengths.every(t=>nets.has(t.net)&&Number.isFinite(t.length)&&t.length>=0),'选中网络长度不完整')
 check(Array.isArray(findings)&&Number.isSafeInteger(total)&&total>=findings.length&&findings.length<=1200,'原生 DRC 计数不匹配')
 const related=new Set()
 const issues=findings.map(t=>{
  check(name(t?.type)&&name(t.kind)&&Array.isArray(t.ids)&&t.ids.length&&t.ids.every(name)&&
   t.ids.some(id=>wanted.has(id))&&Array.isArray(t.printed)&&t.printed.length===t.ids.length&&
   [t.rule,t.layer,t.actual,t.required,...t.printed].every(q=>text(q,1500)),'选中对象和 DRC 证据不一致')
  t.ids.forEach(id=>related.add(id))
  return {...t,help:help(t)}
 })
 check(peers.every(t=>related.has(t.id)),'存在与选区报错无关的额外几何记录')
 return {kind:'jhh-selection-v1',status:'HOLD',target,selected,peers,lengths,total,issues,
  counts:{lines:selected.filter(line).length,vias:selected.filter(via).length,nets:nets.size,
   locked:selected.filter(t=>t.locked).length,affected:selected.filter(t=>related.has(t.id)).length}}
}
export function selectionPage(report){
 const html=readFileSync(new URL('./selection.html',import.meta.url),'utf8')
 return html.replace('/*REPORT*/',()=>JSON.stringify(report).replaceAll('<','\\u003c'))
}
const invoke=(run,...args)=>{
 const raw=run('lceda-pro',args,{encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,timeout:510000})
 const result=JSON.parse(raw)
 check(result?.ok===true,result?.error?.message||'无法读取嘉立创 CLI 的响应')
 return result.value
}
export function visibleBoards(run=execFileSync){
 const list=invoke(run,'session','list')
 check(Array.isArray(list),'未能读取编辑器会话')
 return list.filter(s=>s&&s.headless!==true&&(s.status===undefined||s.status==='alive')&&
  ['user','cli'].includes(s.origin)&&typeof s.sessionId==='string'&&/^[A-Za-z0-9-]+$/.test(s.sessionId))
}
export function readCurrent(session,run=execFileSync){
 const match=()=>visibleBoards(run).filter(s=>!session||s.sessionId===session)
 const list=match()
 check(list.length,'未找到可用编辑器窗口，请打开 PCB 并选中走线或过孔')
 check(list.length===1,'有多个可见窗口，请先选择一个窗口')
 const key=list[0].sessionId,file=fileURLToPath(new URL('./native-selection.js.txt',import.meta.url))
 const r=invoke(run,'invoke','--session',key,'--code-file',file,'--timeout','450000')
 const again=match()
 check(again.length===1&&again[0].sessionId===key&&again[0].origin===list[0].origin&&again[0].path===list[0].path,
  '读取期间编辑器窗口发生变化，请重新检查')
 check(typeof r?.ascii==='string'&&/^[\x20-\x7e]+$/.test(r.ascii),'选区数据传输不完整')
 return selectionReport(JSON.parse(r.ascii))
}
export function saveSelection(report,out){
 const html=selectionPage(report),dir=workspace(out)
 write(join(dir,'selection.json'),report)
 write(join(dir,'index.html'),html)
 return join(dir,'index.html')
}
if(resolve(process.argv[1]||'.')===fileURLToPath(import.meta.url)){
 try{
  const args=process.argv.slice(2)
  if(args[0]==='--list'&&args.length===1){
   const items=visibleBoards().map(s=>({id:s.sessionId,label:String(s.title||s.path||s.sessionId).slice(0,200)}))
   console.log(JSON.stringify(items).replace(/[^\x20-\x7e]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')))
  }else{
   let session,out
   while(args.length){
    const k=args.shift()
    if(k==='--session'&&args[0]&&!session)session=args.shift()
    else if(k==='--out'&&args[0]&&!out)out=args.shift()
    else throw Error('用法 node selection.mjs [--session 窗口编号] [--out 新目录]，或使用 --list 查看可见窗口')
   }
   console.log(saveSelection(readCurrent(session),out))
  }
 }catch(e){
  const context=e?.stdout?.toString()
  let msg=e.message
  try{msg=JSON.parse(context).error?.message||msg}catch{}
  console.error('选区检查未完成。'+String(msg).slice(0,500))
  process.exitCode=1
 }
}
