// Replay native evidence without opening any editor sessions. Only the
// explicit public H610 sample with reproducibly removed groups is accepted.
import assert from 'node:assert/strict'
import {basename,join} from 'node:path'
import {mkdirSync,readdirSync,existsSync,readFileSync} from 'node:fs'
import {project,write,json} from '../skills/routemind/scripts/agent-host.mjs'
import {innerPlan,innerTicket,verifyInner} from '../skills/routemind/scripts/inner-bank.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {sha,lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {sameOpenByte} from '../skills/routemind/scripts/pair-pours.mjs'
const [original,root,summary,folder,variant,manualDir,...extra]=process.argv.slice(2)
const out=folder==='-'?undefined:folder
assert.ok(original&&root&&summary&&(!variant||['manual','multi','multi-manual','quad','quad-manual'].includes(variant)))
const quad=variant?.startsWith('quad'),multi=quad||variant?.startsWith('multi'),manual=variant?.endsWith('manual')
const avoid=manual?[quad?[8730,-10249,8770,-10225]:multi?[8531,-11227,8539,-11219]:[8388,-10718,8396,-10710]]:[]
assert.ok(!extra.length&&(!manualDir||manual),'仅手动避让复核可指定独立的第二份采集目录')
const actual=manual?(manualDir||join(root,'manual')):root
const previous=json(new URL('../evidence/blank-boards.json',import.meta.url))
const old=project(original)
assert.equal(old.b.digest,previous.h610.source)
const mapping=laneMap(old.src)
const indices=quad?[0,1,2,3]:multi?[2,3]:[2]
const names=mapping.lanes.filter(t=>t.channel==='A'&&indices.includes(t.index)).flatMap(t=>t.data)
assert.equal(names.length,8*indices.length)
const removed=old.b.shapes.filter(t=>names.includes(t.net)&&t.type==='LINE'&&t.layer===15)
const skip=new Set(removed.map(t=>t.index))
assert.equal(skip.size,quad?2718:multi?1799:1072)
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
const previousPlan=join(actual,'planned.json')
assert.equal(plan.report.hash,json(existsSync(previousPlan)?previousPlan:join(actual,'recheck.json')).hash)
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
if(quad)assert.deepEqual(report,json(join(actual,'recheck.json')))
assert.equal(report.status,'HOLD')
assert.equal(report.source,sha(src))
assert.equal(report.isolatedSha256,sha(final.isolated))
assert.deepEqual(report.jobs.map(t=>t.net).sort(),names.toSorted())
assert.equal(report.lines,quad?(manual?1592:1590):multi?(manual?958:948):(manual?563:557))
assert.equal(report.vias,0)
assert.equal(report.tracksBefore+skip.size,old.b.inventory.LINE)
assert.equal(report.viasBefore,old.b.inventory.VIA)
assert.deepEqual(report.ratlines,[names.length,0,0,0])
assert.equal(report.drc[0],1064+names.length*2)
assert.deepEqual(report.drc.slice(-2),[1064,1064])
assert.deepEqual(report.routeChanged,[15])
assert.equal(report.netsChecked,160)
assert.equal(report.formatErrors,1380)
assert.equal(report.unchanged,160-names.length)
assert.ok(report.gaps.toExistingMil>=4&&report.gaps.betweenMil>=4)
if(multi){
 assert.deepEqual(report.groups.map(g=>g.group),indices.map(i=>'A/'+i))
 assert.deepEqual(report.groups.map(g=>g.timing.peers.length),indices.map(()=>8-indices.length))
 assert.deepEqual(report.groups.flatMap(g=>g.nets).sort(),names.toSorted())
 assert.equal(report.groups.reduce((n,g)=>n+g.lines,0),report.lines)
 assert.equal(report.boundaries.length,indices.length*(indices.length-1)/2)
 if(quad){
  assert.deepEqual(expected,json(join(actual,'selected.json')))
  assert.deepEqual(report.transitions,['M_DATA_A14','M_DATA_A15'].map(net=>({net,topMil:4.9,innerMil:4.2,segments:2})))
  assert.deepEqual(report.mounts.map(t=>t.kind).sort(),['OVAL','OVAL','OVAL','POLYGON','POLYGON','RECT','RECT','RECT'])
  assert.equal(report.mounts.filter(t=>t.slot).length,5)
  assert.equal(report.contours.length,3)
  assert.equal(new Set(report.boundaries.map(t=>t.groups.join())).size,6)
  assert.ok(report.boundaries.every(t=>t.gapMil>=report.gaps.betweenMil))
  assert.equal(report.plots.find(t=>t.layer===15).added,report.lines)
 }else{
  assert.deepEqual(report.boundaries[0].nets,['M_DATA_A22','M_DATA_A24'])
  assert.equal(report.boundaries[0].gapMil,report.gaps.betweenMil)
 }
 const smd=first.data.drc.value.before.ratlines.find(t=>t.net==='M_DATA_A30')
 const route=report.jobs.find(t=>t.net===smd.net)
 assert.ok(![smd.startId,smd.endId].includes(route.via))
 assert.deepEqual(route.path[0],old.b.items.get(route.via).a)
}
for(const g of report.groups??[report]){
 const members=report.jobs.filter(t=>!g.nets||g.nets.includes(t.net))
 assert.equal(members.length,8)
 assert.ok(members.every(q=>Math.abs(q.lengthMil-g.timing.targetMil)<=report.toleranceMil))
 assert.ok(g.timing.peers.every(t=>!report.group.split(' + ').includes(t.group)))
 const lengths=members.map(t=>t.lengthMil)
 assert.ok(Math.abs(Math.max(...lengths)-Math.min(...lengths)-g.spreadMil)<1e-6)
}
if(manual){
 const prior=join(root,'planned.json')
 const before=json(existsSync(prior)?prior:join(root,'recheck.json'))
 assert.equal(before.source,report.source)
 assert.deepEqual(before.avoid,[])
 const oldJobs=before.jobs,point=quad?[8750,-10237]:multi?[8535,-11223]:[8392,-10714]
 assert.deepEqual(plan.review.previous,report.jobs.flatMap(t=>{
  const before=oldJobs.find(q=>q.net===t.net)
  return JSON.stringify(before.path)===JSON.stringify(t.path)?[]:[{net:t.net,path:before.path}]
 }))
 const distance=(jobs,u=point,v=point)=>Math.min(...jobs.flatMap(t=>t.path.slice(1).map((p,i)=>lineDistance(t.path[i],p,u,v))))
 assert.ok(distance(oldJobs)<1&&distance(report.jobs)>18)
 const [x,y,X,Y]=avoid[0],corners=[[x,y],[x,Y],[X,Y],[X,y]]
 const gaps=corners.map((p,i)=>distance(report.jobs,p,corners[(i+1)%4])-report.widthMil/2)
 const expectedGap=multi&&!quad?14.9:13.9
 assert.ok(Math.abs(Math.min(...gaps)-expectedGap)<1e-6)
 assert.equal(plan.review.zones[0].gapMil,expectedGap)
 if(quad){
  assert.deepEqual(plan.review.previous.map(t=>t.net),['M_DATA_A6'])
  assert.equal(plan.review.zones[0].net,'M_DATA_A6')
  assert.equal(report.shiftMil,undefined)
 }else if(multi){
  assert.equal(report.shiftMil,-48)
  const changed=report.jobs.filter(t=>JSON.stringify(t.path)!==JSON.stringify(oldJobs.find(q=>q.net===t.net).path))
  assert.deepEqual(changed.map(t=>t.net),names.slice(4,12))
 }
}
const {jobs,box,boundaries,contours,mounts,...metrics}=report
if(quad){
 metrics.obstacles={contours:contours.length,shapedPads:mounts.length,slots:mounts.filter(t=>t.slot).length}
 if(manual)metrics.review={changed:plan.review.previous.map(t=>t.net),zones:plan.review.zones}
 metrics.maxDeviationMil=+Math.max(...jobs.map(t=>Math.abs(t.lengthMil-report.groups.find(g=>g.nets.includes(t.net)).timing.targetMil))).toFixed(6)
}
if(boundaries)metrics.boundaries=boundaries.map(({points,...stats})=>stats)
const record={upstream:previous.upstream,original:old.b.digest,removed:skip.size,
 condition:'Controlled H610 copy only. Removed all inner traces of '+(quad?'bytes A/0 through A/3':multi?'bytes A/2 and A/3':'byte A/2')+'. Existing fanout and all vias preserved. Assumed channel and strobe review on test copy only. No timing or fabrication approval.',
 variant:variant||'automatic',metrics,paths:jobs.map(({net,source,dest,beforeMil,lengthMil,jogs,added})=>({net,source,dest,beforeMil,lengthMil,jogs,segments:added.length}))}
if(existsSync(summary))assert.deepEqual(json(summary),record)
else write(summary,record)
old.unchanged()
console.log(record.variant,metrics.group,report.drc,report.ratlines,metrics.spreadMil,'mil',metrics.routeChanged)
