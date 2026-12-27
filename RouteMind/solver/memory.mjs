// Restore measured inner-layer breaks on memory data lines. This scope is
// deliberately independent of the all-clear draft gate. Existing findings
// must remain identical, with every targeted logical connection verified.
import {isDeepStrictEqual as eq} from 'node:util'
import {problem} from './bridge.mjs'
import {solve} from './run.mjs'
import {reviewPage,snapshot} from './review.mjs'
import {parseBoard,topology,sha,lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {checkInterval,traceGaps} from '../skills/routemind/scripts/trace-gaps.mjs'
import {hit} from '../skills/routemind/scripts/features.mjs'
import {gap} from '../skills/routemind/scripts/escape.mjs'
import {writeTrees} from '../skills/routemind/scripts/tree-route.mjs'
import {zoneCheck,signalFences} from '../skills/routemind/scripts/wire-signals.mjs'
import {boardRules} from '../skills/routemind/scripts/terminals.mjs'
import {partialLanes,laneAudit,laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {nativeBus,requireOrdinary} from '../skills/routemind/scripts/bus.mjs'
import {camInspection} from '../skills/routemind/scripts/cam.mjs'
import {matchSheets} from '../skills/routemind/scripts/sense-link.mjs'
import {fileDigests} from '../skills/routemind/scripts/cam-files.mjs'
import {compareProbe} from '../skills/routemind/scripts/terminal-plots.mjs'
import {inspected} from '../skills/routemind/scripts/legacy.mjs'
import {isolatePours} from '../skills/routemind/scripts/pair-pours.mjs'

const check=(ok,m)=>{if(!ok)throw Error(m)}
const round=n=>+n.toFixed(6)
const length=({a,b})=>Math.hypot(a[0]-b[0],a[1]-b[1])
const sum=ts=>ts.reduce((s,t)=>s+length(t),0)
const engine='jhh-memory-v1'
const withoutId=({projectId,...rest})=>rest
const sort=xs=>[...xs].sort((a,b)=>a.id.localeCompare(b.id))
export function sameTrack(row,t){
 const [id,net,layer,ax,ay,bx,by,width,locked]=row??[]
 return row?.length===9&&id===t.id&&net===t.net&&layer===t.layer&&locked===t.value.locked&&
  [ax,ay,bx,by,width].every((x,i)=>Number.isFinite(x)&&Math.abs(x-[...t.a,...t.b,t.r*2][i])<=1e-7)
}
const pack=t=>t.via?['via',t.a,2*t.r,t.value.holeDiameter]:[t.layer,t.a,t.b,2*t.r]

// "Import Changes" references its own generated error number. No physical
// object ID, rule, location or description may be discarded in this comparison.
export function memoryFindings(rows){
 return rows.map(e=>{
  const ref=e.errorType==='Netlist Error'&&e.errorObjType==='Netlist Error'&&
   e.ruleName==='Import Changes'&&/^err\d+$/.test(e.globalIndex)&&eq(e.objs,[e.globalIndex])
  return JSON.stringify(ref?{...e,objs:['self']}:e,(k,v)=>k==='globalIndex'?undefined:v)
 }).sort()
}
export function tuneMap(command,digest,schematic,order){
 check(command?.action==='memory-gaps'&&command.sha256===digest&&command.schematicHash===schematic&&
  eq(Object.keys(command).sort(),['action','extensions','schematicHash','sha256','zones'])&&
  Array.isArray(command.zones)&&Array.isArray(command.extensions)&&command.extensions.length<=order.length,
  '请使用同一板图和原理图导出的内存断点请求')
 const result=new Map()
 for(const row of command.extensions){
  check(Array.isArray(row)&&row.length===2&&order.includes(row[0])&&!result.has(row[0])&&
   Number.isFinite(row[1])&&row[1]>=1&&row[1]<=200,'补长量须为 1 至 200 mil，网络不能重复或超出缺口范围')
  result.set(...row)
 }
 return result
}
function inspect(src,data,sch){
 const cam=camInspection(src,data)
 const link=matchSheets(data,sch,[],cam)
 const {proof}=cam,{b}=proof.state
 const modelled=new Set([...b.guards,...b.arcs].map(t=>t.id))
 check(!b.guardFailures.length&&!b.unsupportedArcNets.size&&b.ignored.every(id=>modelled.has(id))&&
  !b.lockedLayers.has(12)&&proof.lengths.legs===proof.lengths.matched,'存在未确认的图元、锁定层或原生差分线长差异')
 return {proof,link,cam,b}
}
function clearanceRules(idx){
 const defaults=kind=>[...idx.rules].filter(([k,v])=>JSON.parse(k)[1]===kind&&v.ruleState==='DEFAULT')
 const safe=defaults('SAFE'),c=safe[0]?.[1].ruleContext,m=c?.safeSpacing?.[0]?.content
 check(safe.length===1&&c.unit==='mil'&&c.isForAll==='ALL'&&c.safeSpacing.length===1&&c.safeSpacing[0].isOpen&&
  m?.length===13&&m.every((r,i)=>r.length===(i<11?i+1:i)&&r.every(x=>Number.isFinite(x)&&x>0)),
  '需要完整的默认间距矩阵')
 const clearance=Math.max(4,m[0][0],m[2][0]),padGap=Math.max(5,clearance,m[1][0],m[3][0])
 check(clearance<=12,'默认间距超出避让范围')
 return {clearance,padGap,edge:Math.max(12,...m.flat())}
}
function context(src,data,sch){
 const evidence=inspect(src,data,sch),{proof,link,b}=evidence
 const map=laneMap(src),all=laneNets(map),broken=new Set(proof.rats.map(t=>t.net))
 const order=all.filter(n=>broken.has(n))
 const errors=proof.errors.filter(e=>e.errorType==='Connection Error')
 const baseline=proof.errors.filter(e=>e.errorType!=='Connection Error')
 check(order.length&&order.length<=32&&order.length===broken.size&&order.length===proof.rats.length&&
  errors.length===2*order.length&&errors.every(e=>broken.has(e.net)),'需要 1 至 32 条内存数据线，每线一对原生断点')
 check(baseline.every(e=>['Clearance Error in the same footprint','Netlist Error'].includes(e.errorType)&&
  !broken.has(e.net)),'尚有其他类别的设计错误')
 const {report,lengths}=partialLanes(proof,data,map,broken)
 const idx=boardRules(b),memory=clearanceRules(idx)
 const widths=Object.values(proof.netlist.designRule.trackPhysics).filter(t=>t.isDefault)
 check(widths.length===1&&widths[0].unit==='mil','无唯一线宽规则')
 const native=new Map(data.lines.value.shapes.map(row=>[row[0],row]))
 const lanes=new Map(map.lanes.flatMap((l,i)=>l.data.map(net=>[net,report.groups[i]])))
 const pours=new Set(b.rows.filter(l=>l.startsWith('{"type":"POUR"')&&!l.trimEnd().endsWith('|||'))
  .map(l=>JSON.parse(l.split('||')[1].trim().replace(/\|$/,'')).netName))
 const jobs=order.map(net=>{
  requireOrdinary(proof,idx,net)
  const group=topology(b,net),{pads,tracks}=group
  const lane=lanes.get(net),layer=lane.layer
  const physical=proof.state.rows.filter(p=>p.net===net)
  const from=physical.find(t=>t.ref===lane.from&&t.layer===1&&!t.hole)
  const to=physical.find(t=>t.ref===lane.to&&t.layer===12&&t.plated)
  check(from&&to&&physical.length===2&&pads.length===2&&pads.every(p=>p.kind==='PAD')&&
   !pours.has(net)&&!link.mismatch.includes(net)&&!link.differences.some(t=>[t.pcb,t.sch].includes(net))&&
   [from,to].every(t=>!link.differences.some(p=>p.ref===t.ref&&p.num===t.num)),'原理图与目标引脚未核实 '+net)
  const g=traceGaps(group,errors,proof.rats,net),cut=g.breaks[0],stroke=widths[0].strokeValue[layer]
  check(g.breaks.length===1&&!g.islands&&g.seed.filter(t=>t.via).length===1&&
   cut.layer===layer&&stroke&&cut.width>=Math.max(stroke.min,3)&&cut.width<=stroke.max&&
   tracks.some(t=>t.layer===1)&&tracks.every(t=>t.via||[1,layer].includes(t.layer)&&
    sameTrack(native.get(t.id),t))&&
   Math.abs(sum(tracks)-lengths.get(net))<.000002,'实际铜线、层、线宽或长度不符 '+net)
  return {...g,net,pads,layer,old:[],unwired:true,lane:lane.id,ends:[from.ref+'.'+from.num,to.ref+'.'+to.num]}
 })
 const layers=[1,...new Set(jobs.map(j=>j.layer))]
 const active=layers.slice(1).map(l=>widths[0].strokeValue[l])
 const rule={stroMin:Math.min(...active.map(s=>s.min)),stroMax:Math.max(...active.map(s=>s.max))}
 return {evidence,map,all,order,jobs,b,baseline,report,lengths,memory,layers,rule,
  diameter:18,hole:10,guards:[],widthList:[4]}
}

// Extra checks use the original pad shapes, curved edges, arcs and guard
// envelopes across the whole board, independently of the search window.
function checkPath(context,j,cut,copper,fixed,features){
 const {memory}=context
 checkInterval(j,cut,copper,[])
 let minimum=Infinity
 for(const t of copper){
  for(const v of fixed){
   if(v.net===t.net||!v.via&&t.layer!==v.layer)continue
   const d=gap(t,v)
   check(d>=memory.clearance-1e-7,'固定铜间距不足 '+j.net)
   minimum=Math.min(minimum,d)
  }
  for(const f of features)check(hit(t,f,{clearanceMil:memory.padGap,edgeMarginMil:memory.edge,
   keepoutMarginMil:memory.padGap},lineDistance,true)===undefined,'补线侵入焊盘、禁布区或板边 '+j.net)
 }
 return minimum
}
export function memoryPlan(exe,src,data,sch,input){
 const c=context(src,data,sch)
 const {b,layers,jobs,order,lengths}=c
 const command=input??{action:'memory-gaps',sha256:b.digest,schematicHash:sch.digest,extensions:[],zones:[]}
 const extras=tuneMap(command,b.digest,sch.digest,order)
 const config={source:b.digest,width:4,step:4,detour:32,layers,maxVias:0,zones:command.zones}
 const job=problem(c,config)
 for(const d of job.request.routing.demands)if(extras.has(d.net))d.gap.extraMil=extras.get(d.net)
 const report=solve(exe,job)
 check(report.status==='pass','未找到同时满足所有内存线的路径，请核实补长量或避让区 '+(report.reason??''))
 const result=report.candidates[0],fixed=[...b.shapes,...b.arcs],features=[...b.features,...b.guards]
 check(!result.moves?.length&&!result.metrics.newVias&&result.routes.length===jobs.length,'器件或孔发生变化，或遗漏网络')
 let minimum=Infinity
 const paths=jobs.map((j,i)=>{
  const r=result.routes.find(t=>t.demandId==='d'+i),cut=j.breaks[0],line=r?.routes[0]
  check(line&&r.routes.length===1&&!r.vias?.length&&line.net===j.net&&line.layer===j.layer&&line.width===cut.width,
   '求解器返回意外层号或线路 '+j.net)
  const copper=line.points.slice(1).map((b,k)=>({net:j.net,layer:j.layer,a:line.points[k],b,via:false,r:line.width/2}))
  minimum=Math.min(minimum,checkPath(c,j,cut,copper,fixed,features))
  const newMil=sum(copper),delta=newMil-j.span
  if(extras.has(j.net))check(Math.abs(delta-extras.get(j.net))<=.003,'补长请求未满足 '+j.net)
  else if(extras.size&&!config.zones.length)check(Math.abs(delta)<.003,'补长使相邻数据线绕行 '+j.net)
  fixed.push(...copper)
  return {...j,copper,newMil,delta,spec:{width:cut.width},cuts:[{...cut,demandId:r.demandId}]}
 })
 const fences=signalFences(config.zones,layers,jobs.flatMap(j=>j.pads.map(p=>p.center)))
 const gaps=zoneCheck(paths.flatMap(p=>p.copper),fences)
 const routes=paths.map(j=>({net:j.net,cuts:j.cuts,islands:0,lane:j.lane,ends:j.ends,
  preserved:j.seed.map(t=>({id:t.id,locked:t.value.locked,shape:pack(t)})),baseMil:round(lengths.get(j.net)),
  chordMil:round(j.span),newMil:round(j.newMil),extraMil:round(j.delta),totalMil:round(sum(j.seed)+j.newMil)}))
 const request={engine,config,command,gaps,routes,jobHash:sha(JSON.stringify(job))}
 const {candidate,ids}=writeTrees(b,paths,request)
 const next=parseBoard(candidate),added=new Set(ids.map(id=>next.items.get(id)?.index))
 check(!added.has(undefined)&&added.size===ids.length&&ids.every(id=>!c.evidence.proof.state.idx.used.has(id))&&
  next.rows.filter((_,i)=>!added.has(i)).join('\n')===src,'写入超出新增线段范围')
 return {report,request,review:{b},candidate,ids,c,paths,minimum:round(minimum)}
}

export function memoryCheckpoint(plan,capture){
 const {baseline,b}=plan.c
 const target=capture.net.value.target
 const {rows,rats}=inspected(capture.drc,target)
 check(target.uuid===b.uuid&&!rats.length&&eq(memoryFindings(rows),memoryFindings(baseline)),
  '修复后仍有飞线，或非目标错误发生变化')
}

// Verify the exact run. The source, trial, repour and reopened copy must
// come from separate projects. A board with residual findings stays HOLD.
export function memoryVerify(plan,src,data,sch,candidate,trial,saved,raw,isolated,last){
 const {c,request,ids,paths}=plan
 const {b,all,order,baseline,lengths,map,evidence:a}=c
 check(plan.candidate===candidate&&request.command.sha256===sha(src)&&request.command.schematicHash===sch.digest,
  '内存线方案或工程身份变化')
 const pours=isolatePours(candidate,saved,raw,true)
 check(pours.candidate===isolated,'未能独立复核重铺铜区')
 const {target,before,after}=raw.value
 const expected=memoryFindings(baseline)
 const checkErrors=({rats,rows})=>{
  check(!rats.length&&eq(expected,memoryFindings(rows)),'仍有飞线、出现新错误或既有错误内容发生变化')
 }
 const stages=[before,after].map(before=>inspected({ok:true,value:{target,action:'inspect',before}},target))
 stages.forEach(checkErrors)
 const oldLines=data.lines.value,initial=fileDigests(a.cam.files,true)
 const allowed=new Set(paths.map(t=>'Gerber_InnerLayer'+(t.layer-14)+'.G'+(t.layer-14)))
 const probe='FlyingProbeTesting.json'
 const owners=new Set([a.proof.projectId,target.parentProjectUuid])
 const added=new Set(ids)
 check(target.uuid===b.uuid&&target.documentType===3&&owners.size===2&&[...owners].every(Boolean),
  '重铺副本身份不符')
 const jobs=new Map(paths.map(p=>[p.net,p]))
 const measured=[],changes=[]
 for(const [text,capture] of [[candidate,trial],[isolated,last]]){
  const {proof,cam,b:next,link}=inspect(text,capture,sch)
  check(!owners.has(proof.projectId)&&next.uuid===b.uuid&&eq(proof.netlist,a.proof.netlist)&&
   eq(sort(proof.state.host),sort(a.proof.state.host))&&eq(proof.counts,a.proof.counts)&&eq(link,a.link)&&
   eq(withoutId(data.pair.value.schematic),withoutId(capture.pair.value.schematic)),'板图、网表、器件或引脚对照有变化')
  owners.add(proof.projectId)
  checkErrors({rats:proof.rats,rows:proof.errors})
  check(next.shapes.length===b.shapes.length+ids.length&&b.shapes.every(t=>{
   const v=next.items.get(t.id)
   return v&&next.rows[v.index]===b.rows[t.index]
  }),'已有铜线、通孔或锁定状态改变')
  const lines=capture.lines.value,known=new Map(lines.shapes.map(row=>[row[0],row]))
  check(lines.source===next.digest&&eq([...lines.ids].sort(),[...oldLines.ids,...ids].sort())&&
   eq(sortLines(lines.shapes.filter(row=>!added.has(row[0]))),sortLines(oldLines.shapes))&&
   ids.every(id=>sameTrack(known.get(id),next.items.get(id))),'新增或保留线段与原生直线记录不一致')
  const physical=nativeBus(next,proof.state.target,capture.bus,all)
  for(const n of all){
   const j=jobs.get(n)
   if(j){
    const graph=topology(next,n)
    check(graph.parts===1&&!graph.ends.length&&Math.abs(physical.get(n)-lengths.get(n)-j.newMil)<.000003&&
     Math.abs(physical.get(n)-sum(graph.tracks))<.000002,'重开后长度或连通性不符 '+n)
   }else check(physical.get(n)===lengths.get(n),'未选中的内存线长变化 '+n)
  }
  measured.push(physical)
  const files=fileDigests(cam.files,true)
  const changed=Object.keys(files).filter(k=>files[k]!==initial[k]).sort()
  check(eq(Object.keys(files).sort(),Object.keys(initial).sort())&&
   changed.every(k=>allowed.has(k)||k===probe)&&[...allowed].every(k=>changed.includes(k)),
   '钻孔、非目标铜层或其他制版输出不符')
  compareProbe(a.cam.files.get(probe),cam.files.get(probe),[a.proof.rats.length,0])
  changes.push(changed)
  check(eq(zoneCheck(ids.map(id=>next.items.get(id)),signalFences(request.config.zones,c.layers,
   c.jobs.flatMap(j=>j.pads.map(p=>p.center)))),request.gaps),'避让距离变化')
 }
 check(eq(...measured)&&eq(...changes),'重铺前后工程读数不符')
 const audit=laneAudit(isolated,last,map)
 const touched=new Set(paths.map(j=>j.lane))
 const retained=paths.flatMap(p=>p.seed)
 const verified={status:'HOLD',engine,source:b.digest,hash:sha(isolated),candidate:sha(candidate),
  schematic:sch.digest,jobHash:request.jobHash,items:order,groups:audit.groups.filter(g=>touched.has(g.id))
   .map(g=>({id:g.id,layer:g.layer,spreadMil:g.spreadMil,offsetMil:g.offsetMil})),
  drc:[a.proof.errors.length,baseline.length,stages[1].rows.length,audit.drc],
  ratlines:[a.proof.rats.length,0,0,audit.ratlines],baseline:baseline.length,otherNets:all.length-order.length,
  controlledNets:all.length,hostLengths:order.map(net=>measured[1].get(net)),addedLines:ids.length,
  retained:{tracks:retained.filter(t=>!t.via).length,vias:retained.filter(t=>t.via).length,
   locked:retained.filter(t=>t.value.locked).length,records:b.shapes.length},
  repoured:pours.report.changed,outlines:pours.report.outlines,zoneGaps:request.gaps,minimumMil:plan.minimum,
  unchangedDrills:a.cam.report.holes.total,plots:changes[1],pairLegs:a.proof.lengths.matched,
  pinDifferences:a.link.differences.length,channelDifferences:a.link.channels,
  warning:'只验证指定内存线。既有网表差异与 DRC 仍须处理，未验证时序、阻抗、回流或电源完整性。'}
 return {verified,audit}
}
function sortLines(rows){return [...rows].sort((a,b)=>a[0].localeCompare(b[0]))}
export function memoryView(plan,verified){
 const {request,c}=plan
 const view=snapshot(plan)
 const data=request.routes.map(({net,lane,ends,chordMil,baseMil,totalMil,extraMil})=>
  ({net,lane,ends,chordMil,baseMil,totalMil,extraMil}))
 return {...view,memory:{command:request.command,data,controlled:c.all.length,
  drc:c.evidence.proof.errors.length,baseline:c.baseline.length,pins:c.evidence.link.differences.length,
  channels:c.evidence.link.channels,verified}}
}
export const memoryPage=(plan,verified)=>reviewPage([memoryView(plan,verified)])
