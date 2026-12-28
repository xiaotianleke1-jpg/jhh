// Independent replay on the public six-layer board. The fixture assumes
// reviewed positions. It is never an authorization file for another job.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readdirSync,readFileSync} from 'node:fs'
import {isDeepStrictEqual as eq} from 'node:util'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {spacingPlan,verifiedCopperSnapshot,drillOverlaps} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {lockedOptions,chooseLocked,lockTicket,verifyLocked} from '../skills/routemind/scripts/locked-options.mjs'
import {isolatePours} from '../skills/routemind/scripts/pair-pours.mjs'
const [root,output]=process.argv.slice(2)
assert.ok(root,'provide the replay directory')
const dir=join(root,'h610-lock-review'),first=join(root,'h610-links-spacing','poured')
const earlier=JSON.parse(readFileSync(new URL('../evidence/h610-numbered-links.json',import.meta.url),'utf8'))
const record=earlier.spacing.result,input=project(first)
assert.equal(input.b.digest,record.hash)
const sessions=new Set()
function session(target){
 const uuid=target?.parentProjectUuid
 assert.ok(uuid&&!sessions.has(uuid))
 sessions.add(uuid)
}
function open(stage){
 const where=join(dir,stage),p=project(where)
 assert.equal(p.schematic.digest,input.schematic.digest)
 p.unchanged()
 if(stage==='rebuild'){
  // Saving this old import converts config, owner and document versions.
  // Only pour caches are imported from this intermediate save. Confirm
  // the binding here, then compare the entire reopened manifest below.
  const original=JSON.parse(input.meta),now=JSON.parse(p.meta)
  assert.equal(p.b.uuid,input.b.uuid)
  const stable=obj=>Object.fromEntries(Object.entries(obj).filter(([key])=>!['version','updateTime','zIndex'].includes(key)))
  for(const key of ['boards','sheets','panels','blockSymbols'])assert.deepEqual(now.profile[key],original.profile[key])
  for(const key of ['pcbs','schematics']){
   assert.deepEqual(Object.keys(now.profile[key]).sort(),Object.keys(original.profile[key]).sort())
   for(const id in original.profile[key])assert.deepEqual(stable(now.profile[key][id]),stable(original.profile[key][id]))
  }
  const raw=json(join(where,'repour.json'))
  session(raw.value.target)
  return {p,raw}
 }
 assert.ok(p.meta===input.meta)
 const data=Object.fromEntries(readdirSync(where).filter(n=>/^host-\w+\.json$/.test(n))
  .map(n=>[n.slice(5,-5),json(join(where,n))]))
 assert.equal(data.lines.value.source,p.b.digest)
 session(data.net.value.target)
 return {p,data}
}
session(json(join(first,'host-net.json')).value.target)
const {p:prev,data}=open('source'),{p:saved,raw}=open('rebuild'),{p:end,data:last}=open('poured')
assert.equal(sessions.size,4)
assert.ok(prev.src===input.src)
const sch=prev.schematic,request=json(join(dir,'selected.json'))
const plan=spacingPlan(prev.src,data,sch)
const choices=lockedOptions(verifiedCopperSnapshot(prev.b,data),plan)
assert.deepEqual(request,lockTicket(choices,choices.jobs.map(t=>t.key)))
const {jobs,candidate}=chooseLocked(prev.src,choices,request)
assert.ok(isolatePours(candidate,saved.src,raw,true,true,true).candidate===end.src)
const stacks=jobs.filter(j=>j.kind==='stack'),shifts=jobs.filter(j=>j.kind==='shift')
const changes=new Map(shifts.flatMap(t=>t.changes.map(c=>[c.id,c])))
const dropped=new Set(stacks.flatMap(t=>t.drop.map(c=>c.id)))
assert.deepEqual([stacks.length,shifts.length,changes.size,dropped.size],[4,42,110,6])
assert.equal(jobs.flatMap(j=>j.pairs).length,155)
assert.ok(shifts.some(j=>j.remaining>0))
for(const j of stacks){
 const unknown=chooseLocked(prev.src,choices,lockTicket(choices,[j.key]))
 assert.equal(unknown.jobs.length,1)
 assert.ok(j.contacts.layers.length>=2)
}
for(const bad of [{copyOnly:false},{acceptStackRemoval:false},{acceptPositionChanges:false},
 {reviewed:request.reviewed.map((v,i)=>i?v:{...v,digest:'invalid'})},{sha256:earlier.links.source}]){
 assert.throws(()=>chooseLocked(prev.src,choices,{...request,...bad}))
}
let tracks=0,unchanged=0
for(const v of prev.b.shapes){
 const t=end.b.items.get(v.id)
 if(dropped.has(v.id)){
  assert.ok(v.via&&v.value.locked&&!t)
  continue
 }
 if(changes.has(v.id)){
  const c=changes.get(v.id)
  assert.ok(v.via&&t.via&&t.value.locked&&v.value.locked&&eq(c.to,t.a)&&eq(c.from,v.a))
  assert.deepEqual({...v.value,centerX:c.to[0],centerY:c.to[1]},t.value)
  continue
 }
 assert.ok(prev.b.rows[v.index]===end.b.rows[t.index])
 if(v.via)unchanged++
 else tracks++
}
assert.equal(tracks,earlier.links.unchangedTracks)
assert.equal(unchanged+changes.size+dropped.size,record.drills)
const via=end.b.shapes.filter(t=>t.via)
assert.equal(drillOverlaps(via).length,0)
const result=verifyLocked(prev.src,data,sch,request,saved.src,raw,end.src,last)
assert.deepEqual(result,json(join(dir,'recheck.json')))
assert.deepEqual(result,json(join(dir,'report.json')).trial)
assert.equal(result.status,'HOLD')
assert.deepEqual(result.drc,[993,838])
assert.deepEqual(result.holes,[991,836])
assert.deepEqual(result.ratlines,[0,0])
assert.deepEqual(result.overlapCounts,[9,0])
assert.equal(result.formatErrors,record.formatErrors)
assert.equal(result.layers,6)
assert.equal(result.drills,6640)
assert.equal(result.viaFlashes,39840)
const finalPlan=spacingPlan(end.src,last,sch)
assert.equal(finalPlan.total,result.holes[1])
assert.equal(finalPlan.locked,plan.locked-155)
assert.equal(finalPlan.review.unverified,0)
assert.equal(finalPlan.eligible,plan.eligible)
assert.equal(finalPlan.other,plan.other)
const report={
 upstream:earlier.upstream,sample:earlier.sample,
 prior:record.hash,priorAssumption:earlier.assumption,
 assumption:'Only for a disposable public H610 test copy. Assumed 4 drill stacks redundant and 42 groups eligible for locked-position changes. No claim of designer approval or production readiness.',
 result,unchangedTracks:tracks,unchangedVias:unchanged,groups:{stacks:stacks.length,shifts:shifts.length,
  partial:shifts.filter(t=>t.remaining>0).length,stackFindings:stacks.flatMap(j=>j.pairs).length,shiftFindings:shifts.flatMap(j=>j.pairs).length},
 remaining:{locked:finalPlan.locked,other:finalPlan.other,unlocked:finalPlan.eligible,clusters:finalPlan.review.groups.length,
  nonHole:verifiedCopperSnapshot(end.b,last).rows.filter(t=>t.errorObjType!=='Hole to Hole').map(t=>t.errorObjType).sort()}
}
input.unchanged();prev.unchanged();saved.unchanged();end.unchanged()
if(output)write(output,JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report,null,2))
