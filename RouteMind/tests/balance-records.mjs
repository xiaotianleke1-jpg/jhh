// Local recheck for the X86-PC experiment. Keep all host captures, requests,
// full coordinates, names and board files outside the source repository.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {nativeBus} from '../skills/routemind/scripts/bus.mjs'
import {laneMap,laneNets,laneAudit} from '../skills/routemind/scripts/lanes.mjs'
import {drawnTracks} from '../skills/routemind/scripts/terminal-plots.mjs'
import {memoryCheckpoint} from '../solver/memory.mjs'
import {lengthPlan,realizeLengths,lengthVerify} from '../solver/lengths.mjs'


const [exe,prior,dir,review,output]=process.argv.slice(2)
assert.ok(output,'expected solver, restoration run, balance run, diagnostic request and new summary path')
const before=json(join(prior,'recheck.json'))
const capture=folder=>({...project(folder),data:Object.fromEntries(
 ['fmt','net','lines','lengths','pads','cam','bus','pair','drc'].map(name=>[name,json(join(folder,'host-'+name+'.json'))]))})
const [a,o,t,f]=['source','opened','trial','poured'].map(k=>capture(join(dir,k)))
const saved=project(join(dir,'rebuild'))
for(const q of [o,t,f,saved]){
 assert.equal(q.schematic.digest,a.schematic.digest)
 assert.equal(q.b.uuid,a.b.uuid)
 if(q!==saved)assert.ok(q.meta===a.meta)
}
assert.equal(before.hash,a.b.digest)
const command=json(join(dir,'selected.json'))
const p=lengthPlan(exe,a.src,a.data,a.schematic,command)
assert.ok(p.cut===o.src)
const stage=realizeLengths(exe,p,a.data,o.data,a.schematic,command)
assert.ok(stage.candidate===t.src)
memoryCheckpoint(stage,t.data)
const raw=json(join(dir,'rebuild','repour.json'))
const {verified:v,audit}=lengthVerify(p,stage,o.data,a.schematic,t.data,saved.src,raw,f.src,f.data)
assert.deepEqual(v,json(join(dir,'recheck.json')))
assert.deepEqual(v,json(join(dir,'poured','verified.json')))
assert.equal(v.status,'HOLD')
assert.deepEqual(v.drc,[43,99,55,43,43])
assert.deepEqual(v.ratlines,[0,28,0,0,0])
assert.deepEqual(v.plots,['Gerber_InnerLayer1.G1','Gerber_InnerLayer2.G2'])
assert.equal(v.selection.count,28)
assert.equal(v.otherNets,132)
assert.equal(v.unchangedDrills,5659)
assert.ok(v.minimumMil>=4&&v.maxError<=.003)
const removed=new Set(p.records.flatMap(t=>t.remove))
const remaining=a.b.shapes.filter(t=>!removed.has(t.id))
assert.equal(removed.size,28)
assert.ok(remaining.every(t=>f.b.rows[f.b.items.get(t.id).index]===a.b.rows[t.index]))
assert.ok(a.b.shapes.every(t=>!removed.has(t.id)||!t.value.locked&&!t.via))
assert.ok(v.pendingFills===12&&v.selection.locked===40&&v.selection.bridges===14)
assert.ok(v.selection.added===844&&v.selection.conflictingPairs===1&&v.selection.changedSite===3)
assert.equal(command.method,'fixed')
const analysis=laneAudit(a.src,a.data,laneMap(a.src)),nets=laneNets(laneMap(a.src))
const measure=q=>nativeBus(q.b,q.data.net.value.target,q.data.bus,nets)
const start=measure(a),actual=measure(f),goals=new Map(command.plan.targets)
assert.equal(nets.length,160)
for(const net of nets){
 if(goals.has(net))assert.ok(Math.abs(actual.get(net)-goals.get(net))<=.003)
 else assert.equal(actual.get(net),start.get(net))
}
const groups=v.groups.map(g=>{
 const ref=analysis.groups.find(t=>t.id===g.id),result=audit.groups.find(t=>t.id===g.id)
 const selected=ref.members.slice(0,8).filter(t=>goals.has(t.net))
 const target=Math.max(...ref.members.slice(0,8).map(t=>t.lengthMil))
 assert.ok(selected.length===7&&selected.every(t=>goals.get(t.net)===target))
 assert.equal(g.spreadMil,result.spreadMil)
 assert.equal(g.offsetMil,result.offsetMil)
 assert.equal(ref.strobeMil,result.strobeMil)
 assert.equal(ref.assignment,result.assignment)
 assert.ok(g.spreadMil<=.001)
 return {group:g.id,before:ref.spreadMil,after:g.spreadMil,strobe:ref.assignment,
  priorOffset:ref.offsetMil,finalOffset:g.offsetMil}
})
assert.deepEqual(groups.map(t=>t.group),['A/4','A/6','B/3','B/5'])
const layer='Gerber_TopLayer.GTL'
const strokes=drawnTracks(p.original.cam.files.get(layer))
assert.deepEqual(drawnTracks(stage.c.evidence.cam.files.get(layer)),strokes)
const tampered=structuredClone(command)
tampered.changes[0].copper[0].width++
assert.throws(()=>realizeLengths(exe,p,a.data,o.data,a.schematic,tampered),/同一组确认/)
// Tampering with the provisional layer or carrying any trial clearance
// issue past repour must invalidate the result. Check both independently.
const trialRow=t.data.drc.value.before.details.find(t=>t.name==='Clearance Error')
assert.equal(trialRow.count,12)
const altered=structuredClone(t.data.drc)
altered.value.before.details.find(t=>t.name==='Clearance Error').list[0].list[0].explanation.errData.layerIds=[15]
assert.throws(()=>memoryCheckpoint(stage,{...t.data,drc:altered}),/非目标错误/)
const kept=structuredClone(raw)
kept.value.after=kept.value.before
assert.throws(()=>lengthVerify(p,stage,o.data,a.schematic,t.data,saved.src,kept,f.src,f.data),/错误/)
const request=json(review),retryPlan=lengthPlan(exe,a.src,a.data,a.schematic,request)
assert.ok(!retryPlan.approval&&!retryPlan.cut&&!retryPlan.records)
const {blocked,ready}=retryPlan.retry
assert.equal(request.targets.length,29)
assert.deepEqual(blocked,[{net:'M_DATA_A0',tried:14}])
assert.deepEqual(ready,v.items)
assert.deepEqual(request.targets.filter(([n])=>ready.includes(n)),command.plan.targets)
for(const q of [a,o,t,saved,f])q.unchanged()
const evidence={case:'X86-PC inner-layer tuning to longest data line in each group, geometric experiment',
 stages:['restored','opened','routed','repoured','reopened'],units:'mil',
 selected:v.selection,retained:remaining.length,otherNets:v.otherNets,checkedNets:v.controlledNets,
 groups,maxErrorMil:v.maxError,minimumMil:v.minimumMil,provisionalFillErrors:v.pendingFills,
 drc:v.drc,ratlines:v.ratlines,unchangedDrills:v.unchangedDrills,repoured:v.repoured,
 existingPinDifferences:v.pinDifferences,existingChannelDifferences:v.channelDifferences,
 topStrokes:strokes.length,changedInnerPlots:v.plots.length,
 separateDiagnostic:{requested:request.targets.length,individuallyFeasible:ready.length,blocked:blocked.length,
  tried:blocked[0].tried,approval:false},status:v.status}
write(output,evidence)
console.log(JSON.stringify(evidence))
