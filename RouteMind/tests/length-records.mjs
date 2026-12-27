// Local recheck for the X86-PC experiment. Keep all host captures, requests,
// full coordinates, names and board files outside the source repository.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {nativeBus} from '../skills/routemind/scripts/bus.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {drawnTracks} from '../skills/routemind/scripts/terminal-plots.mjs'
import {memoryCheckpoint} from '../solver/memory.mjs'
import {lengthPlan,realizeLengths,lengthVerify} from '../solver/lengths.mjs'
import {replayClearance} from '../solver/clearance-runs.mjs'

const [exe,prior,dir,swapped,output]=process.argv.slice(2)
assert.ok(output,'expected solver, clearance run, tuning run, swapped request and new summary path')
const {verified:before}=replayClearance(exe,prior)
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
const command=json(join(dir,'selected.json')),alt=json(swapped)
const p=lengthPlan(exe,a.src,a.data,a.schematic,command)
assert.ok(p.cut===o.src)
const stage=realizeLengths(exe,p,a.data,o.data,a.schematic,command)
assert.ok(stage.candidate===t.src)
memoryCheckpoint(stage,t.data)
const raw=json(join(dir,'rebuild','repour.json'))
const {verified:v}=lengthVerify(p,stage,o.data,a.schematic,t.data,saved.src,raw,f.src,f.data)
assert.deepEqual(v,json(join(dir,'recheck.json')))
assert.deepEqual(v,json(join(dir,'poured','verified.json')))
assert.equal(v.status,'HOLD')
assert.deepEqual(v.drc,[43,75,43,43,43])
assert.deepEqual(v.ratlines,[0,16,0,0,0])
assert.deepEqual(v.plots,['Gerber_InnerLayer1.G1','Gerber_InnerLayer2.G2'])
assert.equal(v.selection.count,16)
assert.equal(v.otherNets,144)
assert.equal(v.unchangedDrills,5659)
assert.ok(v.minimumMil>=4&&v.maxError<=.003)
const removed=new Set(p.records.flatMap(t=>t.remove))
const remaining=a.b.shapes.filter(t=>!removed.has(t.id))
assert.equal(removed.size,16)
assert.ok(remaining.every(t=>f.b.rows[f.b.items.get(t.id).index]===a.b.rows[t.index]))
assert.ok(a.b.shapes.every(t=>!removed.has(t.id)||!t.value.locked&&!t.via))
const priorSource=capture(join(prior,'source')),nets=laneNets(laneMap(a.src))
const measure=q=>nativeBus(q.b,q.data.net.value.target,q.data.bus,nets)
const old=measure(priorSource),start=measure(a),actual=measure(f)
for(const net of nets){
 if(v.items.includes(net))assert.ok(Math.abs(actual.get(net)-old.get(net))<=.003)
 else assert.equal(actual.get(net),start.get(net))
}
const layer='Gerber_TopLayer.GTL'
const strokes=drawnTracks(p.original.cam.files.get(layer))
assert.deepEqual(drawnTracks(stage.c.evidence.cam.files.get(layer)),strokes)
const tampered=structuredClone(command)
tampered.changes[0].copper[0].width++
assert.throws(()=>realizeLengths(exe,p,a.data,o.data,a.schematic,tampered),/同一组确认/)
const other=lengthPlan(exe,a.src,a.data,a.schematic,alt)
assert.deepEqual(alt.plan.targets,command.plan.targets)
assert.equal(alt.plan.skip.length,1)
const changed=command.changes.filter((c,i)=>c.id!==other.approval.changes[i].id)
assert.equal(changed.length,1)
assert.deepEqual(alt.plan.skip,[changed[0].id])
assert.ok(!other.approval.changes.some(t=>t.id===changed[0].id))
for(const q of [priorSource,a,o,t,saved,f])q.unchanged()
const evidence={case:'X86-PC controlled inner-layer repair followed by length restoration',
 stages:['repaired','opened','routed','repoured','reopened'],
 selected:v.selection,retained:remaining.length,otherNets:v.otherNets,checkedNets:v.controlledNets,
 matchedFormerLength:v.items.length,maxErrorMil:v.maxError,minimumMil:v.minimumMil,
 drc:v.drc,ratlines:v.ratlines,unchangedDrills:v.unchangedDrills,repoured:v.repoured,
 existingPinDifferences:v.pinDifferences,existingChannelDifferences:v.channelDifferences,
 topStrokes:strokes.length,changedInnerPlots:v.plots.length,alternatePreviewChanged:changed.length,status:v.status}
write(output,evidence)
console.log(JSON.stringify(evidence))
