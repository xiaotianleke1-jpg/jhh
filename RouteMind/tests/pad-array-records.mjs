// Original public four-layer sample, derived missing tracks and two separate
// trials. Do not distribute the raw project, netlists or plot captures here.
import assert from 'node:assert/strict'
import {join,basename} from 'node:path'
import {readdirSync,existsSync,mkdirSync} from 'node:fs'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {arrayPlan,verifyArray,retainedContacts} from '../skills/routemind/scripts/pad-array.mjs'
import {openCopperSnapshot} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {netEvidence} from '../skills/routemind/scripts/board-evidence.mjs'
import {inspected,formatData} from '../skills/routemind/scripts/legacy.mjs'
import {pinlessCheck,schematicCheck} from '../skills/routemind/scripts/schematic.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
const [root,evidence,out]=process.argv.slice(2)
assert.ok(root&&evidence)
const folder=key=>join(root,key),load=key=>json(folder(key)),projects=[]
function capture(key){
 const path=folder(key),p=project(path)
 projects.push(p)
 const data=Object.fromEntries(readdirSync(path).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(path,n))]))
 assert.equal(data.lines.value.source,p.b.digest)
 return {p,data,...inspected(data.drc,data.net.value.target)}
}
const initial=capture('source'),start=capture('open')
const {p,data}=start,{src,schematic:sch,b}=p
assert.equal(initial.p.b.digest,'0536f385f9fd4093fc865629a34dd69347afbb7f13863bf1e8d77bb8db64d7e0')
assert.equal(b.digest,'642316788d8e90829a06db4fd5f5700be6ea9321c6bb0f658b0c7adc6dbfdb55')
assert.equal(initial.p.schematic.digest,sch.digest)
assert.deepEqual(initial.rows.map(t=>t.errorObjType),['Netlist Error'])
assert.deepEqual([initial.rats.length,start.rats.length],[0,224])
const removed=initial.p.b.shapes.filter(t=>!b.items.has(t.id))
assert.equal(removed.length,480)
assert.ok(removed.every(t=>t.type==='LINE'&&!t.value.locked&&t.layer===1&&t.r===4))
const indexes=new Set(removed.map(t=>t.index))
assert.ok(initial.p.b.rows.filter((_,i)=>!indexes.has(i)).join('\n')===src)
assert.throws(()=>schematicCheck(src,data,sch),/唯一标识/)
const scan=pinlessCheck(src,data,sch)
assert.equal(scan.summary.pins,717)
const logical=netEvidence(scan,data.pair.value).summary
assert.deepEqual([logical.equalConnected,logical.terminals,logical.unequal,logical.unresolved],[74,693,0,1])
const names=start.rats.map(t=>t.net),s=openCopperSnapshot(b,data,names)
const contacts=retainedContacts(s,data,scan,names)
assert.deepEqual(contacts.map(t=>t.label),['J1.13','J1.14'])
assert.ok(contacts.every(t=>t.drills.length===2&&t.drills.every(u=>u.slot&&u.plated)))
assert.throws(()=>retainedContacts({...s,holes:s.holes.filter(t=>!t.slot)},data,scan,names),/钻孔/)
assert.throws(()=>retainedContacts(s,data,scan,[...names,'GND']),/网络差异/)
const mark=data.pads.value.components.find(t=>t.ref==='U6')
assert.ok(mark&&!mark.uid&&!mark.pads.length)
const withChange=props=>({...data,pads:{...data.pads,value:{...data.pads.value,
 components:data.pads.value.components.map(c=>c===mark?{...mark,...props}:c)}}})
for(const diff of [{pads:[{id:'injected'}]},{ref:'other'},{x:mark.x+1},{fp:'other'}]){
 assert.throws(()=>pinlessCheck(src,withChange(diff),sch),/无引脚/)
}
const stage=(sub,next)=>{
 const saved=project(folder(sub)),raw=load(sub+'/repour.json'),z=capture(next)
 assert.equal(z.p.schematic.digest,sch.digest)
 assert.ok(z.p.meta===p.meta)
 return {saved:saved.src,raw,isolated:z.p.src,last:z.data}
}
const control=stage('control','reference-fixed')
function regression(key,valid,count){
 const wrong=capture(key)
 assert.ok(wrong.p.src===valid.isolated+'|')
 assert.equal(wrong.rats.length,count+10)
 assert.equal(wrong.rats.filter(t=>t.net==='5V').length,10)
 assert.ok(formatData(wrong.p.src,wrong.p.b,wrong.data.fmt).problems.some(t=>t.code==='DATA_NOT_JSON'))
}
regression('reference',control,224)
const auto=stage('auto/rebuild','auto/reopened'),manual=stage('manual/rebuild','manual/poured')
regression('auto/poured',auto,0)
const autoReq=load('auto/selected.json'),manualReq=load('manual/selected.json')
const plan=arrayPlan(src,data,sch)
assert.deepEqual(plan.ticket,autoReq)
assert.deepEqual(plan.report.groups.map(t=>t.net),Array.from({length:32},(_,i)=>'COL'+i))
const choices=plan.report.groups.flatMap(g=>g.spans.map(s=>s.choices.length))
assert.equal(choices.length,224)
assert.equal(choices.filter(n=>n>1).length,222)
if(out){
 const events=[]
 function inspect(path,meta,text,nets,run,cam,s){
  const key=basename(path),doc={source:start,reference:control,poured:auto}[key]
  assert.ok(cam&&doc&&meta===p.meta&&s.digest===sch.digest)
  assert.ok(text===(key==='source'?src:doc.isolated))
  events.push(key);mkdirSync(path)
  return {data:key==='source'?data:doc.last}
 }
 const trial=runAgent(folder('open'),{out,inspect,repour:true,request:autoReq,
  arrayControl(path,meta,text,rats,s){
   assert.ok(text===src&&meta===p.meta&&s.digest===sch.digest)
   assert.deepEqual(rats,start.rats)
   mkdirSync(path);events.push('control');return control
  },rebuild(path,meta,text){
   assert.ok(text===plan.candidate&&meta===p.meta)
   mkdirSync(path);events.push('rebuild');return auto
  }})
 assert.deepEqual(events,['source','control','reference','rebuild','poured'])
 assert.ok(!trial.report.failed&&existsSync(join(out,'array-checked.html')))
}
const results=[]
for(const [request,z,lines] of [[autoReq,auto,224],[manualReq,manual,232]]){
 const v=verifyArray(src,data,sch,request,control,z)
 assert.deepEqual(v.ratlines,[224,0,0,0])
 assert.deepEqual(v.drc,[257,25,1,1])
 assert.deepEqual(v.routeChanged,[1])
 assert.equal(v.stale,24)
 assert.equal(v.lines,lines)
 assert.equal(v.originalLines,1995)
 assert.equal(v.vias,380)
 assert.equal(v.nets.length,32)
 assert.equal(v.pins,256)
 assert.equal(v.measured,74)
 const {nets,...summary}=v
 results.push({...summary,nets:nets.length})
}
const record={
 source:'https://github.com/easyeda/using-easyeda-cli-to-design-pcb-with-ai/tree/84560a02a06ae3804fc7fb548f816f890463e947/board/rev3-4layer',
 sample:'Prompt Badge, four layers, preplaced and partially routed. Removed only the 480 active top-layer segments between array pads. Retained controller fanout, row lines and all vias.',
 original:initial.p.b.digest,schematic:sch.digest,originalErrors:1,deletedLines:removed.length,
 originalTracks:initial.p.b.inventory.LINE,alternateSpans:choices.filter(n=>n>1).length,
 retained:scan.summary,extraPipeControl:{ratsBefore:234,ratsAfter:224,affectedNet:'5V'},
 automatic:results[0],manual:results[1]}
if(existsSync(evidence))assert.deepEqual(json(evidence),record)
else write(evidence,record)
for(const v of projects)v.unchanged()
console.log('Array verified',results.map(v=>[v.nets,v.lines,v.addedMil,v.drc,v.ratlines]))
