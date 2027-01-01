// Rebuild inner routes for complete bytes or exact partial-byte rosters.
// Fanout, vias, pin assignments, clocks, strobes and all existing copper
// primitives remain fixed. The timing proxy is strictly planar length.
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {laneMap,laneNets} from './lanes.mjs'
import {boardRules} from './terminals.mjs'
import {schematicCheck} from './schematic.mjs'
import {channelGrid} from './bus-grid.mjs'
import {guidedBundle} from './inner-corridors.mjs'
import {trimLengths} from './inner-trim.mjs'
import {checkCorridors} from './inner-directions.mjs'
import {launchBand,byteBarrier,descendingByte} from './inner-channel.mjs'
import {guidePlane,verifyPlaneGuide,guideWidth,verifyWidth} from './reference-guide.mjs'
import {channelTable,groupName,specifiedTiming} from './inner-targets.mjs'
import {turnProfile,turnPartition,turnSeeds,partialTurnSeeds,escapeSeeds,pilotEscape,reserveNeighbour,denseTurnGuides} from './inner-turn.mjs'
import {partialMembers,partialSpread,partialSeeds} from './inner-subset.mjs'
import {distributedLanes,groupRoster} from './inner-scattered.mjs'
import {LengthMiss,detourReview} from './inner-detour.mjs'
import {fixedCopper,innerGap,fixedWindowCheck,retainedBound} from './inner-bound.mjs'
import {nearestBoxPoint,zoneImpact,slideChoices} from './inner-slide.mjs'
import {innerLengths} from './inner-length.mjs'
import {lengthTemplate} from './inner-length-view.mjs'
import {retainedFork,throughTails} from './inner-fork.mjs'
import {matchLengths,length,leadLength,total} from './bus-length.mjs'
import {nativeBus,forwardBend,oldFillConflict} from './bus.mjs'
import {openCopperSnapshot,verifiedCopperSnapshot} from './stitch-spacing.mjs'
import {fileDigests,topPadFlashes,plotStream} from './cam-files.mjs'
import {padRegions} from './pour-region.mjs'
import {throughObstacle,innerGuard} from './inner-mounts.mjs'
import {separation} from './features.mjs'
import {drawnTracks,matchTracks,compareProbe} from './terminal-plots.mjs'
import {orderedPourStrokes} from './tie-plots.mjs'
import {inspected,stableFindings,formatData} from './legacy.mjs'
import {isolatePours,isolateOpenByte,sameInnerControl,isolateOpenArray} from './pair-pours.mjs'
import {crossSpacing,jointGroups,sameJointControl} from './inner-pair.mjs'
import {planeChoice} from './reference-layer.mjs'
import {recheckCoverage} from './reference-control.mjs'
import {routingStack} from './layer-stack.mjs'
import {sha,parseBoard,lineDistance} from './copper.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const round=x=>+x.toFixed(6)
const fixed=p=>p.map(x=>+x.toFixed(5))
export function insertRoutes(b,r,tracks,prefix='inner'){
 const ids=new Set(),rows=b.rows.slice(),add=[],cr=rows[b.routeIndex].endsWith('\r')?'\r':''
 const jobs=tracks.toSorted((a,b)=>a.net.localeCompare(b.net,'en')).map(t=>{
  const idsForNet=[],layerId=r.assigned?.get(t.net)??r.layer
  for(let i=1;i<t.path.length;i++){
   const [startX,startY]=t.path[i-1],[endX,endY]=t.path[i]
   const v={partitionId:'',groupId:0,netName:t.net,layerId,startX,startY,endX,endY,width:r.widths?.get(t.net)??r.widthMil,locked:false,zIndex:-1}
   const id=sha(JSON.stringify([prefix,b.digest,v])).slice(0,16)
   check(!ids.has(id)&&!b.items.has(id),'新增走线编号冲突')
   idsForNet.push(id);ids.add(id)
   add.push(JSON.stringify({type:'LINE',id,ticket:1})+'||'+JSON.stringify(v)+'|'+cr)
  }
  return {net:t.net,added:idsForNet,path:t.path,...(layerId!==r.layer?{layer:layerId}:{})}
 })
 rows.splice(b.routeIndex,0,...add)
 const candidate=rows.join('\n'),after=parseBoard(candidate)
 const positions=new Set([...ids].map(id=>after.items.get(id)?.index))
 check(!positions.has(undefined)&&positions.size===ids.size&&after.inventory.LINE===b.inventory.LINE+ids.size&&
  after.rows.filter((_,i)=>!positions.has(i)).join('\n')===b.rows.join('\n'),'新增走线范围外发生变化')
 return {candidate,hash:after.digest,jobs}
}
const insert=insertRoutes

const same=(a,b)=>['documentType','uuid','tabId','parentProjectUuid'].every(k=>a?.[k]&&a[k]===b?.[k])
const near=(a,b,eps=1e-6)=>Number.isFinite(a)&&Math.abs(a-b)<eps
const mid=vs=>{const a=vs.toSorted((x,y)=>x-y);return (a[(a.length-1)>>1]+a[a.length>>1])/2}
// An existing locked through via in the centre of an identified top
// pad can be the whole fanout. Do not invent a short line or a new hole.
export function padVia(b,pads,n,items){
 const via=items?.[0]
 if(items?.length!==1||!via?.via)return
 const pins=pads.filter(t=>t.net===n&&t.layer===1&&!t.hole)
 const cp=pins[0],features=b.features.filter(t=>t.kind==='PAD'&&t.net===n&&t.layer===1)
 const pad=features[0]
 check(via.value.locked===true&&via.value.viaType==='NORMAL'&&!via.value.unusedInnerLayers?.length&&
  !via.value.ruleName&&pins.length===1&&features.length===1&&pad.mapped&&pad.id.replace('/','')===cp.id&&
  pad.label===cp.ref+'.'+cp.num&&dist(pad.center,via.a)<1e-6&&dist([cp.x,cp.y],via.a)<1e-6&&
  ['OVAL','ELLIPSE'].includes(cp.pad[0])&&near(pad.r,Math.min(cp.pad[1],cp.pad[2])/2)&&
  via.value.holeDiameter>0&&via.value.holeDiameter/2<Math.min(pad.r,via.r),
  '不能核实原有盘中孔 '+n)
 return via.id
}
const byNet=(b,d,map,allowed=[])=>{
 const all=Object.groupBy(b.shapes,t=>t.net)
 const pads=d.pads.value.components.flatMap(c=>c.pads.map(p=>({...p,ref:c.ref})))
 const direct=new Map()
 for(const n of allowed){
  const id=padVia(b,pads,n,all[n])
  if(id)direct.set(n,id)
 }
 const names=laneNets(map),lens=nativeBus(b,d.net.value.target,d.bus,names,new Set(),direct)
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
 return {all,lens,direct}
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
// Width is constant along each retained fanout. A transition is allowed
// only at the verified layer change, inside both published rule windows.
export function fanoutWidths(names,all,width,track,profile){
 const min=Math.max(track?.stroMin,profile?.min),max=Math.min(track?.stroMax,profile?.max,8)
 check([track?.stroMin,profile?.min,track?.stroMax,profile?.max,width].every(Number.isFinite)&&
  min>0&&min<=width&&width<=max&&track.stroDef===width&&profile.default===width,'缺少可核对的顶层扇出线宽规则')
 const result=[]
 for(const net of names){
  const fixed=all[net]?.filter(t=>!t.via),actual=fixed?.[0]?.r*2
  check(fixed?.length&&Number.isFinite(actual)&&actual>=min&&actual<=max&&
   fixed.every(t=>t.layer===1&&near(t.r*2,actual)),'扇出线宽变化、越界或层不符 '+net)
  if(!near(actual,width))result.push({net,topMil:actual,innerMil:width,segments:fixed.length})
 }
 return result
}
function ruleSet(s,netlist,lane,layer,active=lane.data,direct=new Map()){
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
 const transitions=fanoutWidths(active.filter(n=>!direct.has(n)),Object.groupBy(s.b.shapes,t=>t.net),width,w.content[0],profile.strokeValue[1])
 return {family,netType,width,rule,min:limit.netLenMin,max:limit.netLenMax,...(transitions.length?{transitions}:{})}
}
function endpoints(s,data,scan,net,items,direct){
 const ex=s.rows.filter(t=>t.errorType==='Connection Error'&&t.net===net),rat=s.rats.find(t=>t.net===net)
 const vias=items.filter(t=>t.via),drill=vias[0],path=items.filter(t=>!t.via)
 const pins=data.pads.value.components.flatMap(c=>c.pads.filter(t=>t.net===net).map(t=>({...t,ref:c.ref})))
 const cpu=pins.find(t=>t.layer===1&&!t.hole),pad=pins.find(t=>t.layer===12&&t.plated&&t.hole?.[0]==='ROUND')
 check(pins.length===2&&cpu&&pad&&cpu.ref!==pad.ref&&vias.length===1&&(path.length||direct.get(net)===drill.id)&&
  path.every(t=>t.layer===1)&&!drill.value.unusedInnerLayers?.length&&drill.value.viaType==='NORMAL'&&
  !rat.locked&&ex.length===2,'需验证从保留过孔到通孔焊盘的唯一飞线 '+net)
 // Native rats point to either end of the connected component. A CPU pad
 // is admissible only with its own exact DRC record and a unique intact
 // top-layer chain to the single via, proven below.
 const ids=[rat.startId,rat.endId].sort(),viaEnd=ids.includes(drill.id)
 check(eq(ids,[viaEnd?drill.id:cpu.id,pad.id].sort())&&
  !s.rows.some(q=>q.errorType!=='Connection Error'&&[drill,cpu].some(t=>q.objs?.includes(t.id))),
  '飞线未对应已核实的扇出和通孔焊盘 '+net)
 const locate=(t,type)=>{
  const e=ex.find(e=>e.errorObjType===type&&eq(e.objs,[t.id])),d=e?.explanation?.errData
  check(d?.obj1===t.id&&d.obj1Type===type&&d.net===net&&d.errorType==='No Connection'&&
   !s.rows.some(q=>q.errorType!=='Connection Error'&&q.objs?.includes(t.id)),'端点报错不符或有其他冲突 '+net)
  const p=rat.startId===t.id?rat.start:rat.end
  return fixed([p.x,p.y])
 }
 const start=viaEnd?locate(drill,'Via'):locate(cpu,'SMD Pad'),end=locate(pad,'TH Pad')
 const at=viaEnd?start:fixed(drill.a)
 check(dist(at,drill.a)<1e-6&&(viaEnd||dist(start,[cpu.x,cpu.y])<.075)&&dist(end,[pad.x,pad.y])<.075,'飞线和物理端点不符')
 const refs=scan.rows.filter(t=>t.pcb===net||t.schematic===net)
 check(refs.length===2&&pins.every(t=>refs.some(q=>q.label===t.ref+'.'+t.num&&q.pcb===net&&q.schematic===net&&
  q.ok&&q.pages.length&&q.points.length===1&&q.points[0].mapped&&dist(q.points[0].xy,[t.x,t.y])<.075)),'图纸引脚或网名不符 '+net)
 let fork
 const head=path.length?[]:[at],rest=path.slice()
 while(rest.length){
  const a=head.at(-1)??[cpu.x,cpu.y],tol=head.length?1e-6:.075
  const touch=rest.filter(t=>dist(a,t.a)<tol||dist(a,t.b)<tol)
  if(touch.length>1&&head.length){
   const tail=retainedFork(rest,a,drill,s.rows)
   if(tail){
    head.push(...tail.points)
    fork=tail.evidence
    break
   }
  }
  check(touch.length===1,'过孔到封装之间存在分支或断点 '+net)
  const t=touch[0],start=dist(a,t.a)<tol
  check(dist(a,start?t.b:t.a)>=tol,'扇出起点不明确')
  rest.splice(rest.indexOf(t),1);if(!head.length)head.push(start?t.a:t.b)
  head.push(start?t.b:t.a)
 }
 check((viaEnd||dist(head[0],start)<.075)&&dist(head.at(-1),at)+Math.max(0,...path.map(t=>t.r))<drill.r,'既有扇出与保留过孔不符 '+net)
 return {net,at,drill,pad:{id:pad.id,center:end,a:end,b:end,r:pad.pad[1]/2},path:head,...(fork?{fork}:{}),
  from:cpu.ref,to:pad.ref,source:cpu.ref+'.'+cpu.num,dest:pad.ref+'.'+pad.num,channel:refs.some(t=>t.channel)}
}

export function innerGroups(map,names,table,source){
 const missing=new Set(names),lanes=map.lanes.filter(t=>t.data.some(n=>missing.has(n)))
 if(table!==undefined||names.length===64){
  check(table,'全通道的八组均缺线，无法从同通道推算。请通过 --length-targets 提供已核对的八组平面长度')
  const ordered=lanes.toSorted((a,b)=>a.index-b.index)
  check(names.length===64&&missing.size===64&&ordered.every(t=>t.data.length===8)&&
   eq(ordered.flatMap(t=>t.data).sort(),names.toSorted()),'全通道模式要求八个完整数据组')
  channelTable(table,source,ordered.map(groupName))
  return ordered
 }
 if(names.length>0&&names.length<8&&names.length===missing.size&&lanes.length===1&&
  lanes[0].data.length===8&&new Set(lanes[0].data).size===8&&names.every(n=>lanes[0].data.includes(n)))return lanes
 check(lanes.length>=1&&lanes.length<=4&&names.length===lanes.length*8&&missing.size===names.length&&
  eq(lanes.flatMap(t=>t.data).sort(),names.toSorted()),'飞线不对应完整的数据字节组')
 return lanes
}
function study(src,data,sch,table){
 return studySets(src,data,sch,table,false)[0]
}
function studySets(src,data,sch,table,paired){
 const b=parseBoard(src),map=laneMap(src),names=inspected(data.drc,data.net.value.target).rats.map(t=>t.net).sort()
 const sets=paired?jointGroups(table,b.digest,names):[names]
 const tables=paired?table.channels:[table]
 const lanes=sets.map((list,i)=>(tables[i]===undefined?distributedLanes(map,list):undefined)??innerGroups(map,list,tables[i],b.digest))
 const s=openCopperSnapshot(b,data,names),scan=schematicCheck(src,data,sch)
 const {all,lens,direct}=byNet(b,data,map,names),nl=data.net.value.netlist
 check(s.rows.filter(e=>e.errorType==='Connection Error').length===names.length*2,'不能混入其他断路')
 if(paired)check(sameJointControl(s.rats,s.rats,sets),'双通道的全套原始飞线或端点不一致')
 const shared={s,map,scan,all,lens,nl,data,b,names,direct}
 return lanes.map((group,i)=>group.map(lane=>studyLane(shared,lane,tables[i])))
}
function studyLane({s,map,scan,all,lens,nl,data,b,names,direct},lane,table){
 const active=lane.data.filter(n=>names.includes(n))
 const links=active.map(n=>endpoints(s,data,scan,n,all[n],direct))
 const {from,to}=links[0],pins=Object.groupBy(data.pads.value.components.flatMap(c=>c.pads.map(t=>({...t,ref:c.ref}))),t=>t.net)
 const netInfo=n=>b.nets.get(n)
 const [p,n]=lane.strobe,strobe=nl.differentialPair[netInfo(p)?.differentialName]
 check(strobe&&eq([p,n].sort(),[strobe.positiveNet,strobe.negativeNet].sort())&&
  netInfo(n).differentialName===strobe.name&&[p,n].every(net=>netInfo(net).isPositiveNet===(net===strobe.positiveNet)),
  '选通对标识与网表不一致')
 const tails=lane.strobe.flatMap(n=>throughTails(all[n],s.rows))
 const internal=new Set(tails.filter(t=>b.layers.get(t.layer)==='SIGNAL'&&b.layerUse.get(t.layer)===true).map(t=>t.id))
 check(internal.size===tails.length,'选通孔内记录不对应已核实内层')
 const layers=new Set(lane.strobe.flatMap(n=>all[n].filter(t=>!t.via&&t.layer!==1&&!internal.has(t.id)).map(t=>t.layer)))
 check(layers.size===1,'选通信号没有唯一布线内层')
 const [layer]=layers,rules=ruleSet(s,nl,lane,layer,active,direct)
 check(links.every(t=>t.from===from&&t.to===to),'扇出器件不一致')
 const samePath=net=>pins[net]?.length===2&&pins[net].some(t=>t.ref===from&&t.layer===1)&&
   pins[net].some(t=>t.ref===to&&t.layer===12&&t.plated)&&netInfo(net).equalLengthGroupName===rules.family&&
   all[net].filter(t=>t.via).length===1&&all[net].some(t=>t.layer===layer)&&all[net].every(t=>t.via||t.layer===layer||t.layer===1||internal.has(t.id))
 check(lane.strobe.every(samePath),'选通对或器件路径不符')
 const partial=active.length<8?partialMembers(lane,active,lens,samePath):undefined
 const timing=table?specifiedTiming(lane,lens,table):bankLength(map,lane,lens,t=>[...t.data,...t.strobe].every(samePath))
 check(timing.targetMil-5>=rules.min&&timing.targetMil+5<=rules.max,'推算目标超出工程长度规则')
 const risk={channel:links.some(t=>t.channel),reversedStrobe:strobe.positiveNet!==p,
  locked:links.some(t=>all[t.net].some(q=>q.value.locked))}
 const connector=data.pads.value.components.find(t=>t.ref===to)
 return {s,map,scan,links,lens,lane,from,to,layer,rules,timing,risk,strobe,connector,partial,tails}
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
 const keep=new Set(b.guardFailures),solids=new Set()
 let outline
 for(const l of lines)if(/^\{"type":"(?:POLY|FILL|REGION)"/.test(l)){
  const h=JSON.parse(l.split('||')[0]),v=body(l)
  if(h.type==='POLY'&&v.layerId===11&&v.polyType==='BOARD_OUTLINE'){
   check(!outline&&v.path?.[0]==='R'&&v.path.length===7&&v.path[5]===0,'仅支持单一矩形或圆角矩形板框')
   outline=v.path
   keep.delete(h.id)
  }else if(h.type==='FILL'&&[1,2].includes(v.layerId))keep.delete(h.id)
  else if(h.type==='FILL'&&v.layerId===r.layer&&v.fillStyle==='SOLID')solids.add(h.id)
 }
 check(!keep.size&&outline,'板框或铜面障碍未完全识别')
 const [,x,y,w,h]=outline,edge=outline[6]+r.edgeMil
 check(outline.slice(1).every(Number.isFinite)&&outline[6]>=0&&w>0&&h>0,'板框尺寸不完整')
 check(x0>x+edge&&x1<x+w-edge&&y1<y-edge&&y0>y-h+edge,'搜索范围靠近板边')
 const absolute=xy=>xy.map((v,i)=>v+origin[i])
 const plot=s.layers.get(r.layer),areas=padRegions(plot,origin)
 const flashes=topPadFlashes(plot,true).map(f=>({...f,xy:absolute(f.xy)}))
 const drilled=s.holes.map(t=>({...t,xy:absolute(t.xy)}))
 const polygons=new Map(b.guards.filter(t=>t.reason==='多边形焊盘包络').map(t=>[t.id.replace('/',''),t]))
 const features=[],contacts=[]
 for(const p of s.pads){
  check([1,2,12].includes(p.layer),'未知焊盘层')
  if(p.layer!==12)continue
  const a=[p.x,p.y],radius=Math.max(...(p.pad??[]).slice(1,3).filter(Number.isFinite),p.hole?.[1]??0,p.hole?.[2]??0)/2
  const guard=polygons.get(p.id),extent=guard?.r??(p.pad?.[0]==='ELLIPSE'?radius:Math.SQRT2*radius)
  if(!nearby(a,Math.max(60,extent+16)))continue
  const hits=flashes.filter(t=>dist(a,t.xy)<.075),f=hits[0],target=links.find(t=>t.pad.id===p.id)
  if(!target&&p.pad?.[0]!=='ELLIPSE'){
   const obstacle=throughObstacle(p,hits,areas,drilled,guard)
   features.push(obstacle)
   contacts.push(obstacle)
   continue
  }
  check(hits.length===1&&p.pad[0]==='ELLIPSE'&&p.pad[1]===p.pad[2]&&p.plated&&p.hole?.[0]==='ROUND'&&!p.dx&&!p.dy&&
    !f.matched&&f.kind==='ELLIPSE'&&near(f.w,f.h)&&
    (near(f.w,2*radius,.001)||!target&&near(Math.round(f.w*10)/10,2*radius)),'内层焊盘形状或光绘无法核实 '+p.id)
  f.matched=true
  if(target)check(dist(target.pad.center,f.xy)<.001&&names.has(p.net)&&target.net===p.net,'通孔目标与光绘不符')
  // For rounded obstacle dimensions, enclose both physical and plotted disks.
  else features.push({a,b:a,r:near(f.w,2*radius,.001)?radius:Math.max(radius,f.w/2+dist(a,f.xy)),layer:null})
  contacts.push({id:p.id,a:f.xy,b:f.xy,r:f.w/2,net:p.net})
 }
 check(flashes.every(t=>t.matched||!nearby(t.xy,(t.kind==='ELLIPSE'?Math.max(t.w,t.h):Math.hypot(t.w,t.h))/2+12))&&
  areas.every(({matched,bounds:[u,v,U,V]})=>matched||U<x0-12||u>x1+12||V<y0-12||v>y1+12)&&
  links.every(t=>contacts.some(f=>f.id===t.pad.id)),'内层焊盘覆盖不完整')
 const guards=b.guards.map(g=>innerGuard(g,r.layer,solids.has(g.id)))
 for(const rect of avoid){
  check(Array.isArray(rect)&&rect.length===4&&rect.every(Number.isFinite),'避让框坐标不完整')
  const [left,low,right,high]=rect
  check(left<right&&low<high,'避让框尺寸无效')
  guards.push({left,low,right,high,vertices:true,layer:r.layer,manual:true,track:true,kind:'KEEP_OUT'})
 }
 const holes=[...s.holes,...s.np].map(t=>({a:absolute(t.xy),b:absolute(t.xy),r:t.length/2})).filter(t=>nearby(t.a,t.r+16))
 for(const t of links)for(const [point,d] of [[t.at,t.drill.value.holeDiameter],[t.pad.center,s.pads.find(p=>p.id===t.pad.id).hole[1]]]){
  const match=holes.filter(h=>dist(h.a,point)<.001)
  check(match.length===1&&near(match[0].r*2,d,.001),'钻孔端点不符 '+t.net)
  match[0].net=t.net
 }
 // A previous bank may be planned in the same transaction. It is an
 // obstacle for the second pass, never a substitute for the host capture.
 const db={...b,shapes:b.shapes.filter(t=>!names.has(t.net)).concat(s.planned??[]),features,guards}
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
// A gap on either axis is a lower bound on the true capsule gap.
// Only prune pairs that cannot change the minimum OR trigger a finding.
// Keep the original scan order and do exact segment tests at the limit.
function extent(a,b,r){
 return {l:Math.min(a[0],b[0])-r,h:Math.max(a[0],b[0])+r,
  d:Math.min(a[1],b[1])-r,u:Math.max(a[1],b[1])+r}
}
function apart(a,b,limit){
 const e=limit+1e-6
 return a.l-b.h>e||b.l-a.h>e||a.d-b.u>e||b.d-a.u>e
}
export function innerClearance(tracks,layer,r,scope){
 const {db,box:[x0,y0,x1,y1]}=scope
 const fixed=fixedCopper(scope,layer).map(t=>{
  const bounds=extent(t.a,t.b,t.r)
  check([bounds.l,bounds.h,bounds.d,bounds.u].every(Number.isFinite)&&t.r>=0,'固定铜几何不完整')
  return {bounds,t}
 })
 const added=[],radius=r.widthMil/2
 let toOther=Infinity,between=Infinity
 for(const t of tracks){
  const {path,net,link}=t
  const target=r.targets?r.targets.get(net):r.targetMil
  check(eq(path[0],link.at)&&eq(path.at(-1),link.pad.center),'固定线端有变化 '+net)
  const actual=total(t)
  if(!(Math.abs(actual-target)<=r.toleranceMil))throw new LengthMiss(net,actual,r,target)
  for(let i=1;i<path.length;i++){
   const a=path[i-1],b=path[i],dx=Math.abs(b[0]-a[0]),dy=Math.abs(b[1]-a[1])
   check(dist(a,b)>.1&&(!dx||!dy||near(dx,dy))&&[a,b].every(([x,y])=>x>=x0&&x<=x1&&y>=y0&&y<=y1),'走线角度或范围不符')
   if(i>1){
    const p=path[i-2]
    check((a[0]-p[0])*(b[0]-a[0])+(a[1]-p[1])*(b[1]-a[1])+1e-6>=dist(a,b)*dist(p,a)*Math.SQRT1_2,'走线有急弯')
   }
   const bounds=extent(a,b,radius),item={a,b,r:radius,layer,net,bounds}
   for(const {bounds:box,t:f} of fixed){
    if(f.net===net||apart(bounds,box,Math.max(innerGap,toOther)))continue
    const d=lineDistance(a,b,f.a,f.b)-radius-f.r
    check(d>=innerGap-1e-6,'与原有走线、孔或焊盘间距不足 '+net)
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
    const buffer=radius+Math.max(12,r.edgeMil??0,r.padGapMil??0)
    if(Math.min(a[0],b[0])>X+buffer||Math.max(a[0],b[0])<x-buffer||
       Math.min(a[1],b[1])>Y+buffer||Math.max(a[1],b[1])<y-buffer)continue
    if(f.contour){
     check(separation(item,f,lineDistance)>=Math.max(r.edgeMil,r.padGapMil)-1e-6,'走线进入内层多边形禁布区')
     continue
    }
    const rect=[[x,y],[X,y],[X,Y],[x,Y]]
    check(![a,b].some(([u,v])=>u>=x&&u<=X&&v>=y&&v<=Y)&&
     rect.every((p,j)=>lineDistance(a,b,p,rect[(j+1)%4])>=radius+(f.manual?12:4)-1e-6),'走线进入避让区')
   }
   for(const f of added){
    if(apart(bounds,f.bounds,f.net===net?1e-6:Math.max(innerGap,between)))continue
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
 return {toExistingMil:round(toOther),betweenMil:tracks.length===1?null:round(between)}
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
// Reserve the gap between two rows of escape vias and the corresponding
// rows of connector pads. No guide becomes copper. A finished lower group
// replaces its temporary guide with real obstacles before routing the next.
const range=(links,point)=>[Math.min(...links.map(point)),Math.max(...links.map(point))]
const byHeight=links=>links.toSorted((a,b)=>b.pad.center[1]-a.pad.center[1])
export function innerPartition(lower,upper,r,box,bend=0){
 if(lower.links.length<3||!upper.links.length)return
 const sorted=byHeight(lower.links),[first,second,third]=sorted
 const viaY=t=>t.at[1],padY=t=>t.pad.center[1]
 const top=range(lower.links,viaY)[1],bottom=range(upper.links,viaY)[0]
 const far=range(upper.links,padY)[0],near=first.pad.center[1]
 const all=lower.links.concat(upper.links)
 const x=Math.min(...all.map(t=>t.pad.center[0]),...lower.connector.pads.filter(t=>t.layer===12&&t.plated&&
  Math.abs(t.y-second.pad.center[1])<100&&t.pad[1]<50).map(t=>t.x))
 const p=r.pitchMil,y=(second.pad.center[1]+third.pad.center[1])/2
 const gap=(top+bottom)/2,launch=Math.max(...all.map(t=>t.at[0]))+20
 if(!(top<bottom&&near<far&&launch+4*p<x))return
 const a=[launch,gap+2*p],b=[x-2.5*p,(near+far)/2+2]
 const points=[[box[0],a[1]],a,b,[box[2],b[1]]]
 if(bend)points.splice(2,0,[(a[0]+b[0])/2,(a[1]+b[1])/2+bend])
 const reserve=points.slice(1).map((b,i)=>({a:points[i],b,r:0,layer:r.layer}))
 const guard=(left,right,low,high)=>({left,right,low,high,layer:r.layer,vertices:true,kind:'KEEP_OUT',track:true})
 // Near and far pads alternate on staggered connectors. Keep a passage
 // to the next pad free while seeding the outermost traces.
 const gates=new Map()
 if(first.pad.center[0]<second.pad.center[0]&&third.pad.center[0]<second.pad.center[0]){
  for(const link of [first,second,third]){
   const entry=[guard(x-4,x+4,box[1],link===second?y+11:link.pad.center[1]-3)]
   if(link===first&&first.at[0]+p<second.at[0])entry.push(guard(second.at[0]-1.5,second.at[0]+1.5,box[1],gap-2))
   gates.set(link,entry)
  }
 }
 return {reserve,gates}
}
class NoInnerPath extends Error {}
function solve(plan,r,scope,partition,profile,proofFor,divider){
 const {links,layer}=plan
 const db=partition?{...scope.db,shapes:scope.db.shapes.concat(partition.reserve)}:scope.db
 let best=0,issue='',lastError
 const finish=(paths,grid,mode,shortBays=false,fixed=[])=>{
  const tracks=paths.map(t=>({...t,path:t.path.slice()}))
  try{
   const tune=fixed.length?{...grid,prepare:(q,z)=>grid.prepare(q,z.concat(fixed))}:grid
   matchLengths(tracks,tune,shortBays?{...r,shortBays:true}:r,mode)
   for(const t of fixed)tracks.push({...t,path:t.path.slice()})
   for(const t of tracks){
    snapStart(t.path,t.link.at)
    snapStart(t.path.reverse(),t.link.pad.center);t.path.reverse()
   }
   return {tracks,gaps:innerClearance(tracks,layer,r,scope)}
  }catch(e){lastError=e;issue=e.message}
 }
 if(plan.partial){
  const escapes=escapeSeeds(profile,plan,db,r,partition?.pilot)
  const options=partition?.preferEscapes?[escapes]:
   [partialTurnSeeds(profile,plan,db,scope.box,r),partialSeeds(plan,db,r),escapes]
  // A long trial alone tells us nothing about the next seed. Stop only
  // if even the relaxed, single-net lower bound exceeds the real limit.
  let bound
  search:for(const seeds of options)for(const {paths,grid} of seeds){
   best=Math.max(best,paths.length)
   if(paths.length!==links.length)continue
   for(const quick of [true,false]){
    const candidate=finish(paths,grid,0,quick)
    if(candidate)return candidate
    if(lastError instanceof LengthMiss&&lastError.actual>r.targetMil+r.toleranceMil){
     bound=proofFor(lastError.net)
     if(bound)break search
    }
   }
  }
  const error=new NoInnerPath(plan.lane.channel+'/'+plan.lane.index+' 最多找到 '+best+' / '+links.length+' 条路径，未通过本次补线检查。'+issue)
  if(lastError instanceof LengthMiss)error.lengthMiss=lastError
  if(bound)error.bound=bound
  throw error
 }
 if(divider){
  const tracks=descendingByte(plan,r,scope,divider,finish)
  if(tracks){
   try{return {tracks,gaps:innerClearance(tracks,layer,r,scope)}}
   catch(e){issue=e.message}
  }
  // Never present a half-routed channel as an actionable candidate.
  const error=new NoInnerPath(groupName(plan.lane)+' 下行布线未通过八线联合检查。'+issue)
  // The retry offset below moves only the ascending byte separators.
  error.blockedDescending=true
  throw error
 }
 if(profile)for(const seed of turnSeeds(profile,links,db,scope.box,r,!!partition)){
  best=seed.paths.length
  const candidate=finish(seed.paths,seed.grid,seed.mode,seed.shortBays)
  if(candidate)return candidate
 }
 const grid=channelGrid(db,links,r)
 for(const order of innerOrders(links)){
  const paths=[]
  for(const [i,link] of order.entries()){
   const gate=partition?.gates.get(link)
   const seed=gate?channelGrid({...db,guards:db.guards.concat(gate)},links,r):grid
   const s=seed.solve(link,paths,{side:i<4?-.001:.001,bias:.54,bend:0})
   if(!s.path)break
   paths.push({...s,link})
  }
  best=Math.max(best,paths.length)
  if(paths.length!==links.length)continue
  const reseat=(tracks,indices,roomMil,repulsion,bend,side)=>{
   for(const i of indices){
    const t=tracks[i],other=tracks.filter(q=>q!==t)
    const alt=grid.solve(t.link,other,{side:i<4?-side:side,roomMil,repulsion,bend,bias:.54})
    if(alt.path&&length(alt.path)+leadLength(t.link)<r.targetMil)t.path=alt.path
   }
  }
  reseat(paths,[3,2,1,0,7,6,5,4],58,.24,2,.00015)
  for(const indices of [[7,6,5,4],[],[3,2,1,0],[3,2,1,0,7,6,5,4]]){
   const trial=paths.map(t=>({...t}))
   reseat(trial,indices,70,.19,1,-.00115)
   for(const mode of [.32,0]){
    const candidate=finish(trial,grid,mode)
    if(candidate)return candidate
   }
  }
 }
 throw new NoInnerPath(plan.lane.channel+'/'+plan.lane.index+' 最多找到 '+best+' 条路径，未形成可复查整组。'+issue)
}
// In a mixed repair even one early route can occupy the space needed by
// the next byte. Try geometry-based dividers before either unguided order.
// Pilot escapes depend on surviving copper and stay exclusive to dense
// partial bytes. No provisional track is carried into the next attempt.
export function partialGuides(regions,bends){
 if(regions.length<2||!regions.some(t=>t.plan.partial))return
 const mixed=regions.some(t=>!t.plan.partial)
 for(const {plan} of regions){
  const n=plan.links.length
  if(plan.partial?(n<(mixed?1:5)||n>=8):n!==8)return
 }
 const partitions=new Map()
 for(const [i,{plan,scope,local}] of regions.entries()){
  const next=regions[i+1]
  if(!next)break
  const above=next.plan,profile=bends.get(plan),upper=bends.get(above)
  const divider=innerPartition(plan,above,local,scope.box)??turnPartition(plan,above,profile,upper,local,scope.box)
  if(!divider)continue
  if(!mixed&&profile&&upper){
   divider.reserve.push(...reserveNeighbour(next))
   divider.preferEscapes=true
  }
  partitions.set(plan,divider)
 }
 if(!partitions.size)return
 if(mixed)return partitions
 for(let i=1;i+1<regions.length;i++){
  const mid=regions[i],before=partitions.get(regions[i-1].plan),here=partitions.get(mid.plan)
  if(!before||!here||bends.get(mid.plan)||!bends.get(regions[i+1].plan))continue
  const probe=pilotEscape(mid,here.reserve)
  if(!probe)continue
  before.reserve.push(...probe.passage)
  here.reserve.push(...probe.caps)
  here.preferEscapes=true
  here.pilot=true
 }
 return partitions
}

// A legal first byte can still crowd out the next one's length tuning.
// Restart the complete bundle with a bent separator, keeping launch and
// landing fixed. Never relax the physical checks, lengths or user zones.
function solveBundle(regions,r,shared){
 const proofFor=fixedWindowCheck(shared,regions)
 const bends=new Map(regions.map(({plan,scope})=>[plan,turnProfile(plan,scope.db,r)]))
 const bands=new Map()
 for(const {plan,scope} of regions)if(plan.timing?.basis==='specified-planar'){
  const band=launchBand(plan,scope.db,r)
  if(band)bands.set(plan,band)
 }
 const distributed=regions.length>1&&regions.some(t=>t.plan.partial)
 const movable=!distributed&&regions.some(({plan,above,scope})=>above&&innerPartition(plan,above,r,scope.box))
 const attempts=distributed?[{steps:0,order:regions},{steps:0,order:regions.toReversed()}]:
  (movable?[0,-4,4,-2,2]:[0]).map(steps=>({steps,order:regions}))
 const guides=distributed&&partialGuides(regions,bends)
 if(guides){
  attempts.unshift({steps:0,order:regions,guides})
  const dense=denseTurnGuides(regions,bends,guides)
  if(dense)attempts.unshift({steps:0,order:regions,guides:dense})
 }
 let last
 for(const {steps,order,guides} of attempts){
  const tracks=[],occupied=[]
  try{
   for(const {plan,above,scope,local} of order){
    const profile=bends.get(plan)
    const partition=distributed||!above?guides?.get(plan):innerPartition(plan,above,local,scope.box,steps*r.pitchMil)??
     turnPartition(plan,above,profile,bends.get(above),local,scope.box)
    const db={...scope.db,shapes:scope.db.shapes.concat(occupied)}
    // Only the search sees provisional neighbours. The bound uses the
    // original shared board, even after another group has been routed.
    const divider=bands.has(plan)?byteBarrier(bands.get(plan),bands.get(above),local,scope.box):undefined
    const result=solve(plan,local,{...scope,db},partition,profile,proofFor,divider)
    for(const wire of result.tracks){
     tracks.push(wire)
     wire.path.slice(1).forEach((b,k)=>occupied.push({a:wire.path[k],b,r:r.widthMil/2,layer:r.layer,net:wire.net}))
    }
   }
   return {tracks,shiftMil:steps*r.pitchMil}
  }catch(e){
   if(!(e instanceof NoInnerPath)||e.bound||e.blockedDescending)throw e
   last=e
  }
 }
 throw last
}
// Locate each pair of groups' closest new copper for manual inspection.
// Paths have already passed exact segment clearance, so closest points
// include at least one segment end (also true of parallel segments).
export function innerBoundaries(groups,jobs,width){
 const edges=groups.map(g=>jobs.filter(t=>g.nets.includes(t.net)).flatMap(t=>t.path.slice(1)
  .map((b,i)=>({a:t.path[i],b,net:t.net,part:i,layer:t.layer}))))
 const project=(p,{a,b})=>{
  const x=b[0]-a[0],y=b[1]-a[1]
  const k=Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y)))
  return [a[0]+x*k,a[1]+y*k]
 }
 const result=[]
 for(let i=0;i<groups.length;i++)for(let j=i+1;j<groups.length;j++){
  let best=Infinity,left,right
  for(const a of edges[i])for(const b of edges[j]){
   if(a.layer!==b.layer)continue
   const d=lineDistance(a.a,a.b,b.a,b.b)
   if(d<best){best=d;left=a;right=b}
  }
  check(Number.isFinite(best)&&best-width>=4-1e-6,'组间走线间距不符')
  const pairs=[left.a,left.b].map(p=>[p,project(p,right)]).concat([right.a,right.b].map(p=>[project(p,left),p]))
  const points=pairs.find(([a,b])=>near(dist(a,b),best))
  check(points,'未定位到组间最小净距')
  result.push({groups:[groups[i].group,groups[j].group],nets:[left.net,right.net],parts:[left.part,right.part],
   points:points.map(fixed),gapMil:round(best-width),...(left.layer===undefined?{}:{layer:left.layer})})
 }
 return result
}
// Shared by the preview and the independent import check. Fixed anchors
// cannot move during rerouting, and new copper must reach their centres.
export function blockedAnchors(anchors,zones,widthMil){
 const radius=12+widthMil/2
 return anchors.filter(({ends})=>ends.some(([x,y])=>zones.some(([a,b,c,d])=>
  Math.hypot(Math.max(a-x,x-c,0),Math.max(b-y,y-d,0))<radius-1e-6))).map(t=>t.net)
}
// Compare against a second solve on the very same missing-line board.
// This never consults removed routing or a previous design file.
export function zoneReview(jobs,baseline,avoid,widthMil){
 const old=new Map(baseline.map(t=>[t.net,t.path]))
 check(old.size===jobs.length&&jobs.every(t=>old.has(t.net)),'避让对照缺少原始网络')
 const previous=jobs.filter(t=>!eq(t.path,old.get(t.net))).map(t=>({net:t.net,path:old.get(t.net)}))
 const zones=avoid.map(([x,y,X,Y])=>{
  const corners=[[x,y],[X,y],[X,Y],[x,Y]]
  let best=Infinity,net,part
  for(const t of jobs)for(let k=0;k<t.path.length-1;k++){
   const a=t.path[k],b=t.path[k+1]
   check(![a,b].some(([u,v])=>u>=x&&u<=X&&v>=y&&v<=Y),'避让区内有新线')
   for(const [i,c] of corners.entries()){
    const gap=lineDistance(a,b,c,corners[(i+1)%4])-widthMil/2
    if(gap<best){best=gap;net=t.net;part=k}
   }
  }
  check(Number.isFinite(best)&&best>=12-1e-6,'避让净距不足')
  return {net,part,gapMil:round(best)}
 })
 return {previous,zones}
}
// With an explicit manual zone, first try to keep the user's unboxed
// preview intact outside a small edit. Proposals never modify the original
// solve. Any rejected proposal can fall back to the normal bundle search.
export function slideInnerTracks(base,zones,r,scope){
 if(!zones.length)return
 const touched=new Map()
 for(const {routed} of zoneImpact(base,[],zones,r.widthMil))for(const {net,parts} of routed){
  if(!touched.has(net))touched.set(net,new Set())
  for(const part of parts)touched.get(net).add(part)
 }
 if(touched.size>4)return
 const tracks=base.slice(),fixed=fixedCopper(scope,r.layer)
 const radius=r.widthMil/2
 for(const [net,parts] of touched){
  const slot=tracks.findIndex(t=>t.net===net),wire=tracks[slot]
  const others=tracks.filter(t=>t.net!==net).flatMap(t=>t.path.slice(1).map((b,i)=>({a:t.path[i],b,r:radius})))
  const guards=fixed.filter(t=>t.net!==net).concat(others)
  let best,first,slack=-Infinity,budget=48
  for(const {index,amount,spare,moved} of slideChoices(wire.path,[...parts],zones,r.widthMil)){
   if(--budget<0||best&&amount>first+8)break
   // Among nearby moves, prefer the one with more clearance left over
   // on both sides. No part of this score relaxes a hard constraint.
   let margin=spare
   for(let i=0;i<3&&margin>=-1e-6;i++){
    const a=moved[i],b=moved[i+1]
    for(const g of guards){
     margin=Math.min(margin,lineDistance(a,b,g.a,g.b)-radius-g.r-innerGap)
     if(margin< -1e-6)break
    }
   }
   if(margin< -1e-6||margin<=slack+1e-8)continue
   const path=wire.path.slice()
   path[index]=moved[1];path[index+1]=moved[2]
   const trial={...wire,path}
   if(round(total(trial))!==round(total(wire)))continue
   try{innerClearance([trial],r.layer,r,scope)}catch{continue}
   first??=amount;best=trial;slack=margin
  }
  if(!best)return
  tracks[slot]=best
 }
 try{innerClearance(tracks,r.layer,r,scope)}catch{return}
 return tracks
}

function innerPolicy(plan,multi){
 return {stepMil:1,widthMil:plan.rules.width,layer:plan.layer,marginMil:multi?240:170,
  padGapMil:4.15,clearanceMil:4.05,edgeMil:12,toleranceMil:5,pitchMil:12}
}
function innerScope(plans,avoid){
 check(Array.isArray(avoid)&&avoid.length<=4,'最多四个避让区')
 const plan=plans[0],multi=plans.length>1
 const {s,lane,rules,from,to,layer}=plan
 check(plans.every(t=>t.layer===layer&&t.rules.width===rules.width&&t.rules.family===rules.family&&
  t.lane.channel===lane.channel&&t.from===from&&t.to===to),'联合布线需要相同通道、器件、内层、线宽和等长分组')
 const r=innerPolicy(plan,multi)
 const partial=groupRoster(plans)
 if(partial)check(sameInnerControl(s.rats,s.rats,partial.byGroup),'请核实缺线的原生飞线、坐标和长度')
 const all=plans.flatMap(t=>t.links)
 const scope=corridor({s,links:all},r,avoid),[x,y,X,Y]=scope.box
 check(avoid.every(([a,b,c,d])=>a>=x&&b>=y&&c<=X&&d<=Y),'避让框超出布线窗口')
 const blocked=blockedAnchors(all.map(t=>({net:t.net,ends:[t.at,t.pad.center]})),avoid,r.widthMil)
 check(!blocked.length,'避让框过于靠近固定端点，请调整后重试 '+blocked.join('、'))
 return {r,scope,all,multi,partial}
}
// Alternate-layer permission is a per-net decision, restricted to one
// additional activated internal signal layer. All participating vias and
// DIMM contacts have already been verified as plated through connections.
function guidedWindows(plans,scope,r,avoid,table,reference){
 const guide=table?.corridors
 const windows=new Map([[r.layer,scope]])
 if(table?.referencePolicy==='full-width')check(reference!==undefined,'全宽试算需要指定共同相邻的参考铜层')
 if(!guide)return {windows}
 const links=plans.flatMap(t=>t.links),s=plans[0].s
 const assigned=checkCorridors(guide,links)
 check(guide.layer===r.layer&&guide.widthMil===r.widthMil,'走廊起始层或线宽与原板不符')
 check(!assigned.size||reference===undefined||table.referencePolicy==='full-width','跨层通道需逐层检查参考铜，不能套用单层投影')
 const open=(plan,local)=>{
  const layer=local.layer
  check(s.b.layers.get(layer)==='SIGNAL'&&s.b.layerUse.get(layer)===true&&!s.b.lockedLayers.has(layer)&&
    s.layers.has(layer)&&s.b.shapes.some(t=>t.type==='LINE'&&t.layer===layer),'未核实备用内层的启用状态、走线或光绘')
  return corridor(plan,local,avoid)
 }
 for(const layer of new Set(assigned.values()))windows.set(layer,open({s,links},{...r,layer}))
 return {windows,assigned,open}
}
function boardClearance(tracks,r,{windows,assigned}){
 if(!assigned?.size)return {gaps:innerClearance(tracks,r.layer,r,windows.get(r.layer))}
 const layers=[]
 for(const [layer,window] of windows){
  const list=tracks.filter(t=>(assigned.get(t.net)??r.layer)===layer)
  const gaps=innerClearance(list,layer,{...r,layer},window)
  layers.push({layer,nets:list.length,lines:list.reduce((sum,t)=>sum+t.path.length-1,0),gaps})
 }
 const min=key=>Math.min(...layers.map(row=>row.gaps[key]).filter(Number.isFinite))
 const gaps={toExistingMil:min('toExistingMil'),betweenMil:min('betweenMil')}
 check(Number.isFinite(gaps.toExistingMil)&&Number.isFinite(gaps.betweenMil),'跨层间距证据不完整')
 return {gaps,layers}
}
function guideSearch(regions,r,scope,targets,guide,open){
 const proof=fixedWindowCheck(scope,regions)
 function bank({plan,local,scope:area,above}){
  const {db,box}=area
  const next=regions.find(t=>t.plan===above)
  const profile=turnProfile(plan,db,local)
  const partition=above?innerPartition(plan,above,local,box)??
   turnPartition(plan,above,profile,turnProfile(above,next.scope.db,r),local,box):undefined
  const a=launchBand(plan,db,local),b=above?launchBand(above,next.scope.db,r):undefined
  return solve(plan,local,area,partition,profile,proof,a?byteBarrier(a,b,local,box):undefined).tracks
 }
 return guidedBundle(regions,r,scope,guide,{window:open,bank,targets,snap:snapStart,clear:innerClearance})
}
export function innerPlan(src,data,sch,avoid,table,referenceLayer){
 if(avoid===undefined)avoid=table?.corridors?.avoid??[]
 check(!table?.corridors||eq(avoid,table.corridors.avoid??[]),'避让框与走廊预览不符，请先用新约束重新试算')
 return solveSet(study(src,data,sch,table),sch,avoid,table,referenceLayer)
}
function solveSet(plans,sch,avoid,table,referenceLayer){
 const {s,layer}=plans[0]
 const {r,scope,multi,partial}=innerScope(plans,avoid)
 const ordered=plans.toSorted((a,b)=>mid(a.links.map(t=>t.pad.center[1]))-mid(b.links.map(t=>t.pad.center[1])))
 const targets=new Map()
 const regions=ordered.map((t,i)=>{
  const above=ordered[i+1],local={...r,targetMil:t.timing.targetMil,marginMil:above&&!t.partial?240:170}
  for(const link of t.links)targets.set(link.net,t.timing.targetMil)
  return {plan:t,above,local,scope:multi?corridor(t,local,avoid):scope}
 })
 const view=guidedWindows(plans,scope,r,avoid,table,referenceLayer)
 const findBundle=(groups,shared)=>table?.corridors?
  guideSearch(groups,r,shared,targets,table.corridors,view.open):solveBundle(groups,r,shared)
 // The same independent solve also supplies the before/after overlay.
 // Strip only manual rectangles, never an editor guard or fixed copper.
 let result,base,compared=false
 const baseline=()=>{
  if(compared)return base
  compared=true
  const withoutZones=area=>({...area,db:{...area.db,guards:area.db.guards.filter(t=>!t.manual)}})
  const shared=withoutZones(scope)
  try{
   const normal=findBundle(regions.map(t=>({...t,scope:withoutZones(t.scope)})),shared)
   innerClearance(normal.tracks,layer,{...r,targets},shared)
   base=normal
  }catch(e){
   if(!(e instanceof NoInnerPath))throw e
  }
  return base
 }
 if(avoid.length&&partial?.byGroup&&baseline()){
  const kept=slideInnerTracks(base.tracks,avoid,{...r,targets},scope)
  if(kept)result={...base,tracks:kept}
 }
 try{result??=findBundle(regions,scope)}
 catch(e){
  if(partial&&e instanceof NoInnerPath&&e.lengthMiss&&(!multi||e.bound)){
   // This separate read-only probe can never authorize a route. Keep the
   // original refusal even if no diagnostic can be extracted.
   try{
    const affected=regions.find(t=>t.plan.links.some(link=>link.net===e.lengthMiss.net))
    if(affected)e.detour=detourReview(affected.plan,affected.scope,affected.local,e.lengthMiss)
    if(e.detour&&e.bound){
     e.detour.bound=e.bound
     if(multi)e.detour.bundle={byGroup:partial.byGroup,window:scope.box}
      const link=affected.plan.links.find(t=>t.net===e.detour.net)
      const reduced=retainedBound(link,affected.local,scope,affected.plan.partial.retained,e.detour.probes)
      if(reduced)e.detour.reduced=reduced
    }
   }
   catch(reason){e.diagnosticFailure=reason.message}
  }
  throw e
 }
 if(result.automatic){
  // Re-solve with the explicit assignment. Only this second pass can
  // supply a preview, a ticket or copper. Recovery needs no heuristic.
  const {guide,decision}=result.automatic
  check(table?.corridors?.autoSlot&&!guide.autoSlot,'窄口分流未能展开为明确约束')
  const review=solveSet(plans,sch,avoid,{...table,corridors:guide},referenceLayer)
  return {...review,decision}
 }
 if(table?.precisionMil!==undefined){
  const corrected=new Map()
  for(const [id,window] of view.windows){
   const members=result.tracks.filter(t=>(view.assigned?.get(t.net)??layer)===id)
   const out=trimLengths(members,{...r,layer:id,targets},window,table.precisionMil,innerClearance)
   for(const t of out)corrected.set(t.net,t)
  }
  result={...result,tracks:result.tracks.map(t=>corrected.get(t.net))}
 }
 const {shiftMil}=result
 const tuned=table?.referencePolicy==='full-width'?
  guideWidth(result.tracks,{...r,targets},view,s,referenceLayer,innerClearance):
  referenceLayer===undefined?result:
  guidePlane(result.tracks,{...r,targets},scope,s,referenceLayer,innerClearance)
 return finishSet(plans,sch,avoid,table,{r,scope,multi,partial,view,tuned,targets,shiftMil,baseline})
}
function finishSet(plans,sch,avoid,table,{r,scope,multi,partial,view,tuned,targets,shiftMil,baseline}){
 const plan=plans[0],{s,from,to,layer}=plan,[x,y,X,Y]=scope.box
 const {tracks,reference}=tuned
 const measured=boardClearance(tracks,{...r,targets},view),{gaps}=measured
 const {candidate,jobs,hash}=insert(s.b,{...r,assigned:view.assigned},tracks)
 for(const j of jobs){
  const t=tracks.find(t=>t.net===j.net),a=t.link
  Object.assign(j,{source:a.source,dest:a.dest,via:a.drill.id,viaDiameter:a.drill.r*2,padDiameter:a.pad.r*2,
   beforeMil:round(leadLength(a)),lengthMil:round(total(t)),jogs:t.jogs,fanout:a.path,...(a.fork?{fork:a.fork}:{})})
 }
 const groups=plans.map(({lane,strobe,timing,risk,rules,partial})=>{
  const members=jobs.filter(t=>lane.data.includes(t.net)),lengths=members.map(t=>t.lengthMil)
  return {group:lane.channel+'/'+lane.index,nets:lane.data,strobe,timing,risk,rules,
   lines:members.reduce((n,t)=>n+t.added.length,0),spreadMil:partial?partialSpread(partial,members):round(Math.max(...lengths)-Math.min(...lengths))}
 })
 const risk=Object.fromEntries(Object.keys(plan.risk).map(k=>[k,plans.some(t=>t.risk[k])]))
 const transitions=plans.flatMap(t=>t.rules.transitions??[])
 const tails=plans.flatMap(t=>t.tails)
 const forks=jobs.filter(t=>t.fork).map(t=>({net:t.net,via:t.via,...t.fork}))
 const viaPads=jobs.filter(t=>t.fanout.length===1).map(t=>({net:t.net,pin:t.source,via:t.via}))
 const mounts=scope.contacts.filter(t=>t.kind).map(({id,kind,slot,r})=>({id,kind,slot,radiusMil:round(r)}))
 const contours=[...view.windows].flatMap(([id,area])=>area.db.guards
  .filter(g=>g.contour&&g.left<=X&&g.right>=x&&g.low<=Y&&g.high>=y)
  .map(g=>({id:g.id,kind:g.reason,path:g.vertices,paddingMil:g.padding,clearanceMil:r.edgeMil,
   ...(view.assigned?.size?{layer:id}:{})})))
 const report={type:'route-inner-bank',status:'HOLD',source:s.b.digest,sheets:sch.digest,hash,avoid,
  ...(table?{targets:structuredClone(table)}:{}),
  ...(measured.layers?{routingLayers:measured.layers}:{}),
  ...(reference?{reference}:{}),
  ...(viaPads.length?{viaPads}:{}),
  ...(forks.length?{forks}:{}),
  ...(tails.length?{tails}:{}),
  ...(contours.length?{contours}:{}),
  ...(mounts.length?{mounts}:{}),
  ...(transitions.length?{transitions}:{}),
  box:scope.box,group:groups.map(t=>t.group).join(' + '),from,to,layer,widthMil:r.widthMil,
  ...(multi?{groups,...(shiftMil?{shiftMil}:{}),boundaries:innerBoundaries(groups,jobs,r.widthMil)}:{strobe:plan.strobe,timing:plan.timing,rules}),risk,toleranceMil:r.toleranceMil,
  ...(partial?{partial}:{}),
  gaps,spreadMil:Math.max(...groups.map(t=>t.spreadMil)),
  lines:jobs.reduce((v,j)=>v+j.added.length,0),vias:0,jobs}
 const visible=q=>Math.max(q.a[0],q.b[0])+q.r>=x&&Math.min(q.a[0],q.b[0])-q.r<=X&&
  Math.max(q.a[1],q.b[1])+q.r>=y&&Math.min(q.a[1],q.b[1])-q.r<=Y
 const context=view.assigned?.size?[...view.windows].flatMap(([id,area])=>area.db.shapes
  .filter(q=>q.via||q.layer===id).concat(area.contacts).filter(visible)
  .map(q=>[...q.a,...q.b,2*q.r,plans.some(t=>t.lane.strobe.includes(q.net)),null,id])):
  scope.db.shapes.filter(q=>q.via||q.layer===layer).concat(scope.contacts).filter(visible)
  .map(q=>[...q.a,...q.b,2*q.r,plans.some(t=>t.lane.strobe.includes(q.net)),
   ...(partial?.retained.some(t=>t.net===q.net)?[q.net]:[])])
 let review
 if(avoid.length&&!table?.corridors)review=baseline?.()?zoneReview(jobs,baseline().tracks,avoid,r.widthMil):{unavailable:true}
 innerLengths(report)
 return {report,candidate,context,review}
}

// One capture, two channel searches, one board mutation. The first
// channel remains only an in-memory obstacle until both pass.
function overlay(plans,bank){
 const planned=bank.jobs.flatMap(t=>t.added.map((id,i)=>({
  id,net:t.net,type:'LINE',layer:t.layer??bank.layer,a:t.path[i],b:t.path[i+1],r:bank.widthMil/2
 })))
 check(planned.length===bank.lines,'待合并走线段数不符')
 const s={...plans[0].s,planned}
 return plans.map(p=>({...p,s}))
}
function combineSets(b,sch,table,banks){
 const [a,z]=banks
 const widths=new Map(),assigned=new Map(),jobs=[]
 check(banks.length===2&&a.layer!==z.layer&&a.from===z.from&&
  banks.every((t,i)=>t.status==='HOLD'&&t.source===b.digest&&t.sheets===sch.digest&&t.jobs.length===64&&
    eq(t.targets,table.channels[i])&&eq(t.avoid,t.targets.corridors?.avoid??[])),'双通道板图、分层或目标不符')
 for(const v of banks)for(const j of v.jobs){
  widths.set(j.net,v.widthMil)
  assigned.set(j.net,j.layer??v.layer)
  jobs.push({...j,layer:j.layer??v.layer})
 }
 check(widths.size===128,'双通道网名不唯一')
 if(a.reference){
  const {order}=routingStack(b)
  for(const layer of new Set(assigned.values()))planeChoice(order,layer,a.reference.layer)
 }
 const spacing=crossSpacing(a,z)
 const {candidate,hash,jobs:placed}=insert(b,{widths,assigned},jobs)
 const index=new Map(jobs.map(t=>[t.net,t]))
 for(const t of placed){
  const j=index.get(t.net)
  check(t.layer===j.layer&&eq(t.added,j.added)&&eq(t.path,j.path),'合并后线段或分层不一致')
 }
 const report={type:'route-inner-pair',status:'HOLD',source:b.digest,sheets:sch.digest,hash,banks,
  targets:structuredClone(table),lines:a.lines+z.lines,spacing,vias:0}
 return {report,candidate,jobs}
}
// First finish both channels, including the alternate exits. Only then
// improve the common projection, holding the opposite bank out of every
// swept candidate. Otherwise a local change on A can close an exit on B.
function improveBoth(sets,sch,table,reference,log,base){
 const b=sets[0][0].s.b
 const channels=base.report.targets.channels.map(t=>({...t,referencePolicy:'full-width'}))
 const blocks=[],gap=base.report.spacing.gapMil
 for(const [i,set] of sets.entries()){
  const other=i?blocks[0].report:base.report.banks[1]
  const current=i?overlay(set,other):set
  const entry=base.blocks[i],prior=entry.report,request=channels[i]
  log('按相邻层全宽投影复核通道 '+prior.group[0]+'，保留另一通道的路径和净距')
  const {tracks,targets}=restoreInnerTracks(current,prior)
  const {r,scope,multi,partial}=innerScope(current,prior.avoid)
  const view=guidedWindows(current,scope,r,prior.avoid,request,reference)
  const reserved=gap===null?[]:overlay(set,other)[0].s.planned
  const tuned=guideWidth(tracks,{...r,targets,reserved,crossGap:gap},view,current[0].s,reference,innerClearance)
  const {report,context,review}=finishSet(current,sch,prior.avoid,request,
   {r,scope,multi,partial,view,tuned,targets,shiftMil:prior.shiftMil})
  check(report.lines===prior.lines&&report.jobs.every(j=>{
   const before=prior.jobs.find(t=>t.net===j.net)
   // New segment IDs are derived from their coordinates. They must
   // change precisely where one of the two endpoints was shifted.
   return before&&before.layer===j.layer&&before.lengthMil===j.lengthMil&&before.added.length===j.added.length&&
    j.added.every((id,i)=>(before.added[i]===id)===(eq(before.path[i],j.path[i])&&eq(before.path[i+1],j.path[i+1])))
  }),'投影试调的层、长度、段数或线段编号与移动位置不符')
  blocks.push({report,context,review,...(entry.decision?{decision:entry.decision}:{})})
 }
 const result=combineSets(b,sch,{source:table.source,channels},blocks.map(t=>t.report))
 check(gap===null?result.report.spacing.gapMil===null:result.report.spacing.gapMil>=gap,
  '投影优化降低了跨通道最小净距')
 return {report:result.report,candidate:result.candidate,blocks}
}
export function innerPairPlan(src,data,sch,table,reference,log=()=>{}){
 const sets=studySets(src,data,sch,table,true)
 check(reference===undefined||Number.isInteger(reference),'联合试算的参考层不符')
 if(table.channels[0].referencePolicy==='full-width'){
  check(Number.isInteger(reference)&&table.channels.every(t=>t.referencePolicy==='full-width'),'全宽试算需要同一相邻铜层')
  const basis={source:table.source,channels:table.channels.map(({referencePolicy,...t})=>t)}
  const base=routeChannels(sets,sch,basis,reference,log)
  return improveBoth(sets,sch,table,reference,log,base)
 }
 return routeChannels(sets,sch,table,reference,log)
}
function routeChannels(sets,sch,table,reference,log){
 const b=sets[0][0].s.b,blocks=[]
 for(const [i,set] of sets.entries()){
  log('同一份断线板图 · 求解通道 '+set[0].lane.channel)
  const current=i?overlay(set,blocks[0].report):set
  const t=table.channels[i],layer=i?undefined:reference
  const {report,context,review,decision}=solveSet(current,sch,t.corridors?.avoid??[],t,layer)
  if(decision)log('窄口需 '+decision.demand+' 条线，只能容纳 '+decision.capacity+' 条。建议将 '+decision.net+' 分流至 ID '+decision.layer)
  blocks.push({report,context,review,...(decision?{decision}:{})})
 }
 const resolved=blocks.some(v=>v.decision)?{...table,channels:blocks.map(v=>v.report.targets)}:table
 const {report,candidate}=combineSets(b,sch,resolved,blocks.map(v=>v.report))
 return {report,candidate,blocks}
}
export function innerPairTicket(v){
 check(v?.type==='route-inner-pair'&&v.status==='HOLD'&&v.banks.length===2,'需要同时试算的两组完整补线')
 return {action:v.type,sha256:v.source,sheets:v.sheets,candidate:v.hash,copyOnly:true,
  plans:structuredClone(v.banks.map(innerTicket)),reviewedSpacing:structuredClone(v.spacing)}
}

export function checkPairTicket(request,report){
 check(eq(request,innerPairTicket(report)),'联合候选、通道顺序、端点确认或跨通道间距变化，请重新预览')
}
export function innerTicket(report){
 return {action:'route-inner-bank',sha256:report.source,sheets:report.sheets,group:report.group,
  ...(report.targets?{targets:structuredClone(report.targets)}:{}),
  ...(report.targets?.corridors?{reviewedCorridors:{candidate:report.hash,layers:structuredClone(report.routingLayers??[])}}:{}),
  ...(report.reference?{reviewedPlane:{layer:report.reference.layer,candidate:report.hash,changed:report.reference.changed}}:{}),
  ...(report.tails?.length?{reviewedTails:structuredClone(report.tails)}:{}),
  ...(report.forks?.length?{reviewedForks:structuredClone(report.forks)}:{}),
  ...(report.viaPads?.length?{reviewedViaPads:structuredClone(report.viaPads)}:{}),
  ...(report.partial?{reviewedSubset:structuredClone(report.partial)}:{}),
  ...(report.transitions?.length?{reviewedWidths:structuredClone(report.transitions)}:{}),
  avoid:report.avoid,confirmFixedEndpoints:true,acknowledgeTiming:true}
}
export function checkInnerTicket(request,report){
 check(eq(request,innerTicket(report)),'请求需要对应的板图、图纸、内存组、保留线路、过孔处线宽变化及人工确认')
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
function sections(text,viaChecked=false){
 const stream=plotStream(text).commands,other=[],pour=[]
 // The matrix verifier independently matches every flash on each layer.
 const raw=viaChecked?stream.replace(/G04 Via Start\*[\s\S]*?G04 Via End\*/,''):stream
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
export function compareRoutePlots(start,end,done,added,layer,comparePours,matrix=false){
 check(eq(start.origin,end.origin)&&eq([...start.layers.keys()],[...end.layers.keys()]),'制版原点或图层变化')
 const checked=new Set(['FlyingProbeTesting.json'])
 const byId=layer instanceof Map
 if(byId)check(!matrix&&layer.size===added.length&&added.every(k=>layer.has(k)&&start.layers.has(layer.get(k))),
   '光绘缺少指定的新增走线层')
 if(matrix){
  for(const n of ['Drill_PTH_Through.DRL','Drill_PTH_Through_Via.DRL','Gerber_DrillDrawingLayer.GDD'])checked.add(n)
  check(added.every(k=>[1,2].includes(done.items.get(k)?.layer)),'矩阵只能新增外层走线')
 }
 const fixed=s=>fileDigests(new Map([...s.files].filter(([n])=>!/^Gerber_.*\.(GTL|GBL|G\d+)$/.test(n)&&!checked.has(n))),true)
 check(eq(fixed(start),fixed(end)),'钻孔、阻焊、钢网或其他制版文件变化')
 compareProbe(start.files.get('FlyingProbeTesting.json'),end.files.get('FlyingProbeTesting.json'),[start.rats.length,end.rats.length])
 const offset=p=>p.map((v,i)=>v-end.origin[i])
 const changed=[],counts=[]
 for(const [id,plot] of start.layers){
  const right=end.layers.get(id),a=sections(plot,matrix),z=sections(right,matrix)
  check(a.other===z.other,'非走线和铺铜光绘变化 '+id)
  if(a.fill!==z.fill)changed.push(id)
  const expected=(byId?added.filter(k=>layer.get(k)===id):
    matrix?added.filter(k=>done.items.get(k).layer===id):id===layer?added:[]).map(key=>{
   const t=done.items.get(key)
   check(t.type==='LINE'&&t.layer===id,'新增走线层不匹配')
   return {a:offset(t.a),b:offset(t.b),width:2*t.r}
  })
  const count=start.b.shapes.filter(q=>q.layer===id&&q.type==='LINE').length
  // The exporter omits the entire track section for a pour-only plane.
  // Keep checking every non-track instruction and reject a one-sided loss.
  const read=(text,n)=>!n&&!/G04 Track (Start|End)\*/.test(text)?[]:drawnTracks(text)
  const original=read(plot,count),current=read(right,count+expected.length)
  check(original.length===count,'原有走线光绘计数不一致')
  counts.push({layer:id,existing:original.length,added:matchTracks(original,current,expected)})
 }
 if(matrix||byId)check(counts.reduce((n,t)=>n+t.added,0)===added.length,'制版文件缺少新增走线')
 const allowed=byId?new Set(layer.values()):new Set([layer])
 if(comparePours)check(changed.every(id=>allowed.has(id)),'与只重铺对照相比，非布线层铺铜也发生变化 '+changed.join('、'))
 return {changed,counts}
}
// Reconstruct the checks from the native input. A self-consistent report
// with an altered target, a different pin or a shortened fanout must fail.
export function restoreInnerTracks(plans,v){
 const groups=v.groups??[v],root=plans[0]
 check(v.type==='route-inner-bank'&&v.vias===0&&groups.length===plans.length&&
  v.from===root.from&&v.to===root.to&&v.layer===root.layer&&v.widthMil===root.rules.width,
  '布线器件、线层或线宽与工程不符')
 check(eq(v.partial,groupRoster(plans))&&eq(v.transitions??[],plans.flatMap(t=>t.rules.transitions??[])),
  '同组保留走线或过孔处的线宽变化记录与原板不符')
 const risks=Object.fromEntries(Object.keys(root.risk).map(k=>[k,plans.some(t=>t.risk[k])]))
 check(eq(risks,v.risk),'复核提示与原板不符')
 const links=new Map(),targets=new Map()
 for(const [i,plan] of plans.entries()){
  const {lane,strobe,timing,rules,risk}=plan,g=groups[i]
  check(g.group===lane.channel+'/'+lane.index&&eq(g.strobe,strobe)&&eq(g.timing,timing)&&
   eq(g.rules,rules)&&eq(g.risk,risk),'字节组、选通对、推算目标或专用规则与原板不符')
  if(v.groups){
   const count=v.jobs.filter(t=>lane.data.includes(t.net)).reduce((n,j)=>n+j.added.length,0)
   check(eq(g.nets,lane.data)&&g.lines===count,'字节组网络或新增线段数量不符')
  }
  for(const link of plan.links){
   links.set(link.net,link)
   targets.set(link.net,timing.targetMil)
  }
 }
 innerLengths(v)
 check(links.size===v.jobs.length,'补线数量与原板不符')
 const tracks=v.jobs.map(t=>{
  const link=links.get(t.net)
  check(link&&t.source===link.source&&t.dest===link.dest&&t.via===link.drill.id&&
   t.viaDiameter===link.drill.r*2&&t.padDiameter===link.pad.r*2&&eq(t.fanout,link.path)&&eq(t.fork,link.fork),
   '原有扇出、引脚或过孔不符 '+t.net)
  const track={...t,link}
  if(v.targets?.precisionMil!==undefined)check(Math.abs(total(track)-targets.get(t.net))<=v.targets.precisionMil,
   '坐标复算超出指定精调偏差 '+t.net)
  check(t.beforeMil===round(leadLength(link))&&t.lengthMil===round(total(track))&&
   t.added.length===t.path.length-1,'原有扇出或补线长度不符 '+t.net)
  return track
 })
 return {tracks,targets}
}
function checkSet(plans,v,z){
 const {b}=plans[0].s
 const {tracks,targets}=restoreInnerTracks(plans,v)
 check(eq(v.tails??[],plans.flatMap(t=>t.tails)),'孔内选通线记录与原始连接不符')
 check(eq(v.forks??[],v.jobs.filter(t=>t.fork).map(t=>({net:t.net,via:t.via,...t.fork}))),
  '扇出分支清单与原始连接不符')
 check(eq(v.viaPads??[],v.jobs.filter(t=>t.fanout.length===1).map(t=>({net:t.net,pin:t.source,via:t.via}))),
  '盘中孔复核清单与原始连接不符')
 const {r,scope}=innerScope(plans,v.avoid)
 const view=guidedWindows(plans,scope,r,v.avoid,v.targets,v.reference)
 const measured=boardClearance(tracks,{...r,targets},view)
 check(eq(v.box,scope.box)&&eq(v.gaps,measured.gaps)&&eq(v.routingLayers,measured.layers),'布线范围、层或间距复算不符')
 check(v.jobs.every(j=>j.layer===view.assigned?.get(j.net)),'线路分层与指定通道不符')
 check(eq(v.boundaries,v.groups?innerBoundaries(v.groups,v.jobs,r.widthMil):undefined),'组间边界与复检走线不符')
 const emitted=insert(b,{layer:v.layer,widthMil:v.widthMil,assigned:view.assigned},v.jobs)
 check(emitted.hash===v.hash&&eq(emitted.jobs,v.jobs.map(({net,added,path,layer})=>({net,added,path,...(layer===undefined?{}:{layer})}))),'候选与原板间出现规划外改动')
 if(v.targets?.referencePolicy==='full-width')verifyWidth(v.reference,tracks,{...r,targets},view,plans[0].s,innerClearance)
 else if(v.reference)verifyPlaneGuide(v.reference,tracks,{...r,targets},scope,z,innerClearance)
 return emitted.candidate
}

export function verifyInner(src,data,sch,plan,control,rebuild){
 const {report:v,candidate}=plan
 const plans=study(src,data,sch,v.targets)
 const z=verifiedCopperSnapshot(parseBoard(rebuild.isolated),rebuild.last)
 check(checkSet(plans,v,z)===candidate,'候选与原板间出现规划外改动')
 return verifyBoard(src,data,sch,plan,control,rebuild,z,plans[0],v.jobs)
}

export function verifyInnerPair(src,data,sch,plan,control,rebuild){
 const {report:v,candidate}=plan
 check(v?.type==='route-inner-pair'&&v.banks?.length===2&&(v.banks[1].targets?.referencePolicy==='full-width'?
  v.banks[0].reference?.layer===v.banks[1].reference?.layer:!v.banks[1].reference),'双通道复检需要完整联合方案')
 const [first,next]=studySets(src,data,sch,v.targets,true),a=first[0]
 const z=verifiedCopperSnapshot(parseBoard(rebuild.isolated),rebuild.last)
 checkSet(first,v.banks[0],z)
 checkSet(overlay(next,v.banks[0]),v.banks[1],z)
 const full=combineSets(a.s.b,sch,v.targets,v.banks)
 check(eq(full.report,v)&&full.candidate===candidate,'合并候选或间距不一致')
 const paired=jointGroups(v.targets,a.s.b.digest,full.jobs.map(t=>t.net))
 return verifyBoard(src,data,sch,plan,control,rebuild,z,a,full.jobs,paired)
}

function verifyBoard(src,data,sch,{report:v,candidate},control,rebuild,z,{s:a,map,lens},jobs,paired){
 const {raw,saved,isolated,last}=rebuild,{b}=a
 const nets=jobs.map(t=>t.net),add=jobs.flatMap(t=>t.added)
 const seen=new Set(add)
 check(v.source===b.digest&&v.sheets===sch.digest&&v.hash===sha(candidate)&&seen.size===v.lines&&seen.size===add.length,'复检输入不符')
 const ref=openCopperSnapshot(parseBoard(control.isolated),control.last,nets)
 const byGroup=v.partial?.byGroup
 const sameControl=next=>paired?sameJointControl(next,a.rats,paired):sameInnerControl(next,a.rats,byGroup)
 const baseline=paired?isolateOpenArray(src,control.saved,control.raw,a.rats):
   isolateOpenByte(src,control.saved,control.raw,a.rats,byGroup)
 if(paired)check([control.raw.value.before,control.raw.value.after].every(d=>sameControl(d.ratlines)),
  '联合重铺对照组缺少原有断点')
 const final=isolatePours(candidate,saved,raw,true,true,true)
 check(baseline.candidate===control.isolated&&final.candidate===isolated&&sameControl(ref.rats),'重铺缓存或对照飞线不符')
 const sessions=[data.net.value.target,control.raw.value.target,control.last.net.value.target,raw.value.target,last.net.value.target].map(t=>t.parentProjectUuid)
 check(sessions.every(Boolean)&&new Set(sessions).size===5,'要求五次独立会话')
 check(eq(data.lines.value.shapes,control.last.lines.value.shapes),'对照组已经改变原有走线')
 const stages=({value:{target,before,after}})=>[before,after].map(v=>inspected({ok:true,value:{action:'inspect',target,before:v}},target))
 const controlFindings=stableFindings(a.rows)
 for(const stage of [...stages(control.raw),ref])check(eq(controlFindings,stableFindings(stage.rows)),'只重铺对照组报错变化')
 const expected=a.rows.filter(e=>e.errorType!=='Connection Error')
 check(sameControl(a.rats)&&a.rats.length===nets.length&&
  a.rows.length===expected.length+2*nets.length,'缺线端点或待补的网络数量不符')
 const lines=last.lines.value.shapes,positions=new Map(lines.map(([id],i)=>[id,i]))
 const change=new Map(data.lines.value.shapes.map(([id],i)=>[id,positions.get(id)-i]))
 check([...change.values()].every(n=>n>=0&&n<=add.length)&&eq(data.lines.value.shapes,lines.filter(t=>!seen.has(t[0]))),'原有走线被改动')
 const [pre,post]=stages(raw),stale=oldFillConflict(b,new Map(add.map(id=>[id,'Track'])))
 for(const q of [pre,post,z]){
  const rows=q===pre?q.rows.filter(t=>!stale(t)):q.rows
  check(!q.rats.length&&eq(stableFindings(expected),innerFindings(rows,expected,change)),'新增违规或原有错误无法对应')
 }
 const fmt=(p,b,d)=>formatData(p,b,d.fmt).problems.map(({offset,...t})=>t)
 const base=fmt(src,b,data)
 const strip=({projectId,...rest})=>rest
 const scan=(p,d)=>{const {project,...fields}=schematicCheck(p,d,sch);return fields}
 const first=scan(src,data)
 for(const [s,stage] of [[ref,control],[z,rebuild]]){
  const d=stage.last,measured=byNet(s.b,d,map,s===ref?nets:[]).lens
  check(eq(base,fmt(stage.isolated,s.b,d))&&eq(first,scan(stage.isolated,d)),'格式问题、引脚或器件提示变化')
  check(data.lengths?.ok&&d.lengths?.ok&&same(data.net.value.target,data.lengths.value.target)&&
   same(d.net.value.target,d.lengths.value.target)&&eq(data.lengths.value.pairs,d.lengths.value.pairs),
   '原生差分对清单或长度发生变化')
  check(eq(strip(data.net.value.netlist),strip(d.net.value.netlist))&&
   eq(strip(data.pair.value.schematic),strip(d.pair.value.schematic))&&eq(strip(data.pair.value.pcb),strip(d.pair.value.pcb))&&
   eq(data.pads.value.components,d.pads.value.components)&&eq(data.bus.value.vias,d.bus.value.vias),'逻辑网、物理引脚或原有过孔变化')
  for(const [name,v0] of lens){
   const job=s===z&&jobs.find(j=>j.net===name)
   check(near(measured.get(name),job?job.lengthMil:v0,1.1e-6),'原生内存线长不符 '+name)
  }
 }
 for(const bank of v.banks??[v])if(bank.targets?.precisionMil!==undefined){
  const native=new Map(last.bus.value.lengths.map(t=>[t.net,t.length]))
  for(const g of bank.groups)for(const n of g.nets){
   check(round(Math.abs(native.get(n)-g.timing.targetMil))<=bank.targets.precisionMil,'原生平面长度超出精调目标 '+n)
  }
 }
 const only=compareRoutePlots(a,ref,ref.b,[],v.layer,false)
 const plotLayers=paired||v.routingLayers?new Map(jobs.flatMap(j=>j.added.map(id=>[id,j.layer??v.layer]))):v.layer
 const pair=compareRoutePlots(ref,z,z.b,add,plotLayers,true)
 let reviewed=v
 if((v.banks??[v]).some(bank=>bank.targets?.referencePolicy==='full-width')){
  const banks=recheckCoverage(v.banks??[v],a,ref,z)
  reviewed=paired?{...v,banks}:banks[0]
 }
 return {...reviewed,isolatedSha256:z.b.digest,controlSha256:ref.b.digest,ratlines:[a.rats.length,pre.rats.length,post.rats.length,z.rats.length],
  drc:[a.rows.length,pre.rows.length,post.rows.length,z.rows.length],formatErrors:base.filter(t=>t.severity==='error').length,
  rebuilt:final.report.outlines,controlChanged:only.changed,routeChanged:pair.changed,plots:pair.counts,
  stale:pre.rows.filter(stale).length,tracksBefore:b.inventory.LINE,viasBefore:a.vias.length,pads:a.pads.length,
  files:a.files.size,netsChecked:lens.size,unchanged:lens.size-jobs.length}
}
// Reuse the same small, dependency-free functions in the offline review
// and in tests. The canvas only selects a segment, never authors a route.
export function pickInnerSegment(jobs,point,limit,nets){
 let best
 for(const [index,t] of jobs.entries()){
  if(nets&&!nets.includes(t.net))continue
  for(let k=1;k<t.path.length;k++){
   const [x,y]=t.path[k-1],[u,v]=t.path[k],a=u-x,b=v-y
   const fraction=Math.max(0,Math.min(1,((point[0]-x)*a+(point[1]-y)*b)/(a*a+b*b||1)))
   const distance=Math.hypot(point[0]-x-a*fraction,point[1]-y-b*fraction)
   if(distance<=limit&&(!best||distance<best.distance))best={index,part:k-1,distance}
  }
 }
 return best
}
export function readInnerBox(text,bounds,used){
 if(used.length>=4)throw Error('最多四个避让区，请先撤回一个。')
 const values=text.trim().replaceAll('−','-').split(/\s*[,，]\s*|\s+/)
 if(values.length!==4||!values.every(s=>/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)&&Number.isFinite(+s)))
  throw Error('请输入两角的四个坐标，单位为 mil。')
 const [x,y,u,v]=values.map(Number)
 const box=[Math.min(x,u),Math.min(y,v),Math.max(x,u),Math.max(y,v)]
 if(x===u||y===v)throw Error('避让框的宽和高都须大于零。')
 if(box[0]<bounds[0]||box[1]<bounds[1]||box[2]>bounds[2]||box[3]>bounds[3])throw Error('避让框超出当前布线窗口。')
 if(used.some(area=>area.every((v,i)=>v===box[i])))throw Error('已存在相同的避让框。')
 return box
}
// Render a measurement only when its distance agrees with zoneReview.
// For a parallel run prefer the centre of the facing edge over a corner.
export function innerDimension(a,b,box,widthMil,gapMil){
 const [x,y,X,Y]=box
 const mid=(p,q)=>[(p[0]+q[0])/2,(p[1]+q[1])/2]
 const onSegment=p=>{
  const u=b[0]-a[0],v=b[1]-a[1]
  const t=Math.max(0,Math.min(1,((p[0]-a[0])*u+(p[1]-a[1])*v)/(u*u+v*v||1)))
  return [a[0]+t*u,a[1]+t*v]
 }
 const onBox=([u,v])=>[Math.min(X,Math.max(x,u)),Math.min(Y,Math.max(y,v))]
 const pairs=[mid([x,y],[X,Y]),[x,y],[X,y],[X,Y],[x,Y]].map(p=>{
  const center=onSegment(p)
  return [center,onBox(center)]
 })
 pairs.push([a,onBox(a)],[b,onBox(b)])
 for(const [center,edge] of pairs){
  const dx=edge[0]-center[0],dy=edge[1]-center[1],len=Math.hypot(dx,dy)
  if(len>widthMil/2&&Math.abs(len-widthMil/2-gapMil)<=1e-6){
   return {copper:[center[0]+widthMil*dx/(2*len),center[1]+widthMil*dy/(2*len)],edge}
  }
 }
}
// A repour may outlive an update to the files on disk. Snapshot the
// matching page with this module, before invoking the editor. Both
// preview and post-reopen reports must use the very same controls.
const viewer=lengthTemplate(readFileSync(new URL('./inner-bank.html',import.meta.url),'utf8'))
  .replace('/*ANCHORS*/',()=>blockedAnchors.toString()).replace('/*PICK*/',()=>pickInnerSegment.toString())
  .replace('/*BOX*/',()=>readInnerBox.toString()).replace('/*DIM*/',()=>innerDimension.toString())
  .replace('/*NEAREST*/',()=>nearestBoxPoint.toString()).replace('/*IMPACT*/',()=>zoneImpact.toString())
  .replace('/*TICKET*/',()=>innerTicket.toString())
export function innerPage(report,context,review,decision){
 const value=JSON.stringify({...report,context,review,decision}).replaceAll('<','\\u003c')
 const summary=report.type==='route-inner-bank'?innerLengths(report):null
 const fields=[...viewer.matchAll(/\/\*([A-Z_]+)\*\//g)].map(m=>m[1]).sort()
 check(eq(fields,['DATA','LENGTHS']),'内存布线页面与程序版本不符，请用同一版本重新生成报告')
 return viewer.replace(/\/\*(DATA|LENGTHS)\*\//g,(_,k)=>k==='DATA'?value:JSON.stringify(summary).replaceAll('<','\\u003c'))
}
