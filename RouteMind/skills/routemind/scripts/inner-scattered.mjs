// Bind mixed and partial repairs to their exact physical bytes. At least
// one retained data line distinguishes these from a whole-bank request.
import {isDeepStrictEqual as eq} from 'node:util'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const title=t=>t.channel+'/'+t.index
const fullGroup=name=>{
 const m=typeof name==='string'&&/^([A-Z])\/(0|[1-9]\d?)$/.exec(name)
 if(m)return Array.from({length:8},(_,i)=>'M_DATA_'+m[1]+(+m[2]*8+i))
}

export function validDistribution(sets,names){
 if(!Array.isArray(sets)||sets.length<2||sets.length>4||!Array.isArray(names)||names.length>=8*sets.length||
    !names.every(t=>typeof t==='string'))return false
 const rows=[],groups=new Set(),channels=new Set()
 for(const entry of sets){
  const all=fullGroup(entry?.group),part=entry?.routed
  if(!all||!Array.isArray(part)||!part.length||part.length>8||
     !eq(all.filter(n=>part.includes(n)),part))return false
  groups.add(entry.group);channels.add(entry.group[0])
  rows.push(...part)
 }
 return channels.size===1&&groups.size===sets.length&&eq(rows.toSorted(),names.toSorted())
}

export function distributedLanes(map,names){
 const chosen=new Set(names)
 const selected=map.lanes.filter(t=>t.data.some(n=>chosen.has(n)))
 if(selected.length<2||selected.every(t=>t.data.every(n=>chosen.has(n))))return
 const sets=selected.map(t=>({group:title(t),routed:t.data.filter(n=>chosen.has(n))}))
 check(validDistribution(sets,names)&&selected.every(t=>eq(t.data,fullGroup(title(t)))),
  '跨组补线要求同一通道的二至四个字节组，至少一条保留线且没有无关飞线')
 return selected
}

export function groupRoster(plans){
 if(plans.length===1)return plans[0].partial
 if(!plans.some(t=>t.partial))return
 const byGroup=plans.map(({lane,partial,links})=>{
  // A missing subset record is not proof that a byte is fully open.
  // Require all eight traced endpoint pairs in physical data order.
  const routed=partial?partial.routed:lane.data
  if(partial)check(Array.isArray(routed)&&routed.length<8&&Array.isArray(partial.retained)&&
    partial.retained.length===8-routed.length,'局部补线数量与保留线不符')
  check(Array.isArray(links)&&eq(links.map(t=>t.net),routed),'跨组飞线与已核对端点不符')
  return {group:title(lane),routed}
 })
 const routed=byGroup.flatMap(t=>t.routed),retained=plans.flatMap(t=>t.partial?.retained??[])
 const roster={routed,retained,byGroup}
 const groups=plans.map(t=>({group:title(t.lane),nets:t.lane.data}))
 checkRoster(groups,roster)
 return roster
}

// Called again when reading a report. Each routed AND retained net must
// appear once under the same physical byte. Bind the order to the ticket.
export function checkRoster(groups,partial){
 const {byGroup,routed,retained}=partial
 check(validDistribution(byGroup,routed)&&byGroup.length===groups.length&&
  eq(byGroup.flatMap(t=>t.routed),routed),'跨组待补清单不完整')
 const keep=[]
 for(const [i,g] of groups.entries()){
  check(g.group===byGroup[i].group&&eq(g.nets,fullGroup(g.group)),'跨组网络归属不符')
  keep.push(...g.nets.filter(n=>!byGroup[i].routed.includes(n)))
 }
 check(eq(retained.map(t=>t.net),keep),'跨组保留走线缺失或错组')
}
