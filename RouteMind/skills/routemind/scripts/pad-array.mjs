// Route ordered groups of disconnected surface pads. Endpoints come from
// three independent views (file geometry, native pads and ratlines).
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {parseBoard,sha,lineDistance,topology} from './copper.mjs'
import {pinlessCheck} from './schematic.mjs'
import {inspected,stableFindings,formatData} from './legacy.mjs'
import {openCopperSnapshot,verifiedCopperSnapshot,padBound} from './stitch-spacing.mjs'
import {insertRoutes,compareRoutePlots} from './inner-bank.mjs'
import {isolatePours,isolateOpenArray,sameOpenArray} from './pair-pours.mjs'
import {boardRules} from './terminals.mjs'
import {plotDrills,netEvidence} from './board-evidence.mjs'
import {matrixPlan,matrixPage} from './pad-matrix.mjs'
import {verifyDrawing} from './locked-options.mjs'
import {oldFillConflict} from './bus.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
const near=(a,b,t=1e-5)=>Math.abs(a-b)<t
const point=p=>[p.x,p.y]
const round=n=>+n.toFixed(6)
const edges=path=>path.slice(1).map((b,i)=>({a:path[i],b}))
const length=path=>round(edges(path).reduce((n,t)=>n+dist(t.a,t.b),0))
const byNet=(x,y)=>x.net.localeCompare(y.net,'en',{numeric:true})
const idPair=(a,b)=>JSON.stringify([a,b].sort())
const sameTab=(a,b)=>['uuid','tabId','documentType','parentProjectUuid'].every(k=>a?.[k]&&a[k]===b?.[k])
export function ruleSet(b,nl,layer,roundedOutline=false){
 const {rules,selectors,regions}=boardRules(b)
 const get=type=>{
  const hits=[...rules].filter(([k,v])=>JSON.parse(k)[1]===type&&v.ruleState==='DEFAULT')
  check(hits.length===1,'缺少唯一的默认规则 '+type)
  return hits[0][1].ruleContext
 }
 const safe=get('SAFE'),w=get('TRACK').track,m=safe?.safeSpacing?.[0]?.content
 check(safe?.isForAll==='ALL'&&safe.safeSpacing.length===1&&safe.safeSpacing[0].isOpen&&m.length>=7&&
  m.slice(0,7).every((row,i)=>row.length===i+1&&row.every(n=>Number.isFinite(n)&&n>=0))&&
  !selectors.size&&w?.isOpen&&w.content.length===1&&w.content[0].layerId===1,'板级走线规则需要人工核实')
 const profiles=Object.values(nl.designRule.trackPhysics).filter(r=>r.isDefault)
 const profile=profiles[0],track=profile?.strokeValue?.[1],mm=profile?.unit==='mm'?.0254:1
 const {stroMin:min,stroMax:max,stroDef}=w.content[0]
 check(profiles.length===1&&['mm','mil'].includes(profile.unit)&&Object.keys(profile.strokeValue).length===1&&
  min>0&&max>=stroDef&&stroDef>=min&&near(track.min,min*mm)&&near(track.max,max*mm)&&near(track.default,stroDef*mm)&&
  !b.lockedLayers.has(layer)&&!b.guardFailures.length&&!b.arcs.length,'原生线宽规则、板层或障碍不支持')
 const gap=Math.max(6,...m.slice(0,7).flat()),regionsToAvoid=[]
 for(const v of regions.values()){
  check(v.regionType==='PROHIBIT'&&Array.isArray(v.prohibitType),'存在专用约束区')
  if(![12,layer].includes(v.layerId)||!v.prohibitType.includes('TRACK'))continue
  for(const [kind,x,y,r] of v.path){
   check(kind==='CIRCLE'&&[x,y,r].every(Number.isFinite)&&r>0,'暂不支持非圆形禁布区')
   regionsToAvoid.push({pos:[x,y],r})
  }
 }
 // Only use the interior of a single, axis-aligned (possibly rounded)
 // rectangular outline. Unknown outlines and cutouts need manual review.
 let active=false
 const outlines=[]
 for(const line of b.rows){
  if(!line.trim())continue
  const sep=line.indexOf('||'),h=JSON.parse(line.slice(0,sep))
  if(!['DOCHEAD','POLY','FILL','POUR','LINE','ARC','REGION'].includes(h.type))continue
  const body=line.slice(sep+2).trim().replace(/\|$/,'')
  if(!body)continue
  const v=JSON.parse(body)
  if(h.type==='DOCHEAD')active=v.docType==='PCB'
  if(!active)continue
  if(v.layerId===11)outlines.push(v)
  if([layer,12].includes(v.layerId))check(!['POLY','FILL','ARC'].includes(h.type),'布线层含额外固定铜区或圆弧')
 }
 check(outlines.length===1&&outlines[0].path?.[0]==='R','须核实板边和内槽')
 const [kind,x,y,width,height,angle,corner=0]=outlines[0].path
 check([x,y,width,height,corner].every(Number.isFinite)&&width>0&&height>0&&!angle&&corner>=0,'不支持旋转板框')
 return {layer,min,max,gap,regionsToAvoid,outline:{x,y,width,height,inset:corner+Math.max(12,...m.flat()),...(roundedOutline?{corner}:{})}}
}
// Each adjacent pair must appear exactly once in the native ratsnest.
// Neither names nor a fixed pitch, pin number or package order are assumed.
export function orderedPads(pads,rats){
 check(pads.length>=3&&pads.length<=128&&pads.length===rats.length+1,'阵列端点数量不符')
 const ids=new Map(pads.map(t=>[t.id,t]))
 const axes=[0,1].filter(k=>pads.every(t=>near(t.xy[k],pads[0].xy[k])))
 check(ids.size===pads.length&&axes.length===1,'焊盘重复或没有对齐')
 const fixed=axes[0],axis=1-fixed,sorted=pads.toSorted((a,b)=>a.xy[axis]-b.xy[axis])
 const missing=new Set(edges(sorted).map(({a,b})=>idPair(a.id,b.id)))
 for(const t of rats){
  const a=ids.get(t.startId),b=ids.get(t.endId)
  check(a&&b&&t.locked===false&&t.net===a.net&&t.net===b.net&&missing.delete(idPair(a.id,b.id))&&
   dist(a.xy,point(t.start))<1e-5&&dist(b.xy,point(t.end))<1e-5&&dist(a.xy,b.xy)>0&&
   near(dist(a.xy,b.xy),t.length,.001),'飞线未逐段对应实体焊盘')
 }
 return {pads:sorted,axis}
}
// A missing local geometry model may be a shared pin number on two plated
// connector slots. Never infer the connection or skip the drill check.
export function retainedContacts(s,data,scan,names){
 const unknown=scan.issues.filter(t=>t.kind!=='PCB_ONLY_PINLESS')
 if(!unknown.length)return []
 const holes=plotDrills(s,data)
 const parts=data.pads.value.components
 return unknown.map(t=>{
  check(t.kind==='PIN_NET'&&!t.source.length&&t.schematic&&t.schematic===t.pcb&&!names.includes(t.pcb),
   '存在未经核实的网络差异 '+t.label)
  const group=parts.filter(c=>c.ref===t.ref)
  const pads=group.flatMap(c=>c.pads.filter(p=>t.label===c.ref+'.'+p.num))
  check(group.length===1&&pads.length&&new Set(pads.map(p=>p.id)).size===pads.length,'无法定位保留引脚 '+t.label)
  const drills=pads.map(p=>{
   const h=holes.match(p.id)
   check(h?.plated&&p.plated&&p.net===t.pcb&&h.owners[0].net===t.pcb&&p.parent===group[0].id&&
    !holes.pairs.some(q=>[q.a,q.b].some(a=>a.owners.some(w=>w.id===p.id))),'保留引脚的钻孔缺失、重叠或网络不一致 '+t.label)
   return h
  })
  return {label:t.label,drills}
 })
}
// A ratline can terminate at a via on an already routed feed. Collapse
// that endpoint only after proving a unique path to one of the row pads.
export function resolveFeed(b,net,pads,rats,findings){
 const model=topology(b,net),lookup=new Map(model.pads.map(t=>[t.label,t]))
 const rest=model.pads.filter(p=>!pads.some(q=>q.label===p.label))
 check(model.parts===pads.length&&rest.length===1&&!model.ends.length&&
  model.tracks.every(t=>model.connected(t,rest[0])),'保留引线不完整或存在孤立铜段 '+net)
 const hits=pads.filter(t=>model.connected(lookup.get(t.label),rest[0]))
 check(hits.length===1,'驱动器未唯一连接到阵列 '+net)
 const anchor=hits[0],used=new Set(),viaIds=new Set()
 for(const e of findings){
  const [id]=e.objs,t=b.items.get(id),d=e.explanation.errData
  check(e.objs.length===1&&t?.via&&t.net===net&&d.obj1===id&&d.net===net&&d.obj1Type==='Via'&&
   !viaIds.has(id)&&dist(t.a,point(e.pos).map(n=>n*10))<.001&&model.connected(t,rest[0]),'无法核实飞线的过孔端点 '+id)
  viaIds.add(id)
 }
 const projected=rats.map(t=>{
  const q={...t}
  for(const k of ['start','end']){
   const id=t[k+'Id']
   if(!viaIds.has(id))continue
   check(dist(b.items.get(id).a,point(t[k]))<1e-5&&near(dist(point(t.start),point(t.end)),t.length,.001),'保留过孔的飞线位置不符')
   used.add(id)
   q[k+'Id']=anchor.id;q[k]={x:anchor.xy[0],y:anchor.xy[1]}
   q.length=dist(point(q.start),point(q.end))
  }
  return q
 })
 check(eq(used,viaIds),'过孔报错与飞线未一一核实')
 return {projected,feed:{pin:rest[0].label,label:anchor.label,vias:[...viaIds].sort()}}
}
export function identify(s,data,scan){
 const {b,rows,rats}=s,nl=data.net.value.netlist
 const names=[...new Set(rats.map(t=>t.net))]
 const findings=rows.filter(t=>t.errorType==='Connection Error')
 check(sameOpenArray(rats,rats)&&names.length<=128&&findings.every(t=>names.includes(t.net)&&['SMD Pad','Via'].includes(t.errorObjType))&&
  rows.every(t=>t.errorType==='Connection Error'||t.errorType==='Netlist Error'),'仅支持贴片焊盘的阵列断路')
 const matrix=[0,1].every(k=>rats.some(t=>near(t.start[k?'y':'x'],t.end[k?'y':'x'])&&!near(t.start[k?'x':'y'],t.end[k?'x':'y'])))
 check(matrix||!findings.some(t=>t.errorObjType==='Via'),'过孔断点需要核实阵列方向')
 const physical=new Map(b.features.filter(f=>f.kind==='PAD'&&f.componentId).map(f=>[f.componentId+f.id.slice(f.id.indexOf('/')+1),f]))
 const native=data.pads.value.components.flatMap(c=>c.pads.map(p=>({...p,label:c.ref+'.'+p.num})))
 const pins=new Map(native.map(p=>[p.id,p]))
 check(pins.size===native.length&&!scan.channels.length,'存在未核实的引脚或通道')
 retainedContacts(s,data,scan,names)
 const jobs=names.map(net=>{
  const n=b.nets.get(net),lines=b.shapes.filter(t=>t.net===net&&!t.via)
  check(n&&net&&!n.netType&&!n.differentialName&&!n.equalLengthGroupName&&!b.specialNets.has(net)&&
   !Object.values(nl.differentialPair??{}).some(t=>[t.positiveNet,t.negativeNet].includes(net))&&
   eq(nl.designRule.netRule[net]?.ruleMap,{TrackPhysics:''}),'网络有专用规则 '+net)
  const logical=scan.rows.filter(t=>t.schematic===net||t.pcb===net),all=native.filter(t=>t.net===net)
  check(logical.length===all.length&&logical.every(t=>t.ok&&t.points.length===1&&all.filter(p=>p.label===t.label).length===1),'阵列网表或焊盘有歧义 '+net)
  const pads=findings.filter(t=>t.net===net&&t.errorObjType==='SMD Pad').map(e=>{
   const [id]=e.objs,p=pins.get(id),f=physical.get(id),d=e.explanation.errData
   check(e.objs.length===1&&p?.net===net&&p.parent===f?.componentId&&p.label===f.label&&p.num===f.pinNumber&&
    f.mapped&&f.net===net&&f.layer===p.layer&&[1,2].includes(f.layer)&&!p.hole&&d.obj1===id&&d.net===net&&
    p.pad[0]==='RECT'&&p.pad[1]>0&&p.pad[2]>0&&dist(f.center,point(p))<.072&&dist(f.center,point(e.pos).map(x=>x*10))<.001,
    '焊盘、坐标或断路位置不符 '+id)
   const size=padBound(p).box
   check(size,'阵列端点需为无偏移的正交矩形焊盘 '+id)
   return {id,net,label:p.label,xy:f.center,layer:p.layer,size}
  })
  const actual=rats.filter(t=>t.net===net)
  const {projected,feed}=matrix?resolveFeed(b,net,pads,actual,findings.filter(t=>t.net===net&&t.errorObjType==='Via')):{projected:actual}
  const row=orderedPads(pads,projected),layer=pads[0].layer
  const widths=new Set(lines.filter(t=>t.layer===layer&&pads.some(p=>[t.a,t.b].some(q=>dist(p.xy,q)<Math.min(...p.size)/2))).map(t=>2*t.r))
  check(widths.size===1&&pads.every(t=>t.layer===layer&&t.size),'阵列缺少一致的原有引线宽度 '+net)
  return {net,...row,layer,widthMil:[...widths][0],...(matrix?{feed}:{})}
 }).sort(byNet)
 check(jobs.every(t=>t.layer===jobs[0].layer&&t.widthMil===jobs[0].widthMil&&(matrix||t.axis===jobs[0].axis)),'各阵列的走线层、方向或线宽不一致')
 return jobs
}

// Admit only offsets that fit within half the distance to each adjacent
// column. Independent manual choices then cannot overlap between columns.
export function alternatives(a,b,axis,radius,limit,admit){
 const span=dist(a,b),fixed=1-axis
 const choices=[]
 for(const shift of [0,8,-8,12,-12,16,-16,20,-20,24,-24,32,-32]){
  const turn=Math.abs(shift),lead=Math.ceil(radius+2)
  if(turn>limit||shift&&span<2*(turn+lead)+4)continue
  const at=(along,across)=>a.map((v,k)=>round(v+(k===fixed?across:along)))
  const path=shift?[a,at(lead,0),at(lead+turn,shift),at(span-lead-turn,shift),at(span-lead,0),b]:[a,b]
  const gap=admit(edges(path))
  if(gap!==undefined)choices.push({shift,path,gap:round(gap),mil:length(path)})
 }
 return choices
}
function layout(s,jobs,rules){
 const {layer,gap,regionsToAvoid,outline}=rules,{b}=s,axis=jobs[0].axis,width=jobs[0].widthMil
 check(width>=rules.min&&width<=rules.max,'原引线不符合线宽规则')
 const margin=width/2+gap,discs=[
  ...regionsToAvoid,
  ...b.guards.map(g=>({pos:[(g.left+g.right)/2,(g.low+g.high)/2],r:Math.hypot(g.right-g.left,g.high-g.low)/2})),
  ...s.pads.filter(t=>[layer,12].includes(t.layer)).map(p=>({...padBound(p),id:p.id})),
  // A plated via is already an obstacle at its full, independently
  // verified annulus. Reserve extra room for unmatched and slotted drills.
  ...[...s.holes.filter(h=>h.slot||!s.drills.some(d=>dist(h.xy,d.xy)<.001&&near(h.diameter,d.diameter,.001))),
   ...s.np].map(h=>({pos:h.xy.map((v,i)=>v+s.origin[i]),r:h.length/2+6}))
 ]
 const traces=b.shapes.filter(t=>t.via||t.layer===layer)
 const along=j=>j.pads[0].xy[1-axis]
 for(const j of jobs){
  const apart=Math.min(...jobs.filter(v=>v!==j).map(v=>Math.abs(along(v)-along(j))))
  const limit=(apart-width-gap-.1)/2
  check(limit>=0,'相邻阵列走廊重叠')
  j.spans=edges(j.pads).map(({a,b})=>{
   const possible=path=>{
    let clearance=Infinity
    for(const {a:u,b:v} of path){
     const {x,y,width:w,height:h,inset}=outline
     if([u,v].some(([px,py])=>Math.min(px-x,x+w-px,y-py,py-y+h)<inset+margin))return
     for(const d of discs){
      if(d.id===a.id||d.id===b.id)continue
      const g=lineDistance(u,v,d.pos,d.pos)-d.r-width/2
      if(g<gap)return
      clearance=Math.min(clearance,g)
     }
     for(const t of traces){
      if(t.net===j.net&&!t.via)continue
      const g=lineDistance(u,v,t.a,t.b)-t.r-width/2
      if(g<gap)return
      clearance=Math.min(clearance,g)
     }
    }
    return Number.isFinite(clearance)?clearance:undefined
   }
   const choices=alternatives(a.xy,b.xy,axis,Math.max(...a.size,...b.size)/2,limit,possible)
   check(choices.length,'直线及折线均未通过间距检查 '+a.label+' / '+b.label)
   return {from:a.label,to:b.label,choices}
  })
 }
}
export function arrayTicket(report,overrides=[]){
 const items=[]
 for(const j of report.groups)for(const [i,span] of j.spans.entries()){
  const input=overrides.find(t=>t.net===j.net&&t.i===i)
  if(!input)continue
  check(span.choices.some(o=>o.shift===input.shift)&&input.shift!==span.choices[0].shift,'人工选路不在已核实方案中')
  items.push({net:j.net,i,shift:input.shift})
 }
 check(eq(items,overrides),'重复或未知的人工选择')
 return {action:'route-pad-array',sha256:report.source,sheets:report.sheets,choices:report.fingerprint,copyOnly:true,
  acceptExisting:true,overrides:items}
}
export function arrayPlan(src,data,sch,request){
 const b=parseBoard(src),{rats}=inspected(data.drc,data.net.value.target)
 const s=openCopperSnapshot(b,data,rats.map(t=>t.net)),scan=pinlessCheck(src,data,sch)
 const groups=identify(s,data,scan),{layer,widthMil,axis}=groups[0]
 const rules=ruleSet(b,data.net.value.netlist,layer)
 if(groups.some(g=>g.axis!==axis))return matrixPlan(s,scan,sch,groups,[rules,ruleSet(b,data.net.value.netlist,3-layer)],request)
 layout(s,groups,rules)
 const report={source:b.digest,sheets:sch.digest,layer,widthMil,axis,gap:rules.gap,groups,
  existing:s.rows.filter(t=>t.errorType!=='Connection Error').length,issues:scan.issues,
  fingerprint:sha(JSON.stringify([groups,scan.issues,rules]))}
 const ticket=arrayTicket(report,request?.overrides)
 check(!request||eq(ticket,request),'阵列选择已变化或未经确认')
 const tracks=groups.map(j=>{
  const path=[j.pads[0].xy]
  for(const [i,span] of j.spans.entries()){
   const chosen=ticket.overrides.find(t=>t.net===j.net&&t.i===i)
   const route=chosen?span.choices.find(t=>t.shift===chosen.shift):span.choices[0]
   path.push(...route.path.slice(1))
  }
  return {net:j.net,path}
 })
 const {candidate,hash,jobs}=insertRoutes(b,{layer,widthMil},tracks,'array')
 report.context={
  traces:b.shapes.filter(t=>t.via||t.layer===layer).map(t=>[t.a,t.b,t.r,t.via]),
  pads:s.pads.filter(t=>[layer,12].includes(t.layer)).map(padBound)
 }
 return {report,candidate,hash,jobs,ticket}
}
export function arrayPage(report,ticket,verified){
 if(report.matrix)return matrixPage(report,ticket,verified)
 const text=JSON.stringify({report,ticket,verified}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./pad-array.html',import.meta.url),'utf8').replace('/*DATA*/',()=>text)
}
const stripped=({projectId,...v})=>v
function snapshot(s,data,sch,addedVias=new Set()){
 const {b}=s
 const {project,...scan}=pinlessCheck(b.rows.join('\n'),data,sch)
 const lines=data.lines?.value,c=data.pair.value.comparison
 check(data.lines?.ok&&sameTab(data.net.value.target,lines.target)&&lines.source===b.digest&&!lines.absent.length&&
  lines.shapes.length===b.inventory.LINE&&new Set(lines.shapes.map(t=>t[0])).size===lines.shapes.length,'缺少原生走线记录')
 for(const [id,net,layer,x,y,u,v,w,locked] of lines.shapes){
  const t=b.items.get(id)
  check(t?.type==='LINE'&&eq([net,layer,w,locked],[t.net,t.layer,2*t.r,t.value.locked])&&
   dist([x,y],t.a)<1e-8&&dist([u,v],t.b)<1e-8,'线段与原生回读不符 '+id)
 }
 check(c&&!c.error&&c.pcbUuid===b.uuid&&Array.isArray(c.self)&&Array.isArray(c.diff)&&
  data.lengths?.ok&&sameTab(data.net.value.target,data.lengths.value.target)&&Array.isArray(data.lengths.value.pairs),'原生网表或差分长度缺失')
 return {scan,comparison:c,pcb:stripped(data.pair.value.pcb),sch:stripped(data.pair.value.schematic),
  pads:data.pads.value.components,vias:data.bus.value.vias.filter(t=>!addedVias.has(t[0])),pairs:data.lengths.value.pairs}
}
function matrixDrills(ref,z,last,viaIds,p){
 const vias=z.vias.filter(t=>viaIds.has(t.id))
 check(vias.length===viaIds.size&&z.vias.length===ref.vias.length+vias.length&&eq(ref.np,z.np),'过孔数量或非金属化孔变化')
 const holes=plotDrills(z,last),retained=z.holes.slice()
 check(!holes.pairs.length,'新板存在钻孔重叠')
 for(const v of vias){
  const d=holes.match(v.id)
  check(d?.plated&&!d.slot&&near(d.diameter,p.hole,.001)&&d.owners.length===1&&d.owners[0].net===v.net,'新过孔钻孔不符 '+v.id)
  const i=retained.findIndex(h=>!h.slot&&dist(h.xy.map((n,k)=>n+z.origin[k]),v.a)<.001&&near(h.diameter,p.hole,.001))
  check(i>=0,'缺少贯通钻孔 '+v.id)
  retained.splice(i,1)
 }
 const sort=hs=>hs.map(h=>JSON.stringify(h)).sort()
 check(eq(sort(retained),sort(ref.holes)),'原有钻孔记录发生变化')
 const witness=ref.vias.find(t=>near(t.value.holeDiameter,p.hole))?.a
 check(witness,'找不到同径孔图标')
 const drawing={witness}
 const fixedMarks=verifyDrawing(z,ref,[{changes:[],drop:vias.map(v=>({from:v.a}))}],drawing)
 return {matrix:true,addedVias:vias.length,viaFlashes:vias.length*z.layers.size,
  platedHoles:[ref.holes.length,z.holes.length],fixedMarks,legend:drawing.text??null}
}
function stages(raw){
 const {target,before,after}=raw.value
 return [before,after].map(t=>inspected({ok:true,value:{action:'inspect',target,before:t}},target))
}
export function verifyArray(src,data,sch,request,control,rebuild){
 const plan=arrayPlan(src,data,sch,request)
 const {report:v,candidate,jobs}=plan,{raw,saved,last,isolated}=rebuild
 const b=parseBoard(src),rats=data.drc.value.before.ratlines
 const ids=jobs.flatMap(t=>t.added),added=new Set(ids)
 const viaIds=new Set(jobs.flatMap(t=>t.vias??[]))
 const nets=rats.map(t=>t.net)
 const first=openCopperSnapshot(b,data,nets),ref=openCopperSnapshot(parseBoard(control.isolated),control.last,nets)
 const z=verifiedCopperSnapshot(parseBoard(isolated),last)
 const before=isolateOpenArray(src,control.saved,control.raw,rats),after=isolatePours(candidate,saved,raw,true,true,true)
 check(before.candidate===control.isolated&&after.candidate===isolated,'重开板含未经核对的变化')
 const tabs=[data.net.value.target,control.raw.value.target,control.last.net.value.target,raw.value.target,last.net.value.target]
 check(new Set(tabs.map(t=>t.parentProjectUuid)).size===5&&tabs.every(t=>t.parentProjectUuid),'需五次独立会话')
 for(const q of [...stages(control.raw),ref]){
  check(sameOpenArray(q.rats,rats)&&eq(stableFindings(q.rows),stableFindings(first.rows)),'只重铺对照出现新的飞线或报错')
 }
 const [pre,post]=stages(raw)
 const copper=oldFillConflict(b,new Map([...ids.map(id=>[id,'Track']),...[...viaIds].map(id=>[id,'Via'])]))
 const bore=oldFillConflict(b,new Map([...viaIds].map(id=>[id,'Hole'])))
 const stale=t=>{
  const layers=t.explanation?.errData?.layerIds
  return copper(t)||bore(t)&&layers?.length===2&&z.layers.has(layers[0])&&layers[1]===12
 }
 const remaining=first.rows.filter(t=>t.errorType!=='Connection Error')
 for(const q of [pre,post,z]){
  const rows=q===pre?q.rows.filter(t=>!stale(t)):q.rows
  check(!q.rats.length&&eq(stableFindings(rows),stableFindings(remaining)),'存在未修复断路或未预期的报错变化')
 }
 const fixed=snapshot(first,data,sch)
 const netReport=netEvidence(fixed.scan,data.pair.value)
 check(!netReport.summary.unequal&&!netReport.summary.oneSide&&jobs.every(j=>netReport.nets.has(j.net)),
  '图纸与 PCB 的逻辑端点不符')
 const retained=retainedContacts(first,data,fixed.scan,nets)
 const fmt=(s,d)=>formatData(s.b.rows.join('\n'),s.b,d.fmt).problems.map(({offset,...e})=>e)
 const initial=fmt(first,data)
 const measured=d=>new Map(d.bus.value.lengths.map(t=>[t.net,t.length])),lens=measured(data)
 const jobLengths=new Map(jobs.map(j=>[j.net,v.matrix?j.mil:length(j.path)]))
 check(jobs.every(j=>lens.has(j.net)),'缺少目标网络的原生长度')
 for(const [s,d] of [[ref,control.last],[z,last]]){
  check(eq(fixed,snapshot(s,d,sch,s===z?viaIds:undefined))&&eq(retained,retainedContacts(s,d,fixed.scan,nets)),
   '原生网表、焊盘、图纸、差分、过孔或接插件钻孔变化')
  const shift=s===z?ids.length+viaIds.size:0
  const expected=initial.map(t=>t.fileLine>b.routeIndex?{...t,fileLine:t.fileLine+shift,recordIndex:t.recordIndex+shift}:t)
  check(eq(expected,fmt(s,d)),'格式检查结果有变化')
  const lines=d.lines.value.shapes
  check(eq(s===z?lines.filter(t=>!added.has(t[0])):lines,data.lines.value.shapes)&&lines.length===b.inventory.LINE+(s===z?ids.length:0),'原走线变化')
  const actual=measured(d)
  check(actual.size===lens.size&&[...lens].every(([n,l])=>near(actual.get(n),l+(s===z?(jobLengths.get(n)??0):0),.000002)),'原生长度变化与选路不符')
 }
 const base=compareRoutePlots(first,ref,ref.b,[],v.layer,false)
 const extra=v.matrix?matrixDrills(ref,z,last,viaIds,v.profile):{}
 const plots=compareRoutePlots(ref,z,z.b,ids,v.layer,!v.matrix,v.matrix)
 return {status:'HOLD',type:'route-pad-array',source:b.digest,hash:z.b.digest,control:ref.b.digest,
  ...extra,
  nets:jobs.map(j=>j.net),pins:v.groups.reduce((sum,g)=>sum+g.pads.length,0),widthMil:v.widthMil,layer:v.layer,
  manual:request.overrides,lines:ids.length,originalLines:b.inventory.LINE,addedMil:round([...jobLengths.values()].reduce((a,b)=>a+b,0)),
  measured:lens.size,vias:z.vias.length,pads:z.pads.length,files:z.files.size,plots:plots.counts,
  controlChanged:base.changed,routeChanged:plots.changed,pours:after.report.outlines,
  drc:[first.rows.length,pre.rows.length,post.rows.length,z.rows.length],stale:pre.rows.filter(stale).length,
  ratlines:[first.rats.length,pre.rats.length,post.rats.length,z.rats.length],formatErrors:initial.filter(t=>t.severity==='error').length,
  warning:(v.matrix?'新增贯通过孔，须人工复核钻孔图文字及各层铺铜变化。':'')+'只在副本补线，保留原有网表和格式问题。须复核器件、载流、回流与实物。'}
}
