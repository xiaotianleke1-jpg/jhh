// Planar lengths only. A saved conductor contributes to the byte spread
// but never becomes a new route or a failure of the new-route budget.
import {checkRoster} from './inner-scattered.mjs'
import {channelTable} from './inner-targets.mjs'
import {checkLayerRecord} from './inner-directions.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const round=n=>+n.toFixed(6)
const unique=(a,msg)=>check(a.every(x=>typeof x==='string'&&x.length>0)&&new Set(a).size===a.length,msg)
const sameSet=(a,b)=>a.length===b.length&&a.every(n=>b.includes(n))

export function innerLengths(v,paths=v.jobs){
 const partial=v.partial,groups=v.groups??[v],fixed=partial?.retained??[]
 const supplied=v.targets!==undefined
 if(v.targets?.corridors||v.routingLayers!==undefined)checkLayerRecord(v)
 if(supplied){
  check(!partial&&v.groups&&paths?.length===64,'全通道必须一次核对八个完整数据组')
  channelTable(v.targets,v.source,groups.map(t=>t.group))
 }
 check(v.status==='HOLD'&&v.toleranceMil===5&&Array.isArray(paths)&&paths.length>0&&groups.length>0&&(supplied||groups.length<=4),
  '缺少内存复核输入或试算容差不符')
 check(v.groups?groups.length>1:!v.nets&&!partial?.byGroup,'内存分组层级不符')
 if(v.groups&&partial)checkRoster(groups,partial)
 const names=paths.map(t=>t.net),all=[...paths,...fixed]
 unique(all.map(t=>t.net),'走线重复或保留网络与新线重叠')
 check(all.every(t=>Number.isFinite(t.lengthMil)&&t.lengthMil>0),'缺少有效的平面长度')
 if(partial){
  unique(partial.routed,'局部补线清单存在重复项')
  check(fixed.length>0&&sameSet(names,partial.routed),'局部补线清单与实际工作不符')
 }
 const labels=groups.map(g=>g.group)
 unique(labels,'字节组名称不符')
 check(labels.join(' + ')===v.group,'字节组顺序不符')
 const membership=groups.flatMap(g=>g.nets??all.map(t=>t.net))
 unique(membership,'数据网络不能属于多个组')
 check(sameSet(membership,all.map(t=>t.net)),'缺少组内走线或有未分组的走线')
 const rows=groups.map(g=>{
  const {strobeMil,offsetMil,targetMil,peers}=g.timing
  const ref=peers.map(t=>t.offsetMil).sort((a,b)=>a-b),middle=ref.length>>1
  unique(peers.map(t=>t.group),'长度对照组重复')
  const median=(ref[middle]+ref[(ref.length-1)>>1])/2
  const basis=supplied?g.timing.basis==='specified-planar'&&ref.length===0&&
   v.targets.entries.find(t=>t.group===g.group)?.targetMil===targetMil:
   g.timing.basis===undefined&&ref.length>=4&&Math.abs(median-offsetMil)<=.0000011&&peers.every(t=>!labels.includes(t.group))
  check(basis&&[...ref,strobeMil,offsetMil,targetMil].every(Number.isFinite)&&
   strobeMil>0&&targetMil>0&&Math.abs(strobeMil+offsetMil-targetMil)<=.0000011,
   '推算长度与选通长度或对照组不一致 '+g.group)
  const items=all.filter(t=>!g.nets||g.nets.includes(t.net)).map(t=>({
   net:t.net,retained:!names.includes(t.net),lengthMil:t.lengthMil,deltaMil:round(t.lengthMil-targetMil)
  })).sort((a,b)=>a.net.localeCompare(b.net,'en',{numeric:true}))
  check(items.length===8,'每组需要八条数据线')
  const routed=items.filter(t=>!t.retained)
  const maxDeviationMil=Math.max(...routed.map(t=>Math.abs(t.deltaMil)))
  const ordered=items.toSorted((a,b)=>a.lengthMil-b.lengthMil)
  const shortest=ordered[0],longest=ordered.at(-1),spreadMil=round(longest.lengthMil-shortest.lengthMil)
  check(maxDeviationMil<=v.toleranceMil&&spreadMil===g.spreadMil,'新线偏差超限或整组极差不符 '+g.group)
  if(v.targets?.precisionMil!==undefined)check(maxDeviationMil<=v.targets.precisionMil,
   '精调后偏差超出指定目标 '+g.group)
  return {group:g.group,targetMil,strobeMil,offsetMil,peers:ref.length,items,maxDeviationMil,
   shortest:shortest.net,longest:longest.net,spreadMil}
 })
 check(Math.max(...rows.map(g=>g.spreadMil))===v.spreadMil,'各组最大极差不符')
 const maxDeviationMil=Math.max(...rows.map(g=>g.maxDeviationMil))
 if(v.maxDeviationMil!==undefined)check(v.maxDeviationMil===maxDeviationMil,'各组最大偏差不符')
 return {groups:rows,toleranceMil:v.targets?.precisionMil??v.toleranceMil,maxDeviationMil,spreadMil:v.spreadMil}
}
