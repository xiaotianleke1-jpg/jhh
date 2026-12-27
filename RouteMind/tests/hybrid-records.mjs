// Optional offline replay of the two local fault injections. No design input
// is ever read by the planner except the damaged copy and its own captures.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {replay} from '../solver/compare-runs.mjs'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {nativeBus} from '../skills/routemind/scripts/bus.mjs'

const [exe,intact,small,large,output]=process.argv.slice(2)
assert.ok(output,'expected solver, reference, two completed runs and a new output file')
const healthy=project(intact),all=laneNets(laneMap(healthy.src))
const lengths=(dir,p)=>nativeBus(p.b,json(join(dir,'host-net.json')).value.target,json(join(dir,'host-bus.json')),all)
const reference=lengths(intact,healthy),runs=[]
for(const [i,folder] of [small,large].entries()){
 const {verified:v,view}=replay(exe,folder)
 const input=project(join(folder,'source')),out=join(folder,'poured'),final=project(out)
 const q=view.memory.command,extra=new Map(q.extensions),count=i?24:16
 const bare=new Set(Array.from({length:count},(_,k)=>'M_DATA_A'+k))
 const cuts=new Set(Array.from({length:16},(_,k)=>'M_DATA_B'+k))
 assert.equal(healthy.schematic.digest,input.schematic.digest)
 assert.equal(healthy.b.uuid,input.b.uuid)
 assert.equal(input.meta,healthy.meta)
 assert.deepEqual(new Set(q.bundle.nets),bare)
 assert.deepEqual(new Set(v.items),new Set([...bare,...cuts]))
 assert.equal(q.bundle.banks[1].targetMil,2916)
 assert.deepEqual([...extra],[['M_DATA_B2',12],['M_DATA_B4',10],['M_DATA_B8',8],['M_DATA_B13',12]])
 const edges=healthy.b.shapes.filter(t=>!input.b.items.has(t.id))
 const breaks=edges.filter(t=>!bare.has(t.net))
 assert.equal(breaks.length,16)
 assert.deepEqual(new Set(breaks.map(t=>t.net)),cuts)
 assert.ok(breaks.every(t=>!t.via&&t.layer===16))
 assert.ok(!input.b.shapes.some(t=>bare.has(t.net)))
 const locks=input.b.shapes.filter(t=>t.value.locked&&!healthy.b.items.get(t.id)?.value.locked)
 assert.equal(locks.length,16)
 assert.deepEqual(new Set(locks.map(t=>t.net)),cuts)
 const skipped=new Set(edges.map(t=>t.index)),changed=new Set(locks.map(t=>healthy.b.items.get(t.id).index))
 assert.ok(healthy.b.rows.flatMap((row,k)=>skipped.has(k)?[]:[changed.has(k)?
  row.replace('"locked":false','"locked":true'):row]).join('\n')===input.src,'outside edits')
 const measured=lengths(out,final),extensions=[]
 let unchanged=0
 for(const net of all){
  const delta=measured.get(net)-reference.get(net)
  if(bare.has(net)){
   const rule=q.bundle.banks.find(g=>g.nets.includes(net))
   assert.ok(Math.abs(measured.get(net)-rule.targetMil)<=rule.toleranceMil)
  }else if(extra.has(net)){
   assert.ok(Math.abs(delta-extra.get(net))<=.003)
   extensions.push({requestedMil:extra.get(net),measuredMil:+delta.toFixed(6)})
  }else if(cuts.has(net))assert.ok(Math.abs(delta)<.000002)
  else {assert.equal(delta,0);unchanged++}
 }
 assert.equal(unchanged,all.length-bare.size-cuts.size)
 assert.deepEqual(v.drc,i?[123,51,43,43]:[107,43,43,43])
 assert.deepEqual(v.ratlines,[bare.size+cuts.size,0,0,0])
 assert.equal(v.newVias,bare.size)
 assert.equal(v.preallocated,!!i)
 assert.equal(v.stale,v.drc[1]-43)
 assert.equal(v.retained.locked,16)
 assert.equal(v.status,'HOLD')
 const {drc,ratlines,addedLines,newVias,retained,drills,profiles,sequence,stale,banks,repoured}=v
 runs.push({status:v.status,fromPads:bare.size,interrupted:cuts.size,unchanged,removedRecords:edges.length,
  drc,ratlines,addedLines,newVias,retained,drills,profiles,sequence,stale,banks,repoured,extensions,
  groups:v.groups.map(({id,layer,spreadMil})=>({id,layer,spreadMil}))})
 input.unchanged();final.unchanged()
 console.log(v.status,drc,ratlines,unchanged,'other lengths unchanged')
}
healthy.unchanged()
write(output,{host:'JLCEDA Pro 4.1.140.8cc86230',engine:'jhh-memory-v1',
 fixture:'Two controlled faults on the same previously edited four-layer X86-PC sample. Removed all tracks and vias for two or three byte lanes, removed one inner segment and locked one retained segment per net in two other lanes.',
 stages:['input','trial','repoured','reopened'],controlled:all.length,runs,
 limitations:['42 footprint clearances and one netlist error remain. General schematic comparison encountered duplicate component properties. The selected endpoints passed a separate pin check.',
 'Geometric lengths only. No timing, impedance, return path, power integrity or hardware signoff.']})
