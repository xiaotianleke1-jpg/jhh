// Offline replay. The baseline is the independently rebuilt, unguided
// board from matrix-board-records. No fixture boards are committed.
import assert from 'node:assert/strict'
import {existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {json,project,write} from '../skills/routemind/scripts/agent-host.mjs'
import {holePlan,holePage,verifyHoles} from '../skills/routemind/scripts/hole-detour.mjs'
import {fileDigests,readArchive} from '../skills/routemind/scripts/cam-files.mjs'
import {parseBoard} from '../skills/routemind/scripts/copper.mjs'
const [root,summary]=process.argv.slice(2)
assert.ok(root&&summary)
const docs=[],sessions=new Set()
const read=name=>{
 const dir=join(root,name),p=project(dir)
 docs.push(p)
 const data=Object.fromEntries(readdirSync(dir).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(dir,n))]))
 if(data.lines)assert.equal(data.lines.value.source,p.b.digest)
 return {...p,data}
}
const original=read('../badge-full/base-checked')
const {src,b,schematic:sch,data}=original
assert.equal(b.digest,'3f93d35ee9909a064e2f96ee07371d81a3ff2bd321121e2820da8b2be45ce601')
const request=json(join(root,'manual-ui.json'))
const first=holePlan(src,data,sch)
assert.deepEqual(first.ticket.choices,[0,0])
assert.deepEqual(request.choices,[1,1])
assert.deepEqual(first.report.groups.map(g=>g.choices.length),[3,3])
const hash=d=>fileDigests(readArchive(d.cam,d.net.value.target),true)
const keys=hash(data)
const run=(name,manual,live)=>{
 const start=live?read(name+'/source'):original
 const dir=join(root,name),req=json(join(dir,'selected.json'))
 assert.deepEqual(req,manual?request:first.ticket)
 assert.ok(start.src===src&&start.schematic.digest===sch.digest)
 const plan=holePlan(src,start.data,sch,req)
 const mid=read(name+'/rebuild'),end=read(name+'/poured')
 assert.equal(mid.schematic.digest,sch.digest)
 assert.equal(end.schematic.digest,sch.digest)
 const stage={saved:mid.src,raw:json(join(dir,'rebuild/repour.json')),isolated:end.src,last:end.data}
 const v=verifyHoles(src,start.data,sch,req,stage)
 if(live){
  for(const id of [start.data.net.value.target.parentProjectUuid,stage.raw.value.target.parentProjectUuid,end.data.net.value.target.parentProjectUuid]){
   assert.ok(id&&!sessions.has(id));sessions.add(id)
  }
  assert.deepEqual(json(join(dir,'recheck.json')),v)
  const r=json(join(dir,'report.json'))
  assert.deepEqual(r.trial,v)
  assert.equal(r.mode,manual?'request':'trial')
  assert.ok(!r.failed&&r.pages.some(t=>t.file==='hole-detour-checked.html'))
 }
 const copper=hash(end.data)
 assert.equal(v.hash,end.b.digest)
 assert.deepEqual(Object.keys(keys).filter(n=>keys[n]!==copper[n]).sort(),['Gerber_InnerLayer1.G1','Gerber_InnerLayer2.G2'])
 assert.deepEqual(v.drc,[3,0])
 assert.deepEqual(v.ratlines,[0,0])
 assert.deepEqual([v.nets,v.tracks,v.viaCount,v.removed,v.added,v.stale,v.pours],[74,2337,309,3,7,5,4])
 assert.deepEqual(v.changes.map(t=>t.after),manual?[15.6187,13.3039]:[13.4712,12.1404])
 assert.deepEqual(v.cam.layers.map(t=>t.vias),[12,3])
 assert.deepEqual(v.cam.layers.flatMap(t=>t.spokes).map(t=>[t.pad,t.net,t.strokeMil,t.overlapMil]),[['J1.13','GND',10,1]])
 assert.equal(v.status,'HOLD')
 // The only changed board records are the three target IDs, their seven
 // successors, and independently reconstructed fill caches.
 const base=parseBoard(src),result=parseBoard(end.src)
 for(const t of base.shapes){
  if(plan.removed.includes(t.id))assert.ok(!result.items.has(t.id))
  else assert.deepEqual(result.items.get(t.id).value,t.value)
 }
 for(const id of plan.added)assert.ok(result.items.has(id))
 assert.ok(holePage(plan,v).includes('HOLD'))
 return {v,stage,copper}
}
const auto=run('auto',false,false),manual=run('manual',true,false)
const ui=run('live-manual',true,true),cli=run('live',false,true)
// A new native repour assigns fresh 16-hex IDs inside pourFill. Require
// unique IDs before comparing every other byte, including the full paths.
function stableBoard(stage){
 const ids=new Set()
 const rows=parseBoard(stage.isolated).rows.map(line=>{
  if(!line.startsWith('{"type":"POURED",')||line.endsWith('|||'))return line
  const body=JSON.parse(line.slice(line.indexOf('||')+2).trim().replace(/\|$/,''))
  for(const {id} of body.pourFill){
   assert.ok(/^[0-9a-f]{16}$/.test(id)&&!ids.has(id))
   ids.add(id)
   const field='"id":"'+id+'"'
   assert.equal(line.split(field).length,2)
   line=line.replace(field,'"id":"<native>"')
  }
  return line
 })
 assert.equal(ids.size,132)
 return rows.join('\n')
}
for(const [left,right] of [[auto,cli],[manual,ui]]){
 assert.deepEqual(left.copper,right.copper)
 assert.ok(stableBoard(left.stage)===stableBoard(right.stage))
 const {hash:lh,...l}=left.v,{hash:rh,...r}=right.v
 assert.deepEqual(l,r)
}
assert.notDeepEqual(auto.copper,manual.copper)
for(const changed of [{confirmEndpoints:false},{proof:'stale'},{choices:[0,99]},{coords:[0,0]}]){
 assert.throws(()=>holePlan(src,data,sch,{...request,...changed}),/路径|已变化/)
}
assert.throws(()=>verifyHoles(src,data,sch,request,auto.stage),/记录缺失或标识变化/)
const value=auto.stage.last.bus.value.lengths.find(t=>t.net==='3V3')
const mil=value.length
value.length+=.2
assert.throws(()=>verifyHoles(src,data,sch,first.ticket,auto.stage),/长度|线长/)
value.length=mil
const compact=v=>({drc:v.drc,ratlines:v.ratlines,removed:v.removed,added:v.added,lines:v.tracks,vias:v.viaCount,
 changes:v.changes,oldFillConflicts:v.stale,pours:v.pours,unchangedFiles:v.cam.unchanged,areas:v.cam.layers.map(t=>({
  layer:t.layer,viaCentres:t.vias,spokes:t.spokes.map(({bounds,...x})=>x),changedEdges:t.delta.length,maxReachMil:t.reach}))})
const record={sample:'Prompt Badge rev3-4layer. Local repair of actual slot clearance failures from unguided automatic routing.',
 source:b.digest,schematic:sch.digest,nativeAgentSessions:sessions.size,errors:3,networks:auto.v.nets,
 choices:first.report.groups.map(t=>t.choices.length),automatic:compact(auto.v),manual:compact(manual.v),
 stableFilesPerMode:Object.keys(keys).length,schematicWarnings:auto.v.warnings,status:'HOLD',electricalSignoff:false,hardwareTested:false}
for(const p of docs)p.unchanged()
if(existsSync(summary))assert.deepEqual(json(summary),record)
else write(summary,record)
console.log('Rechecked',sessions.size,'agent sessions',auto.v.drc,manual.v.drc,auto.v.cam.unchanged,'unchanged files')
