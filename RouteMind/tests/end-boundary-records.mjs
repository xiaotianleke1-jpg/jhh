// Replay the public H610 example only. The explicit local review below
// models designer consent on a test copy, never on a user's PCB.
import assert from 'node:assert/strict'
import {join,basename} from 'node:path'
import {existsSync,mkdirSync,readdirSync} from 'node:fs'
import {project,write,json} from '../skills/routemind/scripts/agent-host.mjs'
import {checkEndTrial,trackEndPlan,chooseEnd} from '../skills/routemind/scripts/track-ends.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
const [root,evidence,out]=process.argv.slice(2)
assert.ok(root&&evidence)
const prior=json(new URL('../evidence/h610-track-end.json',import.meta.url))
const dir=join(root,'h610-track-end'),extra=join(root,'h610-end-repeat')
function capture(folder){
 const p=project(folder)
 const data=Object.fromEntries(readdirSync(folder).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(folder,n))]))
 assert.equal(p.schematic.digest,prior.control.sheets)
 return {p,data}
}
function stage(root,rebuild,open){
 const {p,data}=capture(join(root,open))
 assert.ok(p.meta===original.meta)
 const saved=project(join(root,rebuild))
 assert.ok(saved.schematic.digest===p.schematic.digest)
 return {isolated:p.src,last:data,saved:saved.src,raw:json(join(root,rebuild,'repour.json'))}
}
const {p:original,data}=capture(join(dir,'source')),base=json(join(dir,'selected.json'))
assert.equal(original.b.digest,prior.prior)
const first=stage(dir,'rebuild','poured'),second=stage(extra,'repeat','reopened')
const {src,schematic,meta}=original
const deny=()=>assert.fail('A missing or incorrect local review must not reach the repeat session')
let boundary
assert.throws(()=>checkEndTrial(src,data,schematic,base,first,deny),err=>{
 assert.ok(err.review?.failed&&err.review.hash===prior.result.hash)
 boundary=err.boundary
 return !!boundary
})
assert.equal(boundary.segments.length,6)
assert.deepEqual(boundary.segments.map(s=>s.inherited),[false,false,false,true,false,false])
assert.equal(boundary.boundMicrons,.268011)
assert.equal(boundary.extentMil,28.440212)
const reviewPour={fingerprint:boundary.fingerprint,acceptLocalChange:true,repeatOnCopy:true}
const request={...base,reviewPour}
assert.throws(()=>checkEndTrial(src,data,schematic,{...base,reviewPour:{...reviewPour,fingerprint:'f'.repeat(64)}},first,deny),/已确认的光绘不符/)
const replay=text=>{assert.ok(text===first.isolated);return second}
let trial
if(out){
 const {candidate}=chooseEnd(src,trackEndPlan(src,data,schematic),base)
 const sub=(path,expected)=>{assert.equal(basename(path),expected);mkdirSync(path)}
 const run=(ticket,destination)=>{
  const events=[]
  const inspect=(path,manifest,text,nets,run,cam,sch)=>{
   const key=basename(path),record={source:{isolated:src,last:data},poured:first,reopened:second}[key]
   assert.ok(manifest===meta&&record&&record.isolated===text&&cam&&sch.digest===schematic.digest&&sch.compareNets)
   sub(path,key);events.push(key);return {data:record.last}
  }
  const rebuild=(path,manifest,text,exec,sch)=>{
   assert.ok(manifest===meta&&sch.digest===schematic.digest)
   const name=basename(path)
   assert.ok(name==='rebuild'?text===candidate:name==='repeat'&&text===first.isolated)
   sub(path,name);events.push(name);return name==='rebuild'?first:second
  }
  const agent=()=>runAgent(join(dir,'source'),{out:destination,inspect,rebuild,repour:true,request:ticket})
  if(!ticket.reviewPour){
   assert.throws(agent,/其余铜层光绘变化/)
   assert.deepEqual(events,['source','rebuild','poured'])
   assert.ok(!existsSync(join(destination,'recheck.json')))
   assert.deepEqual(json(join(destination,'track-end-boundary.json')),boundary)
   assert.ok(existsSync(join(destination,'track-end-held.html')))
   return
  }
  const {report}=agent()
  assert.deepEqual(events,['source','rebuild','poured','repeat','reopened'])
  assert.ok(!report.failed&&existsSync(join(destination,'track-end-checked.html')))
  assert.deepEqual(report.trial,json(join(destination,'recheck.json')))
  return report.trial
 }
 mkdirSync(out)
 run(base,join(out,'held'))
 trial=run(request,join(out,'reviewed'))
}else trial=checkEndTrial(src,data,schematic,request,first,replay)
assert.equal(trial.status,'HOLD')
assert.equal(trial.failed,undefined)
assert.deepEqual(trial.boundary,boundary)
assert.equal(trial.hash,prior.result.hash)
assert.deepEqual(trial.drc,[838,837])
assert.equal(trial.repeat.sessions,5)
assert.equal(trial.repeat.files,21)
assert.equal(trial.repeat.ratlines,0)
assert.equal(trial.repeat.errors,837)
assert.equal(trial.repeat.pours,109)
assert.equal(trial.tracksUnchanged,32426)
assert.deepEqual(trial.cam,[2.945276,3.745276])
const {copperChanges,boundary:local,...metrics}=trial
const record={upstream:prior.upstream,sample:prior.sample,prior:prior.prior,
 assumptions:[...prior.assumptions,'Disposable public copy only. Modelled explicit acceptance of the exact local positive pour change after the strict rejection. No design or production approval.'],
 strictRejected:true,changedInstructions:copperChanges[0].count,
 local:{...local,segments:local.segments.map(({curves,...info})=>info)},metrics}
if(existsSync(evidence))assert.deepEqual(json(evidence),record)
else write(evidence,record)
original.unchanged()
console.log('Original strict trial rejected. Bound in microns',local.boundMicrons,'reviewed',trial.drc,trial.repeat)
