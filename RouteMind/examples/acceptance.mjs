// The five acceptance checks use synthetic, embedded fixtures. Keep the
// separate H610 summary viewer out of the synthetic results and check log.
// Derive each picture from the actual candidate, never from a reference image.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {workspace,write} from '../skills/routemind/scripts/agent-host.mjs'
import {memoryEvidence,memoryPage} from './memory-review.mjs'
import {memoryCount} from './inner-record.mjs'
import {sha,parseBoard,audit,lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {repair} from '../skills/routemind/scripts/repair.mjs'
import {route} from '../skills/routemind/scripts/route.mjs'
import {routePair} from '../skills/routemind/scripts/pair-route.mjs'
import {rules,jam} from './fixtures.mjs'
import * as bus from './window.mjs'
import * as bridge from './crossover.mjs'
import * as pair from './differential.mjs'

const options=['repair','window','cross','assist','blocked']
const fixed=(initial,final)=>{
 for(const t of initial.shapes.filter(t=>t.value.locked))
  assert.deepEqual(final.items.get(t.id)?.value,t.value,'锁定图元被修改')
}
const copper=(board,nets)=>board.shapes.map(t=>({
 a:t.a,b:t.b,r:t.r,layer:t.layer,via:!!t.via,net:t.net,signal:nets.indexOf(t.net)
}))

function basic(id){
 const single=id==='repair',four=id==='window'
 const {source,request,rules:cfg}=single?
  {source:jam,rules,request:{sha256:sha(jam),nets:['SIG'],stepMil:1,maxShiftMil:12}}:four?bus:bridge
 const {candidate,report}=(single?repair:route)(source,cfg,request)
 assert.ok(candidate,'缺少候选文件')
 assert.equal(report.status,'NEEDS_NATIVE_REVIEW')
 assert.equal(report.scopeIntact,true)
 const old=parseBoard(source),next=parseBoard(candidate)
 fixed(old,next)
 const nets=single?['SIG']:four?['SIG0','SIG1','SIG2','SIG3']:['SIG0']
 const inspect=b=>audit(b,{...cfg,checkNets:nets}),a=inspect(old),b=inspect(next)
 const parts=t=>nets.map(n=>t.connectivity.find(q=>q.net===n)?.parts)
 assert.deepEqual(parts(a),nets.map(()=>single?1:2))
 assert.deepEqual(parts(b),nets.map(()=>1))
 assert.deepEqual(b.counts,{})
 const count=report.changed.length,addedVias=(next.inventory.VIA??0)-(old.inventory.VIA??0)
 assert.equal(count,single?3:four?26:9)
 assert.equal(addedVias,id==='cross'?2:0)
 if(single)assert.deepEqual(a.counts,{CONTACT:1})
 if(four)assert.deepEqual([...new Set(next.shapes.filter(t=>nets.includes(t.net)).map(t=>t.layer))].sort((a,b)=>a-b),[1,2,15,16])
 if(id==='cross')assert.deepEqual(a.counts,{OPEN_HINT:1})
 const info=single?['局部试修','绕开锁定的接地过孔','接触疑点 1 → 0',
  '信号线原先穿过接地过孔。仅调整 SIG 的三个线段，保留原端点和锁定的接地孔。']:
  four?['四层试布','让四条信号线绕开障碍','4 条网络全部接通',
   '四条网络分布在四个信号层。独立复算连通性，每条网络均由两段分离的铜线连成一体。切换层号可逐层核对。']:
   ['跨层连接','跨过封住顶层的铜线','断路提示 1 → 0',
    '仅处理 SIG0。它从顶层换到底层，再返回顶层。其余三条网络保持原样。选择单层可看到过孔两端如何相接。']
 return {id,info,nets,status:report.status,source:sha(source),metrics:{changed:count,addedVias,partsBefore:parts(a),partsAfter:parts(b)},
  size:single?[-7,-10,114,48]:[-10,-10,220,120],layers:single?[1]:four?[1,15,16,2]:[1,2],
  before:copper(old,nets),after:copper(next,nets),labels:['原始输入','试算结果']}
}

function manual(blocked){
 const avoid=blocked?[[200,0,220,220]]:[[83,98,87,102]]
 const auto=routePair(pair.source,pair.request)
 const result=routePair(pair.source,{...pair.request,avoid})
 const src=parseBoard(pair.source),nets=['DATA_P','DATA_N']
 assert.ok(auto.candidate)
 assert.equal(result.report.status,'HOLD')
 if(blocked){
  assert.equal(result.candidate,null)
  assert.match(result.report.reason,/未在受限窗口找到合格的差分通道/)
 }else{
  assert.ok(result.candidate)
  const next=parseBoard(result.candidate)
  fixed(src,next)
  assert.equal(result.report.skewMil,0)
  const [x,y,X,Y]=avoid[0],box=[[x,y],[X,y],[X,Y],[x,Y]]
  for(const [i,leg] of result.report.legs.entries()){
   assert.notDeepEqual(leg.path,auto.report.legs[i].path)
   assert.deepEqual(leg.path[0],auto.report.legs[i].path[0])
   assert.deepEqual(leg.path.at(-1),auto.report.legs[i].path.at(-1))
   assert.ok(leg.lengthMil<=pair.request.maxLengthMil)
  }
  for(const net of nets){
   const traces=next.shapes.filter(t=>t.net===net)
   assert.ok(traces.length>0)
   for(const t of traces)for(const [i,p] of box.entries())
    assert.ok(lineDistance(t.a,t.b,p,box[(i+1)%4])-t.r>=pair.request.clearanceMil-1e-6)
  }
 }
 const base=parseBoard(auto.candidate)
 fixed(src,base)
 const after=result.candidate?parseBoard(result.candidate):src
 return {id:blocked?'blocked':'assist',nets,avoid,source:src.digest,status:'HOLD',layers:[1],size:[-10,-10,500,240],
  info:blocked?['异常拦截','当避让框封住全部路径','拒绝输出候选',
   '红框贯穿所有可用通道。求解器返回未找到合格路径，图中仅保留原始铜线和焊盘。缩小范围或调整约束后才能重试。']:
   ['人工避让','给差分对留出指定空间','两条线都已改道',
    '小红框原先与一条线相交。两条线都提前转弯，保留四个固定焊盘和两处接地障碍。按候选几何复算，线对等长。'],
  before:copper(blocked?src:base,nets),after:copper(after,nets),pads:src.features.filter(t=>t.kind==='PAD').map(t=>t.center),
  labels:blocked?['原始输入','拦截结果']:['加框前','避让后'],
  metrics:blocked?{candidate:false,reason:result.report.reason}:{rerouted:2,skewMil:result.report.skewMil,lengths:result.report.legs.map(t=>t.lengthMil)}}
}

export function runCases(id='all'){
 assert.ok(id==='all'||options.includes(id),'可选案例有 '+options.join('、')+' 或 all')
 return (id==='all'?options:[id]).map(name=>name==='assist'||name==='blocked'?manual(name==='blocked'):basic(name))
}
export function acceptancePage(records,withMemory=false){
 const html=readFileSync(new URL('acceptance.html',import.meta.url),'utf8')
 return html.replace('<!--MEMORY-->',withMemory?'<a href="memory.html">对照六层板的 '+memoryCount+' 份实测摘要 ↗</a>':'')
  .replace('/*CASES*/',()=>JSON.stringify(records).replaceAll('<','\\u003c'))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const [id='all',...rest]=process.argv.slice(2)
  assert.ok(!rest.length||rest.length===1&&rest[0]==='--check','用法为 node examples/acceptance.mjs [案例名或 all] [--check]')
  const cases=runCases(id)
  for(const item of cases)console.log('PASS',item.id,item.info[2],JSON.stringify(item.metrics),item.status)
  if(!rest.length){
   const review=id==='all'?memoryPage(memoryEvidence()):null
   const dir=workspace()
   if(review)write(join(dir,'memory.html'),review)
   write(join(dir,'index.html'),acceptancePage(cases,!!review))
   write(join(dir,'checks.json'),cases.map(({id,status,source,metrics})=>({id,status,source,metrics})))
   console.log('打开离线验收页',join(dir,'index.html'))
  }
  console.log('通过 '+cases.length+' 项合成数据检查。仍需在 EDA 工程中复核。')
 }catch(e){console.error(e.message);process.exitCode=1}
}
