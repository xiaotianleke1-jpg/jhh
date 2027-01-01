// Legacy folder import. Resolve only missing schema fields and hidden
// per-instance shadow attributes. Never replace a live library binding.
// The journal is local and can reproduce the original stream byte-for-byte.
import {isDeepStrictEqual as same} from 'node:util'
import {parseBoard,sha} from './copper.mjs'
import {formatData} from './legacy.mjs'
const check=(ok,m)=>{if(!ok)throw Error(m)}
const fp='FOOTPRINT',pcb='PCB'
const values={
 'FOOTPRINT.CANVAS.layerBrightness':'NORMAL',
 'PCB.CANVAS.layerBrightness':'NORMAL',
 'PCB.COMPONENT.footprintPrimitives':true,
 'PCB.PRIMITIVE.display':true,
 'FOOTPRINT.PREFERENCE.preferenceConfig':'',
 'PCB.META.source':''
}
function missingField(doc,type,v,key){
 const k=[doc,type,key].join('.')
 check(!Object.hasOwn(v,key),'不能覆盖已有字段 '+k)
 if(doc===fp&&type==='CANVAS'&&['snapXSize','snapYSize'].includes(key)){
  const n=v[key.replace('snap','grid')]
  check(v.unit==='mil'&&Number.isFinite(n)&&n>0&&n<=100,'未能从同一封装的网格读取捕捉步长')
  return n
 }
 check(Object.hasOwn(values,k),'没有核对这种缺失字段 '+k)
 return values[k]
}
function split(line){
 const pos=line.indexOf('||')
 check(pos>0,'旧版行记录缺少分隔')
 const h=JSON.parse(line.slice(0,pos)),end=line.endsWith('|')?'|':''
 const body=line.slice(pos+2,line.length-end.length)
 return {h,body,end}
}
function strict(body){
 const value=JSON.parse(body)
 check(value?.constructor===Object&&JSON.stringify(value)===body,'候选记录存在非标准数字或重复字段')
 return value
}
function recordIndex(rows,marks){
 const sections=new Map(),items=new Map(),attributes=new Map(),owners=new Set(),local=new Map()
 const key=(id,name)=>JSON.stringify([id,name])
 let doc,index=-1
 for(const [i,line] of rows.entries()){
  if(line==='')continue
  const {h,body,end}=split(line)
  if(h.type==='DOCHEAD'){
   doc=JSON.parse(body)
   index++
   if([fp,pcb].includes(doc.docType)){
    check(doc.uuid&&!sections.has(doc.uuid),'封装或板图标识重复')
    sections.set(doc.uuid,new Set())
   }
   continue
  }
  if(!doc||![fp,pcb].includes(doc.docType))continue
  const ids=sections.get(doc.uuid)
  ids.add(h.id)
  if(doc.docType===pcb&&h.type==='COMPONENT'){
   check(!owners.has(h.id),'主板元件标识重复')
   owners.add(h.id)
  }
  if(doc.docType===fp&&h.type==='ATTR'&&body){
   const {key:name}=JSON.parse(body)
   const k=key(doc.uuid,name)
   local.set(k,(local.get(k)??0)+1)
  }
  if(doc.docType===pcb&&h.type==='ATTR'&&body){
   const v=JSON.parse(body),k=key(v.parentId,v.key)
   if(!attributes.has(k))attributes.set(k,[])
   attributes.get(k).push(v.value)
  }
  if(!marks.has(i))continue
  const v=strict(body)
  items.set(i,{doc,index,h,v,end,line})
 }
 return {items,sections,owners,unique:(doc,name)=>local.get(key(doc,name))===1,live:(id,k)=>attributes.get(key(id,k))}
}

export function checkShadow(item,problem,state,components){
 const {doc,h,v}=item,owner=v.parentId,part=components.get(owner)
 check(doc.docType===fp&&h.type==='ATTR'&&problem.field==='parentId'&&problem.value===owner&&
  typeof owner==='string'&&owner&&h.id.startsWith(owner+'-')&&doc.uuid.endsWith('_'+owner)&&
  !state.sections.get(doc.uuid).has(owner)&&state.owners.has(owner)&&part?.fp===doc.uuid&&
  v.locked===false&&v.keyVisible===false&&v.valueVisible===false&&v.groupId===0&&
  (v.groupID??0)===0&&!v.partitionId&&v.layerId===3&&state.unique(doc.uuid,v.key)&&typeof v.value==='string'&&
  ['Footprint','Device','Designator','3D Model Title'].includes(v.key),'不能确认是隐藏的旧封装属性')
 const current=k=>state.live(owner,k)
 for(const k of new Set(['Footprint','Device','Designator',v.key])){
  const rows=current(k)
  check(rows?.length===1&&typeof rows[0]==='string'&&rows[0].length>0,'主板器件的有效属性不唯一 '+owner)
 }
 check(current('Designator')[0]===part.ref&&current('Footprint')[0]===doc.uuid,'宿主与有效位号或封装不一致')
 const equal=current(v.key)[0]===v.value
 check(equal||['Footprint','Device'].includes(v.key),'旧封装位号或模型与当前器件不符')
 return equal
}

// The journal contains data only. It has no destination, command, or
// arbitrary substitution operation. Check both hashes on every recovery.
export function restoreCompatibility(text,journal){
 const {source,after,size,changes}=journal??{}
 check(journal?.version===1&&sha(text)===after&&Number.isSafeInteger(size)&&
  size>0&&Array.isArray(changes)&&changes.length>0&&changes.length<=size,'恢复记录与新版板图不符')
 const rows=text.split('\n')
 check(size===rows.length,'恢复记录数量异常')
 let previous=-1
 for(const {index,line} of changes){
  check(Number.isSafeInteger(index)&&previous<index&&index<size&&typeof line==='string'&&
    !/[\n\r]/.test(line),'不可恢复的旧版行记录')
  rows[index]=line
  previous=index
 }
 const original=rows.join('\n')
 check(sha(original)===source,'恢复后的副本与原始指纹不符')
 return original
}

export function compatibilityPlan(src,fmt,pads){
 const b=parseBoard(src),{counts,problems}=formatData(src,b,fmt)
 check(pads?.ok===true&&pads.value?.target?.uuid===b.uuid&&Array.isArray(pads.value.components),'缺少原生器件记录')
 const components=new Map(pads.value.components.map(t=>[t.id,t]))
 check(components.size===b.inventory.COMPONENT&&components.size===pads.value.components.length,'器件清单重复或缺失')
 const rows=b.rows.slice(),marked=new Set(problems.map(p=>p.recordIndex))
 const state=recordIndex(rows,marked)
 const countsByField={},add=new Map(),shadowed=new Set(),parts=new Set(),seen=new Set()
 let equal=0,conflicts=0
 for(const p of problems){
  const at=p.recordIndex,item=state.items.get(at)
  check(item&&item.index===p.docIndex&&item.doc.uuid===p.docUuid&&item.doc.docType===p.docType&&
   p.fileLine===at+1&&p.id===item.h.id&&item.h.type===p.type,'官方报告与原始记录不一致')
  if(p.severity==='info'&&p.code==='REF_UNVERIFIABLE'&&p.type==='META'&&p.docType===pcb&&p.field==='board')continue
  check(p.severity==='error','存在未核实的其他格式提示')
  const {v,h}=item
  if(p.code==='SCHEMA_REQUIRED'){
   const field=[p.docType,p.type,p.field].join('.')
   if(p.type==='COMPONENT')check(components.has(h.id),'器件不在原生清单中')
   const fields=add.get(at)??{}
   check(!Object.hasOwn(fields,p.field),'重复字段报告')
   fields[p.field]=missingField(p.docType,p.type,v,p.field)
   add.set(at,fields)
   countsByField[field]=(countsByField[field]??0)+1
  }else if(p.code==='REF_DANGLING'){
   const key=JSON.stringify([item.doc.uuid,v.parentId,v.key])
   check(!shadowed.has(at)&&!seen.has(key),'旧属性重复')
   if(checkShadow(item,p,state,components))equal++
   else conflicts++
   seen.add(key);parts.add(v.parentId)
   shadowed.add(at)
  }else throw Error('存在未核实的格式问题 '+p.code)
 }
 const changes=[...new Set([...add.keys(),...shadowed])].sort((a,b)=>a-b)
   .map(index=>({index,line:rows[index]}))
 check(changes.length>0&&changes.length===add.size+shadowed.size,'没有可独立复核的迁移记录')
 for(const [index,fields] of add){
  const {line,v,end}=state.items.get(index)
  rows[index]=line.slice(0,-end.length-1)+(Object.keys(v).length?',':'')+JSON.stringify(fields).slice(1)+end
 }
 // Only inside a FOOTPRINT. This is the empty local owner used by
 // 226 other hidden attributes of this fixture. Keep the original row
 // identifier, property name, value, position and all PCB references.
 for(const index of shadowed){
  const {v,line,end}=state.items.get(index)
  rows[index]=line.slice(0,line.indexOf('||')+2)+JSON.stringify({...v,parentId:''})+end
 }
 const candidate=rows.join('\n')
 const journal={version:1,source:b.digest,after:sha(candidate),size:rows.length,changes}
 check(restoreCompatibility(candidate,journal)===src,'恢复校验失败')
 const next=parseBoard(candidate)
 check(next.uuid===b.uuid&&same(next.inventory,b.inventory)&&same(next.features,b.features)&&same(next.guards,b.guards)&&
  same(next.shapes,b.shapes),'格式试验改变了器件、铜形、焊盘或保护区')
 const report={status:'HOLD',source:b.digest,candidate:next.digest,before:counts,fields:countsByField,
  extended:add.size,detached:shadowed.size,matched:equal,conflicts,parts:parts.size}
 return {candidate,journal,report}
}
