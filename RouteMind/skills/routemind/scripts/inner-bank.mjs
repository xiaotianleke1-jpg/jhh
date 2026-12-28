// Rebuild the missing inner layer of a data byte on a populated board.
// Fanout, vias, pin assignments, clocks, strobes and all existing copper
// primitives remain fixed. The timing proxy is strictly planar length.
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {laneMap,laneNets} from './lanes.mjs'
import {boardRules} from './terminals.mjs'
import {schematicCheck} from './schematic.mjs'
import {channelGrid} from './bus-grid.mjs'
import {matchLengths,length,total} from './bus-length.mjs'
import {nativeBus,forwardBend,oldFillConflict} from './bus.mjs'
import {openCopperSnapshot,verifiedCopperSnapshot} from './stitch-spacing.mjs'
import {fileDigests,topPadFlashes,plotStream} from './cam-files.mjs'
import {drawnTracks,matchTracks,compareProbe} from './terminal-plots.mjs'
import {orderedPourStrokes} from './tie-plots.mjs'
import {inspected,stableFindings,formatData} from './legacy.mjs'
import {isolatePours,isolateOpenByte,sameOpenByte} from './pair-pours.mjs'
import {sha,parseBoard,lineDistance} from './copper.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const round=x=>+x.toFixed(6)
const fixed=p=>p.map(x=>+x.toFixed(5))
function insert(b,r,tracks){
 const ids=new Set(),rows=b.rows.slice(),add=[],cr=rows[b.routeIndex].endsWith('\r')?'\r':''
 const jobs=tracks.toSorted((a,b)=>a.net.localeCompare(b.net,'en')).map(t=>{
  const idsForNet=[]
  for(let i=1;i<t.path.length;i++){
   const [startX,startY]=t.path[i-1],[endX,endY]=t.path[i]
   const v={partitionId:'',groupId:0,netName:t.net,layerId:r.layer,startX,startY,endX,endY,width:r.widthMil,locked:false,zIndex:-1}
   const id=sha(JSON.stringify(['inner',b.digest,v])).slice(0,16)
   check(!ids.has(id)&&!b.items.has(id),'新增走线编号冲突')
   idsForNet.push(id);ids.add(id)
   add.push(JSON.stringify({type:'LINE',id,ticket:1})+'||'+JSON.stringify(v)+'|'+cr)
  }
  return {net:t.net,added:idsForNet,path:t.path}
 })
 rows.splice(b.routeIndex,0,...add)
 const candidate=rows.join('\n'),after=parseBoard(candidate)
 const positions=new Set([...ids].map(id=>after.items.get(id)?.index))
 check(!positions.has(undefined)&&positions.size===ids.size&&after.inventory.LINE===b.inventory.LINE+ids.size&&
  after.rows.filter((_,i)=>!positions.has(i)).join('\n')===b.rows.join('\n'),'内层新增走线范围外发生变化')
 return {candidate,hash:after.digest,jobs}
}

const same=(a,b)=>['documentType','uuid','tabId','parentProjectUuid'].every(k=>a?.[k]&&a[k]===b?.[k])
const near=(a,b,eps=1e-6)=>Number.isFinite(a)&&Math.abs(a-b)<eps
const mid=vs=>{const a=vs.toSorted((x,y)=>x-y);return (a[(a.length-1)>>1]+a[a.length>>1])/2}
const byNet=(b,d,map)=>{
 const names=laneNets(map),lens=nativeBus(b,d.net.value.target,d.bus,names)
 const all=Object.groupBy(b.shapes,t=>t.net)
 check(!b.arcs.length&&!b.unsupportedArcNets.size&&names.every(n=>all[n]&&near(lens.get(n),
  all[n].reduce((s,t)=>s+(t.via?0:dist(t.a,t.b)),0))),'内存网络的原生长度与工程不符')
 const raw=d.lines?.value
 check(d.lines?.ok&&raw.source===b.digest&&same(raw.target,d.net.value.target)&&
  raw.absent.length===0&&raw.shapes.length===b.inventory.LINE,'原生走线证据不全')
 const ids=new Set()
 for(const [id,n,l,x,y,u,v,w,locked] of raw.shapes){
  const t=b.items.get(id)
  check(!ids.has(id)&&t?.type==='LINE'&&t.net===n&&t.layer===l&&dist([x,y],t.a)<1e-6&&
    dist([u,v],t.b)<1e-6&&near(t.r*2,w)&&t.value.locked===locked,'板图与原生走线不符 '+id)
  ids.add(id)
 }
 return {all,lens}
}
export function bankLength(map,lane,lens,eligible){
 const strobe=l=>mid(l.strobe.map(n=>lens.get(n)))
 const peers=map.lanes.filter(t=>t.channel===lane.channel&&t!==lane&&eligible(t))
 check(peers.length>=4,'匹配端点、线层和网络组的完整对照组不足四个')
 const offsets=peers.map(t=>mid(t.data.map(n=>lens.get(n)))-strobe(t))
 const reference=strobe(lane),offset=mid(offsets)
 check([...offsets,reference].every(Number.isFinite)&&reference>Math.abs(offset),'缺少对照组长度')
 return {strobeMil:round(reference),offsetMil:round(offset),targetMil:round(reference+offset),
  peers:peers.map((t,i)=>({group:t.channel+'/'+t.index,offsetMil:round(offsets[i])}))}
}
function ruleSet(s,netlist,lane,layer){
 const idx=boardRules(s.b),nets=lane.data,sel=n=>idx.selectors.get(JSON.stringify(['RULE_SELECTOR',['NET',n]]))
 const rule=sel(nets[0])?.ruleKeyValue
 const read=key=>{
  const v=idx.rules.get(JSON.stringify(['RULE',key,rule?.[key]]))
  check(v?.ruleContext.unit==='mil'&&v.ruleState==='NORMAL','未核实内存专用规则 '+key)
  return v.ruleContext
 }
 const safe=read('SAFE'),w=read('TRACK').track,limit=read('NET_LENGTH')
 const m=safe.safeSpacing?.[0]?.content
 check(safe.isForAll==='ALL'&&safe.safeSpacing.length===1&&safe.safeSpacing[0].isOpen&&
  Array.isArray(m)&&m.length>=4&&[0,1,2,3].every(j=>Number.isFinite(m[j]?.[0])&&m[j][0]>0&&m[j][0]<=4),
  '需核实导线、焊盘和过孔间距')
 const profile=netlist.designRule.trackPhysics[rule.TRACK],width=w?.content?.[0]?.stroDef
 check(w?.isOpen&&w.content.length===1&&w.content[0].layerId===1&&width>=3.5&&width<=8&&
  profile?.unit==='mil'&&Object.keys(profile.strokeValue).length===1&&profile.strokeValue[1]?.default===width&&
  w.content[0].stroMin<=width&&w.content[0].stroMax>=width&&profile.strokeValue[1].min<=width&&profile.strokeValue[1].max>=width&&
  s.b.layers.get(layer)==='SIGNAL'&&!s.b.lockedLayers.has(layer),'内层或专用线宽规则不匹配')
 const {netType,equalLengthGroupName:family}=s.b.nets.get(nets[0])
 const group=netlist.equalLengthNetGroup[family],kind=netlist.netClass[netType]
 check(group?.useRuleName===rule.NET_LENGTH&&kind?.ruleMap?.TrackPhysics===rule.TRACK&&
  Number.isFinite(limit.netLenMin)&&Number.isFinite(limit.netLenMax)&&limit.netLenMax>limit.netLenMin&&
  eq(Object.keys(rule).sort(),['NET_LENGTH','SAFE','TRACK']),'无法核实网络类与等长规则')
 for(const n of nets){
  const info=s.b.nets.get(n)
  check(info.netType===netType&&info.equalLengthGroupName===family&&group.nets.includes(n)&&kind.nets.includes(n)&&
   !info.differentialName&&!Object.values(netlist.differentialPair).some(t=>[t.positiveNet,t.negativeNet].includes(n))&&
   eq(sel(n)?.ruleKeyValue,rule)&&netlist.designRule.netRule[n]?.ruleMap?.TrackPhysics===rule.TRACK,
   '当前数据网专用规则不一致 '+n)
 }
 return {family,netType,width,rule,min:limit.netLenMin,max:limit.netLenMax}
}
function endpoints(s,data,scan,net,items){
 const ex=s.rows.filter(t=>t.errorType==='Connection Error'&&t.net===net),rat=s.rats.find(t=>t.net===net)
 const vias=items.filter(t=>t.via),drill=vias[0],path=items.filter(t=>!t.via)
 const pins=data.pads.value.components.flatMap(c=>c.pads.filter(t=>t.net===net).map(t=>({...t,ref:c.ref})))
 const cpu=pins.find(t=>t.layer===1&&!t.hole),pad=pins.find(t=>t.layer===12&&t.plated&&t.hole?.[0]==='ROUND')
 check(pins.length===2&&cpu&&pad&&cpu.ref!==pad.ref&&vias.length===1&&path.length&&
  path.every(t=>t.layer===1)&&!drill.value.unusedInnerLayers?.length&&drill.value.viaType==='NORMAL'&&
  !rat.locked&&ex.length===2&&eq([rat.startId,rat.endId].sort(),[drill.id,pad.id].sort()),'需验证从保留过孔到通孔焊盘的唯一飞线 '+net)
 const locate=(t,type)=>{
  const e=ex.find(e=>e.errorObjType===type&&eq(e.objs,[t.id])),d=e?.explanation?.errData
  check(d?.obj1===t.id&&d.obj1Type===type&&d.net===net&&d.errorType==='No Connection'&&
   !s.rows.some(q=>q.errorType!=='Connection Error'&&q.objs?.includes(t.id)),'端点报错不符或有其他冲突 '+net)
  const p=rat.startId===t.id?rat.start:rat.end
  return fixed([p.x,p.y])
 }
 const at=locate(drill,'Via'),end=locate(pad,'TH Pad')
 check(dist(at,drill.a)<1e-6&&dist(end,[pad.x,pad.y])<.075,'飞线和物理端点不符')
 const refs=scan.rows.filter(t=>t.pcb===net||t.schematic===net)
 check(refs.length===2&&pins.every(t=>refs.some(q=>q.label===t.ref+'.'+t.num&&q.pcb===net&&q.schematic===net&&
  q.ok&&q.pages.length&&q.points.length===1&&q.points[0].mapped&&dist(q.points[0].xy,[t.x,t.y])<.075)),'图纸引脚或网名不符 '+net)
 const head=[],rest=path.slice()
 while(rest.length){
  const a=head.at(-1)??[cpu.x,cpu.y],tol=head.length?1e-6:.075
  const touch=rest.filter(t=>dist(a,t.a)<tol||dist(a,t.b)<tol)
  check(touch.length===1,'过孔到封装之间存在分支或断点')
  const t=touch[0],start=dist(a,t.a)<tol
  check(dist(a,start?t.b:t.a)>=tol,'扇出起点不明确')
  rest.splice(rest.indexOf(t),1);if(!head.length)head.push(start?t.a:t.b)
  head.push(start?t.b:t.a)
 }
 check(dist(head.at(-1),at)+Math.max(...path.map(t=>t.r))<drill.r,'既有扇出末端未被过孔外径覆盖 '+net)
 return {net,at,drill,pad:{id:pad.id,center:end,a:end,b:end,r:pad.pad[1]/2},path:head,
  from:cpu.ref,to:pad.ref,source:cpu.ref+'.'+cpu.num,dest:pad.ref+'.'+pad.num,channel:refs.some(t=>t.channel)}
}

// On this workflow the only permitted missing traces are an entire byte
// between eight pre-existing escape vias and eight connector holes.
function study(src,data,sch){
 const b=parseBoard(src),map=laneMap(src),names=inspected(data.drc,data.net.value.target).rats.map(t=>t.net).sort()
 const lane=map.lanes.find(t=>eq(t.data.toSorted(),names))
 check(lane&&names.length===8,'飞线不对应一个完整的数据字节')
 const s=openCopperSnapshot(b,data,names),scan=schematicCheck(src,data,sch)
 const {all,lens}=byNet(b,data,map),nl=data.net.value.netlist
 check(s.rows.filter(e=>e.errorType==='Connection Error').length===16,'不能混入其他断路')
 const links=lane.data.map(n=>endpoints(s,data,scan,n,all[n]))
 const {from,to}=links[0],pins=Object.groupBy(data.pads.value.components.flatMap(c=>c.pads.map(t=>({...t,ref:c.ref}))),t=>t.net)
 const netInfo=n=>b.nets.get(n)
 const [p,n]=lane.strobe,strobe=nl.differentialPair[netInfo(p)?.differentialName]
 check(strobe&&eq([p,n].sort(),[strobe.positiveNet,strobe.negativeNet].sort())&&
  netInfo(n).differentialName===strobe.name&&[p,n].every(net=>netInfo(net).isPositiveNet===(net===strobe.positiveNet)),
  '选通对标识与网表不一致')
 const layers=new Set(lane.strobe.flatMap(n=>all[n].filter(t=>!t.via&&t.layer!==1).map(t=>t.layer)))
 check(layers.size===1,'选通信号没有唯一布线内层')
 const [layer]=layers,rules=ruleSet(s,nl,lane,layer)
 check(links.every(t=>t.from===from&&t.to===to&&all[t.net].every(v=>v.via||near(v.r*2,rules.width))),'扇出器件或线宽不一致')
 const samePath=net=>pins[net]?.length===2&&pins[net].some(t=>t.ref===from&&t.layer===1)&&
   pins[net].some(t=>t.ref===to&&t.layer===12&&t.plated)&&netInfo(net).equalLengthGroupName===rules.family&&
   all[net].filter(t=>t.via).length===1&&all[net].some(t=>t.layer===layer)&&all[net].every(t=>t.via||t.layer===layer||t.layer===1)
 check(lane.strobe.every(samePath),'选通对或器件路径不符')
 const timing=bankLength(map,lane,lens,t=>[...t.data,...t.strobe].every(samePath))
 check(timing.targetMil-5>=rules.min&&timing.targetMil+5<=rules.max,'推算目标超出工程长度规则')
 const risk={channel:links.some(t=>t.channel),reversedStrobe:strobe.positiveNet!==p,
  locked:links.some(t=>all[t.net].some(q=>q.value.locked))}
 return {s,map,scan,links,lens,lane,from,to,layer,rules,timing,risk,strobe}
}
// Require an auditable rectangular board, no unresolved obstruction on the
// routing layer, and matching through pads from physical and plotted copper.
function corridor(plan,r,avoid){
 const {s,links}=plan,{b,origin}=s,names=new Set(links.map(t=>t.net))
 const pts=links.flatMap(t=>[t.at,t.pad.center])
 const range=i=>[Math.floor(Math.min(...pts.map(p=>p[i]))-r.marginMil),Math.ceil(Math.max(...pts.map(p=>p[i]))+r.marginMil)]
 const [x0,x1]=range(0),[y0,y1]=range(1)
 const box=[x0,y0,x1,y1],nearby=([x,y],rad=60)=>x>=x0-rad&&x<=x1+rad&&y>=y0-rad&&y<=y1+rad
 const body=l=>JSON.parse(l.slice(l.indexOf('||')+2).trim().replace(/\|$/,''))
 const lines=b.rows.slice(b.rows.findLastIndex(l=>l.startsWith('{"type":"DOCHEAD"')&&body(l).docType==='PCB'),b.routeIndex+1)
 const keep=new Set(b.guardFailures)
 let outline
 for(const l of lines)if(/^\{"type":"(?:POLY|FILL|REGION)"/.test(l)){
  const h=JSON.parse(l.split('||')[0]),v=body(l)
  if(h.type==='POLY'&&v.layerId===11&&v.polyType==='BOARD_OUTLINE'){
   check(!outline&&v.path?.[0]==='R'&&v.path.length===7&&v.path[5]===0,'仅支持单一矩形或圆角矩形板框')
   outline=v.path
   keep.delete(h.id)
  }else if(h.type==='FILL'&&[1,2].includes(v.layerId))keep.delete(h.id)
 }
 check(!keep.size&&outline,'板框或铜面障碍未完全识别')
 const [,x,y,w,h]=outline,edge=outline[6]+r.edgeMil
 check(outline.slice(1).every(Number.isFinite)&&outline[6]>=0&&w>0&&h>0,'板框尺寸不完整')
 check(x0>x+edge&&x1<x+w-edge&&y1<y-edge&&y0>y-h+edge,'搜索范围靠近板边')
 const absolute=xy=>xy.map((v,i)=>v+origin[i])
 const flashes=topPadFlashes(s.layers.get(r.layer),true).map(f=>({...f,xy:absolute(f.xy)}))
  .filter(t=>nearby(t.xy,Math.max(60,t.w/2+12,t.h/2+12)))
 const features=[],contacts=[]
 for(const p of s.pads){
  check([1,2,12].includes(p.layer),'未知焊盘层')
  if(p.layer!==12)continue
  const a=[p.x,p.y],radius=Math.max(...(p.pad??[]).slice(1,3).filter(Number.isFinite),p.hole?.[1]??0,p.hole?.[2]??0)/2
  if(!nearby(a,Math.max(60,radius+12)))continue
  const hits=flashes.filter(t=>dist(a,t.xy)<.075),f=hits[0]
  check(hits.length===1&&p.pad[0]==='ELLIPSE'&&p.pad[1]===p.pad[2]&&p.plated&&p.hole?.[0]==='ROUND'&&!p.dx&&!p.dy&&
    !f.matched&&f.kind==='ELLIPSE'&&near(f.w,f.h)&&near(f.w,2*radius,.001),'内层焊盘形状或光绘无法核实 '+p.id)
  f.matched=true
  const target=links.find(t=>t.pad.id===p.id)
  if(target)check(dist(target.pad.center,f.xy)<.001&&names.has(p.net)&&target.net===p.net,'通孔目标与光绘不符')
  else features.push({a,b:a,r:radius,layer:null})
  contacts.push({id:p.id,a:f.xy,b:f.xy,r:f.w/2,net:p.net})
 }
 check(flashes.length===contacts.length&&links.every(t=>contacts.some(f=>f.id===t.pad.id)),'内层焊盘覆盖不完整')
 const guards=b.guards.slice()
 for(const rect of avoid){
  check(Array.isArray(rect)&&rect.length===4&&rect.every(Number.isFinite),'避让框坐标不完整')
  const [left,low,right,high]=rect
  check(left>=x0&&right<=x1&&low>=y0&&high<=y1&&left<right&&low<high,'避让框超出布线窗口')
  guards.push({left,low,right,high,vertices:true,layer:r.layer,manual:true,track:true,kind:'KEEP_OUT'})
 }
 const holes=[...s.holes,...s.np].map(t=>({a:absolute(t.xy),b:absolute(t.xy),r:t.length/2})).filter(t=>nearby(t.a,t.r+16))
 for(const t of links)for(const [point,d] of [[t.at,t.drill.value.holeDiameter],[t.pad.center,s.pads.find(p=>p.id===t.pad.id).hole[1]]]){
  const match=holes.filter(h=>dist(h.a,point)<.001)
  check(match.length===1&&near(match[0].r*2,d,.001),'钻孔端点不符 '+t.net)
  match[0].net=t.net
 }
 const db={...b,shapes:b.shapes.filter(t=>!names.has(t.net)),features,guards}
 return {db,box,contacts,holes,anchors:links.map(t=>t.drill)}
}

function snapStart(path,center){
 const [a,q,b]=path
 const d=q.map((x,i)=>Math.sign(x-a[i])),w=b.map((x,i)=>Math.sign(x-q[i]))
 const den=d[0]*w[1]-d[1]*w[0]
 const scale=((b[0]-center[0])*w[1]-(b[1]-center[1])*w[0])/den
 const corner=fixed(center.map((x,i)=>x+d[i]*scale))
 check(den&&scale>.1&&w.every((v,i)=>v===Math.sign(b[i]-corner[i])),'无法把线端对齐到原始孔心')
 path[0]=center;path[1]=corner
}
export function innerClearance(tracks,layer,r,scope){
 const {db,box,contacts,holes}=scope,[x0,y0,x1,y1]=box
 const existing=db.shapes.filter(t=>t.via||t.layer===layer)
 const fixed=existing.concat(contacts,holes,scope.anchors??[]).filter(t=>Math.max(t.a[0],t.b[0])+t.r+12>=x0&&Math.min(t.a[0],t.b[0])-t.r-12<=x1&&
   Math.max(t.a[1],t.b[1])+t.r+12>=y0&&Math.min(t.a[1],t.b[1])-t.r-12<=y1)
 const added=[],radius=r.widthMil/2
 let toOther=Infinity,between=Infinity
 for(const t of tracks){
  const {path,net,link}=t
  check(eq(path[0],link.at)&&eq(path.at(-1),link.pad.center)&&Math.abs(total(t)-r.targetMil)<=r.toleranceMil,'线端或长度未达要求 '+net)
  for(let i=1;i<path.length;i++){
   const a=path[i-1],b=path[i],dx=Math.abs(b[0]-a[0]),dy=Math.abs(b[1]-a[1])
   check(dist(a,b)>.1&&(!dx||!dy||near(dx,dy))&&[a,b].every(([x,y])=>x>=x0&&x<=x1&&y>=y0&&y<=y1),'走线角度或范围不符')
   if(i>1){
    const p=path[i-2]
    check((a[0]-p[0])*(b[0]-a[0])+(a[1]-p[1])*(b[1]-a[1])+1e-6>=dist(a,b)*dist(p,a)*Math.SQRT1_2,'走线有急弯')
   }
   const item={a,b,r:radius,layer,net}
   for(const f of fixed){
    if(f.net===net)continue
    const d=lineDistance(a,b,f.a,f.b)-radius-f.r
    check(d>=4-1e-6,'与原有走线、孔或焊盘间距不足 '+net)
    toOther=Math.min(toOther,d)
   }
   for(const f of db.guards){
    if(f.layer!==null&&f.layer!==layer||f.kind==='KEEP_OUT'&&!f.track||f.kind==='OUTLINE')continue
    if(!f.vertices&&f.a&&f.b&&Number.isFinite(f.r)){
     check(lineDistance(a,b,f.a,f.b)>=radius+f.r+(f.guard?r.edgeMil:r.padGapMil)-1e-6,'走线进入圆孔或槽孔避让区')
     continue
    }
    const {left:x,right:X,low:y,high:Y}=f
    check([x,X,y,Y].every(Number.isFinite),'区域边界不明')
    if(Math.min(a[0],b[0])>X+radius+12||Math.max(a[0],b[0])<x-radius-12||
       Math.min(a[1],b[1])>Y+radius+12||Math.max(a[1],b[1])<y-radius-12)continue
    const rect=[[x,y],[X,y],[X,Y],[x,Y]]
    check(![a,b].some(([u,v])=>u>=x&&u<=X&&v>=y&&v<=Y)&&
     rect.every((p,j)=>lineDistance(a,b,p,rect[(j+1)%4])>=radius+(f.manual?12:4)-1e-6),'走线进入避让区')
   }
   for(const f of added){
    const d=lineDistance(a,b,f.a,f.b)-2*radius
    if(f.net===net){
     check(d>1e-6||f===added.at(-1)||forwardBend(added,item,f),'补长自交 '+net)
    }else{
     check(d>=4-1e-6,'新线间距不足 '+net)
     between=Math.min(between,d)
    }
   }
   added.push(item)
  }
 }
 return {toExistingMil:round(toOther),betweenMil:round(between)}
}
// Walk inwards from both margins. Adjacent connectors can exchange order
// when they are staggered. Re-route with congestion costs only after every
// escape has a legal path. The soft field never opens a blocked grid cell.
export function innerOrders(links){
 const sorted=links.toSorted((a,b)=>a.pad.center[1]-b.pad.center[1])
 const half=sorted.length/2,upper=sorted.slice(half).reverse(),lower=sorted.slice(0,half)
 const swap=(arr,j)=>arr.with(j,arr[j+1]).with(j+1,arr[j])
 const variants=a=>[a,swap(a,half-2),swap(a,0),swap(a,1)]
 const a=variants(upper),b=variants(lower)
 return [[0,0],[1,0],[0,1],[1,1],[2,0],[0,2],[3,0],[0,3],[2,2],[3,3]].map(([i,j])=>[...a[i],...b[j]])
}
function solve(plan,r,scope){
 const {links,layer}=plan
 const grid=channelGrid(scope.db,links,r)
 let best=0,issue=''
 for(const order of innerOrders(links)){
  const paths=[]
  for(const [i,link] of order.entries()){
   const s=grid.solve(link,paths,{side:i<4?-.001:.001,bias:.54,bend:0})
   if(!s.path)break
   paths.push({...s,link})
  }
  best=Math.max(best,paths.length)
  if(paths.length!==links.length)continue
  const reseat=(tracks,indices,roomMil,repulsion,bend,side)=>{
   for(const i of indices){
    const t=tracks[i],other=tracks.filter(q=>q!==t)
    const alt=grid.solve(t.link,other,{side:i<4?-side:side,roomMil,repulsion,bend,bias:.54})
    if(alt.path&&length(alt.path)+length(t.link.path)<r.targetMil)t.path=alt.path
   }
  }
  reseat(paths,[3,2,1,0,7,6,5,4],58,.24,2,.00015)
  for(const indices of [[7,6,5,4],[],[3,2,1,0],[3,2,1,0,7,6,5,4]]){
   const trial=paths.map(t=>({...t}))
   reseat(trial,indices,70,.19,1,-.00115)
   for(const mode of [.32,0]){
    const tracks=trial.map(t=>({...t,path:t.path.slice()}))
    try{
     matchLengths(tracks,grid,r,mode)
     for(const t of tracks){
      snapStart(t.path,t.link.at)
      snapStart(t.path.reverse(),t.link.pad.center);t.path.reverse()
     }
     const gaps=innerClearance(tracks,layer,r,scope)
     return {tracks,gaps}
    }catch(e){issue=e.message}
   }
  }
 }
 throw Error('最多找到 '+best+' 条路径，未形成可复查整组。'+issue)
}
export function innerPlan(src,data,sch,avoid=[]){
 check(Array.isArray(avoid)&&avoid.length<=4,'最多四个避让区')
 const plan=study(src,data,sch)
 const {s,links,lane,timing,rules,risk,from,to,strobe,layer}=plan
 const r={stepMil:1,widthMil:rules.width,layer,marginMil:170,padGapMil:4.15,clearanceMil:4.05,edgeMil:12,
  targetMil:timing.targetMil,toleranceMil:5,pitchMil:12}
 const scope=corridor(plan,r,avoid),{tracks,gaps}=solve(plan,r,scope)
 const {candidate,jobs,hash}=insert(s.b,r,tracks)
 for(const j of jobs){
  const t=tracks.find(t=>t.net===j.net),a=t.link
  Object.assign(j,{source:a.source,dest:a.dest,via:a.drill.id,viaDiameter:a.drill.r*2,padDiameter:a.pad.r*2,
   beforeMil:round(length(a.path)),lengthMil:round(total(t)),jogs:t.jogs,fanout:a.path})
 }
 const lengths=jobs.map(t=>t.lengthMil)
 const report={type:'route-inner-bank',status:'HOLD',source:s.b.digest,sheets:sch.digest,hash,avoid,
  box:scope.box,group:lane.channel+'/'+lane.index,from,to,layer,widthMil:r.widthMil,strobe,
  timing,risk,toleranceMil:r.toleranceMil,rules,gaps,spreadMil:round(Math.max(...lengths)-Math.min(...lengths)),
  lines:jobs.reduce((v,j)=>v+j.added.length,0),vias:0,jobs}
 const [x,y,X,Y]=scope.box
 const visible=q=>Math.max(q.a[0],q.b[0])+q.r>=x&&Math.min(q.a[0],q.b[0])-q.r<=X&&
  Math.max(q.a[1],q.b[1])+q.r>=y&&Math.min(q.a[1],q.b[1])-q.r<=Y
 const context=scope.db.shapes.filter(q=>q.via||q.layer===layer).concat(scope.contacts).filter(visible)
  .map(q=>[...q.a,...q.b,2*q.r,lane.strobe.includes(q.net)])
 return {report,candidate,context}
}

export function innerTicket(report){
 return {action:'route-inner-bank',sha256:report.source,sheets:report.sheets,group:report.group,
  avoid:report.avoid,confirmFixedEndpoints:true,acknowledgeTiming:true}
}
export function checkInnerTicket(request,report){
 check(eq(request,innerTicket(report)),'请求需要对应的板图、图纸、内存组及人工确认')
}
// Native display labels use the list position. The actual id, both error
// objects, measured values, layer, geometry and rule remain strictly bound.
export function innerFindings(rows,source,changes){
 const original=new Map(source.filter(e=>e.errorObjType==='SMD Pad to Track').map(e=>[JSON.stringify(e.objs),e]))
 const normalized=rows.map(e=>{
  if(e.errorObjType!=='SMD Pad to Track')return e
  const a=original.get(JSON.stringify(e.objs)),o=e.explanation.errData
  const match=/^(.*: e)(\d+)$/.exec(a?.obj1.suffix),n=changes.get(e.objs[0])
  check(match&&Number.isSafeInteger(n)&&n>=0&&a.obj1.suffix===a.explanation.errData.obj1Suffix&&
   o.obj1===e.objs[0]&&o.obj1Type==='Track'&&e.obj1.suffix===o.obj1Suffix&&
   (o.obj1Suffix===a.obj1.suffix||o.obj1Suffix===match[1]+(+match[2]+n)),'原有走线的显示编号变化与新增数量不符')
  return {...e,obj1:{...e.obj1,suffix:a.obj1.suffix},explanation:{...e.explanation,errData:{...o,obj1Suffix:a.obj1.suffix}}}
 })
 return stableFindings(normalized)
}
function sections(text){
 const raw=plotStream(text).commands,other=[],pour=[]
 check(!raw.includes('%LP'),'不支持极性切换')
 let tracks=false,filling=false,region=false,aperture,first=false,seen=false
 for(const l of raw.split('\n')){
  if(!l)continue
  if(l==='G04 Track Start*'){tracks=true;continue}
  if(l==='G04 Track End*'){tracks=false;continue}
  if(l.startsWith('SELECT ')){aperture=l.slice(7);continue}
  if(tracks)continue
  if(l==='G04 Copper Start*'){check(!seen,'铺铜段重复');seen=true;filling=true}
  const out=filling?pour:other
  if(l==='G36*'){check(!region,'嵌套区域');region=true;first=true}
  if(l==='G37*'){check(region&&!first,'区域未闭合');region=false}
  if(/^G0[123]X/.test(l)){
   if(first){check(l.endsWith('D02*'),'区域缺少起点');first=false}
   if(!region&&!l.endsWith('D02*')){check(aperture,'缺少光圈');out.push(aperture)}
  }
  if(!/^G04 Copper Areas: \d+\*$/.test(l))out.push(l.replace(/^(G04 EasyEDA Pro v[\w.]+), \d{4}-\d\d-\d\d \d\d:\d\d:\d\d\*$/,'$1'))
  if(l==='G04 Copper End*'){check(filling&&!region,'铺铜区不完整');filling=false}
 }
 check(!filling&&!region&&!tracks,'光绘段不完整')
 return {other:sha(other.join('\n')),fill:sha(orderedPourStrokes(pour).join('\n'))}
}
function plots(start,end,done,added,layer,comparePours){
 check(eq(start.origin,end.origin)&&eq([...start.layers.keys()],[...end.layers.keys()]),'制版原点或图层变化')
 const fixed=s=>fileDigests(new Map([...s.files].filter(([n])=>!/^Gerber_.*\.(GTL|GBL|G\d+)$/.test(n)&&n!=='FlyingProbeTesting.json')),true)
 check(eq(fixed(start),fixed(end)),'钻孔、阻焊、钢网或其他制版文件变化')
 compareProbe(start.files.get('FlyingProbeTesting.json'),end.files.get('FlyingProbeTesting.json'),[start.rats.length,end.rats.length])
 const offset=p=>p.map((v,i)=>v-end.origin[i])
 const changed=[],counts=[]
 for(const [id,plot] of start.layers){
  const right=end.layers.get(id),a=sections(plot),z=sections(right)
  check(a.other===z.other,'非走线和铺铜光绘变化 '+id)
  if(a.fill!==z.fill)changed.push(id)
  const expected=id===layer?added.map(key=>{
   const t=done.items.get(key)
   check(t.type==='LINE'&&t.layer===id,'新增走线层不匹配')
   return {a:offset(t.a),b:offset(t.b),width:2*t.r}
  }):[]
  const original=drawnTracks(plot),current=drawnTracks(right)
  check(original.length===start.b.shapes.filter(q=>q.layer===id&&q.type==='LINE').length,'原有走线光绘计数不一致')
  counts.push({layer:id,existing:original.length,added:matchTracks(original,current,expected)})
 }
 if(comparePours)check(changed.every(id=>id===layer),'与只重铺对照相比，非布线层铺铜也发生变化 '+changed.join('、'))
 return {changed,counts}
}
export function verifyInner(src,data,sch,plan,control,rebuild){
 const {report:v,candidate}=plan
 const {raw,saved,isolated,last}=rebuild
 const map=laneMap(src),b=parseBoard(src),nets=v.jobs.map(t=>t.net),add=v.jobs.flatMap(t=>t.added)
 const seen=new Set(add)
 check(v.source===b.digest&&v.sheets===sch.digest&&v.hash===sha(candidate)&&seen.size===v.lines,'复检输入不符')
 const emitted=insert(b,{layer:v.layer,widthMil:v.widthMil},v.jobs)
 check(emitted.candidate===candidate&&eq(emitted.jobs.flatMap(t=>t.added),add),'候选与原板间出现规划外改动')
 const a=openCopperSnapshot(b,data,nets),z=verifiedCopperSnapshot(parseBoard(isolated),last)
 const ref=openCopperSnapshot(parseBoard(control.isolated),control.last,nets)
 const baseline=isolateOpenByte(src,control.saved,control.raw,a.rats)
 const final=isolatePours(candidate,saved,raw,true,true,true)
 check(baseline.candidate===control.isolated&&final.candidate===isolated&&sameOpenByte(ref.rats,a.rats),'重铺缓存或对照飞线不符')
 const sessions=[data.net.value.target,control.raw.value.target,control.last.net.value.target,raw.value.target,last.net.value.target].map(t=>t.parentProjectUuid)
 check(sessions.every(Boolean)&&new Set(sessions).size===5,'要求五次独立会话')
 check(eq(data.lines.value.shapes,control.last.lines.value.shapes),'对照组已经改变原有走线')
 const stages=({value:{target,before,after}})=>[before,after].map(v=>inspected({ok:true,value:{action:'inspect',target,before:v}},target))
 const controlFindings=stableFindings(a.rows)
 for(const stage of [...stages(control.raw),ref])check(eq(controlFindings,stableFindings(stage.rows)),'只重铺对照组报错变化')
 const expected=a.rows.filter(e=>e.errorType!=='Connection Error')
 check(a.rats.length===8&&a.rows.length===expected.length+16&&v.jobs.length===8,'输入不是完整的八位组断路')
 const lines=last.lines.value.shapes,positions=new Map(lines.map(([id],i)=>[id,i]))
 const change=new Map(data.lines.value.shapes.map(([id],i)=>[id,positions.get(id)-i]))
 check([...change.values()].every(n=>n>=0&&n<=add.length)&&eq(data.lines.value.shapes,lines.filter(t=>!seen.has(t[0]))),'原有走线被改动')
 const [pre,post]=stages(raw),stale=oldFillConflict(b,new Map(add.map(id=>[id,'Track'])))
 for(const q of [pre,post,z]){
  const rows=q===pre?q.rows.filter(t=>!stale(t)):q.rows
  check(!q.rats.length&&eq(stableFindings(expected),innerFindings(rows,expected,change)),'新增违规或原有错误无法对应')
 }
 const fmt=(p,b,d)=>formatData(p,b,d.fmt).problems.map(({offset,...t})=>t)
 const base=fmt(src,b,data),{lens}=byNet(b,data,map)
 const strip=({projectId,...rest})=>rest
 const scan=(p,d)=>{const {project,...fields}=schematicCheck(p,d,sch);return fields}
 const first=scan(src,data)
 for(const [s,stage] of [[ref,control],[z,rebuild]]){
  const d=stage.last,measured=byNet(s.b,d,map).lens
  check(eq(base,fmt(stage.isolated,s.b,d))&&eq(first,scan(stage.isolated,d)),'格式问题、引脚或器件提示变化')
  check(data.lengths?.ok&&d.lengths?.ok&&same(data.net.value.target,data.lengths.value.target)&&
   same(d.net.value.target,d.lengths.value.target)&&eq(data.lengths.value.pairs,d.lengths.value.pairs),
   '原生差分对清单或长度发生变化')
  check(eq(strip(data.net.value.netlist),strip(d.net.value.netlist))&&
   eq(strip(data.pair.value.schematic),strip(d.pair.value.schematic))&&eq(strip(data.pair.value.pcb),strip(d.pair.value.pcb))&&
   eq(data.pads.value.components,d.pads.value.components)&&eq(data.bus.value.vias,d.bus.value.vias),'逻辑网、物理引脚或原有过孔变化')
  for(const [name,v0] of lens){
   const job=s===z&&v.jobs.find(j=>j.net===name)
   check(near(measured.get(name),job?job.lengthMil:v0,1.1e-6),'原生内存线长不符 '+name)
  }
 }
 const only=plots(a,ref,ref.b,[],v.layer,false)
 const pair=plots(ref,z,z.b,add,v.layer,true)
 return {...v,isolatedSha256:z.b.digest,controlSha256:ref.b.digest,ratlines:[8,pre.rats.length,post.rats.length,z.rats.length],
  drc:[a.rows.length,pre.rows.length,post.rows.length,z.rows.length],formatErrors:base.filter(t=>t.severity==='error').length,
  rebuilt:final.report.outlines,controlChanged:only.changed,routeChanged:pair.changed,plots:pair.counts,
  stale:pre.rows.filter(stale).length,tracksBefore:b.inventory.LINE,viasBefore:a.vias.length,pads:a.pads.length,
  files:a.files.size,netsChecked:lens.size,unchanged:lens.size-v.jobs.length}
}
export function innerPage(report,context){
 const value=JSON.stringify({...report,context}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./inner-bank.html',import.meta.url),'utf8').replace('/*DATA*/',()=>value)
}
