// Independent read-only proof for offset plated slots. A plated barrel
// remains a hole. Do not create a solid copper feature for other solvers.
import {isDeepStrictEqual as eq} from 'node:util'
import {mount,libraryOrigin} from './mount.mjs'
import {padFlashes} from './blank-connectors.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
const one=(a,m)=>{check(a.length===1,m);return a[0]}
const same=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<1e-5
const rounded=(a,b)=>same(a,b)||same(a,Math.round(b*10)/10)
const near=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])<.001
const parallel=(a,b)=>Math.abs(Math.sin((a-b)*Math.PI/180))<.0001
export function slotDocuments(rows){
 const docs=new Map()
 let records
 for(const line of rows){
  if(!line.trim())continue
  const k=line.indexOf('||'),h=JSON.parse(line.slice(0,k))
  if(!['DOCHEAD','CANVAS','PAD','PAD_NET','COMPONENT','ATTR','FILL','META'].includes(h.type))continue
  const body=line.slice(k+2).trim().replace(/\|$/,'')
  if(!body)continue
  const v=JSON.parse(body)
  if(h.type==='DOCHEAD'){
   check(!docs.has(v.uuid),'槽孔文档重复')
   records=[];docs.set(v.uuid,{kind:v.docType,records})
  }else records.push({type:h.type,id:h.id,v})
 }
 return (id,kind)=>{
  const hit=docs.get(id)
  check(hit?.kind===kind,'槽孔文档或类型不符')
  return hit.records
 }
}
export function offsetSlot(v,p,instance,zero,origin,holes,flashes){
 const {padType,width:w,height:h}=v.defaultPad,{hole,padOffsetX:dx,padOffsetY:dy}=v
 const angle=instance.angle+v.padAngle
 check(v.layerId===12&&p.layer===12&&v.plated===true&&p.plated===true&&v.padType==='NORMAL'&&
  !v.specialPad?.length&&padType==='OVAL'&&p.pad[0]===padType&&hole?.holeType==='SLOT'&&p.hole?.[0]==='SLOT'&&
  rounded(p.pad[1],w)&&rounded(p.pad[2],h)&&same(p.dx,dx)&&same(p.dy,dy)&&same(p.holeAngle,v.relativeAngle)&&
  angle%90===0&&parallel(p.angle,angle),'槽孔图形或偏移量不一致')
 const d=Math.min(hole.width,hole.height),l=Math.max(hole.width,hole.height)
 const localAxis=v.relativeAngle+(hole.width<hole.height?90:0)
 const shift=Math.hypot(dx,dy)
 check(d>0&&l>d&&same(p.hole[1],d)&&same(p.hole[2],l)&&parallel(localAxis,w<h?90:0)&&
  shift<=.05&&2*shift<Math.min(Math.min(w,h)-d,Math.max(w,h)-l),'槽孔未完全包含在椭圆焊盘内')
 const center=mount([v.centerX,v.centerY],instance,zero)
 check(rounded(p.x,center[0])&&rounded(p.y,center[1]),'原生槽孔坐标不符')
 const xy=center.map((n,i)=>n-origin[i]),bore=mount([dx,dy],{x:xy[0],y:xy[1],angle},[0,0])
 const drilled=one(holes.filter(t=>near(t.xy,bore)),'无法唯一核实偏移钻孔 '+p.id)
 check(drilled.slot&&parallel(drilled.angle,angle+localAxis)&&Math.abs(drilled.diameter-d)<.001&&
  Math.abs(drilled.length-l)<.001,'偏移钻孔角度或孔径不符')
 const [width,height]=angle%180?[h,w]:[w,h]
 check(flashes.has(1)&&flashes.has(2),'缺少外层铜面')
 for(const [layer,items] of flashes){
  const t=one(items.filter(q=>near(q.xy,xy)),'槽孔焊盘曝光不唯一 '+layer)
  check(t.shape==='O'&&Math.abs(t.width-width)<.001&&Math.abs(t.height-height)<.001,'槽孔铜面形状不符 '+layer)
 }
 return {id:p.id,center,offset:[dx,dy],diameter:d,length:l,exposures:flashes.size,width:w,height:h,angle}
}
export function slotEvidence(s,data,scan){
 const issues=scan.issues.filter(t=>t.kind==='PIN_NET')
 if(!issues.length)return []
 const read=slotDocuments(s.b.rows),board=read(s.b.uuid,'PCB')
 const flashes=new Map([...s.layers].map(([id,plot])=>[id,padFlashes(plot)]))
 const seen=new Set()
 return issues.map(t=>{
  check(t.schematic&&t.pcb===t.schematic&&!t.source.length,'不是缺失本地几何的同网端子')
  const c=one(data.pads.value.components.filter(a=>a.ref===t.ref),'无法定位唯一接插件')
  const instance=one(board.filter(u=>u.type==='COMPONENT'&&u.id===c.id),'实例不唯一').v
  const fp=one(board.filter(u=>u.type==='ATTR'&&u.v.key==='Footprint'&&u.v.parentId===c.id),'封装引用不唯一')
  check(instance.layerId===1&&c.layer===1&&instance.attrs['Unique ID']===c.uid&&fp.v.value===c.fp&&
   !instance.pinSwap&&!Object.keys(instance.layerIdReplacements??{}).length&&same(c.angle,instance.angle)&&
   rounded(c.x,instance.x)&&rounded(c.y,instance.y),'接插件位置、层或封装不符')
  const library=read(c.fp,'FOOTPRINT'),zero=libraryOrigin(library)
  const pads=c.pads.filter(p=>c.ref+'.'+p.num===t.label)
  const links=board.filter(r=>r.type==='PAD_NET').map(r=>({...r,key:JSON.parse(r.id)}))
   .filter(r=>r.key[1]===c.id&&c.ref+'.'+r.key[2]===t.label)
  const physical=library.filter(r=>r.type==='PAD'&&c.ref+'.'+r.v.num===t.label)
  check(physical.length&&physical.length===links.length&&links.length===pads.length,'同号槽孔的物理数量不一致')
  const slots=physical.map(({id,v})=>{
   const pad=one(pads.filter(p=>p.id===c.id+id),'原生槽孔标识不唯一')
   const link=one(links.filter(u=>eq(u.key,['PAD_NET',c.id,pad.num,id])),'同号槽孔映射不唯一')
   check(!seen.has(pad.id)&&pad.parent===c.id&&pad.net===t.pcb&&link.v.padNet===pad.net,'同号槽孔网络不符')
   seen.add(pad.id)
   return offsetSlot(v,pad,instance,zero,s.origin,s.holes,flashes)
  })
  return {label:t.label,net:t.pcb,slots}
 })
}
