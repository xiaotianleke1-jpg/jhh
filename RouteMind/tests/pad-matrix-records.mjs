// Replay independently captured CLI results. The router only receives
// the preplaced, partially disconnected board. No reference routes as input.
import assert from 'node:assert/strict'
import {existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {inspected} from '../skills/routemind/scripts/legacy.mjs'
import {arrayPlan,verifyArray,resolveFeed} from '../skills/routemind/scripts/pad-array.mjs'
const [root,file]=process.argv.slice(2)
assert.ok(root&&file)
const sources=[]
function read(name,host=true){
 const path=join(root,name),p=project(path)
 sources.push(p)
 if(!host)return p
 const data=Object.fromEntries(readdirSync(path).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(path,n))]))
 assert.equal(data.lines.value.source,p.b.digest)
 return {...p,data,...inspected(data.drc,data.net.value.target)}
}
const original=read('../badge-4l/source'),start=read('open')
const {src,b,schematic:sch,data,rows,rats}=start
assert.equal(original.b.digest,'0536f385f9fd4093fc865629a34dd69347afbb7f13863bf1e8d77bb8db64d7e0')
assert.equal(b.digest,'9d64a92b9f55455a04a063e0ccc4a9d33eaee02376db64824edba6041aa4fbb6')
assert.equal(original.schematic.digest,sch.digest)
assert.deepEqual(original.rows.map(t=>t.errorObjType),['Netlist Error'])
assert.deepEqual([original.rats.length,rats.length,rows.length],[0,464,515])
const missing=original.b.shapes.filter(t=>!b.items.has(t.id)),deleted=new Set(missing.map(t=>t.index))
assert.ok(original.b.rows.filter((_,i)=>!deleted.has(i)).join('\n')===src)
assert.ok(missing.every(t=>!t.value.locked&&rats.some(r=>r.net===t.net)))
const removed=[1,2].map(layer=>missing.filter(t=>t.type==='LINE'&&t.layer===layer).length)
const deletedVias=missing.filter(t=>t.via).length
assert.deepEqual([...removed,deletedVias,missing.length],[1190,309,225,1724])
function stage(first,second){
 const raw=json(join(root,first,'repour.json')),saved=read(first,false).src,last=read(second)
 return {raw,saved,isolated:last.src,last:last.data}
}
const control=stage('control','reference')
const plan=arrayPlan(src,data,sch)
const {groups,profile}=plan.report
assert.deepEqual([profile.sites,groups.length,groups.filter(t=>t.axis===1).length],[256,48,32])
assert.ok(plan.report.matrix)
const feeds=groups.filter(t=>t.feed.vias.length)
assert.equal(feeds.length,2)
for(const g of feeds){
 const findings=rows.filter(t=>t.net===g.net&&t.errorObjType==='Via'),netRats=rats.filter(t=>t.net===g.net)
 assert.throws(()=>resolveFeed(b,g.net,g.pads,netRats,[{...findings[0],pos:{x:0,y:0}}]),/过孔端点/)
 assert.throws(()=>resolveFeed(b,g.net,g.pads,[],findings),/过孔报错/)
}
for(const diff of [{acceptVias:false},{choices:'stale'},{overrides:[{net:'COL0',mode:'negative'}]}]){
 assert.throws(()=>arrayPlan(src,data,sch,{...plan.ticket,...diff}),/重新确认|备选方案/)
}
const results=[]
for(const [name,lines,stale] of [['auto',741,1722],['manual',749,1708]]){
 const request=json(join(root,name,'selected.json'))
 if(name==='auto')assert.deepEqual(plan.ticket,request)
 else assert.deepEqual(request.overrides,[{net:'LROW4',mode:'negative'},{net:'RROW7',mode:'negative'}])
 const z=stage(name+'/rebuild',name+'/poured')
 const run=()=>verifyArray(src,data,sch,request,control,z)
 const {nets,...v}=run()
 assert.deepEqual(v.ratlines,[464,0,0,0])
 assert.deepEqual(v.drc,[515,stale+1,1,1])
 assert.deepEqual([nets.length,v.pins,v.lines,v.measured,v.originalLines],[48,512,lines,74,976])
 assert.deepEqual([v.addedVias,v.vias,v.viaFlashes,v.fixedMarks,v.stale,v.formatErrors],[224,379,896,165,stale,5])
 assert.deepEqual(v.platedHoles,[163,387])
 assert.equal(v.status,'HOLD')
 assert.deepEqual(v.plots.map(t=>t.added),name==='auto'?[514,227,0,0]:[517,232,0,0])
 if(name==='auto'){
  const ids=new Set(plan.jobs.flatMap(t=>t.vias))
  const via=z.last.bus.value.vias.find(t=>ids.has(t[0])),x=via[2]
  via[2]++
  assert.throws(run)
  via[2]=x
  const measure=z.last.bus.value.lengths.find(t=>nets.includes(t.net)),l=measure.length
  measure.length+=1
  assert.throws(run,/平面长度与原生结果不符|原生长度变化/)
  measure.length=l
 }
 results.push({...v,nets:nets.length})
}
for(const p of sources)p.unchanged()
const record={
 source:'https://github.com/easyeda/using-easyeda-cli-to-design-pcb-with-ai/tree/84560a02a06ae3804fc7fb548f816f890463e947/board/rev3-4layer',
 sample:'Public four-layer Prompt Badge, artificial opens on both axes. Retained layout and one drive connection per group. No physical, timing or electrical verification.',
 original:original.b.digest,schematic:sch.digest,originalErrors:1,deletedTop:removed[0],deletedBottom:removed[1],deletedVias,
 profile,alternateGroups:groups.filter(t=>t.options.length>1).length,feedsAtVias:feeds.length,
 automatic:results[0],manual:results[1]}
if(existsSync(file))assert.deepEqual(json(file),record)
else write(file,record)
console.log('Matrix verified',results.map(v=>[v.lines,v.addedVias,v.drc,v.ratlines]))
