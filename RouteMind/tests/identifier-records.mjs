// Run locally with two isolated EDA records. The only output is counts.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {identityPlan,verifyIdentity} from '../skills/routemind/scripts/identifiers.mjs'
import {schematicCheck} from '../skills/routemind/scripts/schematic.mjs'

const [all,one,result]=process.argv.slice(2)
assert.ok(result,'expected two recorded runs and a new summary file')
const capture=folder=>({...project(folder),data:Object.fromEntries(
 ['fmt','net','lines','lengths','pads','cam','bus','pair','drc'].map(name=>[name,json(join(folder,'host-'+name+'.json'))]))})
const runs=[]
let digest
for(const [i,dir] of [all,one].entries()){
 const a=capture(join(dir,'source')),b=capture(join(dir,'trial'))
 const request=json(join(dir,'selected.json')),stored=json(join(dir,'recheck.json'))
 assert.equal(a.schematic.digest,b.schematic.digest)
 assert.ok(a.meta===b.meta)
 if(i)assert.equal(a.b.digest,digest)
 digest=a.b.digest
 assert.throws(()=>schematicCheck(a.src,a.data,a.schematic),/器件属性重复/)
 const {template,view}=identityPlan(a.src,a.data,a.schematic)
 assert.equal(template.channels.length,28)
 assert.equal(template.devices.length,59)
 assert.equal(view.blocked.length,14)
 assert.deepEqual(request,{...template,channels:i?template.channels.filter(t=>t.ref==='SR242'):template.channels})
 const {verified:v,strict}=verifyIdentity(a.src,a.data,a.schematic,request,b.src,b.data)
 assert.deepEqual(stored,v)
 assert.deepEqual(v.drc,[43,43]);assert.deepEqual(v.ratlines,[0,0])
 assert.equal(v.files,18)
 assert.equal(v.after.devices,0)
 assert.equal(v.after.channels,i?41:14)
 assert.equal(v.after.eligible,i?27:0)
 assert.equal(v.aligned,i?1:28)
 assert.equal(v.memoryNets,160)
 assert.equal(v.pairLegs,234)
 assert.equal(v.before.physical,6521)
 assert.equal(v.strict,848)
 assert.deepEqual(v.after.stats,{alias:598,model:106,anonymous:18,mismatch:88,excluded:31,sheet:7})
 assert.equal(strict.summary.pinErrors,810)
 const leaf=Object.values(a.data.pair.value.pcb.components)
 const chosen=new Set(request.channels.map(t=>t.uid))
 const allIds=new Set(request.devices.map(t=>t.remove))
 assert.equal(a.b.rows.length,b.b.rows.length)
 let devices=0,channels=0
 for(const [n,line] of a.b.rows.entries()){
  const other=b.b.rows[n]
  if(line===other)continue
  const h=JSON.parse(line.slice(0,line.indexOf('||')))
  if(h.type==='ATTR'){
   assert.ok(allIds.delete(h.id))
   assert.equal(other,line.slice(0,line.indexOf('||'))+'|||')
   devices++
  }else{
   assert.equal(h.type,'COMPONENT')
   const obj=JSON.parse(line.slice(line.indexOf('||')+2).trim().slice(0,-1))
   assert.ok(chosen.delete(obj.attrs['Unique ID']))
   channels++
  }
 }
 assert.ok(!chosen.size&&!allIds.size)
 for(const t of leaf){
  const uid=t.props['Unique ID'],end=b.data.pair.value.pcb.components[uid]
  const expected=request.channels.some(c=>c.uid===uid)?a.data.pair.value.schematic.components[uid].props['Channel ID']:t.props['Channel ID']
  assert.deepEqual(end,{...t,props:{...t.props,'Channel ID':expected}})
 }
 assert.equal(v.status,'HOLD')
 const {source,hash,schematic,warning,...counts}=v
 runs.push(counts)
 a.unchanged();b.unchanged()
 console.log(v.status,devices,'duplicate keys,',channels,'channels updated,',v.after.channels,'left,',v.files,'files unchanged')
}
write(result,{host:'JLCEDA Pro 4.1.140.8cc86230',case:'Edited four-layer X86-PC working copy after mixed memory repair. Two independent trials against the same input, with all eligible channels and with one selected channel.',
 runs,limits:['The native netlist finding and all 42 pre-existing footprint clearances remain.',
 'Only project-local identifiers changed. No electrical or manufacturing signoff.']})
