// Replay native evidence without opening any editor sessions. Only the
// explicit public H610 sample with a reproducibly removed byte is accepted.
import assert from 'node:assert/strict'
import {basename,join} from 'node:path'
import {mkdirSync,readdirSync,existsSync,readFileSync} from 'node:fs'
import {project,write,json} from '../skills/routemind/scripts/agent-host.mjs'
import {innerPlan,innerTicket,verifyInner} from '../skills/routemind/scripts/inner-bank.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {sha,lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {sameOpenByte} from '../skills/routemind/scripts/pair-pours.mjs'
const [original,root,summary,out,variant]=process.argv.slice(2)
assert.ok(original&&root&&summary&&(!variant||variant==='manual'))
const avoid=variant?[[8388,-10718,8396,-10710]]:[]
const actual=variant?join(root,'manual'):root
const previous=json(new URL('../evidence/blank-boards.json',import.meta.url))
const old=project(original)
assert.equal(old.b.digest,previous.h610.source)
const mapping=laneMap(old.src)
const names=mapping.lanes.find(t=>t.channel==='A'&&t.index===2).data
const removed=old.b.shapes.filter(t=>names.includes(t.net)&&t.type==='LINE'&&t.layer===15)
const skip=new Set(removed.map(t=>t.index))
assert.equal(skip.size,1072)
assert.ok(removed.every(t=>t.value.locked))
function capture(dir){
 const p=project(dir)
 const data=Object.fromEntries(readdirSync(dir).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(dir,n))]))
 assert.equal(p.schematic.digest,old.schematic.digest)
 return {p,data}
}
const first=capture(join(root,'source'))
assert.ok(first.p.src===old.b.rows.filter((_,i)=>!skip.has(i)).join('\n'))
const load=(path,sub,name)=>{
 const {p,data}=capture(join(path,name))
 assert.ok(p.meta===first.p.meta)
 return {raw:json(join(path,sub,'repour.json')),saved:project(join(path,sub)).src,isolated:p.src,last:data}
}
const control=load(root,'control','reference'),final=load(actual,'rebuild','poured')
const {src,meta,schematic}=first.p
const plan=innerPlan(src,first.data,schematic,avoid)
assert.equal(plan.report.hash,json(join(actual,'planned.json')).hash)
const expected=innerTicket(plan.report)
let report
if(out){
 const events=[]
 const dir=(path,name)=>{assert.equal(basename(path),name);mkdirSync(path);events.push(name)}
 const inspect=(path,manifest,text,nets,run,cam,sch)=>{
  const name=basename(path),stage={source:{isolated:src,last:first.data},reference:control,poured:final}[name]
  assert.ok(manifest===meta&&cam&&sch.digest===schematic.digest&&stage?.isolated===text)
  assert.deepEqual(nets,laneNets(mapping))
  dir(path,name);return {data:stage.last}
 }
 const controlRebuild=(path,manifest,text,rats,sch)=>{
  assert.ok(manifest===meta&&sch.digest===schematic.digest&&text===src&&sameOpenByte(rats,first.data.drc.value.before.ratlines))
  dir(path,'control');return control
 }
 const rebuild=(path,manifest,text,run,sch)=>{
  assert.ok(manifest===meta&&sch.digest===schematic.digest&&plan.candidate===text)
  dir(path,'rebuild');return final
 }
 report=runAgent(join(root,'source'),{out,inspect,controlRebuild,rebuild,request:expected,repour:true}).report.trial
 assert.deepEqual(events,['source','control','reference','rebuild','poured'])
 assert.deepEqual(report,json(join(out,'recheck.json')))
 for(const name of ['index','inner-bank','inner-checked'])assert.ok(readFileSync(join(out,name+'.html'),'utf8').includes('</html>'))
}else report=verifyInner(src,first.data,schematic,plan,control,final)
assert.equal(report.status,'HOLD')
assert.equal(report.source,sha(src))
assert.equal(report.isolatedSha256,sha(final.isolated))
assert.equal(report.jobs.length,8)
assert.equal(report.lines,variant?563:557)
assert.equal(report.vias,0)
assert.equal(report.tracksBefore+skip.size,old.b.inventory.LINE)
assert.equal(report.viasBefore,old.b.inventory.VIA)
assert.deepEqual(report.ratlines,[8,0,0,0])
assert.equal(report.drc[0],1080)
assert.deepEqual(report.drc.slice(-2),[1064,1064])
assert.deepEqual(report.routeChanged,[15])
assert.equal(report.netsChecked,160)
assert.equal(report.formatErrors,1380)
assert.ok(report.jobs.every(q=>Math.abs(q.lengthMil-report.timing.targetMil)<=report.toleranceMil))
if(variant){
 const oldJobs=json(join(root,'planned.json')).jobs,point=[8392,-10714]
 const distance=(jobs,u=point,v=point)=>Math.min(...jobs.flatMap(t=>t.path.slice(1).map((p,i)=>lineDistance(t.path[i],p,u,v))))
 assert.ok(distance(oldJobs)<1&&distance(report.jobs)>18)
 const [x,y,X,Y]=avoid[0],corners=[[x,y],[x,Y],[X,Y],[X,y]]
 const gaps=corners.map((p,i)=>distance(report.jobs,p,corners[(i+1)%4])-report.widthMil/2)
 assert.ok(Math.abs(Math.min(...gaps)-13.9)<1e-6)
}
const {jobs,box,...metrics}=report
const record={upstream:previous.upstream,original:old.b.digest,removed:skip.size,
 condition:'Controlled H610 copy only. Removed all inner traces of byte A/2. Existing fanout and all vias preserved. Assumed channel and strobe review on test copy only. No timing or fabrication approval.',
 variant:variant||'automatic',metrics,paths:jobs.map(({net,source,dest,beforeMil,lengthMil,jogs,added})=>({net,source,dest,beforeMil,lengthMil,jogs,segments:added.length}))}
if(existsSync(summary))assert.deepEqual(json(summary),record)
else write(summary,record)
old.unchanged()
console.log(record.variant,metrics.group,report.drc,report.ratlines,metrics.spreadMil,'mil',metrics.routeChanged)
