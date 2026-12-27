// Only the retrospective test gets the intact reference. The repair and
// replay functions receive the damaged project, the request and captures.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {replayClearance} from '../solver/clearance-runs.mjs'
import {clearancePage,authorize} from '../solver/clearance.mjs'
import {nativeBus} from '../skills/routemind/scripts/bus.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'

const [exe,reference,automatic,tuned,result,page]=process.argv.slice(2)
assert.ok(page,'expected solver, reference, direct run, tuned run, new summary file and new comparison page')
const [a,b]=[automatic,tuned].map(dir=>replayClearance(exe,dir))
const original=project(reference),damaged=project(join(automatic,'source'))
const names=laneNets(laneMap(original.src))
const lengths=(dir,q)=>nativeBus(q.b,json(join(dir,'host-net.json')).value.target,json(join(dir,'host-bus.json')),names)
const expected=lengths(reference,original)
assert.equal(damaged.b.uuid,original.b.uuid)
assert.equal(damaged.schematic.digest,original.schematic.digest)
assert.equal(a.plan.template.sha256,b.plan.template.sha256)
assert.deepEqual(a.plan.template,b.plan.template)
const replaced=original.b.shapes.filter(t=>!damaged.b.items.has(t.id))
const injected=damaged.b.shapes.filter(t=>!original.b.items.has(t.id))
assert.equal(injected.length,80)
assert.equal(replaced.length,16)
assert.equal(new Set(replaced.map(t=>t.net)).size,16)
assert.ok(injected.every(t=>!t.via&&[15,16].includes(t.layer)))
assert.deepEqual(replaced.map(t=>t.net).sort(),[...a.verified.items].sort())
const {template,summary}=a.plan
assert.deepEqual(summary,{groups:16,overlap:12,removed:48,locked:24,bridges:14,baseline:43})
assert.throws(()=>authorize(a.plan,{...template,items:template.items.slice(1)}))
const runs=[]
for(const [i,{verified:v,plan}] of [a,b].entries()){
 const dir=join(i?tuned:automatic,'poured'),final=project(dir),measured=lengths(dir,final)
 const removed=new Set(plan.template.items.flatMap(t=>t.remove))
 const retained=damaged.b.shapes.filter(t=>!removed.has(t.id))
 assert.equal(removed.size,48)
 assert.ok(injected.filter(t=>removed.has(t.id)).length===48)
 assert.ok(retained.every(t=>damaged.b.rows[t.index]===final.b.rows[final.b.items.get(t.id).index]))
 assert.equal(v.retained.records,retained.length)
 assert.deepEqual(v.drc,[91,75,43,43,43])
 assert.deepEqual(v.ratlines,[0,16,0,0,0])
 assert.deepEqual(v.plots,['Gerber_InnerLayer1.G1','Gerber_InnerLayer2.G2'])
 const changes=new Map(v.extensions)
 assert.equal(changes.size,i?4:0)
 let maxError=0
 for(const n of names){
  const diff=measured.get(n)-expected.get(n)
  if(!changes.has(n))assert.equal(diff,0)
  maxError=Math.max(maxError,Math.abs(diff-(changes.get(n)??0)))
 }
 assert.ok(maxError<.003)
 assert.ok(v.repairs.every(t=>t.minimum>=4)&&v.minimumMil>=4)
 assert.equal(v.status,'HOLD')
 runs.push({manual:changes.size,added:v.addedLines,preserved:retained.length,drills:v.unchangedDrills,
  drc:v.drc,ratlines:v.ratlines,tracked:names.length,matchingIntact:names.length-changes.size,
  requestedExtraMil:[...changes.values()].sort(),maxLengthErrorMil:+maxError.toFixed(6),
  minTrackClearanceMil:v.minimumMil,innerPlotsChanged:v.plots.length,repoured:v.repoured,
  existingPinDifferences:v.pinDifferences,existingChannelDifferences:v.channelDifferences,status:v.status})
 final.unchanged()
}
original.unchanged()
damaged.unchanged()
write(page,clearancePage(a.plan,a.verified,b.verified))
const evidence={case:'X86-PC controlled inner-layer bends, offline native captures',layers:4,affectedLayers:2,
 originalSegmentsReplaced:replaced.length,injectedSegments:injected.length,conflicts:summary,
 stages:['fault','opened','trial','repoured','reopened'],runs}
write(result,evidence)
console.log(JSON.stringify(evidence))
