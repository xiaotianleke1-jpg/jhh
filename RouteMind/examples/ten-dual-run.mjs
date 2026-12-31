// Second 64-bit bank. The exercise must match the recorded A run, the
// one-hole experiment and the independently inspected 64-open input.
import assert from 'node:assert/strict'
import {join,resolve,dirname,relative,isAbsolute} from 'node:path'
import {realpathSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {prepareDual} from './ten-dual.mjs'
import {dualCorridors} from './ten-dual-guides.mjs'
import {strobeExercise} from './ten-board.mjs'
import {memorySheets} from './ten-fixtures.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {workspace,write} from '../skills/routemind/scripts/agent-host.mjs'
import {sha,lineDistance,parseBoard} from '../skills/routemind/scripts/copper.mjs'
import {innerPlan,innerTicket,innerPage} from '../skills/routemind/scripts/inner-bank.mjs'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'
import {replayInner} from '../skills/routemind/scripts/inner-resume.mjs'
import {referenceReport,referencePage,verifiedWires} from '../skills/routemind/scripts/reference-view.mjs'
import {projectionSummary} from '../skills/routemind/scripts/reference-layer.mjs'

const round=n=>+n.toFixed(6)
const fingerprint=v=>sha(JSON.stringify(v.jobs.map(j=>[j.net,j.layer??v.layer,j.via,j.path,v.widthMil])))
const known={
 A:'4078217f0a7bbc596d3785e2794d2aef52d4956171f11a77a4a03e8c5fc5485f',
 B:'4bba9c78320c63bc73216ffe1b349b563dd106c53f8e0179910b21cf359a9031'
}
const layers=[1,15,16,17,18,19,20,21,22,2]
export function crossSpacing(a,b){
 let closest=Infinity,at=[]
 for(const x of a.jobs)for(const y of b.jobs){
  if((x.layer??a.layer)!==(y.layer??b.layer))continue
  let gap=Infinity
  for(let i=1;i<x.path.length;i++)for(let k=1;k<y.path.length;k++){
   const d=lineDistance(x.path[i-1],x.path[i],y.path[k-1],y.path[k])
   gap=Math.min(gap,d-(a.widthMil+b.widthMil)/2)
  }
  assert.ok(gap>=4-1e-6,'同层跨通道间距不足')
  if(gap<closest-1e-6){closest=gap;at=[]}
  if(Math.abs(gap-closest)<=1e-6)at.push([x.net,y.net])
 }
 return {gapMil:at.length?round(closest):null,nets:at}
}
function checkPlan(v,channel){
 const first=channel==='A'
 const expected=Array.from({length:64},(_,i)=>'M_DATA_'+channel+i)
 assert.equal(v.status,'HOLD')
 assert.equal(v.sheets,memorySheets)
 assert.equal(v.vias,0)
 assert.equal(v.viaPads.length,first?6:22)
 assert.equal(v.layer,first?22:20)
 assert.equal(v.widthMil,first?4.2:4.9)
 assert.deepEqual(v.jobs.map(t=>t.net).sort(),expected.sort())
 assert.ok(v.gaps.toExistingMil>=4&&v.gaps.betweenMil>=4)
 assert.deepEqual(v.risk,{channel:true,reversedStrobe:true,locked:true})
 assert.equal(fingerprint(v),known[channel],'走线几何或过孔选择与已核对的练习不同')
 if(!first){
  assert.equal(v.forks.length,1)
  assert.equal(v.tails.length,2)
  assert.deepEqual(v.targets.corridors,dualCorridors())
  assert.deepEqual(v.jobs.filter(t=>t.layer).map(t=>[t.net,t.layer]),[['M_DATA_B14',22]])
 }
 return innerLengths(v)
}

// Match both batches against the very same reopened host capture. Do not
// use lengths or positions copied from a previous HTML report.
export function hostWires(records,lines,lengths){
 const present=new Map(lines.map(q=>[q[0],q])),measured=new Map(lengths.map(q=>[q.net,q.length]))
 assert.equal(present.size,lines.length)
 assert.equal(measured.size,lengths.length)
 const nets=new Set(),ids=new Set()
 for(const v of records)for(const t of v.jobs){
  assert.ok(!nets.has(t.net)&&measured.get(t.net)===t.lengthMil,'重开后网名或线长不匹配 '+t.net)
  nets.add(t.net)
  assert.equal(t.path.length,t.added.length+1)
  for(const [i,id] of t.added.entries()){
   assert.ok(!ids.has(id))
   const row=present.get(id)
   assert.ok(row&&row.length===9)
   assert.deepEqual([row[0],row[1],row[2],row[7],row[8]],[id,t.net,t.layer??v.layer,v.widthMil,false])
   // Host unit conversion can differ from the serialized decimal by
   // one floating-point step. File coordinates are checked exactly too.
   const xy=[...t.path[i],...t.path[i+1]]
   assert.ok(xy.length===4&&xy.every((n,k)=>Number.isFinite(row[k+3])&&Number.isFinite(n)&&
    Math.abs(n-row[k+3])<=2*Number.EPSILON*Math.max(1,Math.abs(n))),'宿主坐标不一致 '+id)
   ids.add(id)
  }
 }
 return {nets:nets.size,tracks:ids.size}
}

function channelMetrics(v,channel,projection){
 const z=checkPlan(v,channel),first=channel==='A'
 assert.deepEqual(v.ratlines,[64,0,0,0])
 assert.deepEqual(v.drc,first?[1192,1064,1064,1064]:[1191,1063,1063,1063])
 assert.deepEqual([v.netsChecked,v.unchanged,v.files,v.rebuilt,v.pads,v.formatErrors],[160,96,25,111,6529,1384])
 assert.deepEqual(v.controlChanged,[])
 assert.deepEqual(v.routeChanged,[])
 assert.equal(v.stale,0)
 assert.equal(v.viasBefore,first?6646:6645)
 assert.equal(v.tracksBefore,first?28333:26940)
 assert.ok(v.groups.every(g=>g.timing.offsetMil===0))
 const set=new Map(v.jobs.map(j=>[j.net,j]))
 const rows=projection.rows.filter(t=>set.has(t.net))
 assert.equal(rows.length,64)
 return {
  geometry:known[channel],channel,layer:v.layer,widthMil:v.widthMil,tracks:v.lines,viaPads:v.viaPads.length,
  forks:v.forks?.length??0,tails:v.tails?.length??0,ratlines:v.ratlines,drc:v.drc,
  unchanged:v.unchanged,spreadMil:z.spreadMil,maxDeviationMil:z.maxDeviationMil,gaps:v.gaps,
  center:projectionSummary(rows,'center'),full:projectionSummary(rows,'full'),
  groups:z.groups.map(g=>({group:g.group,targetMil:g.targetMil,spreadMil:g.spreadMil,
   items:g.items.map(({net,deltaMil})=>{
    const j=set.get(net)
    return {id:Number(net.slice('M_DATA_A'.length)),layer:j.layer??v.layer,tracks:j.added.length,deltaMil}
   })}))
 }
}
export function combine(first,trial){
 const {report:b,output}=trial,a=first
 const board=parseBoard(output.src),{data}=output
 assert.equal(board.digest,b.isolatedSha256)
 const {LINE:tracks,VIA:vias,POURED:pours,COMPONENT:components}=board.inventory
 assert.deepEqual([tracks,vias,pours,components],[30528,6645,111,1060])
 assert.equal(32427-4094-4314+a.lines+b.lines,tracks)
 assert.deepEqual([data.lines.value.shapes.length,data.bus.value.vias.length,data.bus.value.lengths.length],[tracks,vias,160])
 const routed=hostWires([a,b],data.lines.value.shapes,data.bus.value.lengths)
 assert.deepEqual(routed,{nets:128,tracks:6509})
 for(const [v,c] of [[a,'A'],[b,'B']]){
  verifiedWires(board,v)
  const table=strobeExercise(output.src,data,v.source,c)
  assert.deepEqual(table.entries,v.targets.entries)
 }
 const spacing=crossSpacing(a,b)
 assert.equal(spacing.gapMil,4.45)
 const projection=referenceReport(trial,21,[a]),p=projection.metrics
 assert.deepEqual([p.layers,p.reference,p.physical.reference,p.tracks,p.nets],[10,21,8,routed.tracks,routed.nets])
 const plane={layer:21,physical:8,witnesses:p.witnesses,regions:p.regions,groundRegions:p.groundRegions,
  routes:p.routes,center:p.center,full:p.full}
 const channels=[channelMetrics(a,'A',projection),channelMetrics(b,'B',projection)]
 const plots=layers.map((layer,i)=>{
  const x=a.plots.find(t=>t.layer===layer),y=b.plots.find(t=>t.layer===layer)
  assert.equal(x.existing+x.added-(layer===20?4314:0),y.existing)
  const count=board.shapes.filter(t=>t.type==='LINE'&&t.layer===layer).length
  assert.equal(count,y.existing+y.added)
  return {layer,physical:i+1,tracks:count,a:x.added,b:y.added}
 })
 assert.equal(plots.reduce((s,r)=>s+r.tracks,0),tracks)
 const metrics={version:1,status:'HOLD',fixture:'h610-10-layer-exercise',sequential:true,
  tracks,vias,pours,components,pads:b.pads,files:b.files,formatErrors:b.formatErrors,
  hole:{drills:[6646,6645],drc:[1064,1063],ratlines:[0,0]},removed:[4094,4314],
  routed,spacing,plane,plots,channels}
 return {metrics,projection}
}

function separate(file,parents){
 const dir=realpathSync(dirname(resolve(file)))
 for(const parent of parents){
  const rel=relative(realpathSync(parent),dir)
  assert.ok(isAbsolute(rel)||rel==='..'||/^\.\.[\\/]/.test(rel),'请将结果目录建在已有证据以外')
 }
}
export function trialDual(mode,guided,source,run,view,log=console.log){
 assert.ok(['--preview','--run','--replay'].includes(mode))
 const replay=mode==='--replay'
 if(!replay)separate(run,[guided,source])
 const {facts,first,input,broken,data,table}=prepareDual(guided,source,true,log,{includeInput:true})
 assert.deepEqual([facts.removed,facts.hole.drills,facts.ratlines,facts.drc],[4314,6645,64,1191])
 const targets={...table,corridors:dualCorridors()}
 if(!replay){
  log('按样板约束试算 B 通道，保留 A 通道、选通线及过孔')
  const plan=innerPlan(broken.src,data,broken.schematic,[],targets)
  const v=plan.report
  checkPlan(v,'B')
  assert.equal(v.source,broken.b.digest)
  broken.unchanged()
  if(mode==='--preview'){
   const dest=workspace(run)
   write(join(dest,'length-targets.json'),targets)
   write(join(dest,'inner-bank.html'),innerPage(v,plan.context,plan.review))
   log('仅生成预览 '+join(dest,'inner-bank.html'))
   return
  }
  const trial=runAgent(input,{out:run,request:innerTicket(v),repour:true,log}).report
  assert.ok(!trial.failed&&trial.trial,'未完成原生复核，请检查新目录中的报告')
 }
 log('从五次采集重新计算 B 通道，并核对 A 通道的每段走线')
 const recheck=replayInner(run,{includeOutput:true})
 assert.equal(recheck.meta,broken.meta)
 assert.equal(recheck.report.source,facts.broken)
 assert.deepEqual(recheck.report.targets,targets)
 const {projection,metrics}=combine(first,recheck)
 broken.unchanged()
 if(view){
  separate(view,[guided,source,run])
  const folder=workspace(view)
  write(join(folder,'metrics.json'),metrics)
  write(join(folder,'reference.html'),referencePage(projection))
  write(join(folder,'local-bindings.json'),{a:first.isolatedSha256,bInput:facts.broken,
   bCandidate:recheck.report.hash,final:projection.metrics.board,plot:projection.metrics.plot})
  log('最终板 128 条数据线与同一张 L8 光绘的局部核对图 '+join(folder,'reference.html'))
 }
 return metrics
}
export function main(argv){
 const [mode,guided,source,run,view]=argv
 if(!['--preview','--run','--replay'].includes(mode)||![4,5].includes(argv.length)||
   mode==='--preview'&&view||argv.slice(1).some(t=>!t||t.startsWith('--')))
  throw Error('用法  node examples/ten-dual-run.mjs --preview|--run|--replay A通道的verified目录 B通道断线目录 B通道结果目录 [新建的合并视图目录]')
 const result=trialDual(mode,guided,source,run,view)
 if(result){
  console.log('HOLD · 同一板分两次补线。最终保留 '+result.routed.nets+' 条数据线、'+result.routed.tracks+' 段新线和 '+result.vias+' 个过孔。')
  console.log('PCB 报错仍有 '+result.channels[1].drc.at(-1)+' 条，格式错误 '+result.formatErrors+' 条。尚未验证电气性能。')
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{main(process.argv.slice(2))}catch(e){console.error(String(e.stack??e).slice(0,1100));process.exitCode=1}
}
