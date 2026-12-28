// Recover a pinless silkscreen marker using only the source board's
// embedded libraries. Never synthesize an electrical part or a pin.
import {isDeepStrictEqual as eq} from 'node:util'
import {sha} from './copper.mjs'
import {formatData} from './legacy.mjs'
const check=(ok,m)=>{if(!ok)throw Error(m)}
function records(lines){
 const docs=new Map(),all=[]
 let doc
 for(const [i,l] of lines.entries()){
  if(!l.trim())continue
  const split=l.indexOf('||')
  check(split>0,'工程记录分隔不完整')
  const h=JSON.parse(l.slice(0,split)),raw=l.slice(split+2).trim().replace(/\|$/,'')
  const v=raw?JSON.parse(raw):null
  if(h.type==='DOCHEAD'){
   check(v?.uuid&&!docs.has(v.uuid),'文档标识重复')
   doc={...v,lines:[],rows:[],i}
   docs.set(v.uuid,doc)
  }
  check(doc,'缺少文档头')
  const t={i,h,v,doc:doc.uuid}
  doc.lines.push(l);doc.rows.push(t);all[i]=t
 }
 return {all,docs}
}
function one(arr,msg){
 check(arr.length===1,msg)
 return arr[0]
}
function libraries(pcb,sch,props){
 const keep=[],get=(type,id)=>{
  const d=pcb.docs.get(id)
  check(d?.docType===type&&d.lines.length<1000&&d.rows.every(t=>t.v!==null),'库记录存在歧义 '+type)
  const prev=sch.docs.get(id)
  if(prev)check(eq(prev.lines,d.lines),'板图和图页的同名库内容不同')
  else keep.push(...d.lines)
  return d.rows
 }
 const device=get('DEVICE',props.Device)
 const meta=one(device.filter(t=>t.h.type==='META'),'设备定义不唯一').v
 const a=meta.attributes
 check(device.length===2&&a?.Footprint===props.Footprint&&a.Symbol&&meta.title===props.DeviceName&&
  a['Convert to PCB']==='yes'&&a['Add into BOM']==='yes'&&a['Add into BOM']===props['Add into BOM']&&
  props['Convert to PCB']==='yes'&&props.Name===''&&a.Name===''&&props.Description===''&&!a['3D Model'],
  '设备与板图身份、BOM 或封装不一致')
 const symbol=get('SYMBOL',a.Symbol)
 const part=one(symbol.filter(t=>t.h.type==='PART'),'图符须只有一个单元')
 check(part.h.id===part.v.title&&symbol.every(t=>['DOCHEAD','META','CANVAS','PART','ELE_PLACEHOLDER','RECT','TEXT'].includes(t.h.type)),
  '仅接受由文字和矩形组成的无引脚图符')
 const rects=symbol.filter(t=>t.h.type==='RECT').map(t=>t.v)
 const label=one(symbol.filter(t=>t.h.type==='TEXT'),'图符标注不唯一').v
 check(label.partId===part.h.id&&label.value===meta.title&&label.value.length<=16&&label.rotation===0&&
  Math.abs(label.x)<=50&&Math.abs(label.y)<=45&&rects.length>0&&rects.every(t=>t.partId===part.h.id&&
   [t.dotX1,t.dotX2,t.dotY1,t.dotY2].every(n=>Number.isFinite(n)&&Math.abs(n)<=25)),'图符外形或名称不符合标记要求')
 const fp=get('FOOTPRINT',props.Footprint)
 const kinds=['DOCHEAD','META','CANVAS','LAYER','PRIMITIVE','RULE','LAYER_PHYS','SILK_OPTS','ACTIVE_LAYER',
  'RULE_TEMPLATE','PREFERENCE','PANELIZE','ELE_PLACEHOLDER','FILL','ATTR']
 check(fp.every(t=>kinds.includes(t.h.type))&&fp.filter(t=>t.h.type==='FILL').length&&
  fp.filter(t=>t.h.type==='FILL').every(t=>[3,4].includes(t.v.layerId)&&t.v.netName===''&&!t.v.isBridgingCopper)&&
  fp.filter(t=>t.h.type==='ATTR').every(t=>t.v.layerId===3||t.v.layerId===4)&&
  one(fp.filter(t=>t.h.type==='META'),'封装定义不唯一').v.title===props.FootprintName,'标记封装不是纯丝印或存在导电图元')
 return {keep,symbol:a.Symbol,part:part.h.id,rects:rects.map(t=>[t.dotX1,t.dotY1,t.dotX2,t.dotY2])}
}
function replaceString(line,key,value){
 const token=JSON.stringify(key)+':""'
 check(line.split(token).length===2&&typeof value==='string'&&value,'标识必须是唯一的空字段')
 return line.replace(token,()=>JSON.stringify(key)+':'+JSON.stringify(value))
}
function addField(line,key,value){
 check(/\}\|\r?$/.test(line),'缺少字段的记录结尾不完整')
 return line.replace(/\}\|(\r?)$/,(_,cr)=>','+JSON.stringify(key)+':'+JSON.stringify(value)+'}|'+cr)
}
export function deletedParent(doc,t,p){
 const parent=one(doc.rows.filter(q=>q.h.type==='POUR'&&q.h.id===p.value),'找不到唯一的旧铺铜轮廓')
 check(p.field==='id[1]'&&p.value&&t.h.type==='POURED'&&t.h.id===JSON.stringify(['POURED',p.value])&&
  parent.v===null&&parent.h.ticket>t.h.ticket&&Array.isArray(t.v?.pourFill)&&
  doc.rows.filter(q=>q.h.id===t.h.id).length===1,'拒绝删除活动、未知或时间顺序不符的铺铜缓存')
}
function pcbFormat(b,table,fmt){
 const lines=b.rows.slice(),doc=table.docs.get(b.uuid),fields=[],dropped=[]
 const {problems,counts}=formatData(lines.join('\n'),b,fmt)
 for(const p of problems){
  const i=p.fileLine-1,t=table.all[i]
  check(t?.doc===b.uuid&&p.docUuid===b.uuid&&p.docType==='PCB'&&t.h.type===p.type&&t.h.id===p.id&&
   i===p.recordIndex&&t.v&&lines[i]===b.rows[i],'PCB 格式定位不符')
  if(p.severity==='info'&&p.code==='REF_UNVERIFIABLE'&&p.type==='META'&&p.field==='board')continue
  if(p.severity==='warning'&&p.code==='REF_DANGLING'&&p.type==='POURED'){
   deletedParent(doc,t,p)
   lines[i]=undefined;dropped.push(p.value);continue
  }
  check(p.severity==='error'&&p.code==='SCHEMA_REQUIRED'&&!Object.hasOwn(t.v,p.field),'不支持的 PCB 格式问题')
  let value
  if(p.type==='PREFERENCE'&&p.field==='preferenceConfig'&&p.id==='PREFERENCE')value=''
  else{
   const kind=['DRC','PARTITION','BOARDSHAPE','PROHIBITEDREGION'].find(k=>p.id===JSON.stringify(['PRIMITIVE',k,0]))
   check(kind&&p.type==='PRIMITIVE'&&p.field==='display','不是已知显示选项')
   const base=doc.rows.filter(q=>q.h.type==='PRIMITIVE'&&q.h.id===JSON.stringify(['PRIMITIVE',kind]))
   value=['DRC','BOARDSHAPE'].includes(kind)?true:one(base,'缺少同类显示属性').v?.display
   check(typeof value==='boolean','缺少同类显示属性')
  }
  lines[i]=addField(lines[i],p.field,value)
  fields.push({id:p.id,field:p.field,value})
 }
 return {fields,dropped,lines,counts}
}
export function sheetEvidence(sch,data){
 const page=one(sch.pages,'仅支持单页原理图'),file=one(sch.files.filter(f=>f.name===page.name),'缺少原理图文件')
 const sheet=data.sheet,f=sheet?.format
 check(!page.deleted&&sheet?.pageUuid===page.uuid&&sheet.hash===sha(file.text)&&sheet.project===data.pair.value.project&&
  f.input.bytes===Buffer.byteLength(file.text)&&f.input.records===file.text.split('\n').filter(l=>l.trim()).length&&
  f.docs.filter(d=>d.docType==='SCH_PAGE'&&d.uuid===page.uuid).length===1&&
  ['error','warning','info'].every(k=>f.summary[k]===f.problems.filter(p=>p.severity===k).length),'缺少同工程完整图页格式检查')
 return {page,file,f}
}
function sheetFormat(page,f,L,source){
 const doc=source.docs.get(page.uuid),lines=L.slice(),texts=[]
 let canvas=false
 check(doc?.docType==='SCH_PAGE'&&doc.i+doc.lines.length===L.length&&L.at(-1).trim(),'图页应位于文件末尾')
 for(const p of f.problems){
  check(p.docUuid===page.uuid&&p.docType==='SCH_PAGE','格式问题涉及其他库或页面')
  if(p.severity==='info'&&p.code==='REF_UNVERIFIABLE'&&p.type==='META'&&p.field==='schematic')continue
  if(p.severity==='warning'&&p.code==='COMPANION_MISSING'){
   check(!canvas&&!doc.rows.some(t=>t.h.type==='CANVAS'||t.h.id==='CANVAS'||t.h.ticket===1)&&p.message.includes('CANVAS'),
    '无法确认缺少的画布记录')
   canvas=true;continue
  }
  const i=p.fileLine-1,t=source.all[i]
  check(t?.doc===page.uuid&&t.h.type==='TEXT'&&p.id===t.h.id&&p.type==='TEXT'&&p.recordIndex===i&&p.field==='strikeout'&&
   p.severity==='error'&&p.code==='SCHEMA_REQUIRED'&&t.v&&!Object.hasOwn(t.v,'strikeout')&&lines[i]===L[i],'未知图页格式问题')
  lines[i]=addField(lines[i],'strikeout',false);texts.push(p.id)
 }
 return {lines,canvas,texts,doc}
}
// Candidate whitespace within the envelope of existing drawing blocks.
// Leave room for labels. A user must confirm placement in the editor.
export function markerSites(rows){
 const bounds=[],blocked=[],layout=[]
 const box=(a,b,c,d,m=0)=>[Math.min(a,c)-m,Math.min(b,d)-m,Math.max(a,c)+m,Math.max(b,d)+m]
 for(const {h,v} of rows){
  if(!v)continue
  check(v.yAxisDirection!=='down','图页坐标方向不支持')
  if(h.type==='RECT'){
   const r=box(v.dotX1,v.dotY1,v.dotX2,v.dotY2)
   bounds.push(r);blocked.push(r)
  }else if(h.type==='LINE'){
   const r=box(v.startX,v.startY,v.endX,v.endY,5)
   blocked.push(r);layout.push([v.startX,v.startY,v.endX,v.endY])
  }else if(h.type==='COMPONENT'){
   blocked.push(box(v.x,v.y,v.x,v.y,85))
  }else if(h.type==='TEXT'||h.type==='ATTR'&&(v.valueVisible||v.keyVisible)){
   if(!Number.isFinite(v.x)||!Number.isFinite(v.y))continue
   const size=v.fontSize||14,w=size*(String(v.value??'').length+1)
   blocked.push(box(v.x-w,v.y-2*size,v.x+w,v.y+2*size))
  }else check(['DOCHEAD','META','CANVAS','ATTR','WIRE','ELE_PLACEHOLDER'].includes(h.type),'未知图页图元 '+h.type)
 }
 check(bounds.length&&blocked.every(r=>r.every(Number.isFinite)),'无法定位图框或线段')
 const area=bounds.reduce(([a,b,c,d],[x,y,u,v])=>[Math.min(a,x),Math.min(b,y),Math.max(c,u),Math.max(d,v)])
 const [left,low,right,high]=area,sites=[]
 check(right-left<12000&&high-low<12000&&blocked.length<60000,'图纸范围过大')
 for(let y=Math.ceil((low+90)/50)*50;y<high-85&&sites.length<12;y+=50)
  for(let x=Math.ceil((left+110)/50)*50;x<right-130&&sites.length<12;x+=100){
   if(blocked.some(([a,b,c,d])=>a<=x+125&&c>=x-100&&b<=y+78&&d>=y-85))continue
   sites.push([x,y])
  }
 check(sites.length,'没有找到可供选择的图页空位')
 const clearance=([x,y])=>Math.min(x-left,right-x,y-low,high-y,...blocked.map(([a,b,c,d])=>
  Math.hypot(Math.max(a-x-125,x-100-c,0),Math.max(b-y-78,y-85-d,0))))
 const scores=new Map(sites.map(t=>[t,clearance(t)]))
 sites.sort((a,b)=>scores.get(b)-scores.get(a))
 return {sites,bounds,area,layout}
}
export function markerSource(b,sch,data,m,site){
 const {page,file,f}=sheetEvidence(sch,data)
 const L=file.text.split('\n'),source=records(L),pcb=records(b.rows)
 const {doc,lines,canvas,texts}=sheetFormat(page,f,L,source)
 const part=one(pcb.docs.get(b.uuid).rows.filter(t=>t.h.type==='COMPONENT'&&t.h.id===m.id),'板上标记身份不唯一')
 const props=data.pair.value.pcb.components[m.uid].props
 check(!part.v.locked&&[1,2].includes(part.v.layerId)&&part.v.attrs['Unique ID']===''&&part.v.attrs['Channel ID']===''&&
  !part.v.attrs['Reuse Block']&&!part.v.attrs['Group ID']&&props['Channel ID']===''&&
  props['PCB Layer']===(part.v.layerId===1?'TopLayer':'BottomLayer')&&/^[A-Za-z]+\d{1,5}$/.test(m.ref)&&
  m.uid==='UNIQUE'+m.ref&&!page.parts.some(t=>t.uid===m.uid||t.ref===m.ref),'位置、空标识、图页或板上标记不匹配')
 const lib=libraries(pcb,source,props),format=pcbFormat(b,pcb,data.fmt)
 const view=markerSites(doc.rows),[x,y]=site??view.sites[0]
 check(view.sites.some(t=>eq(t,[x,y])),'标记位置已过期')
 const id=key=>sha(JSON.stringify([sch.digest,m.id,key])).slice(0,16)
 const ids=new Set(doc.rows.map(t=>t.h.id)),cr=L[doc.i].endsWith('\r')?'\r':''
 let num=Math.max(...doc.rows.map(t=>t.h.ticket))
 check(Number.isSafeInteger(num)&&num<2**31-32,'无法给图符分配记录序号')
 const emit=(type,key,obj)=>{
  const k=id(key)
  check(!ids.has(k),'新增图符标识发生冲突');ids.add(k)
  return JSON.stringify({type,ticket:++num,id:k})+'||'+JSON.stringify(obj)+'|'+cr
 }
 const fields={Symbol:lib.symbol,Device:props.Device,'Unique ID':m.uid,'Add into BOM':props['Add into BOM'],
  'Convert to PCB':props['Convert to PCB'],Footprint:props.Footprint,Designator:m.ref,Name:'',
  'Reuse Block':'','Group ID':'','Channel ID':null,'PCB Layer':props['PCB Layer']}
 const attrs={Footprints:'[]',Devices:'[]',DeviceName:null,FootprintName:null,pinClass:{},differentialPairClass:{},Symbols:'[]'}
 const component=emit('COMPONENT','part',{partId:lib.part,x,y,rotation:0,isMirror:false,attrs,zIndex:20000,yAxisDirection:'up'})
 const extra=Object.entries(fields).map(([key,value])=>{
  const show=key==='Designator'
  return emit('ATTR',key,{x:show?x-10:null,y:show?y+36:null,rotation:0,color:null,fontFamily:null,fontSize:null,fontWeight:false,
   italic:false,underline:false,align:null,value,keyVisible:null,valueVisible:show||null,key,fillColor:null,parentId:id('part'),
   zIndex:show?2:1,locked:false,yAxisDirection:'up'})
 })
 if(canvas)lines.splice(doc.i+2,0,JSON.stringify({type:'CANVAS',ticket:1,id:'CANVAS'})+'||'+
  JSON.stringify({originX:0,originY:0,yAxisDirection:'up'})+'|'+cr)
 // Move the file's last delimiter to the inserted boundary. A missing
 // terminator here can glue the new COMPONENT to the previous ATTR.
 if(!L.at(-1).trim().endsWith('|')){
  lines[lines.length-1]=lines.at(-1).replace(/\r?$/,()=> '|'+cr)
  extra[extra.length-1]=extra.at(-1).replace(/\|\r?$/,'')
 }
 const text=[...lines.slice(0,doc.i),...lib.keep,...lines.slice(doc.i),component,...extra].join('\n')
 const files=sch.files.map(t=>t===file?{name:file.name,text}:t)
 const next={...sch,files,pages:[{...page,parts:[...page.parts,{uid:m.uid,ref:m.ref}]}],
  digest:sha(JSON.stringify([sch.folder,files.map(f=>[f.name,sha(f.text)])]))}
 const board=channel=>{
  const rows=format.lines.slice()
  let l=replaceString(rows[part.i],'Unique ID',m.uid)
  if(channel)l=replaceString(l,'Channel ID',channel)
  rows[part.i]=l
  return rows.filter(t=>t!==undefined).join('\n')
 }
 const details={...view,site:[x,y],ref:m.ref,name:m.name,uid:m.uid,id:m.id,device:props.Device,
  label:props.DeviceName,layer:props['PCB Layer'],position:[part.v.x,part.v.y],symbol:lib.symbol,footprint:props.Footprint,
  rects:lib.rects,page:page.name,bom:props['Add into BOM'],fields:format.fields,dropped:format.dropped,
  texts:texts.length,canvas,sheetHash:next.digest}
 return {details,next,board}
}
