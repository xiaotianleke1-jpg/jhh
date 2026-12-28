// Use the original board and the independent native project captures, not
// saved dashboard counts. No external designs are included in this repo.
import {join} from 'node:path'
import {readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {project,write,json} from '../skills/routemind/scripts/agent-host.mjs'
import {blankPlan,selectBlank,adoptTracks,verifyBlank} from '../skills/routemind/scripts/blank.mjs'
import {guardedInput,nearestDrill} from '../skills/routemind/scripts/blank-obstacles.mjs'
import {routedPaths} from '../skills/routemind/scripts/blank-paths.mjs'
import {connectorGuide,guideSource,branchComparison,verifyGuide} from '../skills/routemind/scripts/blank-guide.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {inspected} from '../skills/routemind/scripts/legacy.mjs'

const [input,replay,out]=process.argv.slice(2)
assert.ok(input&&replay,'provide original PCB2.epcb2 and local replay folder')
const original=project(input),sessions=new Set()
const usb=['P815_USB_DM','P814_USB_DP']
function capture(dir){
 const p=project(dir)
 assert.equal(p.schematic.digest,original.schematic.digest)
 const data=Object.fromEntries(readdirSync(dir).filter(s=>/^host-\w+\.json$/.test(s))
  .map(n=>[n.slice(5,-5),json(join(dir,n))]))
 return {...p,data}
}
function replayRun(tag,mode){
 const dir=join(replay,tag)
 const load=name=>json(join(dir,name+'.json'))
 const p=capture(join(dir,'source')),engine=capture(join(dir,'engine')),z=capture(join(dir,'trial'))
 assert.ok(p.src===original.src&&p.meta===original.meta&&z.meta===original.meta)
 for(const s of [p,engine,z])s.unchanged()
 const plan=blankPlan(p.src,p.data,p.schematic)
 const choice=selectBlank(plan,load('selected')),job=load('engine/job'),log=load('engine/saved')
 assert.equal(plan.jobs.length,46)
 assert.equal(choice.selected.length,46)
 assert.deepEqual(choice.guide,mode==='guide'?usb:undefined)
 assert.deepEqual(job.nets,choice.selected.filter(n=>!choice.guide?.includes(n)))
 assert.deepEqual(job.priority??[],choice.priority??[])
 assert.deepEqual(choice.priority,mode==='priority'?usb:undefined)
 assert.equal(log.state.jobId,job.jobId)
 assert.equal(log.state.state,'completed')
 assert.ok(!log.state.error&&!log.state.partial)
 assert.deepEqual(log.target,job.target)
 for(const t of [p.data.net.value.target,job.target,z.data.net.value.target]){
  assert.ok(t.parentProjectUuid&&!sessions.has(t.parentProjectUuid))
  sessions.add(t.parentProjectUuid)
 }
 const {rows,rats}=inspected(z.data.drc,z.data.net.value.target)
 assert.equal(rats.length,0)
 assert.ok(adoptTracks(p.src,engine.src,choice.selected)===z.src)
 assert.equal(z.b.inventory.REGION,p.b.inventory.REGION)
 assert.equal(plan.obstacles.length,2)
 assert.deepEqual(plan.connectors.map(c=>[c.ref,c.proof.length,c.inherited,c.proof.filter(t=>t.barrel?.slot).length]),
  [['H4',3,true,0],['USB1',16,false,4]])
 const check=()=>verifyBlank(p.src,p.data,p.schematic,choice,engine.src,z.src,z.data)
 if(mode==='control'){
  assert.ok(load('report').failed)
  assert.equal(rows.length,11)
  assert.ok(rows.every(r=>r.errorType==='Clearance Error'&&r.errorObjType.includes('Slot Region')))
  assert.throws(check,/11 项非断路/)
  return {drc:rows.length,opens:rats.length,accepted:false,reason:'Slot Region clearance errors'}
 }
 const base=guideSource(p.src,plan,choice)
 assert.deepEqual(load('engine/keepouts'),{input:sha(guardedInput(base,plan.obstacles)),holes:plan.obstacles})
 assert.equal(engine.b.inventory.REGION,4)
 assert.equal(rows.length,0)
 const v=check()
 assert.deepEqual(v,load('recheck'))
 assert.deepEqual(v,load('report').trial)
 assert.deepEqual(v.done,choice.selected)
 assert.deepEqual(v.remaining,[])
 assert.deepEqual(v.drc,[172,0])
 assert.deepEqual(v.opens,[126,0])
 assert.equal(v.plots.drills,v.vias)
 assert.equal(v.plots.viaFlashes,2*v.vias)
 assert.equal(v.plots.tracks,v.lines)
 assert.equal(v.lines,log.size)
 assert.equal(v.pins,175)
 assert.equal(v.status,'HOLD')
 assert.equal(v.nearestHoleMil,nearestDrill(z.b,plan.obstacles))
 assert.ok(v.nearestHoleMil>12)
 const routed=routedPaths(z.b,plan,v.done)
 const comparison=branchComparison(plan.pairGuide,routed)
 assert.equal(comparison.length,3)
 const deltas=comparison.map(t=>t.delta===null?null:+t.delta.toFixed(9))
 if(mode==='guide'){
  assert.deepEqual(v.guide,usb)
  assert.equal(job.nets.length,44)
  assert.deepEqual(job.seed.toSorted(),z.b.shapes.filter(t=>usb.includes(t.net)).map(t=>[t.id,t.net,!!t.via]).sort())
  verifyGuide(base,z.src,usb)
  const altered=z.src.replace(/("netName":"P81[45]_USB_D[PM]"[^\n]*?"width":)8,/,'$1'+'7,')
  assert.notEqual(sha(altered),sha(z.src))
  assert.throws(()=>verifyGuide(base,altered,usb),/改写/)
  assert.equal(connectorGuide(p.b,[...plan.jobs,{net:'MORE_USB_DP',pins:[1,2,3,4]}]),undefined)
  assert.equal(connectorGuide({...p.b,guardFailures:['unresolved']},plan.jobs),undefined)
  assert.equal(connectorGuide({...p.b,lockedLayers:new Set([2])},plan.jobs),undefined)
  assert.equal(connectorGuide(z.b,plan.jobs),undefined)
  assert.ok(comparison.slice(0,2).every(t=>t.delta!==null&&t.delta<.001&&t.pair.every(p=>p.vias===2)))
  assert.ok(comparison[2].delta>.8)
 }
 const measurement=usb.map(net=>{
  const g=routed.find(t=>t.net===net)
  const traces=z.b.shapes.filter(t=>t.net===net)
  const endpoints=g.paths.filter(t=>t.from.startsWith('U1.')&&t.to.startsWith('USB1.'))
  assert.equal(endpoints.length,2)
  const paths=endpoints.map(t=>{
   const edges=t.edges.map(i=>g.edges[i])
   assert.equal(edges.filter(t=>!t[0]).length,t.vias)
   const sum=edges.reduce((n,[,x,y,a,b])=>n+Math.hypot(x-a,y-b),0)
   assert.ok(Math.abs(sum-t.mil)<.000001)
   return {from:t.from,to:t.to,mm:+(sum*.0254).toFixed(3),vias:t.vias}
  })
  return {net,viaCount:traces.filter(t=>t.via).length,paths}
 })
 if(mode==='normal'){
  // A single mismatched shell mapping revokes the entire affected connector,
  // even though the remaining contacts have valid centers and net names.
  const damaged=structuredClone(p.data)
  const u=damaged.pads.value.components.find(c=>c.ref==='USB1')
  u.map.find(t=>t.primitiveId==='e58').net='N'
  const failed=blankPlan(p.src,damaged,p.schematic)
  assert.ok(failed.skipped.some(t=>t.net==='GND')&&failed.skipped.some(t=>t.net===usb[1]))
  assert.throws(()=>selectBlank(failed,choice))
  const header=structuredClone(p.data)
  header.pads.value.components.find(c=>c.ref==='H4').fp='fake'
  assert.ok(blankPlan(p.src,header,p.schematic).skipped.some(t=>t.net==='3V3'))
  const altered=structuredClone(z.data)
  altered.pads.value.components.find(c=>c.ref==='USB1').pads.find(t=>t.num==='13').holeAngle=0
  assert.throws(()=>verifyBlank(p.src,p.data,p.schematic,choice,engine.src,z.src,altered),/连接器/)
 }
 return {drc:v.drc,opens:v.opens,done:v.done.length,plots:v.plots,nearestHoleMil:v.nearestHoleMil,
  planarDifferenceMm:{contacts:deltas.slice(0,2),header:deltas[2]},
  format:plan.format,unresolved:plan.unresolved,contacts:v.connectors,measurement,
  networksWithMeasurablePaths:routed.filter(q=>q.paths?.length).length,status:v.status}
}
const report={upstream:'https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples',
 board:'RA6E2 PCB2, same placed two-layer design in all runs',source:original.b.digest,
 control:replayRun('ra6-connectors','control'),ordinary:replayRun('ra6-guarded','normal'),
 prioritized:replayRun('ra6-usb-priority','priority'),
 guided:replayRun('ra6-usb-guide','guide'),
 limits:'Planar centerline lengths only. No differential rules declared on this input. No power, signal, timing, or hardware validation.'}
original.unchanged()
if(out)write(out,JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report))
