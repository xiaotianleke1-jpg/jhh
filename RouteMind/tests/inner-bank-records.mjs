// Replay native evidence without opening any editor sessions. Only the
// explicit public H610 sample with reproducibly removed groups is accepted.
import assert from 'node:assert/strict'
import {basename,join} from 'node:path'
import {mkdirSync,readdirSync,existsSync,readFileSync} from 'node:fs'
import {project,write,json} from '../skills/routemind/scripts/agent-host.mjs'
import {innerPlan,innerTicket,verifyInner,compareRoutePlots} from '../skills/routemind/scripts/inner-bank.mjs'
import {openCopperSnapshot} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {detourSummary,detourPage} from '../skills/routemind/scripts/inner-detour.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {sha,lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {sameInnerControl} from '../skills/routemind/scripts/pair-pours.mjs'
import {subsetSamples} from '../examples/inner-challenge.mjs'
import {scatteredSamples,scatteredRecordsByKey,scatteredNames,indicesOf,distributionOf,manualSample} from '../examples/scattered-samples.mjs'
import {offsetReading} from '../examples/inner-offset.mjs'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'
import {inspected} from '../skills/routemind/scripts/legacy.mjs'
const [original,root,summary,folder,variant,manualDir,...extra]=process.argv.slice(2)
const out=folder==='-'?undefined:folder
const subset=[...subsetSamples.values()].find(t=>t.variant===variant)
const scattered=scatteredRecordsByKey.get(variant)
const shifted=variant===manualSample.key
assert.ok(original&&root&&summary&&(!variant||subset||scattered||['manual','multi','multi-manual','quad','quad-manual'].includes(variant)))
const quad=variant?.startsWith('quad'),multi=quad||variant?.startsWith('multi'),manual=variant?.endsWith('manual')
const avoid=shifted?manualSample.avoid:manual?[quad?[8730,-10249,8770,-10225]:multi?[8531,-11227,8539,-11219]:[8388,-10718,8396,-10710]]:[]
assert.ok(!extra.length&&(!manualDir||manual),'仅手动避让复核可指定独立的第二份采集目录')
const actual=manual?(manualDir||join(root,'manual')):root
const previous=json(new URL('../evidence/blank-boards.json',import.meta.url))
const old=project(original)
assert.equal(old.b.digest,previous.h610.source)
const mapping=laneMap(old.src)
const indices=scattered?indicesOf(scattered):subset?[0]:quad?[0,1,2,3]:multi?[2,3]:[2]
const members=mapping.lanes.filter(t=>t.channel==='A'&&indices.includes(t.index)).flatMap(t=>t.data)
assert.equal(members.length,8*indices.length)
const names=scattered?scatteredNames(scattered):subset?subset.numbers.map(i=>members[i]):members
const removed=old.b.shapes.filter(t=>names.includes(t.net)&&t.type==='LINE'&&t.layer===15)
const skip=new Set(removed.map(t=>t.index))
assert.equal(skip.size,scattered?scattered.removed:subset?subset.removed:quad?2718:multi?1799:1072)
assert.ok(removed.every(t=>t.value.locked))
function capture(dir){
 const p=project(dir)
 const data=Object.fromEntries(readdirSync(dir).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(dir,n))]))
 assert.equal(p.schematic.digest,old.schematic.digest)
 return {p,data}
}
const primary=shifted?actual:root
const first=capture(join(primary,'source'))
assert.ok(first.p.src===old.b.rows.filter((_,i)=>!skip.has(i)).join('\n'))
assert.deepEqual(first.data.drc.value.before.ratlines.map(t=>t.net).sort(),names.toSorted())
function publish(record){
 if(existsSync(summary))assert.deepEqual(json(summary),record)
 else write(summary,record)
 old.unchanged()
 first.p.unchanged()
}
if(subset?.blocked||scattered?.blocked){
 // There is intentionally no saved candidate to open in this case.
 // Repeat the entire preview path, including presentation of the refusal.
 const {src,meta,schematic}=first.p
 let reason,detail
 assert.throws(()=>innerPlan(src,first.data,schematic),e=>{
  reason=e.message;detail=e.detour
  assert.ok(e.bound&&e.bound===detail.bound)
  assert.ok(e.bound.lowerMil<=detail.lastMil&&e.bound.excessMil>0)
  return /长度未达要求 M_DATA_A3/.test(reason)
 })
 const ratlines=names.length,drc=1064+ratlines*2
 assert.equal(detail.source,sha(src))
 if(scattered){
  assert.equal(detail.source,scattered.source)
  assert.deepEqual(detail.bundle.byGroup,distributionOf(scattered))
  assert.deepEqual(detail.missing,detail.bundle.byGroup[0].routed)
  assert.deepEqual(detail.bundle.window,[7172,-11698,9573,-9565])
  assert.equal(detail.bound.excessMil,1.994159)
 }else assert.deepEqual(detail.missing,names)
 assert.equal(detail.net,'M_DATA_A3')
 assert.equal(detail.overMil,scattered?5.754937:8.556234)
 assert.deepEqual(detail.avoid,[])
 const detour=detourSummary(detail)
 const impacted=detail.probes.filter(t=>t.hits.length)
 assert.deepEqual(impacted.map(t=>[t.net,t.hits.length]),[['M_DATA_A0',8],['M_DATA_A1',9]])
 const {reduced}=detour
 assert.deepEqual(reduced.fixed.map(t=>t.net),impacted.map(t=>t.net))
 assert.deepEqual(reduced.ignored.map(t=>t.net),detail.probes.filter(t=>!t.hits.length).map(t=>t.net))
 for(const t of reduced.fixed.concat(reduced.ignored)){
  const tracks=first.p.b.shapes.filter(q=>q.type==='LINE'&&q.layer===15&&q.net===t.net)
  assert.equal(t.segments,tracks.length)
  assert.ok(tracks.length&&tracks.every(q=>q.value.locked))
 }
 assert.equal(reduced.lowerMil,detail.bound.lowerMil)
 assert.equal(reduced.excessMil,detail.bound.excessMil)
 for(const item of impacted)for(const t of item.hits){
  const line=first.p.b.items.get(t.id)
  assert.ok(t.locked&&line.value.locked&&line.net===item.net&&line.layer===15)
  assert.ok(lineDistance(t.xy,t.xy,line.a,line.b)<1e-6)
 }
 if(out){
  const refuse=()=>assert.fail('被拦截的补线不得改板或进入重铺')
  const inspect=(path,manifest,text,nets,run,cam,sch)=>{
   assert.ok(basename(path)==='source'&&manifest===meta&&src===text&&cam&&sch.digest===schematic.digest)
   assert.deepEqual(nets,laneNets(mapping))
   mkdirSync(path);return {data:first.data}
  }
  const {report}=runAgent(join(root,'source'),{out,inspect,rebuild:refuse,controlRebuild:refuse,formats:refuse})
  assert.ok(!report.trial&&!report.inner&&report.notes.some(t=>t.reason===reason))
  assert.equal(report.ratlines,ratlines)
  assert.equal(report.drc,drc)
  assert.deepEqual(report.detour,detour)
  assert.deepEqual(report.innerBound,detour.bound)
  assert.ok(!report.bus&&!report.notes.some(t=>t.title==='内存总线规划'))
  assert.ok(report.notes.some(t=>t.title==='只调整其他同组走线仍会超长'))
  if(scattered){
   assert.ok(report.notes.some(t=>t.title==='联合补线整体暂停'&&t.reason.includes('2 条飞线均保留')))
  }
  assert.ok(report.notes.some(t=>t.reason.includes(String(detour.bound.excessMil))))
  assert.ok(readFileSync(join(out,'index.html'),'utf8').includes(String(detour.bound.lowerMil)))
  assert.equal(readFileSync(join(out,'inner-detour.html'),'utf8').replaceAll('\r\n','\n'),detourPage(detail).replaceAll('\r\n','\n'))
  assert.ok(readFileSync(join(out,'index.html'),'utf8').includes('inner-detour.html'))
  for(const name of ['inner-bank.html','selected.json','recheck.json','rebuild','poured'])
   assert.ok(!existsSync(join(out,name)))
 }
 assert.equal(inspected(first.data.drc,first.data.net.value.target).rows.length,drc)
 publish({upstream:previous.upstream,original:old.b.digest,removed:skip.size,variant,
  condition:'Controlled copy only. Only the inner tracks of '+names.join(', ')+' were removed. No accepted route. No candidate or repour.',
  metrics:{status:'HOLD',source:sha(src),sheets:schematic.digest,missing:names,ratlines,drc,candidate:false,reason,detour}})
 console.log('blocked',names,reason)
}else verifySuccessfulExercise()

function verifySuccessfulExercise(){
const load=(path,sub,name)=>{
 const {p,data}=capture(join(path,name))
 assert.ok(p.meta===first.p.meta)
 return {raw:json(join(path,sub,'repour.json')),saved:project(join(path,sub)).src,isolated:p.src,last:data}
}
const control=load(primary,'control','reference'),final=load(actual,'rebuild','poured')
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
 const controlRebuild=(path,manifest,text,rats,sch,_,byGroup)=>{
  assert.deepEqual(byGroup,scattered?distributionOf(scattered):undefined)
  assert.ok(manifest===meta&&sch.digest===schematic.digest&&text===src&&sameInnerControl(rats,first.data.drc.value.before.ratlines,byGroup))
  dir(path,'control');return control
 }
 const rebuild=(path,manifest,text,run,sch)=>{
  assert.ok(manifest===meta&&sch.digest===schematic.digest&&plan.candidate===text)
  dir(path,'rebuild');return final
 }
 report=runAgent(join(primary,'source'),{out,inspect,controlRebuild,rebuild,request:expected,repour:true}).report.trial
 assert.deepEqual(events,['source','control','reference','rebuild','poured'])
 assert.deepEqual(report,json(join(out,'recheck.json')))
 for(const name of ['index','inner-bank','inner-checked'])assert.ok(readFileSync(join(out,name+'.html'),'utf8').includes('</html>'))
}else report=verifyInner(src,first.data,schematic,plan,control,final)
if(quad||subset||scattered)assert.deepEqual(report,json(join(actual,'recheck.json')))
assert.equal(report.status,'HOLD')
assert.equal(report.source,sha(src))
assert.equal(report.isolatedSha256,sha(final.isolated))
assert.deepEqual(report.jobs.map(t=>t.net).sort(),names.toSorted())
assert.equal(report.lines,scattered?scattered.added:subset?subset.added:quad?(manual?1592:1590):multi?(manual?958:948):(manual?563:557))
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
assert.ok(report.gaps.toExistingMil>=4&&(names.length===1?report.gaps.betweenMil===null:report.gaps.betweenMil>=4))
if(subset){
 assert.deepEqual(expected,json(join(actual,'selected.json')))
 assert.deepEqual(report.partial.routed,names)
 assert.deepEqual(report.partial.retained.map(t=>t.net),members.filter(n=>!names.includes(n)))
 assert.equal(report.group,'A/0')
 assert.equal(report.timing.peers.length,7)
 if(subset.withNet){
  assert.deepEqual(report.partial.routed,[subset.withNet,'M_DATA_A3'])
  assert.equal(report.hash,subset.candidate)
  assert.equal(report.stale,subset.stale)
  assert.equal(innerLengths(report).maxDeviationMil,subset.deviation)
 }
 assert.equal(report.files,21)
 assert.equal(report.plots.find(t=>t.layer===15).added,report.lines)
}
if(scattered){
 assert.equal(report.source,scattered.source)
 assert.equal(report.hash,scattered.candidate)
 assert.deepEqual(expected,json(join(actual,'selected.json')))
 assert.deepEqual(report.partial.routed,names)
 assert.deepEqual(report.partial.retained.map(t=>t.net),members.filter(n=>!names.includes(n)))
 assert.deepEqual(report.partial.byGroup,distributionOf(scattered))
 assert.deepEqual(report.groups.map(g=>g.group),indices.map(i=>'A/'+i))
 assert.deepEqual(report.groups.flatMap(g=>g.nets),members)
 assert.equal(report.groups.reduce((n,g)=>n+g.lines,0),report.lines)
 assert.equal(report.boundaries.length,indices.length*(indices.length-1)/2)
 assert.ok(report.boundaries.every(t=>t.gapMil>=report.gaps.betweenMil))
 assert.equal(report.files,21)
 assert.equal(report.plots.find(t=>t.layer===15).added,report.lines)
 for(const g of report.groups)assert.equal(g.timing.peers.length,8-indices.length)
}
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
 assert.equal(members.length,scattered?names.filter(n=>g.nets.includes(n)).length:subset?names.length:8)
 assert.ok(members.every(q=>Math.abs(q.lengthMil-g.timing.targetMil)<=report.toleranceMil))
 assert.ok(g.timing.peers.every(t=>!report.group.split(' + ').includes(t.group)))
 const lengths=members.map(t=>t.lengthMil)
 if(subset)lengths.push(...report.partial.retained.map(t=>t.lengthMil))
 if(scattered)lengths.push(...report.partial.retained.filter(t=>g.nets.includes(t.net)).map(t=>t.lengthMil))
 assert.equal(lengths.length,8)
 assert.ok(Math.abs(Math.max(...lengths)-Math.min(...lengths)-g.spreadMil)<1e-6)
}
let local,controls
if(manual){
 const prior=join(root,'planned.json')
 let before=json(existsSync(prior)?prior:join(root,'recheck.json'))
 // The first public eight-wire exercise captured {hash,jobs} only.
 // Recover the missing metadata by solving the exact same unblocked input
 // again, and accept it only when every stored point, ID and hash agrees.
 if(!multi&&!Object.hasOwn(before,'source')){
  const repeated=innerPlan(src,first.data,schematic,[]).report
  assert.deepEqual(before,{hash:repeated.hash,jobs:repeated.jobs.map(({net,added,path})=>({net,added,path}))})
  assert.equal(repeated.hash,json(new URL('../evidence/h610-inner.json',import.meta.url)).metrics.hash)
  before=repeated
 }
 assert.equal(before.source,report.source)
 assert.equal(before.sheets,report.sheets)
 assert.deepEqual(before.avoid,[])
 const oldJobs=before.jobs,point=quad?[8750,-10237]:multi?[8535,-11223]:[8392,-10714]
 assert.deepEqual(plan.review.previous,report.jobs.flatMap(t=>{
  const before=oldJobs.find(q=>q.net===t.net)
  return JSON.stringify(before.path)===JSON.stringify(t.path)?[]:[{net:t.net,path:before.path}]
 }))
 const distance=(jobs,u=point,v=point)=>Math.min(...jobs.flatMap(t=>t.path.slice(1).map((p,i)=>lineDistance(t.path[i],p,u,v))))
 if(!shifted)assert.ok(distance(oldJobs)<1&&distance(report.jobs)>18)
 const [x,y,X,Y]=avoid[0],corners=[[x,y],[x,Y],[X,Y],[X,y]]
 const gaps=corners.map((p,i)=>distance(report.jobs,p,corners[(i+1)%4])-report.widthMil/2)
 const expectedGap=shifted?12.749242:multi&&!quad?14.9:13.9
 assert.ok(Math.abs(Math.min(...gaps)-expectedGap)<1e-6)
 assert.equal(plan.review.zones[0].gapMil,expectedGap)
 if(shifted){
  assert.equal(before.hash,scatteredSamples.get('split28').candidate)
  assert.deepEqual(before.partial,report.partial)
  assert.deepEqual(plan.review.previous.map(t=>t.net),['M_DATA_A9'])
  assert.deepEqual(plan.review.zones,[{net:'M_DATA_A9',part:13,gapMil:12.749242}])
  local=checkSlide(before,report,avoid[0])
  controls=compareControls(before,report)
 }else if(quad){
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
if(scattered)metrics.maxDeviationMil=innerLengths(report).maxDeviationMil
if(shifted)metrics.review={changed:plan.review.previous.map(t=>t.net),zones:plan.review.zones,local,controls}
if(subset)metrics.maxDeviationMil=+Math.max(...jobs.map(t=>Math.abs(t.lengthMil-report.timing.targetMil))).toFixed(6)
if(quad){
 metrics.obstacles={contours:contours.length,shapedPads:mounts.length,slots:mounts.filter(t=>t.slot).length}
 if(manual)metrics.review={changed:plan.review.previous.map(t=>t.net),zones:plan.review.zones}
 metrics.maxDeviationMil=+Math.max(...jobs.map(t=>Math.abs(t.lengthMil-report.groups.find(g=>g.nets.includes(t.net)).timing.targetMil))).toFixed(6)
}
if(boundaries)metrics.boundaries=boundaries.map(({points,...stats})=>stats)
const record={upstream:previous.upstream,original:old.b.digest,removed:skip.size,
 condition:'Controlled H610 copy only. Removed all inner traces of '+(subset||scattered?names.join(', '):quad?'bytes A/0 through A/3':multi?'bytes A/2 and A/3':'byte A/2')+'. Existing fanout and all vias preserved. Assumed channel and strobe review on test copy only. No timing or fabrication approval.',
 variant:variant||'automatic',metrics,paths:jobs.map(({net,source,dest,beforeMil,lengthMil,jogs,added})=>({net,source,dest,beforeMil,lengthMil,jogs,segments:added.length}))}
// Segment IDs are derived from the damaged board and differ even on
// identical paths. Compare ordered bends from via to pad, without exposing
// their coordinates. Only the four-byte 28–32 case series needs this data.
if(jobs.length>=28){
 record.vertexSha256=Object.fromEntries(jobs.map(({net,path,added,via})=>{
  assert.equal(path.length,added.length+1)
  // The outer trace may stop inside the annulus, off the centre.
  assert.deepEqual(path[0],old.b.items.get(via).a)
  assert.ok(path.every(p=>p.length===2&&p.every(Number.isFinite)))
  return [net,sha(JSON.stringify(path))]
 }))
}
publish(record)
console.log(record.variant,metrics.group,report.drc,report.ratlines,metrics.spreadMil,'mil',metrics.routeChanged)
}

// Record only a local illustration relative to the chosen box. Check
// that the two editable corners really are the only changed vertices,
// then verify the slider's projected gaps against finite line geometry.
function checkSlide(before,after,[x,y,X,Y]){
 const net='M_DATA_A9',peer='M_DATA_A11'
 const at=(v,n)=>v.jobs.find(t=>t.net===n)
 for(const t of after.jobs){
  const old=at(before,t.net)
  assert.equal(t.lengthMil,old.lengthMil)
  if(t.net!==net){assert.deepEqual(t,old);continue}
  assert.equal(t.path.length,old.path.length)
  for(const [i,[u,v]] of old.path.entries())assert.deepEqual(t.path[i],[u+([13,14].includes(i)?42:0),v])
  assert.deepEqual(t.added.map((id,i)=>id!==old.added[i]).flatMap((yes,i)=>yes?[i]:[]),[12,13,14])
 }
 const p=at(before,net).path,q=at(before,peer).path
 const describe=(route,i)=>{
  const [a,b]=route[i],[c,d]=route[i+1]
  assert.equal(c-a,d-b);assert.ok(c>a)
  assert.equal(route[i-1][1],b);assert.equal(route[i+2][1],d)
  assert.ok(route[i-1][0]<a&&route[i+2][0]>c+50)
  return {start:a-x,run:c-a,offset:a-x-(b-y)}
 }
 const local={net,peer,before:describe(p,13),neighbor:describe(q,6),frame:[X-x,Y-y],
  widthMil:after.widthMil,boxGapMil:12,wireGapMil:4,shiftMil:42}
 const corners=[[x,y],[x,Y],[X,Y],[X,y]]
 const allowed=[]
 for(let n=0;n<=50;n++){
  const r=offsetReading(local,n)
  const a=[p[13][0]+n,p[13][1]],b=[p[14][0]+n,p[14][1]]
  const boxGap=Math.min(...corners.map((u,i)=>lineDistance(a,b,u,corners[(i+1)%4])))-local.widthMil/2
  const wireGap=Math.min(...q.slice(1).map((v,i)=>lineDistance(a,b,q[i],v)))-local.widthMil
  assert.ok(Math.abs(r.boxGap-boxGap)<1e-6&&Math.abs(r.wireGap-wireGap)<1e-6)
  if(r.wireOK&&r.boxOK)allowed.push(n)
 }
 assert.deepEqual(allowed,[41,42,43])
 return local
}

// Rebuilding the *same* open board in two native sessions produced
// different pourFill cache strings. Check every row and compare actual
// output commands, including every copper layer, across both controls.
function compareControls(auto,manual){
 const read=(path,report)=>{
  const {p,data}=capture(join(path,'reference'))
  assert.equal(p.b.digest,report.controlSha256)
  const snapshot=openCopperSnapshot(p.b,data,report.partial.routed)
  assert.equal(snapshot.files.size,21)
  p.unchanged()
  return {snapshot,rows:p.b.rows}
 }
 const a=read(root,auto),b=read(actual,manual)
 assert.equal(a.rows.length,b.rows.length)
 let changed=0
 const strip=line=>{
  const split=line.indexOf('||')
  const head=line.slice(0,split)
  assert.equal(JSON.parse(head).type,'POURED')
  const {pourFill,...rest}=JSON.parse(line.slice(split+2).trim().replace(/\|$/,''))
  assert.ok(pourFill)
  return {head,rest}
 }
 for(let i=0;i<a.rows.length;i++){
  if(a.rows[i]===b.rows[i])continue
  assert.deepEqual(strip(a.rows[i]),strip(b.rows[i]))
  changed++
 }
 assert.equal(changed,109)
 assert.ok(sameInnerControl(a.snapshot.rats,b.snapshot.rats,manual.partial.byGroup))
 const plots=compareRoutePlots(a.snapshot,b.snapshot,b.snapshot.b,[],15,false)
 assert.deepEqual(plots.changed,[])
 assert.ok(plots.counts.length===6&&plots.counts.every(t=>t.added===0))
 return {before:auto.controlSha256,after:manual.controlSha256,changedCacheRows:changed,
  files:b.snapshot.files.size,changedLayers:plots.changed,ratlines:b.snapshot.rats.length}
}
