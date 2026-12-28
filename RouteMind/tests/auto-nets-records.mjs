// X86-PC replay. The raw host captures remain local, only aggregate counts leave this process.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {verifyIdentity,pinReview} from '../skills/routemind/scripts/identifiers.mjs'
import {verifyAliases} from '../skills/routemind/scripts/auto-nets.mjs'
import {camInspection} from '../skills/routemind/scripts/cam.mjs'
import {matchSheets} from '../skills/routemind/scripts/sense-link.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'

const [channels,aliases,output,control]=process.argv.slice(2)
assert.ok(channels&&aliases,'Supply the two run directories in order')
const read=(root,file)=>json(join(root,file+'.json'))
const capture=(dir,tag)=>({...project(join(dir,tag)),data:Object.fromEntries(
 ['fmt','net','pads','lines','lengths','drc','cam','pair','bus'].map(k=>[k,read(dir,tag+'/host-'+k)]))})
function verifyChannelRun(dir){
 const a=capture(dir,'source'),b=capture(dir,'trial'),req=read(dir,'selected')
 assert.equal(a.meta,b.meta)
 assert.equal(a.schematic.digest,b.schematic.digest)
 const {verified:v}=verifyIdentity(a.src,a.data,a.schematic,req,b.src,b.data)
 assert.deepEqual(v,read(dir,'recheck'))
 assert.equal(v.removed,0)
 assert.deepEqual([v.before.channels,v.aligned,v.after.channels,v.files],[14,14,0,18])
 assert.deepEqual(v.drc,[1,1])
 assert.deepEqual(v.npth.map(t=>[t.ref,t.numbered,t.holes.length,t.aliases]),[['CPU1',1700,8,10]])
 assert.deepEqual(v.electrical,{errors:[0,0],warnings:151,floating:736})
 assert.equal(a.b.rows.length,b.b.rows.length)
 const pairs=new Map(req.channels.map(t=>[t.id,t]))
 for(const [i,row] of a.b.rows.entries()){
  const line=b.b.rows[i]
  if(row===line)continue
  const h=JSON.parse(row.slice(0,row.indexOf('||'))),c=pairs.get(h.id)
  assert.ok(h.type==='COMPONENT'&&c&&pairs.delete(h.id))
  assert.equal(sha(line),sha(row.replace(JSON.stringify(c.from),()=>JSON.stringify(c.to))))
 }
 assert.equal(pairs.size,0)
 a.unchanged();b.unchanged()
 return {board:b.b.digest,sch:b.schematic.digest,meta:b.meta}
}
const base=verifyChannelRun(channels)
const a=capture(aliases,'source'),t=capture(aliases,'trial'),r=project(join(aliases,'rebuild')),z=capture(aliases,'poured')
assert.equal(a.b.digest,base.board)
assert.equal(a.schematic.digest,base.sch)
assert.equal(a.meta,base.meta)
const req=read(aliases,'selected')
const {verified:v}=verifyAliases(a,a.data,req,t,t.data,r,read(aliases,'rebuild/repour'),z,z.data)
assert.deepEqual(v,read(aliases,'recheck'))
assert.deepEqual(v,read(aliases,'poured/verified'))
assert.deepEqual(v.drc,[1,0,0])
assert.deepEqual(v.electrical,{errors:[0,0],warnings:151,floating:736})
assert.deepEqual([v.counts.names,v.counts.contacts,v.counts.bridges,v.counts.chain],[255,606,7,6])
assert.deepEqual([v.files,v.probeRows,v.lines,v.drills,v.pads,v.memoryNets,v.pairLegs],[17,669,37148,5659,6507,160,234])
assert.deepEqual([v.poured.changed,v.poured.outlines,v.ratlines],[94,94,0])
assert.deepEqual(v.counts.locked,['BAT2','PEX16_1'])
const cam=camInspection(z.src,z.data),s=matchSheets(z.data,z.schematic,[],cam)
assert.deepEqual(s.differences,[{ref:'PEX16_1',num:'1',pcb:'',sch:null}])
assert.deepEqual([s.channels,s.mismatch.length,s.aliases.length],[0,0,0])
const {stats}=pinReview(z.data.pair.value.schematic.components,cam.proof.netlist.components,s,
 cam.proof.state.rows,z.b.features,z.schematic.pages)
assert.deepEqual(stats,{mismatch:1,model:114,anonymous:7,excluded:31,sheet:7})
assert.equal(Object.values(stats).reduce((x,y)=>x+y,0),v.strict.issues)
const result={case:'X86-PC, four layers, JLCEDA Pro 4.1.140.8cc86230',status:v.status,hardwareVerified:false,
 channelTrial:{changed:14,remaining:0,numberedCpuPins:1700,unassignedUnplatedHoles:8,pcbErrors:[1,1]},
 nameTrial:{netNames:v.counts.names,pads:v.counts.contacts,overlaps:v.counts.chain,bridges:v.counts.bridges,
  affectedLockedParts:v.counts.locked.length,records:v.changed,pcbErrors:v.drc,ratlines:v.ratlines,
  repoured:v.poured.changed,schematicDRC:v.electrical},
 checks:{lines:v.lines,pads:v.pads,drills:v.drills,unchangedFabricationFiles:v.files,probeRowsRenamed:v.probeRows,
  memoryLengths:v.memoryNets,differentialLegs:v.pairLegs},
 remaining:{strict:v.strict.issues,breakdown:stats,unmatchedNumberedPin:'one empty-net pad on a locked connector'}}
// Optional disposable import control. Never use it as the input board.
if(control){
 const before=read(control,'original'),{pcb,after,result:ok}=read(control,'observation')
 const clean=({projectId,...v})=>v
 assert.ok(ok&&before.pcb.projectId===pcb.projectId)
 assert.deepEqual(clean(before.pcb),clean(a.data.net.value.netlist))
 assert.deepEqual(clean(pcb),clean(z.data.net.value.netlist))
 assert.deepEqual(after.map(t=>[t.name,t.count]),[['Clearance Error',14]])
 const errors=after.flatMap(g=>g.list.flatMap(k=>k.list))
 assert.equal(errors.length,14)
 const imported=project(control)
 for(const b of req.bridges){
  const hits=errors.filter(e=>e.objs.includes(b.id))
  assert.deepEqual(hits.map(e=>e.errorObjType).sort(),['Fill Region to SMD Pad','Fill Region to Track'])
  const readFill=p=>{
   const rows=p.b.rows.filter(l=>l.includes(b.id)&&l.startsWith('{"type":"FILL"'))
   assert.equal(rows.length,1)
   return JSON.parse(rows[0].slice(rows[0].indexOf('||')+2,-1))
  }
  assert.deepEqual(readFill(imported).networkList,b.from)
  assert.deepEqual(readFill(z),{...readFill(a),networkList:b.to})
 }
 result.importControl={sameFinalPcbNetlist:true,staleBridgeLists:req.bridges.length,clearanceErrors:errors.length}
}
if(output)write(output,JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify(result))
