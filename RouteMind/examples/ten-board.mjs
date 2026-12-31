// Repeat the three host trials using local copies of the pinned public designs.
// --replay uses only saved evidence. It never starts or opens an EDA session.
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {inspectCopy,write,workspace,json,project} from '../skills/routemind/scripts/agent-host.mjs'
import {innerPlan,innerTicket} from '../skills/routemind/scripts/inner-bank.mjs'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'
import {replayInner} from '../skills/routemind/scripts/inner-resume.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {fullPlan,verifyFull,fullPage} from '../skills/routemind/scripts/matrix-board.mjs'
import {buildFixture,badgeInput,badgeLinked,memorySheets,memorySource} from './ten-fixtures.mjs'

export function replayMatrix(dir){
 const view=(tag,key)=>json(join(dir,tag,key+'.json'))
 const capture=tag=>Object.fromEntries(['fmt','net','pads','drc','lines','lengths','bus','cam','pair']
  .map(k=>[k,view(tag,'host-'+k)]))
 const [first,engine,rebuild,poured]=['source','engine','rebuild','poured'].map(k=>project(join(dir,k)))
 const {src,schematic}=first,selected=json(join(dir,'selected.json')),data=capture('source')
 assert.ok([engine,rebuild,poured].every(p=>p.schematic?.digest===schematic.digest&&p.b.uuid===first.b.uuid))
 const plan=fullPlan(src,data,schematic,selected)
 const check=verifyFull(src,data,schematic,selected,
  {saved:engine.src,job:view('engine','job'),raw:view('engine','result')},
  {saved:rebuild.src,raw:view('rebuild','repour'),isolated:poured.src,last:capture('poured')})
 assert.deepEqual(JSON.parse(JSON.stringify(check)),json(join(dir,'recheck.json')))
 for(const p of [first,engine,rebuild,poured])p.unchanged()
 return {check,plan,page:fullPage(plan,check,poured.src)}
}

// A deliberate exercise with zero strobe offset. No lengths from the
// intact data conductors are available to the planner. Never suggest
// this table for a real product without electrical design constraints.
export function strobeExercise(src,data,digest,channel='A'){
 const lanes=laneMap(src).lanes.filter(t=>t.channel===channel).sort((a,b)=>a.index-b.index)
 const entries=lanes.map(g=>{
  const values=g.strobe.map(n=>data.bus.value.lengths.find(t=>t.net===n)?.length)
  assert.ok(values.length===2&&values.every(v=>Number.isFinite(v)&&v>0))
  return {group:channel+'/'+g.index,targetMil:+((values[0]+values[1])/2).toFixed(6)}
 })
 return {source:digest,unit:'mil',basis:'specified-planar',entries}
}

// Pinned exercise only. Derive eight scalars from the intact public
// source before deleting conductors. No path is retained by the planner.
export function medianExercise(original,digest){
 assert.equal(original.b.digest,memorySource)
 const lengths=new Map()
 for(const t of original.b.shapes)if(!t.via)
  lengths.set(t.net,(lengths.get(t.net)??0)+Math.hypot(t.a[0]-t.b[0],t.a[1]-t.b[1]))
 const entries=laneMap(original.src).lanes.filter(t=>t.channel==='A').sort((a,b)=>a.index-b.index).map(g=>{
  const values=g.data.map(n=>lengths.get(n)).sort((a,b)=>a-b)
  assert.ok(values.length===8&&values.every(n=>Number.isFinite(n)&&n>0))
  return {group:'A/'+g.index,targetMil:+((values[3]+values[4])/2).toFixed(6)}
 })
 return {source:digest,unit:'mil',basis:'specified-planar',entries}
}
const full=type=>type==='channel'||type==='median'||type==='guided'
const modes=['matrix','memory','channel','median','guided']

export function summary(type,v){
 assert.equal(v.status,'HOLD')
 const common={type,status:v.status,source:v.source,hash:v.hash,ratlines:v.ratlines,drc:v.drc}
 if(type==='matrix'){
  assert.equal(v.source,badgeInput)
  assert.deepEqual(v.ratlines,[621,0])
  assert.deepEqual(v.drc,[695,0])
  assert.equal(v.nets,74)
  assert.equal(v.pads,719)
  assert.equal(v.parts,295)
  assert.equal(v.plots.layers,10)
  assert.equal(v.pours,6)
  assert.deepEqual(v.byLayer.map(t=>t.layer),[1,15,16,17,18,19,20,21,22,2])
  for(const t of v.byLayer)assert.equal(t.tracks===0,[15,16,18,21].includes(t.layer))
  return {...common,parts:v.parts,nets:v.nets,pads:v.pads,plots:v.plots,byLayer:v.byLayer,drillGapMil:v.drillGap,
    totalMil:v.totalMil,warnings:v.warnings,pours:v.pours}
 }
 assert.ok(type==='memory'||full(type))
 assert.equal(v.sheets,memorySheets)
 const count=full(type)?64:32
 assert.equal(v.jobs.length,count)
 assert.equal(v.drc[0],1064+2*count)
 assert.deepEqual(v.ratlines,[count,0,0,0])
 assert.ok(v.jobs.every(j=>/^M_DATA_A(?:[0-9]|[1-5]\d|6[0-3])$/.test(j.net)))
 if(full(type)){
  assert.equal(v.viaPads.length,6)
  assert.equal(v.groups.length,8)
  assert.ok(v.groups.every(t=>t.timing.basis==='specified-planar'&&(type==='median'?t.timing.offsetMil<0:t.timing.offsetMil===0)))
 }else assert.equal(v.targets,undefined)
 assert.equal(v.layer,22)
 assert.equal(v.vias,0)
 assert.equal(v.unchanged,160-count)
 assert.equal(v.viasBefore,6646)
 assert.equal(v.rebuilt,111)
 assert.equal(v.files,25)
 assert.equal(v.drc.at(-1),1064)
 assert.equal(v.plots.length,10)
 if(type==='guided'){
  const p=v.reference
  assert.ok(p?.layer===21&&p.changed>0&&p.before.center.interiorMil>p.after.center.interiorMil)
  common.projection={changed:p.changed,slides:p.steps.length,before:p.before,after:p.after}
 }else assert.equal(v.reference,undefined)
 const maxDeviationMil=innerLengths(v).maxDeviationMil
 assert.ok(maxDeviationMil<=v.toleranceMil&&v.gaps.toExistingMil>=4&&v.gaps.betweenMil>=4)
 return {...common,layer:v.layer,tracks:v.lines,viaCount:v.viasBefore,unchanged:v.unchanged,formatErrors:v.formatErrors,
   gaps:v.gaps,maxDeviationMil,spreadMil:v.spreadMil,viaPads:v.viaPads?.length??0,
   basis:type==='median'?'intact-median-exercise':full(type)?'mean-strobe-exercise':'peer-offset',plots:v.plots,rebuilt:v.rebuilt,files:v.files}
}
export function replayTrial(type,dir){
 if(type==='matrix')return summary(type,replayMatrix(dir).check)
 assert.ok(type==='memory'||full(type))
 return summary(type,replayInner(dir).report)
}

export function trial(type,input,output,log=console.log){
 assert.ok(modes.includes(type)&&input&&output,'需要选择 matrix、memory、channel、median 或 guided、样板路径和全新输出目录')
 const out=workspace(output),original=project(input)
 const path=buildFixture(type,input,out,log)
 const f=project(path),run=join(out,'verified')
 let options
 if(type==='matrix'){
  assert.equal(f.b.digest,badgeInput)
  assert.equal(f.schematic.digest,badgeLinked)
  options={routeBlank:true}
 }else{
  // Only this exact fixture, created above. Never confirm a user board.
  const {data}=inspectCopy(join(out,'open'),f.meta,f.src,laneNets(laneMap(f.src)),undefined,true,f.schematic)
  const table=type==='median'?medianExercise(original,f.b.digest):full(type)?strobeExercise(f.src,data,f.b.digest):undefined
  if(table)write(join(out,'length-targets.json'),table)
  const {report:v}=innerPlan(f.src,data,f.schematic,[],table,type==='guided'?21:undefined)
  const count=full(type)?64:32
  const names=Array.from({length:count},(_,i)=>'M_DATA_A'+i)
  assert.deepEqual(v.jobs.map(t=>t.net).sort(),names.sort())
  assert.ok(v.jobs.length===count&&
   v.layer===22&&!v.vias&&v.gaps.toExistingMil>=4&&v.gaps.betweenMil>=4&&v.status==='HOLD')
  options={request:innerTicket(v),repour:true}
 }
 const {report}=runAgent(path,{out:run,...options,log})
 f.unchanged()
 original.unchanged()
 assert.ok(!report.failed&&report.trial,'未完成全部宿主检查，请查阅 verified/index.html')
 const actual=summary(type,report.trial)
 assert.deepEqual(replayTrial(type,run),actual)
 write(join(out,'metrics.json'),actual)
 return actual
}

export function main(argv){
 const [mode,type,path,out]=argv
 if(!path||!modes.includes(type)||!(mode==='--replay'&&argv.length===3||mode==='--run'&&argv.length===4))
  throw Error('用法  node examples/ten-board.mjs --run matrix|memory|channel|median|guided 公开样板 新目录\n      node examples/ten-board.mjs --replay matrix|memory|channel|median|guided 已完成的verified目录')
 const result=mode==='--run'?trial(type,path,out):replayTrial(type,path)
 console.log('HOLD · 未做电气签核或实物验证')
 console.log(JSON.stringify(result,null,2))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{main(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=1}
}
