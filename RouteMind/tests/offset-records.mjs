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
assert.ok(output,'expected solver, restoration run, offset run, relocation request and new summary path')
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
assert.deepEqual(v.drc,[43,95,43,43,43])
assert.deepEqual(v.ratlines,[0,26,0,0,0])
assert.deepEqual(v.plots,['Gerber_InnerLayer1.G1','Gerber_InnerLayer2.G2'])
assert.equal(v.selection.count,26)
assert.equal(v.otherNets,134)
assert.equal(v.unchangedDrills,5659)
assert.ok(v.minimumMil>=4&&v.maxError<=.003)
const removed=new Set(p.records.flatMap(t=>t.remove))
const remaining=a.b.shapes.filter(t=>!removed.has(t.id))
assert.equal(removed.size,97)
assert.ok(remaining.every(t=>f.b.rows[f.b.items.get(t.id).index]===a.b.rows[t.index]))
assert.ok(a.b.shapes.every(t=>!removed.has(t.id)||!t.value.locked&&!t.via))
assert.ok(v.pendingFills===0&&v.selection.locked===40&&v.selection.bridges===14)
assert.ok(v.selection.added===330&&v.selection.shorter===10&&v.selection.untouched===6)
assert.equal(command.method,'fixed')
const analysis=laneAudit(a.src,a.data,laneMap(a.src)),nets=laneNets(laneMap(a.src))
const measure=q=>nativeBus(q.b,q.data.net.value.target,q.data.bus,nets)
const start=measure(a),actual=measure(f)
assert.equal(nets.length,160)
assert.equal(v.limits.length,32)
const goals=new Map(v.limits.map(t=>[t.net,t]))
assert.equal(goals.size,32)
for(const net of nets){
 if(!v.items.includes(net))assert.equal(actual.get(net),start.get(net))
 if(!goals.has(net))continue
 const limit=goals.get(net)
 assert.equal(start.get(net),limit.before)
 assert.equal(actual.get(net),limit.after)
 assert.ok(Math.abs(actual.get(net)-limit.target)<=limit.tolerance)
 assert.equal(v.items.includes(net),Math.abs(start.get(net)-limit.target)>limit.tolerance)
}
assert.equal(v.items.filter(n=>actual.get(n)<start.get(n)).length,10)
assert.deepEqual(command.plan.bands,[['A/4',300,6],['A/6',300,6],['B/3',0,6],['B/5',0,6]])
const groups=v.groups.map(g=>{
 const ref=analysis.groups.find(t=>t.id===g.id),result=audit.groups.find(t=>t.id===g.id)
 const [,offset,tolerance]=command.plan.bands.find(([id])=>g.id===id)
 const reference=(ref.members[8].lengthMil+ref.members[9].lengthMil)/2
 const deviation=row=>+Math.max(...row.members.slice(0,8).map(t=>Math.abs(t.lengthMil-reference-offset))).toFixed(6)
 assert.ok(deviation(ref)>tolerance&&deviation(result)<=tolerance)
 assert.equal(g.spreadMil,result.spreadMil)
 assert.equal(g.offsetMil,result.offsetMil)
 assert.equal(ref.strobeMil,result.strobeMil)
 assert.equal(ref.assignment,result.assignment)
 assert.ok(g.spreadMil<ref.spreadMil&&Math.abs(g.offsetMil-offset)<Math.abs(ref.offsetMil-offset))
 return {group:g.id,before:ref.spreadMil,after:g.spreadMil,strobe:ref.assignment,
  priorOffset:ref.offsetMil,finalOffset:g.offsetMil,worstBefore:deviation(ref),worstAfter:deviation(result)}
})
assert.deepEqual(groups.map(t=>t.group),['A/4','A/6','B/3','B/5'])
const layer='Gerber_TopLayer.GTL'
const strokes=drawnTracks(p.original.cam.files.get(layer))
assert.deepEqual(drawnTracks(stage.c.evidence.cam.files.get(layer)),strokes)
const tampered=structuredClone(command)
tampered.changes[0].copper[0].width++
assert.throws(()=>realizeLengths(exe,p,a.data,o.data,a.schematic,tampered),/同一组确认/)
const wrong=structuredClone(command)
wrong.changes.find(c=>c.remove.length>1).remove.pop()
assert.throws(()=>realizeLengths(exe,p,a.data,o.data,a.schematic,wrong),/同一组确认/)
const request=json(review),retryPlan=lengthPlan(exe,a.src,a.data,a.schematic,request)
assert.deepEqual(request.skip,p.records.find(t=>t.net==='M_DATA_B29').remove)
assert.equal(request.skip.length,19)
assert.deepEqual(request.bands,command.plan.bands)
if(retryPlan.retry){
 assert.ok(!retryPlan.cut&&!retryPlan.approval&&retryPlan.retry.blocked.some(t=>t.net==='M_DATA_B29'))
}else{
 assert.ok(!retryPlan.records.flatMap(t=>t.remove).some(id=>request.skip.includes(id)))
}
for(const q of [a,o,t,saved,f])q.unchanged()
const evidence={case:'X86-PC shortening and extending data lines using experimental strobe offsets',
 stages:['restored','opened','routed','repoured','reopened'],units:'mil',
 selected:v.selection,retained:remaining.length,otherNets:v.otherNets,checkedNets:v.controlledNets,
 groups,maxErrorMil:v.maxError,minimumMil:v.minimumMil,provisionalFillErrors:v.pendingFills,
 drc:v.drc,ratlines:v.ratlines,unchangedDrills:v.unchangedDrills,repoured:v.repoured,
 existingPinDifferences:v.pinDifferences,existingChannelDifferences:v.channelDifferences,
 topStrokes:strokes.length,changedInnerPlots:v.plots.length,
 relocation:{protected:request.skip.length,preview:!!retryPlan.approval},status:v.status}
write(output,evidence)
console.log(JSON.stringify(evidence))
