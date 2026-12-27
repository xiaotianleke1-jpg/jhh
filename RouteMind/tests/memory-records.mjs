// Optional integration test for recorded local EDA runs. No editor or network.
// node tests/memory-records.mjs <solver> <intact> <auto> <tuned> <new-summary.json>
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {replay} from '../solver/compare-runs.mjs'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {nativeBus} from '../skills/routemind/scripts/bus.mjs'

const [exe,intact,auto,tuned,output]=process.argv.slice(2)
assert.ok(output,'expected a solver, intact capture, two complete runs and a new output file')
const healthy=project(intact),a=project(join(auto,'source')),b=project(join(tuned,'source'))
assert.equal(a.b.digest,b.b.digest)
assert.equal(healthy.schematic.digest,a.schematic.digest)
assert.equal(healthy.b.uuid,a.b.uuid)
const edges=healthy.b.shapes.filter(t=>!a.b.items.has(t.id))
const locks=a.b.shapes.filter(t=>t.value.locked&&!healthy.b.items.get(t.id)?.value.locked)
assert.equal(edges.length,32)
assert.ok(edges.every(t=>!t.via))
assert.equal(new Set(edges.map(t=>t.net)).size,32)
assert.equal(locks.length,32)
const omitted=new Set(edges.map(t=>t.index)),changed=new Set(locks.map(t=>healthy.b.items.get(t.id).index))
assert.equal(healthy.b.rows.flatMap((line,i)=>omitted.has(i)?[]:[changed.has(i)?
 line.replace('"locked":false','"locked":true'):line]).join('\n')===a.src,true,'other input edits')
const names=laneNets(laneMap(healthy.src))
const lengths=(dir,p)=>nativeBus(p.b,json(join(dir,'host-net.json')).value.target,json(join(dir,'host-bus.json')),names)
const reference=lengths(intact,healthy)
const same=(t,v)=>v.net===t.net&&!v.via&&v.r===t.r&&v.layer===t.layer&&
 [t.a,t.b].every(p=>[v.a,v.b].some(q=>q.every((x,i)=>x===p[i])))
const runs=[]
for(const [i,folder] of [auto,tuned].entries()){
 const {verified:v,view}=replay(exe,folder)
 const out=join(folder,'poured'),final=project(out),readback=lengths(out,final)
 const added=final.b.shapes.filter(t=>!a.b.items.has(t.id))
 const extra=new Map(view.memory.command.extensions)
 assert.equal(extra.size,i?4:0)
 const extensions=[]
 for(const net of names){
  const delta=readback.get(net)-reference.get(net)
  if(extra.has(net)){
   assert.ok(Math.abs(delta-extra.get(net))<=.003)
   extensions.push({net,requestedMil:extra.get(net),measuredMil:+delta.toFixed(6)})
  }else assert.ok(Math.abs(delta)<.000002)
 }
 const matches=edges.filter(t=>added.some(v=>same(t,v)))
 assert.equal(matches.length,32-extra.size)
 assert.ok(matches.every(t=>!extra.has(t.net)))
 assert.equal(added.length,v.addedLines)
 assert.ok(added.every(t=>!t.via))
 assert.deepEqual(v.drc,[107,43,43,43])
 assert.deepEqual(v.ratlines,[32,0,0,0])
 runs.push({mode:i?'manual length increases':'automatic',status:v.status,addedTracks:v.addedLines,
  newVias:0,restoredSegmentsMatchingOriginal:matches.length,extensions,
  unchangedMemoryLengths:names.length-extra.size,originalSignalsRetained:v.retained,
  minimumClearanceToOtherTracksAndViasMil:v.minimumMil,drillsChecked:v.unchangedDrills,
  pairLegsChecked:v.pairLegs,repoured:v.repoured,changes:v.plots,
  drc:v.drc,ratlines:v.ratlines,existingPinDifferences:v.pinDifferences,
  existingChannelDifferences:v.channelDifferences,
  groups:v.groups.map(({id,layer,spreadMil})=>({id,layer,spreadMil}))})
 final.unchanged()
 console.log(i,v.status,v.drc,v.ratlines,matches.length,extensions.length)
}
healthy.unchanged();a.unchanged();b.unchanged()
write(output,{host:'JLCEDA Pro 4.1.140.8cc86230',engine:'jhh-memory-v1',
 fixture:'Four-layer X86-PC working copy with earlier local revisions. Deliberately removed one straight track per net, 16 on each of the two inner signal layers. Locked 32 remaining tips. The intact file is used only for this independent comparison.',
 stages:['input','trial','repoured','reopened'],memoryNets:names.length,groupsTouched:4,affected:32,runs,
 limitations:['42 footprint clearances and 1 netlist error remain. General schematic check reports duplicate component properties. Local endpoint comparison found no mismatch on the selected nets.',
 'Measured planar lengths only. No verification of timing, SI, power integrity, return paths or fabrication.']})
