// Recompute a read-only view from the small public records. No PCB, editor
// session, user file or private run directory is used by this command.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {aggregate,checkpoints} from '../overview.mjs'
import {subsetSamples} from './inner-series.mjs'
import {workspace,write} from '../skills/routemind/scripts/agent-host.mjs'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'
import {lengthTemplate} from '../skills/routemind/scripts/inner-length-view.mjs'

const trials=[
 ...[...subsetSamples].filter(([,t])=>!t.blocked).map(([count,t])=>[count,t.file,t.removed,t.numbers,[t.variant]]),
 [8,'h610-inner',1072,[2],['automatic','manual']],
 [16,'h610-inner-a23',1799,[2,3],['multi','multi-manual']],
 [32,'h610-inner-a0123',2718,[0,1,2,3],['quad','quad-manual']]
]
const hash=x=>assert.match(x,/^[a-f0-9]{64}$/)
const round=n=>+n.toFixed(6)
const compare=(a,b)=>a.localeCompare(b,'en',{numeric:true})

function inspect(item,ref,variant,count,cut,slots,manual){
 const {metrics:m,paths}=item
 assert.equal(item.original,ref.original)
 assert.equal(m.sheets,ref.metrics.sheets)
 assert.equal(item.removed,cut)
 assert.equal(item.variant,variant)
 for(const id of [m.source,m.controlSha256,m.hash,m.isolatedSha256])hash(id)
 assert.equal(new Set([item.original,m.source,m.controlSha256,m.hash,m.isolatedSha256]).size,5)
 assert.deepEqual([m.status,m.type,m.from,m.to,m.layer,m.widthMil,m.vias,m.files,m.rebuilt],
  ['HOLD','route-inner-bank','CPU1','DIMMA1',15,4.2,0,21,109])
 assert.deepEqual([m.netsChecked,m.unchanged,m.formatErrors,m.avoid.length],[160,160-count,1380,+manual])
 assert.deepEqual(m.ratlines,[count,0,0,0])
 assert.ok(Number.isInteger(m.stale)&&m.stale>=0)
 assert.deepEqual(m.drc,[1064+count*2,1064+m.stale,1064,1064])
 assert.deepEqual(m.routeChanged,[15])
 assert.equal(new Set(m.plots.map(t=>t.layer)).size,6)
 assert.equal(m.plots.length,6)
 assert.equal(m.plots.filter(t=>t.layer===15).length,1)
 for(const plot of m.plots)assert.equal(plot.added,plot.layer===15?m.lines:0)
 assert.ok(m.gaps.toExistingMil>=4&&(count===1?m.gaps.betweenMil===null:m.gaps.betweenMil>=4))
 assert.equal(paths.length,count)
 assert.equal(paths.reduce((num,t)=>num+t.segments,0),m.lines)
 for(const t of paths){
  assert.ok(Number.isSafeInteger(t.segments)&&t.segments>0&&t.lengthMil>t.beforeMil&&t.beforeMil>0)
  assert.match(t.source,/^CPU1\.[A-Z0-9]+$/)
  assert.match(t.dest,/^DIMMA1\.\d+$/)
 }
 const chart=innerLengths(m,paths)
 const net=i=>'M_DATA_A'+i
 const bySlot=i=>Array.from({length:8},(_,k)=>net(8*i+k))
 const groups=count<8?[0]:slots
 assert.deepEqual(paths.map(t=>t.net).sort(compare),count<8?slots.map(net):slots.flatMap(bySlot))
 assert.deepEqual(chart.groups.map(t=>t.group),groups.map(i=>'A/'+i))
 for(const [i,t] of chart.groups.entries()){
  assert.deepEqual(t.items.map(n=>n.net),bySlot(groups[i]))
  assert.equal(t.peers,8-groups.length)
 }
 return {variant,count,source:m.source,artifact:m.isolatedSha256,chart,lines:m.lines,
  ratlines:m.ratlines,drc:m.drc,stale:m.stale,unchanged:m.unchanged,avoid:m.avoid}
}
function compareTrials(auto,manual,record,other){
 const before=record.metrics,after=other.metrics
 for(const key of ['source','controlSha256','sheets','group'])assert.equal(before[key],after[key])
 assert.notEqual(auto.artifact,manual.artifact)
 const original=new Map(record.paths.map(p=>[p.net,p]))
 const changed=[]
 for(const p of other.paths){
  const old=original.get(p.net)
  for(const key of ['source','dest','beforeMil'])assert.equal(old[key],p[key])
 }
 for(const [i,g] of manual.chart.groups.entries()){
  assert.equal(g.targetMil,auto.chart.groups[i].targetMil)
  for(const t of g.items){
   t.changeMil=round(t.lengthMil-original.get(t.net).lengthMil)
   if(t.changeMil!==0)changed.push(t.net)
  }
 }
 if(manual.count===32){
  assert.deepEqual(after.review.changed,changed)
  manual.gapMil=after.review.zones[0].gapMil
 }
 assert.ok(changed.length)
 manual.changed=changed
}
export function memoryEvidence(read=aggregate){
 const records=new Map()
 const lookup=key=>{
  if(!records.has(key))records.set(key,read(key))
  return records.get(key)
 }
 checkpoints(lookup)
 const ref=lookup('h610-inner-a0123')
 const cases=trials.map(([count,key,cut,slots,types])=>{
  const files=types.map((_,i)=>key+(i?'-manual':''))
  const logs=files.map(lookup)
  const variants=logs.map((r,i)=>({...inspect(r,ref,types[i],count,cut,slots,i===1),file:files[i]+'.json'}))
  if(variants.length===2)compareTrials(...variants,...logs)
  return {count,cut,variants}
 })
 const refused=[...subsetSamples].filter(([,t])=>t.blocked).map(([key,sample])=>{
  const v=lookup(sample.file).metrics
  hash(v.source)
  const match=/长度未达要求 M_DATA_A3，当前 (\d+\.\d+) mil，目标 (\d+\.\d+) ± (\d+) mil$/.exec(v.reason)
  assert.ok(match)
  const [lengthMil,targetMil,toleranceMil]=match.slice(1).map(Number)
  assert.equal(targetMil,cases[0].variants[0].chart.groups[0].targetMil)
  assert.equal(toleranceMil,5)
  const overMil=round(lengthMil-targetMil-toleranceMil)
  assert.equal(overMil,8.556234)
  return {key,variant:sample.variant,count:sample.numbers.length,lengthMil,targetMil,toleranceMil,overMil,source:v.source,
   net:v.detour.net,missing:v.missing,ratlines:v.ratlines,drc:v.drc,detour:v.detour,file:sample.file+'.json'}
 })
 const inputs=[...cases.map(t=>t.variants[0].source),...refused.map(t=>t.source)]
 assert.equal(new Set(inputs).size,inputs.length)
 return {cases,refused}
}
export function memoryPage(data){
 const page=readFileSync(new URL('memory-review.html',import.meta.url),'utf8')
 return lengthTemplate(page).replace('/*EVIDENCE*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'))
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const args=process.argv.slice(2)
  assert.ok(!args.length||args.length===1&&args[0]==='--check','用法为 node examples/memory-review.mjs [--check]')
  const {cases,refused}=memoryEvidence()
  for(const t of cases)for(const u of t.variants)
   console.log('PASS',u.variant,u.count+' 条，最大偏差 '+u.chart.maxDeviationMil+' mil，最大组内极差 '+u.chart.spreadMil+' mil')
  for(const v of refused){
   const b=v.detour.bound
   console.log('PASS',v.variant,v.net,'试算超过上限 '+v.overMil+' mil，无候选。当前窗口下界 '+b.lowerMil+' mil，至少超出 '+b.excessMil+' mil')
  }
  if(!args.length){
   const path=join(workspace(),'memory.html')
   write(path,memoryPage({cases,refused}))
   console.log('打开线长对照页',path)
  }
  console.log('已核对 '+cases.flatMap(t=>t.variants).length+' 份复检摘要和 '+refused.length+' 份拦截记录。未启动嘉立创，工程仍需人工复核。')
 }catch(e){console.error(e.message);process.exitCode=1}
}
