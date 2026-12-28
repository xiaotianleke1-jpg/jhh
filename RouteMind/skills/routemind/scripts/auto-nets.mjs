// Rename only automatically generated nets when ALL endpoints agree.
// Mismatched pin names, locked geometry and original schematic stay visible.
import {readFileSync} from 'node:fs'
import {isDeepStrictEqual as eq} from 'node:util'
import {aliasRecords} from './alias-records.mjs'
import {matchSheets} from './sense-link.mjs'
import {camInspection,pinTable} from './cam.mjs'
import {captureGeometry,schematicCheck} from './schematic.mjs'
import {parseBoard,sha} from './copper.mjs'
import {checkMirrorDisk,compareElectrical} from './footprint-pages.mjs'
import {isolatePours} from './pair-pours.mjs'
import {inspected} from './legacy.mjs'
import {nativeBus} from './bus.mjs'
import {laneMap,laneNets} from './lanes.mjs'
const check=(ok,m)=>{if(!ok)throw Error(m)}
const strip=({projectId,...v})=>v
const order=(a,b)=>a.localeCompare(b,'en',{numeric:true})
const warning='已按端点同步自动网名。飞针清单需更新，匿名孔、图页和其余引脚提示仍须复核。不可直接投产。'

export function projectedBoard(netlist,names){
 const out=structuredClone(netlist)
 for(const c of Object.values(out.components))for(const t of Object.values(c.pinInfoMap))
  if(names.has(t.net))t.net=names.get(t.net)
 const rules=out.designRule.netRule,next=new Map()
 for(const [n,v] of Object.entries(rules)){
  const name=names.get(n)??n
  check(v.net===n,'网络规则与键名不一致')
  const item={...v,net:name}
  check(!next.has(name)||eq(next.get(name),item),'目标网络规则冲突 '+name)
  next.set(name,item)
 }
 for(const n of names.keys())check(Object.hasOwn(rules,n),'缺少源网络规则 '+n)
 out.designRule.netRule=Object.fromEntries(next)
 return out
}

function evidence(src,data,sch){
 const cam=camInspection(src,data),p=cam.proof,{b,rows,target}=p.state
 const pins=matchSheets(data,sch,[],cam)
 check(!p.rats.length&&!b.guardFailures.length&&!pins.channels&&!pins.mismatch.length&&
  pins.differences.every(t=>t.pcb===''&&t.sch===null||t.pcb===null&&t.sch===''),
  '应先解决飞线、通道或已连接引脚差异')
 const bus=[...b.nets.keys()].some(n=>/^M_(DATA_|DQS_)/.test(n))?
  nativeBus(b,target,data.bus,laneNets(laneMap(src))):new Map()
 const summary={components:pins.components,pads:rows.length}
 return {b,p,cam,pins,bus,summary}
}

export function approveAliases(template,request){
 check(eq(request,template),'板图、图纸、网络清单、锁定器件或桥接铜确认不匹配')
}

export function aliasPlan(src,data,sch,request){
 const a=evidence(src,data,sch),{b,p,pins}=a
 check(p.errors.length===1&&p.errors[0].errorType==='Netlist Error'&&p.errors[0].ruleName==='Import Changes'&&
  pins.aliases.length&&![1,2,12,15,16].some(k=>b.lockedLayers.has(k)),'需要单独的网表同步错误、可核对的自动网名和未锁定的图层')
 const aliases=[...pins.aliases].sort((x,y)=>order(x[0],y[0]))
 const names=new Map(aliases),next=n=>names.get(n)??n
 const {candidate,changed,contacts,bridges}=aliasRecords(b.rows,aliases,b.lockedLayers)
 const board=parseBoard(candidate),expected=new Map([...b.nets].map(([n,v])=>[next(n),v]))
 check(expected.size===b.nets.size&&eq(board.nets,expected)&&b.uuid===board.uuid&&
  eq(b.layers,board.layers)&&eq(b.lockedLayers,board.lockedLayers),'网络合并、图层或网络约束改变')
 const {host,rows}=p.state,parts=new Map(host.map(t=>[t.id,t]))
 const actual=new Map(rows.map(t=>[t.id,t]))
 const probes=pinTable(specimen(a),p.state,xy=>xy.map((v,i)=>v-a.cam.report.origin[i]))
 let expectedProbeRows=0
 for(const r of rows){
  const n=probes.get(r.hostId)[6]
  if(names.has(n)||names.has(r.net)){
   check(n===r.net,'飞针测试网名与原生焊盘不符 '+r.ref+'.'+r.num)
   expectedProbeRows+=r.hole?2:1
  }
 }
 const items=aliases.map(([from,to])=>{
  const tied=bridges.filter(t=>t.from.includes(from))
  const points=contacts.get(from).map(([id,num,local])=>{
   const c=parts.get(id),r=actual.get(id+'/'+local)
   const t=data.pair.value.schematic.components[c?.uid]?.pinInfoMap?.[num]
   check(c&&r&&c.ref===r.ref&&r.num===num&&r.net===from&&t?.number===num&&t.net===to,
    '图纸引脚、焊盘映射或网络不一致 '+from)
   return {ref:r.ref,num,locked:c.locked}
  }).sort((a,b)=>order(a.ref,b.ref)||order(a.num,b.num))
  check(points.length===rows.filter(t=>t.net===from).length,'网络仍有未核对的焊盘')
  return {from,to,points,chain:names.has(to),bridges:tied.map(t=>t.id)}
 })
 const locked=[...new Set(items.flatMap(t=>t.points.filter(p=>p.locked).map(p=>p.ref)))].sort(order)
 const counts={names:aliases.length,contacts:changed.PAD_NET,bridges:bridges.length,
  chain:items.filter(t=>t.chain).length,locked,lines:changed.LINE??0,vias:changed.VIA??0,pours:changed.POUR??0}
 const template={action:'align-auto-nets',sha256:b.digest,schematic:sch.digest,candidate:board.digest,aliases,
  bridges,locked,confirmEndpoints:true,confirmReferences:true}
 if(request!=null)approveAliases(template,request)
 const view={items,counts,bridges,differences:pins.differences,anonymous:pins.anonymous}
 const projected=projectedBoard(p.netlist,names)
 return {candidate,template,view,changed,names,a,projected,expectedProbeRows}
}

// Coords, drill dimensions, layer, part and all other tester fields must
// survive. Only field 6 of the already matched flying probe rows may change.
export function compareProbeNets(left,right,names){
 const projected=structuredClone(left)
 let n=0
 for(const r of projected.pins.rows)if(names.has(r[6])){
  r[6]=names.get(r[6]);n++
 }
 check(eq(projected,right),'飞针记录存在网络名称之外的改动')
 return n
}
function specimen(s){
 return JSON.parse(s.cam.files.get('FlyingProbeTesting.json'))
}
function expectedGeometry(src,data,a,names){
 const g=structuredClone(captureGeometry(src,data,a.summary))
 for(const c of g.components){
  for(const row of [...c.pads,...c.map])if(names.has(row.net))row.net=names.get(row.net)
 }
 for(const l of g.lines)if(names.has(l[1]))l[1]=names.get(l[1])
 delete g.files['FlyingProbeTesting.json']
 return g
}

export function verifyAliases(input,data,request,trial,middle,rebuild,raw,poured,last){
 const {src,schematic:sch}=input
 const plan=aliasPlan(src,data,sch,request)
 const {a,names,view,candidate,projected}=plan
 check(candidate===trial.src,'重开的板图与确认的网名同步方案不一致')
 for(const q of [trial,rebuild,poured])checkMirrorDisk(sch,q.schematic)
 check(input.meta===trial.meta&&input.meta===poured.meta,'工程清单发生变化')
 const isolated=isolatePours(candidate,rebuild.src,raw,true,true)
 check(poured.src===isolated.candidate,'重铺后含有其他改动')
 const ids=[a.p.projectId,middle.net.value.target.parentProjectUuid,raw.value.target.parentProjectUuid,last.net.value.target.parentProjectUuid]
 check(ids.every(Boolean)&&new Set(ids).size===4,'需四个独立的网名复查工程')
 for(const before of [raw.value.before,raw.value.after]){
  const q=inspected({ok:true,value:{action:'inspect',target:raw.value.target,before}},raw.value.target)
  check(!q.rows.length&&!q.rats.length,'重铺期间出现原生错误或飞线')
 }
 const expected=expectedGeometry(src,data,a,names)
 const probe=specimen(a)
 let electrical,probeRows
 for(const [q,d] of [[trial,middle],[poured,last]]){
  const z=evidence(q.src,d,q.schematic)
  check(!z.p.errors.length&&eq(projected,z.p.netlist)&&!z.pins.aliases.length&&
   eq(z.pins.differences,a.pins.differences)&&eq(z.pins.anonymous,a.pins.anonymous)&&
   eq(z.pins.channelRefs,a.pins.channelRefs)&&eq(strip(data.pair.value.schematic),strip(d.pair.value.schematic)),
   '仍有规则错误、网名差异或非预期的引脚变更')
  check(eq(z.bus,a.bus)&&eq({...a.p.lengths,sha256:z.b.digest},z.p.lengths)&&
   eq(a.cam.report.holes,z.cam.report.holes),'内存网络、差分对长度或钻孔变化')
  const geom=expectedGeometry(q.src,d,z,new Map())
  for(const k of Object.keys(expected))check(eq(expected[k],geom[k]),'网名同步后发现非预期变化 '+k)
  const n=compareProbeNets(probe,specimen(z),names)
  check(n===plan.expectedProbeRows&&(probeRows===undefined||n===probeRows),'重铺期间飞针记录变化')
  probeRows=n
  const el=compareElectrical(data.pair.value.schDrc,d.pair.value.schDrc,0)
  check(!electrical||eq(el,electrical),'重铺期间原理图检查变化')
  electrical=el
 }
 const strict=schematicCheck(poured.src,last,poured.schematic)
 const v={type:'align-auto-nets',status:'HOLD',items:[view.counts.names+' 个自动网络'],source:sha(src),hash:sha(candidate),
  schematic:sch.digest,counts:view.counts,changed:plan.changed,aliases:[names.size,0],
  drc:[a.p.errors.length,0,0],ratlines:0,channels:0,differences:view.differences.length,
  electrical,strict:strict.summary,drills:a.cam.report.holes.total,lines:expected.lines.length,pads:a.summary.pads,
  memoryNets:a.bus.size,pairLegs:a.p.lengths.matched,probeRows,files:Object.keys(expected.files).length,
  poured:{hash:sha(poured.src),changed:isolated.report.changed,outlines:isolated.report.outlines,drc:0,ratlines:0},
  warning}
 for(const dir of [input,trial,rebuild,poured])dir.unchanged()
 return {verified:v,strict,view}
}
export function aliasPage(view,template,verified){
 const raw=JSON.stringify({view,template,verified}).replaceAll('<','\\u003c')
 return readFileSync(new URL('auto-nets.html',import.meta.url),'utf8').replace('/*DATA*/',()=>raw)
}
