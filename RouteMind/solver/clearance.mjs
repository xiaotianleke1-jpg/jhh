// A zero-ratline PCB may still have different nets touching. Only consider
// a continuous removable bend opposite one fixed straight data track.
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {memoryInspection,clearanceRules,sameTrack,memoryPlan,memoryVerify,memoryFindings,tuneMap} from './memory.mjs'
import {parseBoard,topology,sha} from '../skills/routemind/scripts/copper.mjs'
import {boardRules} from '../skills/routemind/scripts/terminals.mjs'
import {gap} from '../skills/routemind/scripts/escape.mjs'
import {laneMap,laneAudit,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {nativeBus,requireOrdinary} from '../skills/routemind/scripts/bus.mjs'
import {fileDigests} from '../skills/routemind/scripts/cam-files.mjs'
import {compareProbe,drawnTracks,matchTracks} from '../skills/routemind/scripts/terminal-plots.mjs'

const check=(ok,m)=>{if(!ok)throw Error(m)}
const near=(a,b)=>Math.abs(a-b)<1e-6
const round=v=>+v.toFixed(6)
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
const length=t=>dist(t.a,t.b)
const line=t=>({a:t.a,b:t.b,width:t.r*2,locked:t.value.locked})
const parallel=(p,q,t)=>near((q[0]-p[0])*(t.b[1]-t.a[1]),(q[1]-p[1])*(t.b[0]-t.a[0]))
const layerFile=l=>'Gerber_InnerLayer'+(l-14)+'.G'+(l-14)
const unique=xs=>[...new Set(xs)]
const sortIds=xs=>[...xs].sort((a,b)=>a[0].localeCompare(b[0]))
const byId=xs=>[...xs].sort((a,b)=>a.id.localeCompare(b.id))
const action='repair-clearance'

export function conflicts(rows,items,names,minimum){
 const pairs=new Map(),claimed=new Set()
 for(const e of rows){
  const o=e.explanation?.errData,[a,b]=(e.objs??[]).map(id=>items.get(id))
  check(e.errorType==='Clearance Error'&&e.errorObjType==='Track to Track'&&e.ruleTypeName==='Safe Spacing'&&
   o?.errorType==='Safe Spacing'&&o.isInSameComponent===false&&o.obj1Type==='Track'&&o.obj2Type==='Track'&&
   eq(e.objs,[o.obj1,o.obj2])&&[a,b].every(t=>t?.type==='LINE'&&t.layer>=15&&names.has(t.net)&&length(t)>0)&&
   a.layer===b.layer&&eq(o.layerIds,[a.layer])&&a.net!==b.net&&Number.isFinite(o.clearance)&&Number.isFinite(o.minDistance),
   '只接受同一内层、不同内存数据网的原生线间距报告')
  const d=gap(a,b),required=o.clearance*10
  check(near(Math.max(d,0),o.minDistance*10)&&required>0&&required<=minimum+1e-6&&d<required-1e-6,
   '实测铜间距与原生错误或默认规则不一致')
  const key=JSON.stringify([a.net,b.net].sort())
  if(!pairs.has(key))pairs.set(key,[])
  pairs.get(key).push({a,b,d,required})
 }
 check(pairs.size>0&&pairs.size<=32,'需有 1 至 32 对独立数据线冲突')
 return [...pairs.values()].map(group=>{
  const sides=Map.groupBy(unique(group.flatMap(r=>[r.a,r.b])),t=>t.net)
  const [[peer],bend]=[...sides.values()].sort((a,b)=>a.length-b.length)
  check(bend.length>=2&&group.length===bend.length&&group.every(r=>(r.a===peer||r.b===peer)&&
   near(r.required,group[0].required))&&![...sides.keys()].some(n=>claimed.has(n)),
   '涉及多条相邻线、重复或无法确定应移除的一侧')
  for(const n of sides.keys())claimed.add(n)
  return {peer,bend,minimum:Math.min(...group.map(r=>r.d)),required:group[0].required}
 }).sort((a,b)=>a.bend[0].net.localeCompare(b.bend[0].net))
}

// Each endpoint must continue in exactly one direction. Do not cut through
// a tee, group, lock, ambiguous tip, or a transition to another copper layer.
export function anchors({bend,peer},tracks){
 const first=bend[0],at=new Map()
 for(const t of bend){
  check(t.type==='LINE'&&t.layer===peer.layer&&t.net===first.net&&t.r===first.r&&t.value.locked===false&&
   !t.value.groupId&&!t.value.partitionId&&length(t)>0,'待替换线段有锁定、分组、分区或跨层变宽')
  for(const p of [t.a,t.b]){
   const k=JSON.stringify(p)
   if(!at.has(k))at.set(k,[])
   at.get(k).push(t)
  }
 }
 const tips=[],seen=new Set()
 const visit=t=>{
  if(seen.has(t))return
  seen.add(t)
  for(const p of [t.a,t.b]){
   const around=at.get(JSON.stringify(p))
   check(around.length<=2,'冲突段存在分支')
   if(around.length===1)tips.push(p)
   else visit(around.find(v=>v!==t))
  }
 }
 visit(first)
 check(seen.size===bend.length&&tips.length===2&&parallel(...tips,peer),'冲突必须是与邻线平行、两端明确的一段绕行')
 const fixed=tracks.filter(t=>!seen.has(t)&&(t.via||t.layer===peer.layer))
 const ends=tips.map((p,i)=>{
  const hits=fixed.filter(t=>gap({a:p,b:p,r:first.r},t)<=1e-7)
  const t=hits[0],q=t&&(eq(t.a,p)?t.b:eq(t.b,p)?t.a:null)
  check(hits.length===1&&q&&t.type==='LINE'&&t.r===first.r&&parallel(...tips,t)&&
   near(dist(q,tips[1-i]),length(t)+dist(...tips))&&length(t)>0,'无法确定两侧同向保留线段')
  return t
 })
 check(ends[0]!==ends[1]&&fixed.every(t=>!bend.some(s=>gap(s,t)<=1e-7)||ends.includes(t)),
  '待移除路径与其他保留铜相接')
 return {tips,ends}
}

export function clearancePlan(src,data,sch){
 const original=memoryInspection(src,data,sch)
 const {b,proof,link,cam}=original,map=laneMap(src),all=laneNets(map)
 const idx=boardRules(b),{clearance}=clearanceRules(idx)
 const baseline=proof.errors.filter(e=>['Netlist Error','Clearance Error in the same footprint'].includes(e.errorType))
 check(!proof.rats.length,'已有断路，请先检查连接')
 const names=new Set(map.lanes.flatMap(g=>g.data))
 const pairs=conflicts(proof.errors.filter(e=>!baseline.includes(e)),b.items,names,clearance)
 const audit=laneAudit(src,data,map)
 const members=new Map(audit.groups.flatMap(g=>g.members.map(m=>[m.net,m])))
 const lengths=nativeBus(b,proof.state.target,data.bus,all)
 const native=new Map(data.lines.value.shapes.map(row=>[row[0],row]))
 const removed=new Set(),items=[],records=[]
 for(const pair of pairs){
  const {peer,bend,minimum,required}=pair,{net,layer}=bend[0]
  check(!b.lockedLayers.has(layer)&&b.layers.get(layer)==='SIGNAL','不能修改锁定层或非信号层')
  for(const n of [net,peer.net]){
   requireOrdinary(proof,idx,n)
   const g=topology(b,n),m=members.get(n)
   check(m?.layer===layer&&g.parts===1&&!g.ends.length&&g.pads.length===2&&g.tracks.filter(t=>t.via).length===1&&
    g.tracks.every(t=>t.via||sameTrack(native.get(t.id),t))&&!link.mismatch.includes(n)&&
    !link.differences.some(t=>[t.pcb,t.sch].includes(n)||t.ref===m.from&&t.num===m.pin||t.ref===m.to&&t.num===m.dest),
    '网络存在其他断点、引脚或原生走线差异 '+n)
  }
  const {tips,ends}=anchors(pair,topology(b,net).tracks)
  const guide={a:tips[0],b:tips[1],r:bend[0].r}
  check(gap(guide,peer)>=clearance-1e-7,'直连方向仍会碰到邻网')
  const ids=bend.map(t=>t.id).sort()
  for(const t of bend)removed.add(t.index)
  const item={net,peer:peer.net,layer,remove:ids,fixed:peer.id,anchors:ends.map(t=>t.id).sort()}
  const m=members.get(net)
  items.push(item)
  records.push({...item,from:m.from+'.'+m.pin,to:m.to+'.'+m.dest,minimum:round(minimum),required:round(required),
   before:round(lengths.get(net)),removedMil:bend.reduce((s,t)=>s+length(t),0),
   bend:bend.map(line),neighbor:line(peer),ends:ends.map(line),tips,straight:round(length(guide))})
 }
 const cut=b.rows.map((l,i)=>removed.has(i)?l.slice(0,l.indexOf('||'))+'|||':l).join('\n')
 const opened=parseBoard(cut)
 check(opened.shapes.length===b.shapes.length-removed.size,'移除记录数量异常')
 for(const t of records){
  const g=topology(opened,t.net)
  check(g.parts===2&&g.ends.length===2&&eq(g.ends.map(e=>e[0]).sort(),t.anchors),'移除后断点不唯一 '+t.net)
 }
 const template={action,sha256:b.digest,schematicHash:sch.digest,items,extensions:[]}
 const summary={groups:records.length,overlap:records.filter(t=>t.minimum<=0).length,removed:removed.size,
  locked:records.flatMap(t=>[t.neighbor,...t.ends]).filter(t=>t.locked).length,
  bridges:cam.report.cases.filter(c=>c.kind==='BRIDGE_REVIEW').length,baseline:baseline.length}
 return {cut,original,all,baseline,lengths,template,records,summary}
}

export function authorize(plan,req){
 const {template:t,cut}=plan
 check(eq({...t,extensions:req?.extensions},req),'请逐项确认本次工程的全部冲突，不能更换线段或邻线')
 const input={action:'memory-gaps',sha256:sha(cut),schematicHash:t.schematicHash,extensions:req.extensions,zones:[]}
 tuneMap(input,input.sha256,t.schematicHash,t.items.map(r=>r.net))
 return input
}

function compareCopper(cam,other,segments){
 const rel=xy=>xy.map((n,i)=>n-cam.report.origin[i])
 const layers=unique(segments.map(t=>t.layer))
 for(const layer of layers){
  const name=layerFile(layer)
  const expected=segments.filter(t=>t.layer===layer).map(t=>({a:rel(t.a),b:rel(t.b),width:t.r*2}))
  matchTracks(drawnTracks(cam.files.get(name)),drawnTracks(other.files.get(name)),expected)
 }
}

function guard(plan,stage){
 const {original:a,records,lengths,all,baseline}=plan
 const {c}=stage,{evidence:b}=c
 const removed=new Set(records.flatMap(t=>t.remove))
 const selected=new Map(records.map(t=>[t.net,t]))
 const sort=xs=>xs.slice().sort()
 check(!stage.bus&&eq(sort(c.cuts),sort([...selected.keys()]))&&eq(memoryFindings(baseline),memoryFindings(c.baseline))&&
  a.proof.projectId!==b.proof.projectId&&c.b.uuid===a.b.uuid&&eq(a.proof.netlist,b.proof.netlist)&&
  eq(byId(a.proof.state.host),byId(b.proof.state.host))&&eq(a.proof.counts,b.proof.counts)&&eq(a.link,b.link)&&
  ['origin','cases','holes','polygons'].every(k=>eq(a.cam.report[k],b.cam.report[k])),
  '中间副本的网表、焊盘、图页、断路或保留错误不一致')
 for(const n of all){
  const t=selected.get(n),delta=lengths.get(n)-c.lengths.get(n)
  check(t?Math.abs(t.removedMil-delta)<.000003:delta===0,'断开后的内存线长不符 '+n)
 }
 for(const j of c.jobs){
  const {tips}=selected.get(j.net),g=topology(c.b,j.net)
  check(g.ends.length===2&&tips.every(p=>g.ends.some(([id,k])=>eq(c.b.items.get(id)[k],p))),
   '原生断点与保留线的端点不同')
 }
 const files=fileDigests(a.cam.files,true),after=fileDigests(b.cam.files,true)
 const probe='FlyingProbeTesting.json'
 const expected=unique([probe,...records.map(t=>layerFile(t.layer))])
 check(eq(Object.keys(files).sort(),Object.keys(after).sort())&&
  eq(Object.keys(files).filter(k=>files[k]!==after[k]).sort(),expected.sort()),'中间副本的其他制版输出发生变化')
 compareProbe(a.cam.files.get(probe),b.cam.files.get(probe),[0,records.length])
 compareCopper(b.cam,a.cam,[...removed].map(id=>a.b.items.get(id)))
}

export function reroute(exe,plan,data,opened,sch,request){
 const input=authorize(plan,request)
 return rejoin(exe,plan,data,opened,sch,input)
}

// Compare the signed-off source with an independently opened intermediate
// board. Only the specific measured intervals in records may be missing.
export function rejoin(exe,plan,data,opened,sch,input,directions,plans){
 const stage=memoryPlan(exe,plan.cut,opened,sch,input,directions,plans)
 const removed=new Set(plan.records.flatMap(t=>t.remove))
 const before=data.lines.value,after=opened.lines.value
 const omit=({projectId,...content})=>content
 check(eq(omit(data.pair.value.schematic),omit(opened.pair.value.schematic))&&
  before.source===plan.template.sha256&&after.source===input.sha256&&
  eq(before.ids.filter(id=>!removed.has(id)).sort(),[...after.ids].sort())&&
  eq(sortIds(before.shapes.filter(([id])=>!removed.has(id))),sortIds(after.shapes)),
  '断开前后图纸或非目标走线变化')
 guard(plan,stage)
 return stage
}

export function checkReplacements(plan,stage,opened,sch,trial,saved,raw,isolated,last,inspectPath){
 const {records,original,template}=plan,{candidate,c}=stage
 const projects=[original.proof.projectId,c.evidence.proof.projectId,trial.net.value.target.parentProjectUuid,
  raw.value.target.parentProjectUuid,last.net.value.target.parentProjectUuid]
 check(new Set(projects).size===5&&projects.every(Boolean),'需使用五个独立工程')
 const {verified:v,audit}=memoryVerify(stage,plan.cut,opened,sch,candidate,trial,saved,raw,isolated,last)
 const resolved=[],originalPlots=fileDigests(original.cam.files,true)
 let finalPlots
 for(const [src,data] of [[candidate,trial],[isolated,last]]){
  const {cam,b}=memoryInspection(src,data,sch)
  const added=stage.ids.map(id=>b.items.get(id))
  compareCopper(c.evidence.cam,cam,added)
  const current=fileDigests(cam.files,true)
  finalPlots=Object.keys(originalPlots).filter(k=>current[k]!==originalPlots[k]).sort()
  check(eq(finalPlots,unique(records.map(t=>layerFile(t.layer))).sort()),'与原板相比，非目标层制版文件发生变化')
  check(eq(cam.report.cases,original.cam.report.cases),'封装铜桥证据变化')
  const paths=records.map(t=>{
   const copper=added.filter(a=>a.net===t.net)
   check(copper.length&&v.items.includes(t.net),'缺少新走线 '+t.net)
   const after=v.hostLengths[v.items.indexOf(t.net)]
   return {net:t.net,after,delta:round(after-plan.lengths.get(t.net)),
    ...inspectPath(t,copper,b,after),copper:copper.map(line)}
  })
  resolved.push(paths)
 }
 check(eq(...resolved),'重铺前后修复路径不一致')
 const verified={...v,source:template.sha256,opened:v.source,
  ratlines:[0,...v.ratlines],drc:[original.proof.errors.length,...v.drc],
  repairs:resolved[1],plots:finalPlots,extensions:stage.request.command.extensions}
 return {verified,audit}
}

export function clearanceVerify(plan,stage,opened,sch,trial,saved,raw,isolated,last){
 const {verified,audit}=checkReplacements(plan,stage,opened,sch,trial,saved,raw,isolated,last,(t,copper,b)=>{
  const min=Math.min(...copper.map(a=>gap(a,b.items.get(t.fixed))))
  check(min>=t.required-1e-7,'修复后的邻线间距不足 '+t.net)
  return {minimum:round(min)}
 })
 return {verified:{...verified,engine:'jhh-clearance-v1',clearance:plan.summary,
  warning:'只修复已确认的内层走线冲突。原有问题、补长和时序仍需复核，不能据此投板。'},audit}
}

export function clearancePage(plan,verified,alternate){
 if(alternate)check(verified?.source===alternate.source&&verified.schematic===alternate.schematic&&
  eq(verified.items,alternate.items)&&verified.opened===alternate.opened,'不能对照不同工程或不同断点的结果')
 const {records,template,summary}=plan
 const payload=JSON.stringify({records,template,summary,verified,alternate}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./clearance.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload)
}
