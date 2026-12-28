// Imported two-terminal sense links may have an extra, numbered mechanical
// pad in the PCB library. No inference of design intent from the name alone.
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {parseBoard,sha} from './copper.mjs'
import {inspected,stableFindings,formatData} from './legacy.mjs'
import {records,checkTiePad} from './ties.mjs'
import {isolatePours} from './pair-pours.mjs'
import {verifiedCopperSnapshot} from './stitch-spacing.mjs'
import {compareLinkFiles} from './tie-plots.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
const value=l=>JSON.parse(l.split('||')[1].trim().replace(/\|$/,'')||'null')
const head=l=>JSON.parse(l.split('||')[0])
const round=x=>+x.toFixed(4)
const near=(a,b)=>Math.abs(a-b)<1e-5
const layers=[1,5,7]
const action='review-numbered-links'
const warning='试验假设这些位置本来就需要采样短接。板级补片不随器件移动，原第三焊盘飞针点会移除。需核对设计意图、装配、回流和电气性能，不能直接投产。'

export function numberedPad(v){
 const id=v.num
 check(['1','2','3'].includes(id)&&v.topSolderExpansion===0&&v.topPasteExpansion===0&&
  v.bottomSolderExpansion===0&&v.bottomPasteExpansion===0&&v.defaultPad.radius===0&&v.padAngle===90&&
  ['connectMode','spokeSpace','spokeWidth','spokeAngle'].every(k=>v[k]===null),'编号焊盘不是无扩展的矩形')
 check(v.relativeAngle===0,'焊盘相对角度不支持')
 const q=checkTiePad({...v,num:id==='3'?'':id,relativeAngle:null,topSolderExpansion:null,topPasteExpansion:null})
 if(q)return {...v,centerX:q.centerX,defaultPad:q.defaultPad}
}
export function stripFill(x,y,layerId,horizontal,nets){
 check(layers.includes(layerId)&&nets.length===2&&nets.every(Boolean)&&nets[0]!==nets[1],'铜桥两端或图层无效')
 const w=horizontal?7.5:2.5,h=horizontal?2.5:7.5
 const path=[x-w,y-h,'L',x+w,y-h,x+w,y+h,x-w,y+h,x-w,y-h].map(v=>typeof v==='number'?round(v):v)
 return {partitionId:'',groupId:0,netName:'',layerId,width:0,fillStyle:'SOLID',path:[path],locked:false,zIndex:-1,
  isBridgingCopper:layerId===1,networkList:layerId===1?nets:[],refs:null}
}
export function contactRequest(p){
 return {action,sha256:p.sha256,schematic:p.schematic,acceptBoardFills:true,acceptProbeRemoval:true,
  sharedFootprint:p.fp,lockedInstances:p.items.filter(t=>t.locked).map(t=>t.ref),
  confirmed:p.items.map(({ref,nets})=>({ref,nets}))}
}
function rawPads(b,fp){
 const pads=[],parts=new Map()
 let current=false,pcb=false,found=0
 for(const [i,line] of b.rows.entries()){
  if(line.startsWith('{"type":"DOCHEAD"')){
   const d=value(line)
   current=d.docType==='FOOTPRINT'&&d.uuid===fp
   pcb=d.docType==='PCB'
   if(current)found++
  }
  if(current&&line.startsWith('{"type":"PAD"'))pads.push({id:head(line).id,i,v:value(line)})
  if(pcb&&line.startsWith('{"type":"COMPONENT"'))parts.set(head(line).id,value(line))
 }
 check(found===1&&pads.length===3&&eq(pads.map(t=>t.v.num).sort(),['1','2','3']),'共享封装不是唯一的三焊盘定义')
 return {pads:pads.sort((a,b)=>a.v.num.localeCompare(b.v.num)),parts}
}
function convert(b,raw,items){
 const rec=records(b),rows=b.rows.slice(),added=[]
 const edit=(i,v)=>{
  const l=rows[i]
  rows[i]=l.slice(0,l.indexOf('||')+2)+(v?JSON.stringify(v):'')+'|'+(l.endsWith('\r')?'\r':'')
 }
 for(const {i,v} of raw.pads)edit(i,numberedPad(v))
 for(const t of items){
  for(const {id,v} of raw.pads){
   const key=JSON.stringify(['PAD_NET',t.id,v.num,id]),link=rec.links.get(key)
   const padNet=v.num==='3'?'':t.nets[+v.num-1]
   check(link&&eq(link.v,{partitionId:'',padNet,padLen:0,attrsMap:{}}),'原始焊盘网络或附加属性不同 '+t.ref)
   if(v.num==='3')edit(link.i,undefined)
  }
  const {x,y}=raw.parts.get(t.id)
  for(const k of layers){
   const id=sha(b.digest+'/numbered-tie/'+t.id+'/'+k).slice(0,16)
   check(!rec.used.has(id)&&Number.isSafeInteger(++rec.ticket),'补片编号冲突')
   rec.used.add(id)
   added.push(JSON.stringify({type:'FILL',ticket:rec.ticket,id})+'||'+JSON.stringify(stripFill(x,y,k,t.horizontal,t.nets))+'|')
  }
 }
 rows.splice(-1,0,...added)
 return rows.join('\n')
}
// Two matching links must sense opposite ends of the same inductor.
// Confirm the series element (when present) against both native netlists
// and the local page. A name match alone never establishes this topology.
export function contactPairs(host,pcb,schematic,sch,items){
 const valid=host.filter(c=>{
  if(!/^(PL|PR)\d+$/.test(c.ref)||c.pads.length!==2)return false
  if(!sch.pages.some(p=>p.parts.some(t=>t.ref===c.ref&&t.uid===c.uid)))return false
  return [pcb,schematic].every(n=>{
   const z=n.components[c.uid]
   return z?.props?.Designator===c.ref&&z.props.Footprint===c.fp&&
    eq(Object.keys(z.pinInfoMap).sort(),['1','2'])&&['1','2'].every(i=>{
     const net=z.pinInfoMap[i].net
     return !!net&&c.pads.some(p=>p.num===i&&p.net===net)
    })
  })
 })
 const pair=c=>['1','2'].map(k=>c.pads.find(p=>p.num===k).net)
 const leads=items.map(t=>{
  const tip=t.nets[1],rx=/^(ISEN[A-Z]*\d+)([PN])(_[A-Z0-9_]+)$/
  const options=rx.test(tip)?[{net:tip}]:valid.filter(c=>/^PR/.test(c.ref)&&pair(c).includes(tip))
   .map(c=>({net:pair(c).find(n=>n!==tip),via:c.ref})).filter(q=>rx.test(q.net))
  check(options.length===1,'采样网络不唯一或缺少串联电阻证据 '+t.ref)
  const {net,via}=options[0],m=rx.exec(net)
  return {ref:t.ref,port:t.nets[0],net,via:via??null,polarity:m[2],group:m[1]+m[3]}
 })
 const pairs=[]
 for(const key of new Set(leads.map(l=>l.group))){
  const list=leads.filter(t=>t.group===key),p=list.find(t=>t.polarity==='P'),n=list.find(t=>t.polarity==='N')
  check(list.length===2&&p&&n&&p.port!==n.port,'采样正负端不完整 '+key)
  const options=valid.filter(c=>/^PL/.test(c.ref)&&eq(pair(c),[p.port,n.port]))
  check(options.length===1,'电感两端或对应图纸不唯一 '+key)
  pairs.push({inductor:options[0].ref,p,n})
 }
 check(pairs.length&&new Set(pairs.map(q=>q.inductor)).size===pairs.length,'采样回路重复')
 return pairs
}
export function numberedPlan(src,data,sch,request){
 const b=parseBoard(src),target=data.net.value.target
 const {rows,rats}=inspected(data.drc,target),originRow=value(b.rows.findLast(l=>l.startsWith('{"type":"CANVAS"')))
 const origin=[originRow.originX,originRow.originY]
 check(sch?.digest&&target.uuid===b.uuid&&!rats.length&&layers.every(k=>!b.lockedLayers.has(k))&&
  eq(layers.map(k=>b.layers.get(k)),['TOP','TOP_SOLDER_MASK','TOP_PASTE_MASK'])&&
  ['pads','pair','lines'].every(k=>data[k]?.ok&&eq(data[k].value.target,target))&&data.lines.value.source===b.digest,
  '需要同一板图的独立检查、可编辑铜层及关联原理图')
 const {pcb,schematic}=data.pair.value,host=data.pads.value.components
 const all=host.filter(c=>pcb.components[c.uid]?.props?.Name==='ISEN_SHORT /NI'&&c.pads.some(p=>p.num==='3'))
 const fp=all[0]?.fp
 check(fp&&all.length<=128&&all.every(c=>c.fp===fp)&&host.filter(c=>c.fp===fp).length===all.length&&
  host.length===b.inventory.COMPONENT&&new Set(all.map(c=>c.ref)).size===all.length,'无可核对的单一编号采样封装或包含混用实例')
 const raw=rawPads(b,fp),removed=new Set()
 const items=all.map(c=>{
  const {id,uid,ref,locked}=c,part=raw.parts.get(id),p=pcb.components[uid],s=schematic.components[uid]
  const page=sch.pages.filter(t=>t.parts.some(v=>v.uid===uid&&v.ref===ref))
  check(page.length===1&&c.layer===1&&c.map.length===3&&c.pads.length===3&&typeof locked==='boolean'&&
   part.locked===locked&&!part.partitionId&&!part.groupId&&part.layerId===1&&near(part.x,c.x)&&near(part.y,c.y)&&
   part.angle%90===0&&near(part.angle,c.angle)&&part.attrs.Name==='ISEN_SHORT /NI'&&
   [p,s].every(t=>t?.props?.Footprint===fp&&t.props.Designator===ref&&t.props.Name===part.attrs.Name&&t.props['Unique ID']===uid)&&
   p.props.Device===s.props.Device&&eq(Object.keys(s.pinInfoMap).sort(),['1','2'])&&
   eq(Object.keys(p.pinInfoMap).sort(),['1','2','3'])&&eq(p.pinInfoMap['3'],{name:'',number:'3',net:'',pinClass:'',pinDifferentialPairClass:''}),
   '图页、第三脚、封装、锁定状态或位号不匹配 '+ref)
  const nets=['1','2'].map(n=>s.pinInfoMap[n].net)
  check(nets.every(n=>n&&b.nets.has(n))&&nets[0]!==nets[1],'采样脚缺少两个独立网络 '+ref)
  const horizontal=part.angle%180===0,angle=part.angle*Math.PI/180
  const pads=raw.pads.map(t=>{
   const {num,centerX}=t.v,n=num==='3'?'':nets[+num-1]
   const q=c.pads.find(a=>a.num===num),f=b.features.find(a=>a.id===id+'/'+t.id&&a.kind==='PAD')
   const X=part.x+centerX*Math.round(Math.cos(angle)),Y=part.y+centerX*Math.round(Math.sin(angle))
   check(q?.id===id+t.id&&q.parent===id&&q.net===n&&q.layer===1&&!q.hole&&!q.dx&&!q.dy&&!q.plated&&
    eq(q.pad,['RECT',5,num==='3'?5:17,0])&&Math.abs(q.x-X)<=.05001&&Math.abs(q.y-Y)<=.05001&&
    f?.net===n&&near(f.center[0],X)&&near(f.center[1],Y)&&f.layer===1&&p.pinInfoMap[num].net===n&&
    c.map.some(m=>m.primitiveId===t.id&&m.padNumber===num&&m.net===n),'引脚几何、封装或网表不符 '+ref+'.'+num)
   return q.id
  })
  const tracks=[]
  for(const [i,j] of [[0,1],[0,2],[1,2]]){
   const hits=rows.filter(r=>r.objs?.includes(pads[i])&&r.objs.includes(pads[j]))
   const r=hits[0],d=r?.explanation?.errData
   check(hits.length===1&&r.errorType==='Clearance Error in the same footprint'&&r.errorObjType==='SMD Pad to SMD Pad'&&
    d.isInSameComponent&&d.clearance*10<=7&&d.clearance*10>3&&near(d.minDistance*10,j===1?3:0)&&eq(d.layerIds,[1]),
    '同一封装的三项间距记录不符 '+ref)
   removed.add(r)
  }
  for(const r of rows)if(!removed.has(r)&&r.objs?.some(x=>pads.includes(x))){
   const trace=b.items.get(r.objs[0]),d=r.explanation?.errData
   check(r.errorType==='Clearance Error'&&r.errorObjType==='SMD Pad to Track'&&r.objs[1]===pads[2]&&
    d.obj1===trace?.id&&d.obj2===pads[2]&&trace.layer===1&&!trace.via&&nets.includes(trace.net)&&eq(d.layerIds,[1]),
    '存在未解释的其他焊盘冲突 '+ref)
   tracks.push(trace.id);removed.add(r)
  }
  return {ref,id,uid,locked,horizontal,center:[round(c.x-origin[0]),round(c.y-origin[1])],
   at:[part.x,part.y],angle:part.angle,page:page[0].name,nets,tracks}
 })
 const pairs=contactPairs(host,pcb,schematic,sch,items)
 const preview={sha256:b.digest,schematic:sch.digest,items,pairs,fp,drc:rows.length,count:removed.size,warning}
 if(request!==undefined)check(eq(request,contactRequest(preview)),'请逐项确认全部采样短接、锁定实例、共用封装和飞针变化')
 const candidate=convert(b,raw,items)
 return {preview,remaining:rows.filter(t=>!removed.has(t)),...(request?{candidate}:{})}
}
const sans=({projectId,...v})=>v
const byId=a=>a.toSorted((x,y)=>x.id.localeCompare(y.id,'en'))
function checkNets(left,right,items){
 const expected=structuredClone(sans(left))
 for(const t of items){
  const p=expected.components[t.uid].pinInfoMap
  check(p['3'].net===''&&p['3'].number==='3','原第三脚缺失或接有网络')
  delete p['3']
 }
 check(eq(expected,sans(right)),'移除空第三脚以外的网表变化')
}
function checkParts(left,right,items){
 const a=byId(left.pads.value.components),b=byId(right.pads.value.components)
 check(a.length===b.length,'器件数变化')
 for(const [i,c] of a.entries()){
  const z=b[i],target=items.find(t=>t.id===c.id)
  if(!target){check(eq(c,z),'无关器件或焊盘变化 '+c.ref);continue}
  const {pads,map,...rest}=c,{pads:next,map:links,...actual}=z
  check(eq(rest,actual)&&eq(map.filter(v=>v.padNumber!=='3'),links)&&next.length===2,'元件位置、锁定或引脚映射发生变化 '+c.ref)
  for(const p of pads.filter(t=>t.num!=='3')){
   const q=next.find(t=>t.id===p.id),key=target.horizontal?'x':'y'
   const axis=target.at[target.horizontal?0:1]
   const expected=axis+11*Math.sign(p[key]-axis)
   // Host pad centers are quantized to 0.1 mil. CAM and probe checks below
   // independently require the exact pad flash position and dimensions.
   check(q&&eq({...p,pad:['RECT',5,15,0],[key]:q[key]},q)&&
    Math.abs(q[key]-expected)<=.05001,'重开焊盘外缘或属性变化 '+c.ref)
  }
 }
}
// Native exports use synthetic NET_n labels on some named nets. Match
// their complete physical endpoint multisets, never a partial name.
export function checkProbeGroups(host,probe,items,after=false){
 const endpoints=new Map(),labels=new Map(),groups=new Map()
 const add=(m,k,v)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(v)}
 for(const c of host)for(const p of c.pads)if(p.net)add(endpoints,p.net,c.ref+'_'+p.num)
 const records=new Map()
 for(const row of probe.pins.rows){add(labels,row[1],row[6]);add(groups,row[6],row[1]);add(records,row[1],row.slice(1))}
 for(const {ref,nets} of items)for(let i=0;i<3;i++){
  const id=ref+'_'+(i+1),names=labels.get(id)
  if(after&&i===2){check(!names,'仍存在第三脚飞针 '+ref);continue}
  const expected=i===2?[id]:endpoints.get(nets[i])
  // The exporter emits two identical rows for some DIP contacts. Collapse
  // only these for endpoint matching. Compare all raw rows across runs.
  const unique=expected&&expected.map(label=>{
   const list=records.get(label)
   check(list?.length===1||list?.length===2&&list[0][4]==='DIP'&&eq(list[0],list[1]),'飞针同号触点不一致 '+label)
   return label
  })
  check(unique&&names?.length===1&&names[0]&&eq([...new Set(groups.get(names[0]))].sort(),unique.toSorted()),
   '飞针网络的全部引脚不一致 '+id)
 }
}
export function verifyControl(src,data,control){
 const {candidate,report}=isolatePours(src,control.saved,control.raw,true,true,true)
 const source=inspected(data.drc,data.net.value.target)
 const {target,before,after}=control.raw.value
 const last=control.data,board=parseBoard(candidate)
 check(report.changed&&candidate===control.src&&last.lines.value.source===board.digest&&
  eq(data.lines.value.shapes,last.lines.value.shapes)&&eq(data.pads.value.components,last.pads.value.components)&&
  eq(sans(data.net.value.netlist),sans(last.net.value.netlist)),'对照工程不是原板仅重铺结果')
 for(const z of [before,after,last.drc.value.before]){
  const tab=z===last.drc.value.before?last.net.value.target:target
  const audit=inspected({ok:true,value:{action:'inspect',target:tab,before:z}},tab)
  check(!audit.rats.length&&eq(stableFindings(source.rows),stableFindings(audit.rows)),'对照工程的重铺改变了原板 DRC')
 }
 return verifiedCopperSnapshot(board,last)
}
export function verifyNumbered(src,data,sch,request,saved,raw,isolated,last,control){
 const {preview,remaining,candidate}=numberedPlan(src,data,sch,request)
 const {items}=preview
 const cache=isolatePours(candidate,saved,raw,true,true,true)
 check(cache.report.changed>0&&cache.candidate===isolated,'复检工程不是已核对的补片与重铺结果')
 const a=verifiedCopperSnapshot(parseBoard(src),data),b=verifiedCopperSnapshot(parseBoard(isolated),last)
 const {target,before,after}=raw.value
 const sessions=[data.net.value.target,target,last.net.value.target,control.raw.value.target,control.data.net.value.target].map(t=>t.parentProjectUuid)
 check(sessions.every(Boolean)&&new Set(sessions).size===5,'原板与两组重铺、重开必须独立')
 const expected=stableFindings(remaining)
 for(const v of [before,after]){
  const checkup=inspected({ok:true,value:{action:'inspect',target,before:v}},target)
  check(!checkup.rats.length&&eq(expected,stableFindings(checkup.rows)),'重铺前后出现额外变化')
 }
 check(!b.rats.length&&eq(expected,stableFindings(b.rows)),'复检错误与原板剩余错误不一致')
 for(const [o,d] of [[a,data],[b,last]]){
  check(eq(d.net.value.netlist,d.pair.value.pcb)&&d.lines.ok&&d.lines.value.source===o.b.digest&&
   eq(d.lines.value.target,d.net.value.target)&&eq(d.pair.value.target,d.net.value.target)&&d.pair.ok&&
   !d.lines.value.absent.length&&d.lines.value.shapes.length===o.b.inventory.LINE,'主机走线或逻辑网表证据不完整')
 }
 checkNets(data.net.value.netlist,last.net.value.netlist,items)
 checkParts(data,last,items)
 check(eq(sans(data.pair.value.schematic),sans(last.pair.value.schematic))&&
  eq(data.lines.value.shapes,last.lines.value.shapes)&&eq(a.origin,b.origin)&&eq(data.bus.value.lengths,last.bus.value.lengths)&&
  eq(data.lengths.value.pairs,last.lengths.value.pairs),'原理图、走线、原点或原生长度变化')
 const problem=(src,s,d)=>formatData(src,s.b,d.fmt).problems.map(({offset,fileLine,recordIndex,...rest})=>rest)
 const old=problem(src,a,data)
 check(eq(old,problem(isolated,b,last)),'原有格式问题有变化')
 const normalized=verifyControl(src,data,control)
 for(const [s,d] of [[a,data],[normalized,control.data],[b,last]]){
  checkProbeGroups(d.pads.value.components,JSON.parse(s.files.get('FlyingProbeTesting.json')),items,s===b)
 }
 const plots=compareLinkFiles(normalized.files,b.files,items,true)
 return {type:action,status:'HOLD',source:a.b.digest,hash:b.b.digest,
  drc:[a.rows.length,b.rows.length],ratlines:[a.rats.length,b.rats.length],components:data.pads.value.components.length,
  pairs:preview.pairs.length,sites:items.length,locked:items.filter(t=>t.locked).length,removedProbePads:items.length,
  sameFootprint:items.length*3,trackToPad:items.reduce((n,t)=>n+t.tracks.length,0),
  unchangedTracks:a.b.inventory.LINE,unchangedVias:a.vias.length,unchangedHoles:remaining.filter(t=>t.errorObjType==='Hole to Hole').length,
  layers:a.layers.size,pours:cache.report.outlines,plots,formatErrors:old.filter(p=>p.severity==='error').length,warning}
}
export function contactPage(preview,verified){
 const payload=JSON.stringify({preview,verified,request:contactRequest(preview)}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./numbered-links.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload)
}
