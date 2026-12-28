// Project-local recovery of imported component identities. Never change
// pads, route copper, infer pin numbers, or weaken the strict channel gate.
import {readFileSync} from 'node:fs'
import {isDeepStrictEqual as eq} from 'node:util'
import {parseBoard,sha} from './copper.mjs'
import {camInspection} from './cam.mjs'
import {matchSheets} from './sense-link.mjs'
import {captureGeometry,schematicCheck} from './schematic.mjs'
import {stableFindings} from './legacy.mjs'
import {nativeBus} from './bus.mjs'
import {laneMap,laneNets} from './lanes.mjs'
import {channelHoles} from './channel-holes.mjs'
import {compareElectrical} from './footprint-pages.mjs'

const check=(ok,m)=>{if(!ok)throw Error(m)}
const valid=s=>typeof s==='string'&&!!s.trim()
const code=s=>typeof s==='string'&&/^\$[A-Za-z0-9]+$/.test(s)
const sort=(a,b)=>a.ref.localeCompare(b.ref,'en',{numeric:true})||a.uid.localeCompare(b.uid)
const clean=({projectId,...rest})=>rest
const mobile=v=>v.locked===false&&!v.partitionId&&!v.groupId&&!v.groupID&&!v.pinSwap
const hidden=v=>mobile(v)&&v.key==='Device'&&v.keyVisible===false&&v.valueVisible===false
const record=line=>{
 const i=line.indexOf('||'),text=line.slice(i+2).trim().replace(/\|$/,'')
 check(i>0,'属性记录分隔符异常')
 return [JSON.parse(line.slice(0,i)),text?JSON.parse(text):null]
}

// A legacy short key and a compound key agree on identity. Keep the
// compound record, including its original style. Neither is visible.
export function devicePair(items,id,value,source){
 check(items.length===2&&valid(id)&&valid(value),'重复数量或器件身份不明确')
 const [a,b]=items.toSorted((x,y)=>x.h.id.length-y.h.id.length)
 check([a,b].every(t=>t.h.type==='ATTR'&&t.v.parentId===id&&hidden(t.v)&&
  t.v.value===value&&[3,4].includes(t.v.layerId)),'器件属性值冲突、可见、锁定或归属不明')
 check(/^e\d+-e\d+$/.test(a.h.id)&&b.h.id===id+a.h.id&&
  source.split(a.h.id).length===3,'旧属性被引用或缺少唯一的带父级标识的记录')
 return {remove:a.h.id,retain:b.h.id,value}
}

function records(b){
 const parts=new Map(),attrs=new Map(),ids=new Set()
 let active=false
 for(const [i,line] of b.rows.entries()){
  if(!line.trim())continue
  const [h,v]=record(line)
  if(h.type==='DOCHEAD')active=v?.docType==='PCB'
  if(!active||!v||!['COMPONENT','ATTR'].includes(h.type))continue
  check(valid(h.id)&&!ids.has(h.id),'重复器件或属性记录标识')
  ids.add(h.id)
  if(h.type==='COMPONENT'){
   const uid=v.attrs?.['Unique ID']
   check(valid(uid)&&!parts.has(uid),'缺少唯一器件身份')
   parts.set(uid,{h,v,i})
  }else if(['Device','Designator','Footprint'].includes(v.key)){
   const k=JSON.stringify([v.parentId,v.key])
   if(!attrs.has(k))attrs.set(k,[])
   attrs.get(k).push({h,v,i})
  }
 }
 for(const list of attrs.values())if(list.length>1)
  check(list[0].v.key==='Device'&&parts.size&&[...parts.values()].some(p=>p.h.id===list[0].v.parentId),
   '重复属性非器件标识或缺少父级')
 return {parts,attrs}
}

// Aggregate by the exact component and pin number. Aliases have already
// passed the full endpoint-set comparison in matchSheets.
export function pinReview(a,z,sheets,physical,features,pages){
 const aliases=new Map(sheets.aliases)
 const modeled=Object.groupBy(features.filter(t=>t.kind==='PAD'&&t.componentId),t=>t.label)
 const actual=Object.groupBy(physical,t=>JSON.stringify([t.ref,t.num]))
 const rows=[],extra=[],locations=new Map()
 for(const page of pages)if(!page.deleted)for(const t of page.parts){
  if(!locations.has(t.uid))locations.set(t.uid,new Set())
  locations.get(t.uid).add(page.name)
  if(!Object.hasOwn(a,t.uid)||a[t.uid].props.Designator!==t.ref)
   extra.push({kind:t.excluded?'excluded':'sheet',ref:t.ref,uid:t.uid,pages:[page.name]})
 }
 for(const [uid,item] of Object.entries(a)){
  const ref=item.props.Designator,x=item.pinInfoMap,y=z[uid].pinInfoMap
  for(const num of new Set([...Object.keys(x),...Object.keys(y)])){
   const left=x[num]?.net,right=y[num]?.net
   const points=actual[JSON.stringify([ref,num])]??[]
   const pads=modeled[ref+'.'+num]??[]
   const known=pads.length&&pads.every(t=>t.mapped&&t.net===right)
   if(num&&typeof left==='string'&&left===right&&known)continue
   let kind
   if(!num)kind='anonymous'
   else if(right&&left&&aliases.get(right)===left)kind='alias'
   else if(left!==right)kind='mismatch'
   else kind='model'
   rows.push({kind,uid,ref,num,sch:left??null,pcb:right??null,pages:[...locations.get(uid)??[]],
    points:points.map(t=>({xy:t.xy,kind:t.kind,net:t.net}))})
  }
 }
 const stats={}
 for(const t of [...rows,...extra])stats[t.kind]=(stats[t.kind]??0)+1
 return {rows:rows.sort(sort),extra:extra.sort(sort),stats,locations}
}

function examine(src,data,sch){
 const cam=camInspection(src,data),p=cam.proof,{b,rows}=p.state
 const sheets=matchSheets(data,sch,[],cam)
 check(p.errors.length&&!p.rats.length&&p.errors.filter(e=>e.errorType==='Netlist Error').length===1&&
  p.errors.every(e=>e.errorType==='Clearance Error in the same footprint'||
   e.errorType==='Netlist Error'&&e.ruleName==='Import Changes')&&p.lengths.matched===p.lengths.legs,
  '需要无飞线的网表同步告警，只能伴有封装内间距错误')
 const a=data.pair.value.schematic.components,z=p.netlist.components
 const review=pinReview(a,z,sheets,rows,b.features,sch.pages)
 check(review.rows.filter(t=>t.kind==='mismatch').length===sheets.differences.length,'两次端点检查数量不符')
 const geometry=captureGeometry(src,data,{components:sheets.components,pads:rows.length})
 let bus
 if([...b.nets.keys()].some(n=>/^M_(DATA_|DQS_)/.test(n))){
  bus=nativeBus(b,p.state.target,data.bus,laneNets(laneMap(src)))
 }
 const {parts,attrs}=records(b)
 check(parts.size===sheets.components,'器件标识数量不符')
 const devices=[],channels=[],blocked=[],index=new Map()
 const aliases=new Map(sheets.aliases),conflict=new Set(sheets.mismatch)
 const physical=Object.groupBy(rows,t=>t.ref)
 const codes=[a,z].map(doc=>Object.values(doc).map(t=>t.props['Channel ID']))
 const unique=codes.every(list=>list.length===new Set(list).size&&list.every(code))
 for(const [uid,part] of parts){
  const {h:{id},v}=part,x=a[uid],y=z[uid],ref=y?.props.Designator
  check(x&&y&&valid(ref)&&y.props['Channel ID']===v.attrs['Channel ID'],'元件身份或原生通道不一致')
  const pages=[...review.locations.get(uid)??[]]
  const info={uid,id,ref,pages}
  for(const k of ['Device','Footprint','Designator']){
   const list=attrs.get(JSON.stringify([id,k]))??[]
   check(valid(y.props[k])&&list.length&&list.every(t=>t.v.value===y.props[k]),'属性与双网表不一致 '+ref)
   if(list.length===1)continue
   check(k==='Device'&&mobile(v)&&!sheets.differences.some(t=>t.ref===ref),'重复属性不具备修正条件 '+ref)
   const item=devicePair(list,id,y.props.Device,src)
   const old=list.find(t=>t.h.id===item.remove)
   index.set(item.remove,old.i)
   devices.push({...info,...item})
  }
  const from=y.props['Channel ID'],to=x.props['Channel ID']
  if(from===to)continue
  const pads=physical[ref]??[],pins=Object.entries(y.pinInfoMap)
  let reason=!unique||codes[1].includes(to)?'标识缺失、重复或目标已被使用':
   !mobile(v)?'器件被锁定、分组或交换引脚':
   !pins.length||pins.some(([num])=>!num)?'有无编号引脚':
   pins.length!==Object.keys(x.pinInfoMap).length||pins.length!==pads.length||
   !pins.every(([n,t])=>n===t.number&&x.pinInfoMap[n]?.number===n&&
    (t.net===x.pinInfoMap[n].net||t.net&&aliases.get(t.net)===x.pinInfoMap[n].net)&&
    pads.filter(r=>r.num===n&&r.net===t.net).length===1)?'引脚或实体焊盘未能一一对应':
   pins.some(([,t])=>conflict.has(t.net))?'所在网络的完整端点清单有差异':''
  const entry={...info,from,to,pins:pins.length}
  // This separate case is available only after board-level conflicts have
  // been isolated. No anonymous contact can stand in for a numbered one.
  if(reason==='有无编号引脚'&&p.errors.length===1&&!sheets.mismatch.length&&!b.guardFailures.length&&
    sheets.differences.every(t=>t.ref!==ref&&(t.pcb===''&&t.sch===null||t.pcb===null&&t.sch===''))){
   try{
    const host=p.state.host.find(t=>t.id===id&&t.uid===uid&&t.ref===ref)
    const proof=channelHoles({part:v,host,footprint:p.state.idx.footprints.get(host?.fp),pads,
     board:y.pinInfoMap,sheet:x.pinInfoMap,aliases})
    entry.pins=proof.numbered
    entry.npth=proof
    reason=''
   }catch(e){reason=e.message}
  }
  if(reason)blocked.push({...entry,reason})
  else{channels.push(entry);index.set(id,part.i)}
 }
 const summary={devices:devices.length,channels:channels.length+blocked.length,eligible:channels.length,
  blocked:blocked.length,pins:review.rows.length,sheets:review.extra.length,stats:review.stats,
  drc:p.errors.length,physical:rows.length,components:parts.size}
 return {p,sheets,geometry,bus,index,view:{summary,devices:devices.sort(sort),channels:channels.sort(sort),
  blocked:blocked.sort(sort),pins:review.rows,extra:review.extra}}
}

export function identityRequest(template,request){
 check(request?.action==='repair-identifiers'&&Array.isArray(request.channels)&&
  request.channels.length<=template.channels.length,'缺少器件标识请求')
 const chosen=new Set(request.channels.map(t=>t?.uid))
 const allowed=template.channels.filter(t=>chosen.has(t.uid))
 const extra=allowed.some(t=>t.npth)?{confirmUnnumbered:true}:{}
 check((allowed.length||template.devices.length)&&eq({...template,channels:allowed,...extra},request),
  '工程、属性、通道、顺序或审批范围与当前复核记录不符')
 return allowed
}

export function identityPlan(src,data,sch,request){
 const state=examine(src,data,sch),{p,index,view}=state
 const {b}=p.state
 const template={action:'repair-identifiers',sha256:b.digest,schematicHash:sch.digest,
  devices:view.devices,channels:view.channels}
 check(view.devices.length+view.channels.length+view.blocked.length>0,'没有可核对的转换标识')
 if(!request)return {view,template}
 const channels=identityRequest(template,request)
 const rows=[...b.rows]
 for(const t of view.devices){
  const i=index.get(t.remove),line=rows[i],[h,v]=record(line)
  check(h.id===t.remove&&v.parentId===t.id&&v.value===t.value,'重复记录失配')
  // Keep the native deletion marker and the full header, including its ticket.
  rows[i]=line.slice(0,line.indexOf('||'))+'|||'
 }
 for(const t of channels){
  const i=index.get(t.id),[h,v]=record(rows[i])
  check(h.type==='COMPONENT'&&h.id===t.id&&v.attrs['Unique ID']===t.uid&&
   v.attrs['Channel ID']===t.from,'器件身份变化')
  let n=0
  rows[i]=rows[i].replace(/("Channel ID"\s*:\s*)"\$[A-Za-z0-9]+"/g,(_,key)=>{
   n++;return key+JSON.stringify(t.to)
  })
  check(n===1&&eq(record(rows[i]),[h,{...v,attrs:{...v.attrs,'Channel ID':t.to}}]),'通道值替换不唯一')
 }
 const candidate=rows.join('\n'),next=parseBoard(candidate)
 check(rows.filter((r,i)=>b.rows[i]!==r).length===channels.length+view.devices.length&&
  next.deleted===b.deleted+view.devices.length&&next.uuid===b.uuid&&
  ['shapes','features','nets','guards','layers','ignored','lockedLayers'].every(k=>eq(b[k],next[k])),
  '标识修正出现额外改动')
 return {state,candidate,view,template}
}

export function verifyIdentity(src,data,sch,request,candidate,last){
 const plan=identityPlan(src,data,sch,request)
 check(plan.candidate===candidate,'候选与独立重算不符')
 const a=plan.state,b=examine(candidate,last,sch),before=a.view.summary,after=b.view.summary
 const expected=structuredClone(a.p.netlist)
 for(const t of request.channels)expected.components[t.uid].props['Channel ID']=t.to
 check(b.p.projectId!==a.p.projectId&&a.p.state.b.uuid===b.p.state.b.uuid&&eq(expected,b.p.netlist)&&
  eq(clean(data.pair.value.schematic),clean(last.pair.value.schematic)),'重开身份、网表或原理图发生非预期变化')
 check(eq(a.geometry,b.geometry)&&eq(a.bus,b.bus)&&
  eq(stableFindings(a.p.errors),stableFindings(b.p.errors)),'器件、走线、制版文件、长度或既有 DRC 发生变化')
 const left=a.view.channels.filter(c=>!request.channels.some(t=>t.uid===c.uid))
 check(!after.devices&&after.channels===before.channels-request.channels.length&&
  eq(left,b.view.channels)&&eq(a.view.blocked,b.view.blocked)&&eq(a.view.pins,b.view.pins)&&
  eq(a.view.extra,b.view.extra)&&eq(a.sheets.differences,b.sheets.differences)&&
  eq(a.sheets.aliases,b.sheets.aliases),'未选通道或引脚差异发生变化')
 const strict=schematicCheck(candidate,last,sch)
 check(strict.summary.channels===after.channels&&strict.summary.pinErrors===after.pins&&
  strict.issues.length===after.pins+after.sheets&&strict.issues.every(t=>['PIN_NET','SHEET_REF'].includes(t.kind)),
  '严格原理图对照与独立分类不符')
 const npth=request.channels.filter(t=>t.npth).map(({ref,npth})=>({ref,...npth}))
 const withHoles=npth.length?{npth,electrical:compareElectrical(data.pair.value.schDrc,last.pair.value.schDrc,0)}:{}
 const verified={status:'HOLD',...withHoles,source:sha(src),hash:sha(candidate),schematic:sch.digest,
  before,after,removed:before.devices,aligned:request.channels.length,
  drc:[before.drc,after.drc],ratlines:[0,0],files:Object.keys(a.geometry.files).length,
  lines:a.geometry.lines.length,diskOnly:a.geometry.diskOnly.length,pairLegs:a.p.lengths.matched,
  memoryNets:a.bus?.size??0,strict:strict.summary.issues,
  warning:'仅恢复器件标识和已核对的通道。未改变引脚、网络、铜桥和铺铜，既有 DRC 及网表差异仍须复核。'}
 return {verified,view:b.view,strict}
}

export function identityPage(plan,verified){
 const payload=JSON.stringify({view:plan.view,...(verified?{verified}:{template:plan.template})}).replaceAll('<','\\u003c')
 return readFileSync(new URL('identifiers.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload)
}
