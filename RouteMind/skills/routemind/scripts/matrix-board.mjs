// Plan the two-dimensional surface array before routing the rest of a
// fully unconnected board. No saved copper, reference layout or names.
import {isDeepStrictEqual as eq} from 'node:util'
import {parseBoard,sha,topology} from './copper.mjs'
import {boardRules} from './terminals.mjs'
import {ruleSet,orderedPads} from './pad-array.mjs'
import {guideMatrix} from './pad-matrix.mjs'
import {verifyNativeStack} from './layer-stack.mjs'
import {readArchive,drillFile,fileDigests} from './cam-files.mjs'
import {blankPlots,adoptTracks} from './blank.mjs'
import {inspected,formatData} from './legacy.mjs'
import {pinlessCheck} from './schematic.mjs'
import {padBound} from './stitch-spacing.mjs'
import {slotEvidence} from './slot-evidence.mjs'
import {plotDrills,netEvidence} from './board-evidence.mjs'
import {machineHoles,guardedInput,nearestDrill} from './blank-obstacles.mjs'
import {padGeometry} from './features.mjs'
import {hostVias} from './via-verify.mjs'
import {compareProbe} from './terminal-plots.mjs'
import {sameOpenArray,isolatePours} from './pair-pours.mjs'
import {readFileSync} from 'node:fs'
const check=(v,m)=>{if(!v)throw Error(m)}
const order=(a,b)=>a.localeCompare(b,'en',{numeric:true})
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const xy=t=>[t.x,t.y]
export function matrixCensus(b,data){
 const stack=verifyNativeStack(b,data.lines?.value)
 const {rows,rats}=inspected(data.drc,data.net.value.target)
 const files=readArchive(data.cam,data.net.value.target)
 const layers=new Map([...b.layers].filter(([,t])=>['TOP','BOTTOM','SIGNAL','INTERNAL'].includes(t)).map(([n])=>
  [n,files.get(n===1?'Gerber_TopLayer.GTL':n===2?'Gerber_BottomLayer.GBL':'Gerber_InnerLayer'+(n-14)+'.G'+(n-14))]))
 const parts=data.pads.value.components
 const pads=parts.flatMap(c=>c.pads.map(p=>({...p,ref:c.ref,fp:c.fp,label:c.ref+'.'+p.num})))
 const canvas=b.rows.filter(t=>t.startsWith('{"type":"CANVAS"')).at(-1)
 const {originX,originY}=JSON.parse(canvas.slice(canvas.indexOf('||')+2).trim().replace(/\|$/,''))
 const read=n=>files.has('Drill_'+n+'.DRL')?drillFile(files.get('Drill_'+n+'.DRL'),n):[]
 const origin=[originX,originY],vias=b.shapes.filter(t=>t.via)
 const s={b,rows,rats,files,pads,parts,origin,vias,layers,stack,holes:read('PTH_Through'),np:read('NPTH_Through'),drills:read('PTH_Through_Via')}
 check(origin.every(Number.isFinite)&&[...layers.values()].every(Boolean)&&parts.length===b.inventory.COMPONENT&&
  pads.length===b.inventory.PAD_NET&&new Set(pads.map(t=>t.id)).size===pads.length,'阵列板图层、原点或焊盘不符')
 return s
}
// Reserve every poured inner layer. A positive pour outline is a design
// constraint here, never proof of a continuous return plane.
export function matrixLayers(b,stack){
 if(!stack)return
 const pours=new Set(),inner=stack.order.slice(1,-1)
 let active=false,n=0
 for(const raw of b.rows){
  const i=raw.indexOf('||')
  if(i<0)continue
  const kind=JSON.parse(raw.slice(0,i)).type
  const body=()=>JSON.parse(raw.slice(i+2).trim().replace(/\|$/,''))
  if(kind==='DOCHEAD')active=body().docType==='PCB'
  if(!active||kind!=='POUR')continue
  const {layerId,netName}=body()
  check(stack.order.includes(layerId)&&netName&&b.nets.has(netName),'深层阵列铺铜缺少有效层号或网络')
  pours.add(layerId);n++
 }
 check(n===b.inventory.POUR,'未确认全部铺铜区域')
 const reserved=inner.filter(id=>pours.has(id))
 const channels=inner.filter(id=>!pours.has(id))
 check(channels.length&&reserved.length,'需要未占用的内层通道和内层铺铜，停止整板试布')
 return {order:stack.order,reserved,channels}
}
export function unconnectedGroups(s,data){
 const {b,pads,parts,rows,rats}=s
 check(!b.shapes.length&&!b.items.size&&!b.inventory.ARC&&!b.inventory.POURED&&b.inventory.POUR&&
  !b.specialNets.size&&!b.pairs.length&&!b.lengthGroups.length,'需要完全未布线且只有铺铜轮廓的普通网络板图')
 const byFootprint=Object.values(Object.groupBy(parts.filter(c=>c.fp&&c.pads.length===2),t=>t.fp))
 const possibles=byFootprint.filter(g=>g.length>=16&&g.every(c=>c.pads.every(t=>t.net&&t.layer===1&&!t.hole&&t.pad[0]==='RECT')))
 const {rules:rulesIndex}=boardRules(b)
 const track=[...rulesIndex].filter(([k,t])=>JSON.parse(k)[1]==='TRACK'&&t.ruleState==='DEFAULT')
 const allocation=matrixLayers(b,s.stack)
 const rules=[1,2,...(allocation?.channels??[])].map(n=>ruleSet(b,data.net.value.netlist,n))
 check(track.length===1,'默认板级走线规则不唯一')
 const widthMil=track[0][1].ruleContext.track.content[0].stroDef
 const features=new Map(b.features.filter(t=>t.kind==='PAD').map(t=>[t.id.replace('/',''),t]))
 const groups=[]
 for(const family of possibles){
  const pack=family[0].fp,ns=new Set(family.flatMap(c=>c.pads.map(p=>p.net)))
  if(ns.size<6||ns.size>128)continue
  const bundle=[]
  for(const net of ns){
   const group=pads.filter(p=>p.net===net),drive=group.filter(p=>p.fp!==pack)
   if(drive.length!==1||group.length<4)break
   const bank=group.filter(p=>p.fp===pack).map(p=>{
    const f=features.get(p.id),size=padBound(p).box
    check(f&&f.label===p.label&&f.net===net&&f.layer===p.layer&&f.mapped&&size&&dist(f.center,xy(p))<.072,
     '无法确定阵列实体坐标 '+p.label)
    return {id:p.id,label:p.label,net,layer:p.layer,xy:f.center,size}
   })
   const links=rats.filter(t=>t.net===net)
   const chain=links.filter(t=>![t.startId,t.endId].includes(drive[0].id))
   if(chain.length!==bank.length-1||links.length!==bank.length)break
   const sorted=orderedPads(bank,chain)
   bundle.push({net,...sorted,widthMil,layer:1,feed:{pin:drive[0].label,id:drive[0].id,xy:features.get(drive[0].id)?.center}})
  }
  if(bundle.length===ns.size&&new Set(bundle.map(t=>t.axis)).size===2)groups.push(bundle)
 }
 check(groups.length===1&&groups[0].every(t=>t.feed.xy),'无法找到唯一的行列阵列及独立驱动引脚')
 return {groups:groups[0].sort((a,b)=>order(a.net,b.net)),rules,allocation}
}
export function seedPlan(src,data,overrides=[]){
 const s=matrixCensus(parseBoard(src),data)
 const {groups,rules,allocation}=unconnectedGroups(s,data)
 return guideMatrix(s,groups,rules,overrides,allocation)
}
export function lockedInput(seed,obstacles){
 const b=parseBoard(seed.candidate),rows=b.rows.slice()
 check(b.shapes.length>0&&b.shapes.every(t=>t.value.locked===false),'阵列预布包含意外锁定对象')
 for(const t of b.shapes)rows[t.index]=rows[t.index].replace('"locked":false','"locked":true')
 return guardedInput(rows.join('\n'),obstacles,seed.report?.profile?.allocation)
}
// Preserve every trunk even if the native editor renumbers or splits
// a track when it creates a junction. Copper on another layer never counts.
export function coveredLine(t,items){
 const dx=t.b[0]-t.a[0],dy=t.b[1]-t.a[1],len=Math.hypot(dx,dy)
 check(len>1e-6&&!t.via,'无效引导线')
 const x=dx/len,y=dy/len,eps=.00001
 const project=p=>(p[0]-t.a[0])*x+(p[1]-t.a[1])*y
 const off=p=>Math.abs((p[0]-t.a[0])*y-(p[1]-t.a[1])*x)
 const hits=[]
 for(const u of items){
  if(u.via||u.net!==t.net||u.layer!==t.layer||u.r!==t.r||off(u.a)>eps||off(u.b)>eps)continue
  const a=project(u.a),b=project(u.b)
  const lo=Math.max(0,Math.min(a,b)),hi=Math.min(len,Math.max(a,b))
  if(hi-lo>eps)hits.push({lo,hi,id:u.id})
 }
 let end=0
 for(const q of hits.sort((a,b)=>a.lo-b.lo)){
  if(Math.abs(q.lo-end)>eps)return false
  end=q.hi
 }
 return Math.abs(end-len)<eps
}
function covered(t,items){
 if(!t.via)return coveredLine(t,items)
 return items.filter(u=>u.via&&u.net===t.net&&u.r===t.r&&dist(u.a,t.a)<.00001&&
  u.value.holeDiameter===t.value.holeDiameter&&u.value.viaType===t.value.viaType).length===1
}
export function checkSeed(seed,engine){
 const originals=parseBoard(seed.candidate).shapes
 const onNet=Object.groupBy(engine.shapes,t=>t.net),expected=Object.groupBy(originals,t=>t.net)
 const rewritten=[]
 for(const t of originals){
  check(covered(t,onNet[t.net]??[]),'预布线未完整保留 '+t.net+' '+t.id)
  if(!engine.items.has(t.id))rewritten.push(t.id)
 }
 for(const t of engine.shapes)if(t.value.locked)check(covered(t,expected[t.net]??[]),'未核实的额外锁定铜 '+t.id)
 return {rewritten:rewritten.length,lines:originals.filter(t=>!t.via).length,vias:originals.filter(t=>t.via).length}
}
function filledBoard(candidate,saved){
 const b=parseBoard(candidate),c=parseBoard(saved)
 const get=(board,type)=>board.rows.filter(l=>l.startsWith('{"type":"'+type+'",')&&!l.endsWith('|||')).map(l=>{
  const n=l.indexOf('||')
  return {h:JSON.parse(l.slice(0,n)),v:JSON.parse(l.slice(n+2).trim().replace(/\|$/,''))}
 })
 const known=get(b,'POUR'),current=get(c,'POUR'),fills=get(c,'POURED')
 check(known.length===b.inventory.POUR&&known.length===current.length&&known.length===fills.length&&
  known.every(p=>current.some(q=>q.h.id===p.h.id&&eq(p.v,q.v))),'布线器变更了铺铜轮廓')
 const cache=known.map(({h})=>{
  const hits=fills.filter(t=>t.h.id===JSON.stringify(['POURED',h.id]))
  const t=hits[0]
  check(hits.length===1&&eq(Object.keys(t.v),['pourFill'])&&Array.isArray(t.v.pourFill),'原生缓存不完整')
  return JSON.stringify(t.h)+'||'+JSON.stringify(t.v)
 })
 const lines=b.rows.slice(),last=lines.at(-1),cr=last.endsWith('\r')?'\r':''
 check(!b.inventory.POURED&&last.trim()&&!last.trim().endsWith('|'),'未布线板末尾或缓存不符合要求')
 lines[lines.length-1]=last.trimEnd()+'|'+cr
 return lines.join('\n')+'\n'+cache.join('|'+cr+'\n')
}
// Discard only sub-0.1 mil *new* stubs completely inside the copper of a
// mapped rectangular pad. The host may omit these on reopen. Keep original
// guides and every exposed join regardless of the length of a segment.
export function hiddenStub(t,pads){
 if(t.via||t.value.locked||!t.net||dist(t.a,t.b)>.1)return
 return pads.find(p=>p.kind==='PAD'&&p.componentId&&p.mapped&&p.net===t.net&&p.layer===t.layer&&
  p.vertices?.length===4&&p.r===0&&new Set(p.vertices.map(q=>q.join(','))).size===4&&
  p.vertices.every(([x,y])=>[p.left,p.right].includes(x)&&[p.low,p.high].includes(y))&&
  [t.a,t.b].every(([x,y])=>Math.min(x-p.left,p.right-x,y-p.low,p.high-y)>t.r+.001))
}
export function adoptMatrix(src,seed,saved,nets){
 const c=parseBoard(saved),coverage=checkSeed(seed,c)
 const reserved=seed.report?.profile?.allocation?.reserved
 if(reserved)check(!c.shapes.some(t=>!t.via&&reserved.includes(t.layer)),'布线器占用了保留的内层铺铜层')
 const lines=c.rows.slice(),dropped=[],b=parseBoard(src)
 for(const t of c.shapes){
  if(t.via)check(t.value.viaType==='NORMAL'&&!t.value.unusedInnerLayers?.length,'非常规过孔')
  const pad=hiddenStub(t,b.features)
  if(pad){
   dropped.push({label:pad.label,net:t.net,id:t.id,mil:dist(t.a,t.b)})
   lines[t.index]=undefined
  }
  if(t.value.locked)lines[t.index]=lines[t.index].replace('"locked":true','"locked":false')
 }
 const tracks=adoptTracks(src,lines.filter(t=>t!==undefined).join('\n'),nets)
 const candidate=filledBoard(tracks,saved)
 check(eq(coverage,checkSeed(seed,parseBoard(candidate))),'复原的阵列引导几何发生变化')
 return {candidate,coverage,dropped}
}
const strip=({projectId,...v})=>v
export function frame(src,data,sch){
 const b=parseBoard(src),s=matrixCensus(b,data)
 const p=data.pair.value,scan=pinlessCheck(src,data,sch),nets=[...b.nets.keys()].filter(Boolean)
 const target=data.net.value.target,tab=d=>['parentProjectUuid','tabId','documentType','uuid'].every(k=>target[k]&&d?.[k]===target[k])
 for(const k of ['drc','cam','bus','pads','lines','lengths','pair'])check(data[k]?.ok&&tab(data[k].value.target),'原生会话不一致 '+k)
 check(nets.length>0&&nets.length<=320&&data.drc.value.before.active==='active'&&
  Array.isArray(p.schDrc)&&p.schDrc.every(t=>t.type==='warn')&&
  !scan.channels.length&&scan.issues.every(t=>t.kind==='PIN_NET'&&t.schematic&&t.schematic===t.pcb&&!t.source.length),'存在未解释的通道、引脚或原理图错误')
 const logical=netEvidence(scan,p)
 check(!logical.summary.unequal&&!logical.summary.oneSide&&logical.summary.unresolved===0&&
  logical.nets.size===nets.length&&nets.every(n=>logical.nets.has(n)),'无法确认全部网络或比较项')
 const slots=slotEvidence(s,data,scan),drilled=plotDrills(s,data)
 check(!drilled.pairs.length&&s.holes.every(h=>h.slot||h.diameter>0)&&s.holes.length===drilled.summary.withOwner&&
  s.vias.every(t=>drilled.match(t.id)?.owners?.[0]?.net===t.net),'实孔缺失、重叠或归属不符')
 const lines=data.lines.value
 check(lines.source===b.digest&&lines.shapes.length===(b.inventory.LINE??0)&&new Set(lines.shapes.map(t=>t[0])).size===lines.shapes.length&&!lines.absent.length,'引擎和原生走线记录不一致')
 for(const [id,n,l,x,y,u,v,w,locked] of lines.shapes){
  const t=b.items.get(id)
  check(t?.type==='LINE'&&eq([n,l,w,locked],[t.net,t.layer,2*t.r,false])&&!t.value.locked&&
   dist([x,y],t.a)<1e-6&&dist([u,v],t.b)<1e-6,'原生走线被改写 '+id)
 }
 hostVias(b,data,{embedded:[]},new Set(nets))
 const plots=blankPlots(b,data),fmt=formatData(src,b,data.fmt)
 check(!fmt.counts.error&&!fmt.counts.warning&&fmt.problems.every(t=>t.code==='REF_UNVERIFIABLE'&&t.type==='META'),'存在工程格式问题')
 const fixed=fileDigests(new Map([...s.files].filter(([n])=>!/^Gerber_.*\.(GTL|GBL|G\d+)$/.test(n)&&
  !['Drill_PTH_Through.DRL','Drill_PTH_Through_Via.DRL','Gerber_DrillDrawingLayer.GDD','FlyingProbeTesting.json'].includes(n))),true)
 // Only the independent, per-slot mapping permits these contacts in
 // topology. This model is never used by the clearance solver.
 const extra=slots.flatMap(g=>g.slots.map(t=>({
  ...padGeometry({defaultPad:{padType:'OVAL',width:t.width,height:t.height}},t.center,t.angle),
  kind:'PAD',center:t.center,id:t.id,layer:null,label:g.label,net:g.net,mapped:true})))
 const model={...b,features:[...b.features,...extra]}
 const physical=model.features.filter(t=>t.kind==='PAD'&&t.net)
 const mapped=Object.groupBy(physical,t=>t.label)
 check(physical.length===s.pads.filter(t=>t.net).length&&s.pads.filter(t=>t.net).every(t=>t.parent&&
  mapped[t.label]?.filter(f=>f.net===t.net&&f.mapped&&dist(f.center,xy(t))<.075).length===1),'逻辑引脚或实体触点缺少独立映射')
 const holes=s.holes.filter(h=>!s.drills.some(v=>dist(h.xy,v.xy)<.001&&Math.abs(h.diameter-v.diameter)<.001))
 check(holes.length+s.vias.length===s.holes.length,'制版钻孔计数不符')
 const retained={slots,schDrc:p.schDrc,pins:scan.rows,pads:s.parts,pcb:strip(p.pcb),schematic:strip(p.schematic),
  pairs:data.lengths.value.pairs,holes:holes.map(t=>JSON.stringify(t)).sort(),np:s.np,origin:s.origin,layers:[...s.layers.keys()],fixed}
 return {s,model,nets,plots,logical:logical.summary,retained,project:p.project}
}
export function completeRats(s,nets){
 const active=s.pads.filter(t=>t.net),endpoints=new Map(active.map(t=>[t.id,t]))
 const errors=new Set()
 for(const t of s.rows){
  const id=t.objs?.[0],p=endpoints.get(id)
  check(p&&t.objs.length===1&&t.errorType==='Connection Error'&&['SMD Pad','TH Pad'].includes(t.errorObjType)&&p.net===t.net&&!errors.has(id),'存在非目标报错或重复的断点')
  errors.add(id)
 }
 check(errors.size===endpoints.size&&sameOpenArray(s.rats,s.rats)&&s.rats.length===active.length-nets.length,'未布线板飞线数量不符')
 const parent=new Map(active.map(p=>[p.id,p.id]))
 const find=id=>{while(parent.get(id)!==id)id=parent.get(id);return id}
 for(const r of s.rats){
  const a=endpoints.get(r.startId),b=endpoints.get(r.endId)
  check(a&&b&&nets.includes(r.net)&&a.net===r.net&&b.net===r.net&&dist(xy(a),xy(r.start))<.075&&dist(xy(b),xy(r.end))<.075&&
   Math.abs(dist(xy(r.start),xy(r.end))-r.length)<.001&&find(a.id)!==find(b.id),'飞线拓扑与焊盘不一致 '+r.net)
  parent.set(find(a.id),find(b.id))
 }
 check(nets.every(n=>new Set(active.filter(t=>t.net===n).map(t=>find(t.id))).size===1),'存在未覆盖的网络分支')
}
export function fullTicket(r,overrides=[],priority=[]){
 check(Array.isArray(overrides)&&Array.isArray(priority),'缺少选路清单')
 const pick=[]
 for(const g of r.groups){
  const item=overrides.find(t=>t.net===g.net)
  if(item){
   check(g.options.slice(1).some(o=>item.mode===o.mode),'未知孔位选项 '+g.net)
   pick.push({net:g.net,mode:item.mode})
  }
 }
 check(eq(pick,overrides)&&eq(priority,r.nets.filter(t=>priority.includes(t)))&&
  priority.every(n=>!n.startsWith('/')&&!/[*?]/.test(n)),'选路重复、附带坐标或优先级清单不符')
 return {action:'route-matrix-board',sha256:r.source,sheets:r.sheets,proof:r.proof,overrides:pick,priority,copyOnly:true,
  confirmPlacement:true,reviewPower:true}
}
export function fullPlan(src,data,sch,request){
 const a=frame(src,data,sch),{s,nets}=a
 completeRats(s,nets)
 const seed=seedPlan(src,data,request?.overrides),{groups,profile}=seed.report
 const holes=machineHoles(s.b,data),input=lockedInput(seed,holes)
 const sorted=nets.toSorted(order)
 const proof=sha(JSON.stringify([s.b.digest,sch.digest,sorted,profile,groups,holes,a.retained.schDrc]))
 const report={source:s.b.digest,sheets:sch.digest,nets:sorted,groups,profile,holes,proof,parts:s.parts.length,
  count:s.pads.length,rats:s.rats.length,errors:s.rows.length,sites:profile.sites,
  outline:ruleSet(s.b,data.net.value.netlist,1).outline,
  pads:s.pads.map(t=>[t.x,t.y,t.pad[1],t.pad[2],t.angle,t.net,t.label,t.layer]),warnings:a.retained.schDrc.map(t=>[t.rule,t.primitives.length])}
 const ticket=fullTicket(report,request?.overrides,request?.priority)
 check(!request||eq(ticket,request),'整板试布请求或工程内容已变化')
 return {a,report,seed,ticket,input}
}

function cleanBoard(before,target){
 const {rows,rats}=inspected({ok:true,value:{action:'inspect',target,before}},target)
 check(before.active==='active'&&before.passed===true&&!rows.length&&!rats.length,'重铺前后或重开时仍有 PCB 规则问题、飞线或未启用检查')
}
export function verifyFull(src,data,sch,request,engine,rebuild){
 const {a,report,seed,ticket}=fullPlan(src,data,sch,request)
 const {candidate,coverage,dropped}=adoptMatrix(src,seed,engine.saved,a.nets)
 const {state,target,size,changedIDs}=engine.raw,job=engine.job
 check(state?.state==='completed'&&state.partial===false&&!state.error&&state.jobId&&state.jobId===job?.jobId&&
  eq(job.target,target)&&target.uuid===a.s.b.uuid&&target.documentType===3&&target.tabId&&
  eq(job.nets,a.nets)&&eq(job.priority,ticket.priority)&&eq(job.matrix,{lines:coverage.lines,vias:coverage.vias})&&
  changedIDs===coverage.rewritten&&size===parseBoard(engine.saved).inventory.LINE,'整板布线作业、优先级或引导线数量不符')
 const {saved,raw,isolated,last}=rebuild
 check(isolatePours(candidate,saved,raw,true,true,true).candidate===isolated,'复检副本与重铺结果不一致')
 const z=frame(isolated,last,sch),{s}=z,t=raw.value
 const ids=[a.project,target.parentProjectUuid,t.target.parentProjectUuid,z.project]
 check(ids.every(Boolean)&&new Set(ids).size===4&&a.project===data.net.value.target.parentProjectUuid&&
  z.project===last.net.value.target.parentProjectUuid&&a.s.b.uuid===s.b.uuid,'需要四次独立的工程会话')
 for(const k of Object.keys(a.retained))check(eq(a.retained[k],z.retained[k]),'整板试布后有意外变化 '+k)
 compareProbe(a.s.files.get('FlyingProbeTesting.json'),s.files.get('FlyingProbeTesting.json'),[a.s.rats.length,0])
 for(const before of [t.before,t.after])cleanBoard(before,t.target)
 cleanBoard(last.drc.value.before,last.net.value.target)
 const drillGap=nearestDrill(s.b,report.holes)
 check(report.holes.every(h=>nearestDrill(s.b,[h])>=h.clearance),'未达到定位孔避让要求')
 const lengths=last.bus.value.lengths
 check(lengths.length===a.nets.length&&eq(a.nets,z.nets),'原生网络数量不符')
 const metrics=report.nets.map(net=>{
  const g=topology(z.model,net),pads=s.pads.filter(t=>t.net===net).length
  const tracks=s.b.shapes.filter(t=>t.net===net),vias=tracks.filter(t=>t.via).length
  check(g.parts===1&&!g.ends.length&&g.tracks.length&&g.pads.length===pads,'存在独立分支、悬空线端或漏接焊盘 '+net)
  const mil=tracks.reduce((sum,v)=>sum+dist(v.a,v.b),0)
  const native=lengths.find(t=>t.net===net)?.length
  check(Number.isFinite(native)&&Math.abs(mil-native)<.000001,'原生长度与走线几何不一致 '+net)
  return {net,pads,vias,lines:tracks.length-vias,mil:native}
 })
 const byLayer=(s.stack?.order??[...s.layers.keys()]).map(layer=>({layer,tracks:s.b.shapes.filter(v=>!v.via&&v.layer===layer).length}))
 return {type:ticket.action,status:'HOLD',source:report.source,hash:s.b.digest,proof:ticket.proof,coverage,dropped,
  priority:ticket.priority,overrides:ticket.overrides,parts:s.parts.length,nets:a.nets.length,pads:s.pads.length,
  logical:z.logical.terminals,tracks:z.plots.tracks,viaCount:s.vias.length,totalMil:+metrics.reduce((n,v)=>n+v.mil,0).toFixed(4),
  byLayer,plots:z.plots,drillGap,pours:t.pours.rebuilt,ratlines:[a.s.rats.length,s.rats.length],drc:[a.s.rows.length,s.rows.length],
  warnings:report.warnings,metrics,warning:'仅核对连接、几何与制版记录。原理图警告、供电线宽、回流路径、阻抗与差分信号须另行复核，尚未打样。'}
}

export function fullPage(plan,verified,isolated,reference){
 const {report,ticket}=plan
 check(!verified||verified.hash===sha(isolated)&&eq(verified.priority,ticket.priority)&&eq(verified.overrides,ticket.overrides),
  '复检图与选定条件不符')
 const shapes=verified?parseBoard(isolated).shapes.map(t=>[t.net,t.layer,t.a,t.b,t.r,t.via]):[]
 const payload=JSON.stringify({report,ticket,verified,shapes,reference}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./matrix-board.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload)
}
