// Recompute a read-only view from the small public records. No PCB, editor
// session, user file or private run directory is used by this command.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {aggregate,checkpoints} from '../overview.mjs'
import {subsetSamples} from './inner-series.mjs'
import {crossStop} from './scattered-samples.mjs'
import {inspect,scatteredRecords} from './inner-record.mjs'
import {offsetReading,mountOffset} from './inner-offset.mjs'
import {bindVertices,pathDifference,mountPathReview,publicDifference} from './inner-vertices.mjs'
import {workspace,write} from '../skills/routemind/scripts/agent-host.mjs'
import {lengthTemplate} from '../skills/routemind/scripts/inner-length-view.mjs'
import {retainedExplanation} from '../skills/routemind/scripts/inner-detour.mjs'

const trials=[
 ...[...subsetSamples.values()].filter(t=>!t.blocked).map(t=>[t.numbers.length,t.file,t.removed,t.numbers,[t.variant],t.withNet]),
 [8,'h610-inner',1072,[2],['automatic','manual']],
 [16,'h610-inner-a23',1799,[2,3],['multi','multi-manual']],
 [32,'h610-inner-a0123',2718,[0,1,2,3],['quad','quad-manual']]
]
const hash=x=>assert.match(x,/^[a-f0-9]{64}$/)
const round=n=>+n.toFixed(6)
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
 const cases=trials.map(([count,key,cut,slots,types,withNet])=>{
  const files=types.map((_,i)=>key+(i?'-manual':''))
  const logs=files.map(lookup)
  const variants=logs.map((r,i)=>({...inspect(r,ref,types[i],count,cut,slots,i===1),file:files[i]+'.json'}))
  if(variants.length===2)compareTrials(...variants,...logs)
  return {count,cut,variants,...withNet?{key:types[0],withNet}:{}}
 })
 const scattered=scatteredRecords(lookup,ref)
 for(const item of scattered){
  const [automatic,manual]=item.variants
  if(!manual)continue
  for(const [i,g] of manual.chart.groups.entries())for(const [j,t] of g.items.entries()){
   const old=automatic.chart.groups[i].items[j]
   assert.equal(t.net,old.net)
   assert.equal(t.lengthMil,old.lengthMil)
   if(!t.retained)t.changeMil=0
  }
 }
 const refused=[...subsetSamples,[crossStop.key,crossStop]].filter(([,t])=>t.blocked).map(([key,sample])=>{
  const v=lookup(sample.file).metrics
  hash(v.source)
  const match=/长度未达要求 M_DATA_A3，当前 (\d+\.\d+) mil，目标 (\d+\.\d+) ± (\d+) mil$/.exec(v.reason)
  assert.ok(match)
  const [lengthMil,targetMil,toleranceMil]=match.slice(1).map(Number)
  const paired=key===crossStop.key
  const control=paired?scattered.find(t=>t.key==='split2'):cases[0]
  assert.equal(targetMil,control.variants[0].chart.groups.find(t=>t.group==='A/0').targetMil)
  assert.equal(toleranceMil,5)
  const overMil=round(lengthMil-targetMil-toleranceMil)
  assert.equal(overMil,paired?5.754937:8.556234)
  return {key,variant:sample.variant??sample.key,count:sample.numbers.length,withNet:sample.withNet,lengthMil,targetMil,toleranceMil,overMil,source:v.source,
   net:v.detour.net,missing:v.missing,ratlines:v.ratlines,drc:v.drc,detour:v.detour,file:sample.file+'.json'}
 })
 const inputs=[...cases.concat(scattered).map(t=>t.variants[0].source),...refused.map(t=>t.source)]
 assert.equal(new Set(inputs).size,inputs.length)
 bindVertices(cases.concat(scattered),lookup,ref)
 return {cases,refused,scattered}
}
export function memoryPage(data){
 const page=readFileSync(new URL('memory-review.html',import.meta.url),'utf8')
 return lengthTemplate(page)
  .replace('/*RETAINED*/',()=>retainedExplanation.toString())
  .replace('/*PATH_DIFF*/',()=>pathDifference.toString())
  .replace('/*PATH_VIEW*/',()=>mountPathReview.toString())
  .replace('/*OFFSET_CHECK*/',()=>offsetReading.toString()).replace('/*OFFSET_VIEW*/',()=>mountOffset.toString())
  .replace('/*EVIDENCE*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'))
}

function main(args){
  const compare=args.length===3&&args[0]==='--compare'
  assert.ok(!args.length||args.length===1&&args[0]==='--check'||compare,
   '用法为 node examples/memory-review.mjs [--check | --compare 28 32]')
  const {cases,refused,scattered}=memoryEvidence()
  const checked=cases.concat(scattered)
  if(compare)return console.log(JSON.stringify(publicDifference(checked,args[1],args[2]),null,2))
  for(const t of checked)for(const u of t.variants)
   console.log('PASS',u.variant,u.count+' 条，最大偏差 '+u.chart.maxDeviationMil+' mil，最大组内极差 '+u.chart.spreadMil+' mil')
  for(const v of refused){
   const b=v.detour.bound
   console.log('PASS',v.variant,v.net,'试算超过上限 '+v.overMil+' mil，无候选。当前窗口下界 '+b.lowerMil+' mil，至少超出 '+b.excessMil+' mil')
  }
  if(!args.length){
   const path=join(workspace(),'memory.html')
   write(path,memoryPage({cases,refused,scattered}))
   console.log('打开线长对照页',path)
  }
  console.log('已核对 '+checked.flatMap(t=>t.variants).length+' 份复检摘要和 '+refused.length+' 份拦截记录。未启动嘉立创，工程仍需人工复核。')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{main(process.argv.slice(2))}
 catch(e){console.error(e.message);process.exitCode=1}
}
