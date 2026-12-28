// Replay the recorded sessions of a disposable public example. The example
// review only exercises the confirmation mechanism. It is not user consent.
import assert from 'node:assert/strict'
import {join,basename} from 'node:path'
import {existsSync,mkdirSync,readdirSync} from 'node:fs'
import {project,write,json} from '../skills/routemind/scripts/agent-host.mjs'
import {chooseLocked,lockTicket,verifyLocked} from '../skills/routemind/scripts/locked-options.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
const [root,evidence,out]=process.argv.slice(2)
assert.ok(root&&evidence)
const previous=json(new URL('../evidence/h610-end-boundary.json',import.meta.url))
const input=join(root,'h610-end-repeat','reopened'),dir=join(root,'h610-via-field')
function capture(path){
 const p=project(path)
 const data=Object.fromEntries(readdirSync(path).filter(n=>/^host-\w+\.json$/.test(n))
  .map(n=>[n.slice(5,-5),json(join(path,n))]))
 assert.equal(data.lines.value.source,p.b.digest)
 return {p,data}
}
const {p,data}=capture(input),{p:end,data:last}=capture(join(dir,'poured'))
const intermediate=project(join(dir,'rebuild')),raw=json(join(dir,'rebuild','repour.json'))
const {src,meta,schematic}=p
assert.equal(p.b.digest,previous.metrics.repeat.hash)
assert.ok(meta===end.meta&&[intermediate,end].every(t=>t.schematic.digest===schematic.digest))
const options=json(join(dir,'plan.json')),request=json(join(dir,'selected.json'))
assert.deepEqual(request,lockTicket(options,options.jobs.map(j=>j.key)))
const {candidate,jobs}=chooseLocked(src,options,request)
const changes=jobs.flatMap(t=>t.changes)
assert.ok(jobs.every(j=>j.method==='field'&&j.kind==='shift'&&!j.drop.length))
assert.deepEqual([jobs.length,changes.length,jobs.flatMap(t=>t.details).length],[26,44,60])
assert.equal(sha(candidate),'53b6054b321776b27cff8b6981ec0dc23787c11f3ec9f8566b9f43f7baca71f6')
for(const bad of [{acceptTraceReview:false},{field:false},{acceptStackRemoval:true},{copyOnly:false},
 {reviewed:request.reviewed.slice().reverse()},{sha256:previous.prior}]){
 assert.throws(()=>chooseLocked(src,options,{...request,...bad}))
}
for(const contact of [true,false]){
 const j=jobs.find(t=>t.changes.some(m=>m.tracks.length)===contact)
 const ticket=lockTicket(options,[j.key])
 assert.equal(ticket.acceptTraceReview,contact)
 assert.deepEqual(chooseLocked(src,options,ticket).jobs,[j])
}
let result
if(out){
 const events=[]
 const stage=path=>{mkdirSync(path);events.push(basename(path))}
 const inspect=(path,manifest,text,nets,run,cam,sch)=>{
  const original=basename(path)==='source'
  assert.ok(manifest===meta&&text===(original?src:end.src)&&cam&&sch.digest===schematic.digest&&sch.compareNets)
  stage(path)
  return {data:original?data:last}
 }
 const rebuild=(path,manifest,text,exec,sch)=>{
  assert.ok(manifest===meta&&sch.digest===schematic.digest&&text===candidate)
  stage(path)
  return {saved:intermediate.src,raw}
 }
 const {report}=runAgent(input,{out,inspect,rebuild,repour:true,request})
 assert.deepEqual(events,['source','rebuild','poured'])
 assert.deepEqual(report.viaField,{groups:26,pairs:60})
 for(const file of ['via-field.html','locked-checked.html','index.html'])assert.ok(existsSync(join(out,file)))
 assert.ok(!report.failed)
 assert.deepEqual(report.trial,json(join(out,'recheck.json')))
 result=report.trial
}else result=verifyLocked(src,data,schematic,request,intermediate.src,raw,end.src,last)
assert.ok(result.field&&result.status==='HOLD'&&result.hash===end.b.digest)
assert.deepEqual(result.items,request.reviewed.map(t=>t.key))
assert.deepEqual(result.drc,[837,777])
assert.deepEqual(result.ratlines,[0,0])
assert.deepEqual(result.holes,[836,776])
assert.deepEqual([result.pours,result.removed,result.changed,result.withTraces,result.traceCount],[109,0,44,15,21])
assert.ok(result.minimumMil>=result.ruleMil&&result.maxTravelMil<=8)
const edits=new Map(changes.map(t=>[t.id,t]))
let tracks=0,untouched=0
for(const obj of p.b.shapes){
 const next=end.b.items.get(obj.id),edit=edits.get(obj.id)
 if(edit){
  assert.ok(obj.via&&obj.value.locked)
  assert.deepEqual(next.value,{...obj.value,centerX:edit.to[0],centerY:edit.to[1]})
 }else{
  assert.ok(p.b.rows[obj.index]===end.b.rows[next.index])
  if(obj.via)untouched++
  else tracks++
 }
}
assert.equal(untouched+edits.size,result.drills)
assert.equal(tracks,32427)
const byNet=Object.entries(Object.groupBy(jobs,j=>j.net)).map(([net,group])=>({
 net,groups:group.length,moved:group.flatMap(j=>j.changes).length,cleared:group.flatMap(j=>j.pairs).length
}))
const {items,...metrics}=result
const record={upstream:previous.upstream,sample:previous.sample,
 assumptions:[...previous.assumptions,'Public test copy only. Assumed review of 26 locked via groups and fixed traces. No electrical, thermal, or manufacturing approval.'],
 candidate:sha(candidate),groups:jobs.length,blocked:options.blocked.length,byNet,tracks,untouched,
 measuredPairs:data.lengths.value.pairs.length,measuredNets:data.bus.value.lengths.length,
 retainedNetDifferences:data.pair.value.comparison.diff.length,metrics}
for(const file of [p,intermediate,end])file.unchanged()
if(existsSync(evidence))assert.deepEqual(json(evidence),record)
else write(evidence,record)
console.log('Replayed',result.drc,result.holes,record.measuredPairs,record.measuredNets,record.retainedNetDifferences)
