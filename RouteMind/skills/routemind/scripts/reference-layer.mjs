// Valid only on the captured stack, using the same drill export and
// origin as the original clearance check. No nominal plane assumption.
import {copperArtwork,regionLookup} from './pour-region.mjs'
import {routingStack} from './layer-stack.mjs'
import {referenceIndex} from './reference-projection.mjs'

const check=(v,m)=>{if(!v)throw Error(m)}
const round=n=>+n.toFixed(6)
export function planeChoice(order,route,reference){
 const i=order.indexOf(route),j=order.indexOf(reference)
 check(new Set(order).size===order.length&&i>0&&i<order.length-1&&j>0&&j<order.length-1&&
  Math.abs(i-j)===1,'必须指定与走线层相邻的内层地铜 ID')
 return {route:i+1,reference:j+1}
}
export function planeEvidence(regions,vias){
 const within=regionLookup(.15,16)
 const trusted=[]
 let witnesses=0
 for(const region of regions){
  const hits=vias.filter(t=>within(region,t.a))
  if(!hits.length)continue
  check(hits.every(v=>v.net==='GND'),'参考铜区含未识别或非 GND 过孔')
  witnesses+=hits.length
  trusted.push(region)
 }
 check(trusted.length,'没有能用 GND 过孔位置核实的参考铜区')
 return {trusted,witnesses}
}
export function projectionSummary(rows,key){
 const list=rows.map(t=>t[key])
 const sum=name=>round(list.reduce((s,t)=>s+t[name],0))
 const lengthMil=sum('lengthMil'),confirmedMil=sum('confirmedMil'),interiorMil=sum('interiorMil'),terminalMil=sum('terminalMil')
 const gaps=rows.flatMap(t=>t[key].ranges.filter(s=>!s.terminal).map(s=>({net:t.net,mil:s.spanMil})))
 const largest=gaps.toSorted((a,b)=>b.mil-a.mil||a.net.localeCompare(b.net,'en',{numeric:true}))[0]??null
 check(Math.abs(lengthMil-confirmedMil-interiorMil-terminalMil)<.0002,'参考面长度分解不符')
 return {lengthMil,confirmedMil,terminalMil,interiorMil,interiorCount:gaps.length,
  affected:new Set(gaps.map(t=>t.net)).size,largest}
}

// Add six-decimal, disjoint per-bank measurements. The separate roster
// projection rechecks the aggregate on the native final artwork.
export function combinedWidth(banks){
 if(!banks.some(t=>t.reference?.strategy==='full-width'))return
 const records=banks.map(t=>t.reference)
 const layer=records[0]?.layer
 check(records.length===2&&Number.isInteger(layer)&&records.every(t=>t?.strategy==='full-width'&&
  t.layer===layer&&t.steps?.length&&t.changed>0),'双通道需要同一参考层的两份全宽核对')
 const totals=(phase,key)=>{
  const rows=records.map(t=>t[phase][key]),value={}
  for(const k of ['lengthMil','confirmedMil','interiorMil','terminalMil','interiorCount','affected']){
   value[k]=round(rows.reduce((n,t)=>n+t[k],0))
   check(Number.isFinite(value[k])&&value[k]>=0,'投影汇总缺少 '+k)
  }
  value.largest=rows.map(t=>t.largest).filter(Boolean).sort((a,b)=>
   b.mil-a.mil||a.net.localeCompare(b.net,'en',{numeric:true}))[0]??null
  return value
 }
 const record=p=>({center:totals(p,'center'),full:totals(p,'full')})
 return {layer,before:record('before'),after:record('after'),
  changed:records.reduce((n,t)=>n+t.changed,0),slides:records.reduce((n,t)=>n+t.steps.length,0)}
}
export function preparePlane(s,route,layer){
 const {b}=s,{order}=routingStack(b),physical=planeChoice(order,route,layer)
 const text=s.layers.get(layer)
 check(text&&!b.shapes.some(t=>!t.via&&t.layer===layer)&&!b.arcs.some(t=>t.layer===layer),
  '相邻层不存在或混有信号走线')
 const {regions,strokes}=copperArtwork(text,s.origin)
 const {trusted,witnesses}=planeEvidence(regions,b.shapes.filter(t=>t.via))
 const holes=[...s.holes,...s.np].map(t=>({xy:t.xy.map((x,i)=>x+s.origin[i]),r:t.length/2}))
 const area=referenceIndex(trusted,holes),ink=referenceIndex(regions,holes,strokes)
 return {physical,order,text,regions,strokes,trusted,witnesses,holes,area,ink}
}
