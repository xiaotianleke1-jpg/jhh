// Short same-layer detours around round unplated mounting holes.
// Targets come from the native DRC, footprint FILL and NPTH drill file.
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {sha,parseBoard,lineDistance,topology} from './copper.mjs'
import {separation,padGeometry} from './features.mjs'
import {frame} from './matrix-board.mjs'
import {machineHoles,nearestDrill} from './blank-obstacles.mjs'
import {slotDocuments} from './slot-evidence.mjs'
import {libraryOrigin,mount} from './mount.mjs'
import {ruleSet} from './pad-array.mjs'
import {inspected} from './legacy.mjs'
import {fileDigests,plotStream} from './cam-files.mjs'
import {copperRegions,regionMap} from './pour-region.mjs'
import {isolatePours} from './pair-pours.mjs'
const check=(v,msg)=>{if(!v)throw Error(msg)}
const one=(q,msg)=>{check(q.length===1,msg);return q[0]}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const sum=path=>path.slice(1).reduce((v,p,i)=>v+dist(path[i],p),0)
const rnd=x=>+x.toFixed(6)
const same=(a,b)=>dist(a,b)<1e-6
const endpoint=(t,p)=>same(t.a,p)||same(t.b,p)
const minus=(p,q)=>[p[0]-q[0],p[1]-q[1]]
const dot=(p,q)=>p[0]*q[0]+p[1]*q[1]
const cross=(p,q)=>p[0]*q[1]-p[1]*q[0]
const shift=(a,d,t)=>a.map((v,i)=>rnd(v+d[i]*t))
const dirs=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]]
const edges=(ps,r,net,layer)=>ps.slice(1).map((b,i)=>({a:ps[i],b,r,net,layer}))
const span=(t,u)=>lineDistance(t.a,t.b,u.a,u.b)-t.r-u.r
const nearPoint=(t,p)=>lineDistance(t.a,t.b,p,p)
export function stitchConflict(items){
 const at=new Map(),g=items[0]
 for(const t of items){
  check(t.net&&t.net===g.net&&t.layer===g.layer&&t.r===g.r&&!t.via&&t.value.locked===false&&
   !t.value.partitionId&&!t.value.groupId&&!t.value.ruleName&&dist(t.a,t.b)>.001,'定位孔周围有锁定、分组或异宽走线')
  for(const p of [t.a,t.b]){
   const key=p.join(',')
   if(!at.has(key))at.set(key,[])
   at.get(key).push(t)
  }
 }
 const ends=[...at.values()].filter(v=>v.length===1)
 check(ends.length===2&&[...at.values()].every(v=>v.length<=2),'冲突线有分支或闭环')
 const first=ends[0][0],points=[at.get(first.a.join(',')).length===1?first.a:first.b],ids=[]
 while(ids.length<items.length){
  const p=points.at(-1)
  const t=one(at.get(p.join(',')).filter(s=>!ids.includes(s.id)),'冲突线不是一条连续路径')
  points.push(same(t.a,p)?t.b:t.a);ids.push(t.id)
 }
 return {points,ids,net:g.net,layer:g.layer,r:g.r}
}
// Enumerate short octilinear paths. The two central lengths are solved
// exactly, so grid sampling never moves the original endpoints.
export function alternatives({points,r,net,layer,hole},allowed){
 const a=points[0],b=points.at(-1),range=dist(a,b),required=hole.clearance
 check(range>0&&range<=700&&r>0,'局部绕行跨度超出范围')
 const paths=[],seen=new Set(),max=Math.min(185,range*1.6+20),step=Math.max(2,max/36)
 const add=(left,right,u,v)=>{
  const start=left.at(-1),end=right[0],d=minus(end,start),det=cross(u,v)
  const l=cross(d,v)/det,h=cross(u,d)/det
  if(l<2*r||h<2*r)return
  const path=[...left,shift(start,u,l),...right]
  const len=sum(path)
  if(len>range*2.1+10||len>sum(points)+Math.max(120,2*hole.diameter))return
  const shapes=edges(path,r,net,layer)
  const gap=nearestDrill({shapes},[hole])
  if(gap<required+.04||shapes.some(t=>!allowed(t)))return
  for(let i=0;i<shapes.length;i++)for(let j=i+2;j<shapes.length;j++)if(span(shapes[i],shapes[j])<.1)return
  const key=JSON.stringify(path)
  if(!seen.has(key)){seen.add(key);paths.push({path,gap,mil:rnd(len)})}
 }
 for(let i=0;i<8;i++)for(const turn of [-1,1]){
  const u=dirs[i],v=dirs[(i+turn+8)%8],left=[[a]],right=[[b]]
  // Moves that turn back on the overall path are not considered.
  if([u,v].some(dir=>dot(minus(b,a),dir)<-.001))continue
  for(const sign of [-1,1]){
   const front=dirs[(i+sign+8)%8],back=dirs[(i+turn+sign+8)%8]
   for(let s=Math.max(2*r+1,8);s<max;s+=step){
    if(dot(minus(b,a),front)>=-.001)left.push([a,shift(a,front,s)])
    if(dot(minus(b,a),back)>=-.001)right.push([shift(b,back,-s),b])
   }
  }
  for(const p of left)for(const q of right)add(p,q,u,v)
 }
 const ranked=paths.sort((p,q)=>p.mil-q.mil||q.gap-p.gap||p.path.length-q.path.length)
 const best=ranked[0]
 check(best,'没有满足净距和原有接点要求的局部路径 '+net)
 const margin=ranked.toSorted((p,q)=>q.gap-p.gap||p.mil-q.mil)[0]
 const choices=[best]
 if(margin.gap>best.gap+.05)choices.push(margin)
 const alternative=ranked.find(t=>choices.every(q=>q.path.length!==t.path.length||t.path.some((p,i)=>dist(p,q.path[i])>r*2)))
 if(alternative)choices.push(alternative)
 return choices
}
function identify(a,holes){
 const {b,rows,parts}=a.s
 const docs=slotDocuments(b.rows),pcb=docs(b.uuid,'PCB')
 const used=new Set(),byGroup=new Map()
 for(const row of rows){
  const d=row.explanation?.errData,t=b.items.get(d?.obj1)
  check(row.errorType==='Clearance Error'&&row.errorObjType==='Slot Region to Track'&&t?.type==='LINE'&&
   d.obj1Type==='Track'&&d.obj2Type==='Slot Region'&&eq(row.objs,[t.id,d.obj2])&&!used.has(t.id)&&
   d.errorType==='Safe Spacing'&&eq(d.layerIds,[t.layer,12])&&d.clearance>0&&!b.lockedLayers.has(t.layer),'定位孔报错与铜线编号不一致')
  used.add(t.id)
  const guard=one(b.guards.filter(g=>g.id.replace('/','')===d.obj2),'缺少唯一的封装孔几何')
  const [owner,primitive]=guard.id.split('/')
  const c=one(parts.filter(p=>p.id===owner),'找不到定位孔所属器件')
  const instance=one(pcb.filter(p=>p.type==='COMPONENT'&&p.id===owner),'器件实例重复').v
  const fp=one(pcb.filter(p=>p.type==='ATTR'&&p.v.key==='Footprint'&&p.v.parentId===owner),'无法确定器件封装')
  const library=docs(c.fp,'FOOTPRINT')
  const fill=one(library.filter(p=>p.type==='FILL'&&p.id===primitive),'定位孔缺少封装开槽').v
  check(instance.layerId===1&&c.layer===1&&instance.attrs['Unique ID']===c.uid&&fp.v.value===c.fp&&
   Math.hypot(c.x-instance.x,c.y-instance.y)<.075&&instance.angle===c.angle&&!Object.keys(instance.layerIdReplacements??{}).length&&
   fill.layerId===12&&!fill.netName&&fill.fillStyle==='SOLID'&&fill.path?.length===1&&fill.path[0].length===4&&fill.path[0][0]==='CIRCLE',
   '仅支持顶面封装中的圆形非金属化定位孔')
  const [,x,y,radius]=fill.path[0],center=mount([x,y],instance,libraryOrigin(library))
  const h=one(holes.filter(h=>dist(h.center,center)<.001&&Math.abs(h.diameter-2*radius)<.001&&h.length===h.diameter),
   '非金属化钻孔与封装开槽不一致')
  const actual=nearestDrill({shapes:[t]},[h])
  check(Number.isFinite(d.minDistance)&&Math.abs(Math.max(actual,0)-10*d.minDistance)<.002&&actual<10*d.clearance&&
   10*d.clearance<=h.clearance,'原生距离与独立计算不符')
  const key=JSON.stringify([d.obj2,t.layer,t.net])
  if(!byGroup.has(key))byGroup.set(key,{hole:h,label:c.ref+' / '+primitive,owner:d.obj2,items:[],errors:[]})
  const group=byGroup.get(key)
  group.items.push(t);group.errors.push({id:t.id,index:row.globalIndex,gap:actual,minimum:rnd(10*d.clearance)})
 }
 return [...byGroup.values()].map(({items,...g})=>({...g,...stitchConflict(items)}))
}

function localPlanner(a,data,holes,group){
 const {s,model}=a,{b}=s,{points,ids,r,layer,net}=group
 const rule=ruleSet(b,data.net.value.netlist,layer,true)
 const {x,y,width,height,inset,corner}=rule.outline
 check(corner*2<=Math.min(width,height),'板框圆角超出范围')
 check(2*r>=rule.min&&2*r<=rule.max,'原有线宽超出允许范围')
 const start=points[0],end=points.at(-1),fixed=[start,end],old=edges(points,r,net,layer)
 const focus=group.hole.center
 const range=Math.max(...points.map(p=>dist(p,focus)))+220
 const tracks=b.shapes.filter(t=>!ids.includes(t.id)&&(t.via||t.layer===layer)&&nearPoint(t,focus)<range+t.r+rule.gap)
 const pads=model.features.filter(f=>f.layer===null||f.layer===layer)
 const active=tracks.filter(t=>t.net===net&&old.some(u=>span(t,u)<.00001))
 const contacts=pads.filter(p=>p.net===net&&old.some(u=>separation(u,p,lineDistance)<.00001))
 const pinHits=(q,p)=>separation({a:q,b:q,r},p,lineDistance)<.00001
 check(active.every(t=>fixed.some(p=>endpoint(t,p)))&&contacts.every(t=>fixed.some(p=>pinHits(p,t)))&&
  fixed.every(p=>active.some(t=>endpoint(t,p))||contacts.some(t=>pinHits(p,t))),
  '原线涉及非端点连接或第三支路 '+net)
 const known=new Set([...a.retained.slots.flatMap(g=>g.slots.map(t=>t.id)),group.owner])
 const slots=s.holes.filter(t=>t.slot).map(t=>({...t,center:t.xy.map((v,i)=>v+s.origin[i])}))
 const guards=b.guards.filter(g=>!known.has(g.id.replace('/',''))&&(g.layer===null||g.layer===layer))
 const allowed=t=>{
  // Keep out of the corner boxes. A straight side away from the corners
  // does not require an additional full corner radius of setback.
  const dx=Math.min(...[t.a,t.b].map(([u])=>Math.min(u-x,x+width-u)))
  const dy=Math.min(...[t.a,t.b].map(([,v])=>Math.min(y-v,v-y+height)))
  if(Math.min(dx,dy)<inset-corner+rule.gap+r||Math.max(dx,dy)<inset+rule.gap+r)return false
  if(holes.some(h=>nearestDrill({shapes:[t]},[h])<h.clearance))return false
  if(slots.length&&nearestDrill({shapes:[t]},slots)<.1)return false
  if(guards.some(g=>nearPoint(t,[(g.left+g.right)/2,(g.low+g.high)/2])<r+rule.gap+Math.hypot(g.right-g.left,g.high-g.low)/2)||
   rule.regionsToAvoid.some(g=>nearPoint(t,g.pos)<r+rule.gap+g.r))return false
  for(const u of tracks){
   const gap=span(u,t)
   if(gap>=rule.gap-.00001)continue
   if(u.net!==net)return false
   if(gap>.00001)continue
   const anchor=fixed.find(p=>endpoint(u,p)&&endpoint(t,p))
   if(!anchor||!active.includes(u))return false
   if(!u.via){
    const a=minus(same(t.a,anchor)?t.b:t.a,anchor),b=minus(same(u.a,anchor)?u.b:u.a,anchor)
    if(dot(a,b)>Math.SQRT1_2*Math.hypot(...a)*Math.hypot(...b)+.00001)return false
   }
  }
  for(const f of pads){
   const gap=separation(t,f,lineDistance)
   if(gap>=rule.gap-.00001)continue
   if(f.net!==net)return false
   // Several segments may pass along the original terminal's annulus.
   // Limit intrusion to the original depth and stay outside the actual slot.
   if(gap<=.00001&&(!contacts.includes(f)||
    gap<Math.min(...old.map(q=>separation(q,f,lineDistance)))-.00001))return false
  }
  return true
 }
 return {...group,gap:rule.gap,oldMil:rnd(sum(points)),choices:alternatives(group,allowed),
  context:tracks.map(t=>[t.net,t.a,t.b,t.r,t.via]),pads:pads.filter(f=>f.kind==='PAD'&&f.a&&f.b&&
   nearPoint(f,focus)<range+f.r).map(f=>[f.net,f.a,f.b,f.r,f.vertices,f.label])}
}
export function holeScan(src,data,sch){
 const a=frame(src,data,sch),{s}=a,{b}=s
 check(s.rows.length&&s.rows.length<=16&&!s.rats.length&&!b.specialNets.size&&!b.pairs.length&&!b.lengthGroups.length&&
  !b.arcs.length&&b.inventory.POURED===b.inventory.POUR&&b.inventory.POUR>0,'须核实全部定位孔报错、连接和布线约束')
 const holes=machineHoles(b,data)
 const groups=identify(a,holes).map(g=>localPlanner(a,data,holes,g))
 for(const [i,g] of groups.entries())for(const h of groups.slice(0,i)){
  if(g.layer!==h.layer)continue
  for(const p of g.choices)for(const q of h.choices){
   const near=edges(p.path,g.r).some(t=>edges(q.path,h.r).some(o=>span(t,o)<Math.max(g.gap,h.gap)))
   check(!near,'两个局部改道可能互相影响，请人工分开处理')
  }
 }
 const proof=sha(JSON.stringify([b.digest,sch.digest,groups,holes]))
 return {a,report:{source:b.digest,sheets:sch.digest,groups,holes,proof,errors:s.rows.length}}
}

export function holeTicket(report,choices=report.groups.map(()=>0)){
 const {source,sheets,proof,groups}=report
 check(Array.isArray(choices)&&choices.length===groups.length&&groups.every((g,i)=>Number.isInteger(choices[i])&&g.choices[choices[i]]),
  '必须为每组定位孔冲突选择已核实的路径')
 return {action:'repair-hole-tracks',sha256:source,sheets,proof,choices,copyOnly:true,confirmEndpoints:true,reviewPours:true}
}
export function holePlan(src,data,sch,request){
 const {a,report}=holeScan(src,data,sch),{b}=a.s
 const ticket=holeTicket(report,request?.choices)
 check(!request||eq(ticket,request),'孔位、图纸、线端或改道请求已变化')
 const rows=b.rows.slice(),removed=new Set(),added=new Set(),changes=[]
 const used=new Set(b.rows.filter(l=>l.trim()).map(l=>JSON.parse(l.slice(0,l.indexOf('||'))).id))
 for(const [i,g] of report.groups.entries()){
  const option=g.choices[ticket.choices[i]],t=b.items.get(g.ids[0]),lines=[]
  const cr=rows[t.index].endsWith('\r')?'\r':''
  for(const id of g.ids){
   const old=b.items.get(id)
   const {partitionId,groupId,netName,layerId,startX,startY,endX,endY,width,locked,zIndex,...unknown}=old.value
   check(!Object.keys(unknown).length&&eq([partitionId,groupId,netName,layerId,width,locked,zIndex],['',0,g.net,g.layer,2*g.r,false,t.value.zIndex])&&
    !removed.has(id)&&rows[old.index].trimEnd().endsWith('|'),'未知走线属性或重复修改 '+id)
   removed.add(id);rows[old.index]=undefined
  }
  for(const q of edges(option.path,g.r,g.net,g.layer)){
   const [startX,startY]=q.a,[endX,endY]=q.b
   const value={...t.value,startX,startY,endX,endY}
   const id=sha(JSON.stringify(['npth',report.proof,value])).slice(0,16)
   check(!used.has(id),'线段编号冲突');used.add(id);added.add(id)
   lines.push(JSON.stringify({type:'LINE',id,ticket:1})+'||'+JSON.stringify(value)+'|'+cr)
  }
  rows[t.index]=lines.join('\n')
  changes.push({net:g.net,layer:g.layer,removed:g.ids.length,added:lines.length,oldMil:g.oldMil,mil:option.mil,
   minimum:Math.max(...g.errors.map(e=>e.minimum)),before:Math.min(...g.errors.map(e=>e.gap)),after:option.gap})
 }
 const candidate=rows.filter(l=>l!==undefined).join('\n'),c=parseBoard(candidate)
 const rest=(board,ids)=>{
  const indexes=new Set([...ids].map(id=>board.items.get(id)?.index))
  check(!indexes.has(undefined)&&indexes.size===ids.size,'线段记录不完整')
  return board.rows.filter((l,i)=>!indexes.has(i)).join('\n')
 }
 check(rest(c,added)===rest(b,removed)&&c.inventory.LINE===b.inventory.LINE-removed.size+added.size&&
  report.holes.every(h=>nearestDrill(c,[h])>=h.clearance),'候选改动超出选定的线段或存在其他孔距问题')
 for(const n of new Set(changes.map(t=>t.net))){
  for(const model of [a.model,{...c,features:a.model.features}]){
   const g=topology(model,n)
   check(g.parts===1&&!g.ends.length,'原网或改道后仍有断开 '+n)
  }
 }
 return {a,report,ticket,candidate,changes,removed:[...removed],added:[...added]}
}

// Count multiset changes to oriented boundaries and aperture strokes,
// independently of the starting vertex or order of closed contours.
export function edgeDelta(left,right,origin){
 const map=new Map()
 function read(text,step){
  copperRegions(text,origin)
  const cmd=plotStream(text).commands
  const tail=cmd.split('G04 Copper Start*')[1].split('G04 Copper End*')[0]
  const base=cmd.replace(/G04 Copper Start\*[\s\S]*?G04 Copper End\*/,'').replace(/G04 Track Start\*[\s\S]*?G04 Track End\*/,'')
  let pos,area=false,pen
  for(const line of tail.split('\n')){
   if(!line)continue
   if(line==='G36*'||line==='G37*'){area=line==='G36*';pos=null;continue}
   if(line.startsWith('SELECT C,')){pen=line;pos=null;continue}
   const m=/^G0([123])X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D0([12])\*$/.exec(line)
   check(m&&(m[1]==='1')===(m[4]===undefined),'铺铜插补指令无法核实')
   const p=[+m[2],+m[3]]
   if(m[6]==='1'){
    check(pos&&(area||pen),'铺铜轮廓缺少起点或光圈')
    const k=JSON.stringify([area?'region':pen,pos,p,+m[1],+(m[4]||0),+(m[5]||0)])
    map.set(k,(map.get(k)??0)+step)
   }
   pos=p
  }
  return base.replace(/^(G04 EasyEDA Pro v[\w.]+, )\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\*$/gm,'$1*')
   .replace(/^G04 Copper Areas: \d+\*$/gm,'G04 Copper Areas*')
 }
 check(read(left,-1)===read(right,1),'改道层中除走线、铺铜外还有别的制版变化')
 const delta=[]
 for(const [k,n] of map){
  if(!n)continue
  const [type,a,b,kind,i,j]=JSON.parse(k),pt=p=>p.map((x,i)=>rnd(x/2540+origin[i]))
  const cx=pt([a[0]+i,a[1]+j])
  for(let t=0;t<Math.abs(n);t++)delta.push({added:n>0,type,a:pt(a),b:pt(b),kind,...(kind===1?{}:{center:cx})})
 }
 return delta
}

function limitEdge(e,hole){
 let reach=Math.max(dist(e.a,hole.center),dist(e.b,hole.center))
 if(e.center)reach=Math.max(reach,dist(e.center,hole.center)+dist(e.a,e.center))
 return reach+(e.type==='region'?0:Number(e.type.slice(9))/.0508)
}
function anchors(regions){
 return regions.filter(t=>t.vias.length).map(t=>t.vias.map(v=>v.id).sort().join('/')).sort()
}
// Require a real drawn spoke to a verified slotted pad before accepting
// a new small contour with no via centre. A nearby drill alone is insufficient.
export function slotSpoke(region,added,slots,net){
 const spokes=added.filter(t=>t.kind===1&&t.type.startsWith('SELECT C,'))
 for(const pad of slots.filter(p=>p.net===net))for(const slot of pad.slots){
  const p=slot.center
  for(const t of spokes){
   const [a,b]=dist(t.a,p)<.001?[t.a,t.b]:[t.b,t.a]
   if(dist(a,p)>=.001||dist(a,b)>100)continue
   const padShape=padGeometry({defaultPad:{padType:'OVAL',width:slot.width,height:slot.height}},p,slot.angle)
   if(separation({a:b,b,r:0},padShape,lineDistance)<=0)continue
   const r=Number(t.type.slice(9))/.0508
   const gap=Math.min(...region.path.slice(1).map((q,i)=>lineDistance(a,b,region.path[i],q)))
   if(gap<r-.025)return {pad:pad.label,net,strokeMil:rnd(2*r),overlapMil:rnd(r-gap),bounds:region.bounds.map(rnd)}
  }
 }
 throw Error('新增铜区内未找到过孔，也未核实连接原焊盘的铜线')
}
function layerReview(a,z,report){
 const x=fileDigests(a.s.files,true),y=fileDigests(z.s.files,true)
 check(eq(Object.keys(x).sort(),Object.keys(y).sort()),'制版文件清单发生变化')
 const before=regionMap(a.s.b,a.s.files,a.s.origin),after=regionMap(z.s.b,z.s.files,z.s.origin)
 const layers=[],files=new Set()
 for(const [layer,text] of a.s.layers){
  const affected=report.groups.filter(g=>g.layer===layer)
  if(!affected.length)continue
  const name=one([...a.s.files].filter(([,v])=>v===text),'无法对应铜层文件')[0]
  files.add(name)
  const delta=edgeDelta(text,z.s.layers.get(layer),a.s.origin)
  const reach=delta.map(e=>Math.min(...affected.map(g=>limitEdge(e,g.hole))))
  check(delta.length<1200&&reach.every(v=>v<=220),'局部范围外的铜面发生变化')
  const left=before.get(layer),right=after.get(layer)
  check(left?.length&&right?.length&&eq(anchors(left),anchors(right)),'铺铜中的过孔分组不一致')
  const retained=left.filter(t=>!t.vias.length),spokes=[]
  const nets=new Set(left.map(t=>t.net).filter(Boolean))
  for(const region of right.filter(t=>!t.vias.length)){
   const i=retained.findIndex(t=>eq(t.path,region.path))
   if(i>=0){retained.splice(i,1);continue}
   check(nets.size===1,'新增小铜区的网络归属不明')
   spokes.push(slotSpoke(region,delta.filter(t=>t.added),z.retained.slots,[...nets][0]))
  }
  check(!retained.length,'存在变化或丢失的原铜区')
  layers.push({layer,delta,reach:rnd(Math.max(0,...reach)),vias:left.flatMap(t=>t.vias).length,spokes})
 }
 const unchanged=Object.keys(x).filter(k=>!files.has(k))
 check(unchanged.every(k=>x[k]===y[k]),'非改道层、钻孔或其他制版数据变化')
 return {unchanged:unchanged.length,layers}
}
function checkRebuild(raw,plan){
 const {target,before,after}=raw.value
 const read=before=>inspected({ok:true,value:{target,action:'inspect',before}},target)
 const stale=read(before),final=read(after)
 const ids=new Set()
 for(const line of plan.a.s.b.rows)if(line.startsWith('{"type":"POURED",')&&!line.trim().endsWith('|||')){
  for(const t of JSON.parse(line.slice(line.indexOf('||')+2).trim().replace(/\|$/,'')).pourFill)if(t.id)ids.add(t.id)
 }
 check(!stale.rats.length&&stale.rows.every(t=>t.errorType==='Clearance Error'&&t.errorObjType==='Copper Region(Filled) to Track'&&
  ids.has(t.objs[0])&&plan.added.includes(t.objs[1])),'重铺前出现旧铜区与新线冲突之外的问题')
 check(after.passed===true&&!final.rows.length&&!final.rats.length,'重铺后未消除全部问题')
 return stale.rows.length
}
export function verifyHoles(src,data,sch,request,{saved,raw,isolated,last}){
 const plan=holePlan(src,data,sch,request),{a,report,ticket,candidate,changes,removed,added}=plan
 check(isolatePours(candidate,saved,raw,true,true,true).candidate===isolated,'重开副本与预期改道不符')
 const z=frame(isolated,last,sch)
 const ids=[a.project,raw.value.target.parentProjectUuid,z.project]
 check(ids.every(Boolean)&&new Set(ids).size===3&&a.project===data.net.value.target.parentProjectUuid&&
  z.project===last.net.value.target.parentProjectUuid&&eq(a.retained,z.retained)&&eq(a.nets,z.nets),'会话混用、原理图、规则或钻孔意外变化')
 const stale=checkRebuild(raw,plan)
 check(last.drc.value.before.passed===true&&!z.s.rows.length&&!z.s.rats.length,'重新打开后仍有飞线或报错')
 check(eq(machineHoles(z.s.b,last),report.holes)&&report.holes.every(h=>nearestDrill(z.s.b,[h])>=h.clearance),'实际钻孔避让不符')
 const cam=layerReview(a,z,report)
 const lengths=[]
 for(const n of a.nets){
  const total=d=>{
   const g=topology(d.model,n)
   check(g.parts===1&&!g.ends.length&&g.pads.length===d.s.pads.filter(t=>t.net===n).length,'有断路或线端悬空 '+n)
   return g.tracks.reduce((v,t)=>v+dist(t.a,t.b),0)
  }
  const measure=d=>one(d.bus.value.lengths.filter(t=>t.net===n),'缺少原生线长 '+n).length
  const old=measure(data),now=measure(last)
  const jobs=changes.filter(g=>g.net===n)
  const expected=jobs.reduce((v,t)=>v+t.mil-t.oldMil,0)
  check(Math.abs(total(a)-old)<1e-6&&Math.abs(total(z)-now)<1e-6&&
   (jobs.length?Math.abs(now-old-expected)<.00004:now===old),'线长变化超出预期 '+n)
  if(jobs.length)lengths.push({net:n,old,now})
 }
 return {type:ticket.action,status:'HOLD',source:report.source,hash:z.s.b.digest,proof:ticket.proof,choices:ticket.choices,
  nets:a.nets.length,viaCount:z.s.vias.length,removed:removed.length,added:added.length,tracks:z.plots.tracks,
  drc:[a.s.rows.length,z.s.rows.length],ratlines:[a.s.rats.length,z.s.rats.length],pours:raw.value.pours.rebuilt,
  stale,changes,lengths,cam,warnings:a.retained.schDrc.map(t=>[t.rule,t.primitives.length]),
  warning:'原理图警告保留。请复核定位孔、局部铺铜和回流。尚未验证阻抗、载流或实物。'}
}

export function holePage(plan,verified){
 const {report,ticket}=plan
 check(!verified||verified.proof===report.proof&&eq(verified.choices,ticket.choices),'复核条件与改道方案不符')
 const payload=JSON.stringify({report,ticket,verified}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./hole-detour.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload)
}
