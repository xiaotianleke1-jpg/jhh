// Public 128-open exercise. The real solver and verifier are the same
// agent entry points as a custom two-channel project. Only this fixed
// fixture can run with a pre-approved geometry and hole choice.
import assert from 'node:assert/strict'
import {mkdirSync,realpathSync,statSync} from 'node:fs'
import {dirname,isAbsolute,join,relative,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {project,workspace,inspectCopy,write} from '../skills/routemind/scripts/agent-host.mjs'
import {copySchematic} from '../skills/routemind/scripts/schematic-source.mjs'
import {innerPairPlan,innerPairTicket} from '../skills/routemind/scripts/inner-bank.mjs'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'
import {replayInner} from '../skills/routemind/scripts/inner-resume.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {routingStack} from '../skills/routemind/scripts/layer-stack.mjs'
import {buildFixture,memorySource,memorySheets} from './ten-fixtures.mjs'
import {hostWires} from './ten-dual-run.mjs'
import {strobeExercise} from './ten-board.mjs'
import {dualEvidence} from './ten-dual-metrics.mjs'
import {dualCorridors,marginCorridors,automaticCorridors} from './ten-dual-guides.mjs'
import {interruptBoth,fixedDrawing} from './ten-open.mjs'

const sample='97d4b26e65cde6f987771cb2f1a869dde8b28f47c48393023d44721184d07914'
const marginGeometry='a1781cfc5349be684b286dfdec9dfed1c6c6d2187a487d734e1caeb6cdbcf923'
const fineGeometry=[
 '41a2335626f92e1cf5f99a9bda3b026e8c28f1035a93a114c84badf6e2ce0f11',
 '7e372d477853ceaff58e440911cd677ed7795ddf9f98c59b1bd28983349c6b83'
]
const widthGeometry=[
 '811344b8d5a9ff19d78669f442ff437d8841d67ccdb68b7eb49a1cb10cb3ab71',
 '8530d3badb835da2bf88063a1b410a4065b286f54cb6f85e4ad49b3562aac296'
]
const geometry=v=>sha(JSON.stringify(v.jobs.map(j=>[j.net,j.layer??v.layer,j.via,j.path,v.widthMil])))
const order=[1,15,16,17,18,19,20,21,22,2]
export function pairTargets(source,margin=false){
 assert.match(source,/^[a-f\d]{64}$/)
 assert.ok([false,true,'fine','auto','width','width-auto'].includes(margin),'未知的联合补线方案')
 // Only the sixteen scalar strobe means are shared with the earlier
 // sequential experiment. Check these against the actual host, twice.
 const channels=dualEvidence().channels.map((t,i)=>({
  source,unit:'mil',basis:'specified-planar',
  ...(typeof margin==='string'?{precisionMil:.001}:{}),
  ...(margin==='width'||margin==='width-auto'?{referencePolicy:'full-width'}:{}),
  entries:t.groups.map(({group,targetMil})=>({group,targetMil})),
  ...(i?{corridors:margin==='auto'||margin==='width-auto'?automaticCorridors():margin?marginCorridors():dualCorridors()}:{})
 }))
 return {source,channels}
}
function verifyPlan(v,source,margin){
 const series=dualEvidence().channels
 assert.equal(v.source,source)
 assert.equal(v.sheets,memorySheets)
 assert.equal(v.status,'HOLD')
 assert.equal(v.type,'route-inner-pair')
 assert.deepEqual(v.targets,pairTargets(source,margin))
 assert.equal(v.banks.length,2)
 assert.equal(v.lines,margin?6489:6509)
 assert.equal(v.spacing.gapMil,4.45)
 assert.equal(v.banks[0].reference.layer,21)
 for(const [i,t] of v.banks.entries()){
  assert.equal(t.source,source)
  assert.equal(t.status,'HOLD')
  assert.equal(t.jobs.length,64)
  assert.equal(t.vias,0)
  assert.equal(t.viaPads.length,i?22:6)
  assert.equal(t.widthMil,series[i].widthMil)
  assert.deepEqual(t.targets,v.targets.channels[i])
  assert.ok(Math.min(t.gaps.betweenMil,t.gaps.toExistingMil)>=(margin?4.05:4))
  assert.ok(innerLengths(t).maxDeviationMil<=(t.targets.precisionMil??5))
  if(margin==='width'){
   assert.equal(t.reference.layer,21)
   assert.equal(t.reference.strategy,'full-width')
   assert.equal(t.reference.changed,i?64:48)
   assert.equal(t.reference.steps.length,i?430:111)
  }
  assert.equal(geometry(t),margin==='width'?widthGeometry[i]:margin==='fine'?fineGeometry[i]:i&&margin?marginGeometry:series[i].geometry)
 }
}
function strobeTargets(v,src,data){
 for(const [i,channel] of ['A','B'].entries()){
  assert.deepEqual(strobeExercise(src,data,v.source,channel).entries,v.targets.channels[i].entries)
 }
}
export function jointSummary({report:v,board,output}){
 const margin=v.targets?.channels?.[0]?.referencePolicy==='full-width'?'width':
  v.targets?.channels?.[0]?.precisionMil!==undefined?'fine':
  v.targets?.channels?.[1]?.corridors?.minimumMil!==undefined
 assert.equal(fixedDrawing(board.rows.join('\n')),sample)
 verifyPlan(v,board.digest,margin)
 const done=parseBoard(output.src)
 assert.equal(done.digest,v.isolatedSha256)
 assert.deepEqual(routingStack(done).order,order)
 assert.deepEqual(v.drc,[1319,1063,1063,1063])
 assert.deepEqual(v.ratlines,[128,0,0,0])
 assert.deepEqual([v.netsChecked,v.unchanged,v.viasBefore,v.tracksBefore,v.rebuilt,v.files,v.formatErrors],
  [160,32,6645,24019,111,25,1384])
 assert.deepEqual([v.vias,v.stale,v.routeChanged.length],[0,0,0])
 assert.deepEqual([done.inventory.LINE,done.inventory.VIA,done.inventory.POURED,done.inventory.COMPONENT],
  [24019+v.lines,6645,111,1060])
 assert.equal(v.plots.length,10)
 strobeTargets(v,output.src,output.data)
 const routed=hostWires(v.banks,output.data.lines.value.shapes,output.data.bus.value.lengths)
 assert.deepEqual(routed,{nets:128,tracks:v.lines})
 const plots=order.map((layer,k)=>{
  const row=v.plots.find(t=>t.layer===layer)
  const count=done.shapes.filter(t=>t.type==='LINE'&&t.layer===layer).length
  const added=v.banks.flatMap(t=>t.jobs.filter(j=>(j.layer??t.layer)===layer)).reduce((s,j)=>s+j.added.length,0)
  assert.deepEqual([row.existing,row.added],[count-added,added])
  return {layer,physical:k+1,tracks:count,added}
 })
 return {mode:typeof margin==='string'?margin:margin?'margin':'joint',status:v.status,source:v.source,hash:v.hash,final:v.isolatedSha256,
  ratlines:v.ratlines,drc:v.drc,formatErrors:v.formatErrors,routed,plots,spacing:v.spacing,
  tracks:done.inventory.LINE,vias:v.viasBefore,unchanged:v.unchanged,pours:v.rebuilt,files:v.files,
  banks:v.banks.map(t=>({channel:t.group[0],geometry:geometry(t),gaps:t.gaps,tracks:t.lines,
   maxDeviationMil:innerLengths(t).maxDeviationMil,spreadMil:t.spreadMil}))}
}
export function prepareJoint(path,out,margin=false,log=console.log){
 const original=project(path)
 const arg=realpathSync(path),home=statSync(arg).isDirectory()?arg:
  arg.toLowerCase().endsWith('.epcb2')?dirname(dirname(arg)):dirname(arg)
 const rel=relative(home,realpathSync(dirname(resolve(out))))
 assert.ok(isAbsolute(rel)||rel==='..'||/^\.\.[\\/]/.test(rel),'请将练习输出放在工程外')
 const root=workspace(out)
 const open=original.b.digest===memorySource?
  project(buildFixture('channel',path,workspace(join(root,'stack')),log)):original
 const {src,b}=interruptBoth(open)
 assert.equal(fixedDrawing(src),sample)
 const input=join(root,'input')
 mkdirSync(input)
 mkdirSync(join(input,'pcb'))
 write(join(input,'Review.eprj3'),open.meta)
 write(join(input,'pcb','PCB.epcb2'),src)
 copySchematic(input,open.schematic)
 const f=project(input)
 assert.equal(f.src,src)
 assert.equal(f.schematic.digest,memorySheets)
 const table=pairTargets(b.digest,margin)
 write(join(root,'length-targets.json'),table)
 original.unchanged()
 open.unchanged()
 f.unchanged()
 return {root,f,input,table}
}
export function replayJoint(dir){
 return jointSummary(replayInner(dir,{includeOutput:true}))
}
export function runJoint(path,out,margin=false,log=console.log){
 const {root,f,input,table}=prepareJoint(path,out,margin,log)
 const {src,meta,schematic}=f
 const {data}=inspectCopy(join(root,'open'),meta,src,laneNets(laneMap(src)),undefined,true,schematic)
 const {report:v}=innerPairPlan(src,data,schematic,table,21,log)
 // The exercise accepts auto allocation only when the concrete solution
 // matches the independently reviewed constrained variant exactly.
 verifyPlan(v,f.b.digest,margin==='auto'?'fine':margin==='width-auto'?'width':margin)
 strobeTargets(v,src,data)
 f.unchanged()
 const dir=join(root,'verified')
 const trial=runAgent(input,{out:dir,request:innerPairTicket(v),repour:true,log}).report
 assert.ok(!trial.failed&&trial.trial,'五步复检不完整，请保留日志并检查 verified/index.html')
 const result=replayJoint(dir)
 assert.equal(result.final,trial.trial.isolatedSha256)
 f.unchanged()
 write(join(root,'metrics.json'),result)
 return result
}
export function main(args){
 const [mode,path,out,option]=args
 if(args.length===2&&mode==='--replay'&&path&&!path.startsWith('--')){
  console.log(JSON.stringify(replayJoint(path),null,2))
  return
 }
 if(!['--prepare','--run'].includes(mode)||![3,4].includes(args.length)||args.slice(1,3).some(t=>!t||t.startsWith('--'))||
  ![undefined,'--margin','--fine','--auto','--width'].includes(option))
  throw Error('用法  node examples/ten-joint.mjs --prepare|--run 公开H610工程或现有A断线输入 全新目录 [--margin|--fine|--auto|--width] | --replay 已复检目录')
 const selection=option==='--width'?'width-auto':option==='--auto'?'auto':option==='--fine'?'fine':!!option
 if(mode==='--prepare'){
  const p=prepareJoint(path,out,selection)
  console.log('仅生成 128 条断线输入和两套长度目标。未执行布线。 '+p.input)
 }else{
  const result=runJoint(path,out,selection)
  console.log('HOLD · 飞线 '+result.ratlines.join(' → ')+'，PCB 报错 '+result.drc.join(' → ')+'。仅供复核。')
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{main(process.argv.slice(2))}catch(e){console.error(String(e.message).slice(0,420));process.exitCode=1}
}
