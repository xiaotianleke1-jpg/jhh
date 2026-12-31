// A locked, redundant fanout can finish in a tiny loop at one via.
// Preserve all its records. Do not equate accumulated host track length
// with the length of a unique electrical path through this junction.
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const eq=(a,b)=>dist(a,b)<1e-6
// Some old layouts contain a locked two-stroke start inside an existing
// plated hole. It still counts towards the host's nominal track length.
// Only exclude it from inferring a signal layer if its full width fits.
export function throughTails(items,findings=[]){
 const vias=items.filter(t=>t.via),v=vias[0]
 if(vias.length!==1||v.value?.locked!==true||v.value.viaType!=='NORMAL'||v.value.unusedInnerLayers?.length||
   !(v.value.holeDiameter>0&&v.value.holeDiameter<2*v.r))return []
 const rows=items.filter(t=>!t.via&&t.layer!==1)
 const layers=Object.groupBy(rows,t=>t.layer)
 if(Object.keys(layers).length!==2)return []
 const candidates=Object.values(layers).filter(list=>list.length<=2&&list.every(t=>
  t.id&&t.type==='LINE'&&t.net===v.net&&t.value.locked===true&&t.r>0&&!eq(t.a,t.b)&&
  Math.max(dist(t.a,v.a),dist(t.b,v.a))+t.r<v.value.holeDiameter/2-.001))
 if(candidates.length!==1)return []
 const chain=candidates[0].slice(),ids=new Set([v.id,...chain.map(t=>t.id)])
 if(ids.size!==chain.length+1||findings.some(r=>r.objs?.some(k=>ids.has(k))))return []
 const result=[]
 let p=v.a
 while(chain.length){
  const choices=chain.filter(t=>eq(t.a,p)||eq(t.b,p))
  if(choices.length!==1)return []
  const t=choices[0]
  p=eq(t.a,p)?t.b:t.a
  if(eq(v.a,p))return []
  chain.splice(chain.indexOf(t),1)
  result.push({id:t.id,via:v.id,net:t.net,layer:t.layer,width:t.r*2,lengthMil:dist(t.a,t.b)})
 }
 return result
}
export function retainedFork(lines,at,via,findings=[]){
 if(!via?.via||!via.value?.locked||via.value.viaType!=='NORMAL'||via.value.unusedInnerLayers?.length||
   ![4,5].includes(lines.length)||new Set(lines.map(t=>t.id)).size!==lines.length)return
 const ids=new Set(lines.map(t=>t.id))
 if(findings.some(t=>t.objs?.some(k=>ids.has(k))))return
 const within=p=>dist(p,via.a)<via.r-1e-6
 if(!within(at)||eq(at,via.a)||!lines.every(t=>t.id&&t.net===via.net&&t.layer===1&&
   t.type==='LINE'&&t.value?.locked===true&&t.r===lines[0].r&&t.r>0&&t.r<via.r&&
   within(t.a)&&within(t.b)&&!eq(t.a,t.b)))return
 const other=(t,p)=>eq(p,t.a)?t.b:eq(p,t.b)?t.a:undefined
 const origins=lines.filter(t=>other(t,at))
 if(origins.length!==lines.length-2)return
 const legs=[],tips=[]
 for(const t of origins){
  const mid=other(t,at)
  if(eq(mid,via.a))return
  const end=lines.filter(v=>!origins.includes(v)&&other(v,mid)&&eq(other(v,mid),via.a))
  if(end.length===1)legs.push({first:t,last:end[0],mid})
  else if(!end.length&&dist(mid,at)<t.r)tips.push(t)
  else return
 }
 if(legs.length!==2||legs[0].last===legs[1].last||eq(legs[0].mid,legs[1].mid)||
    tips.length!==lines.length-4)return
 const [one,two]=legs.sort((a,b)=>a.first.id<b.first.id?-1:1)
 const extra=[two.first,two.last,...tips].map(t=>({id:t.id,a:t.a,b:t.b}))
 return {points:[one.mid,via.a],evidence:{primary:[one.first.id,one.last.id],extra,
  lengthMil:extra.reduce((n,t)=>n+dist(t.a,t.b),0),tip:tips[0]?.id??null}}
}
