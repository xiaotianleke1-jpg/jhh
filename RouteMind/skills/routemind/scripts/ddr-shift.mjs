import assert from 'node:assert/strict'
import {pairs,pos,mil} from './ddr-ten.mjs'
import {adjacent,planeIndex} from './ddr-reference.mjs'
import {lineDistance} from './copper.mjs'
const segments=p=>p.slice(1).map((b,i)=>({a:p[i],b}))
const count=t=>t.ranges.filter(r=>!r.terminal).length
const tol=.00001
const heading=({a,b})=>b.map((v,i)=>Math.sign(v-a[i]))
// Translate any connected block of bends between parallel, co-directed
// runs. Every internal vector is unchanged, and the outer runs trade
// exactly the same distance. Work in mil, never quantize to a grid.
export function* shifts(path,min=5){
 const edges=segments(path)
 for(let i=0;i<edges.length;i++){
  const axis=heading(edges[i])
  for(let j=i+2;j<edges.length;j++){
   if(String(axis)!==String(heading(edges[j])))continue
   const limit=e=>Math.max(...e.a.map((x,k)=>Math.abs(x-e.b[k])))-min
   for(let n=1;n<=64;n++)for(const sign of [-1,1]){
    if(n>limit(edges[sign<0?i:j]))continue
    const moved=path.map((p,k)=>k<=i||k>j?p:p.map((x,d)=>+(x+n*sign*axis[d]).toFixed(6)))
    yield {moved,i,j,delta:n*sign}
   }
  }
 }
}
const safe=(a,b,t,gap)=>{
 if(Math.max(...[0,1].map(i=>Math.max(Math.min(a[i],b[i])-Math.max(t.a[i],t.b[i]),
   Math.min(t.a[i],t.b[i])-Math.max(a[i],b[i]))))>=gap)return true
 return lineDistance(a,b,t.a,t.b)>=gap-1e-7
}
const ends=t=>[t.ranges[0]?.startMil===0&&t.ranges[0].terminal?t.ranges[0].spanMil:0,
 t.ranges.at(-1)?.endMil===t.lengthMil&&t.ranges.at(-1)?.terminal?t.ranges.at(-1).spanMil:0]
function noWorse(t,old){
 return ends(t).every((n,i)=>n<=ends(old)[i]+tol)&&count(t)<=count(old)&&t.longestInteriorMil<=old.longestInteriorMil+tol&&
  t.interiorMil<=old.interiorMil+tol&&t.terminalMil<=old.terminalMil+tol&&
  Math.abs(t.lengthMil-old.lengthMil)<tol
}
// The fixture permits 5 mil track-to-via, but the host default is 6.
// Never create a new default violation or tighten an existing one.
export function protectsClearance(previous,moved,holes,width){
 return segments(moved).every(({a,b},k)=>holes.every(h=>{
  const r=width/2+h.r
  if(safe(a,b,h,6+r))return true
  const prior=lineDistance(previous[k],previous[k+1],h.a,h.a)
  return lineDistance(a,b,h.a,h.a)>=Math.max(5+r,prior-tol)
 }))
}
export function improve(tracks,holes,planes){
 const routes=structuredClone(tracks),log=[]
 for(let pass=0;pass<4;pass++){
  const start=log.length
  for(const t of routes){
   if(t.locked)continue
   const measure=(p,w=t.width)=>planes[t.ref].trace(p,w)
   const before=measure(t.path)
   if(before.interiorMil<.1)continue
   const center=measure(t.path,0)
   const walls=routes.filter(r=>r!==t&&r.layer===t.layer).flatMap(r=>segments(r.path).map(e=>({...e,gap:6+(t.width+r.width)/2})))
   for(const h of holes)if(h.net!==t.net)walls.push({a:h.a,b:h.a,gap:5+t.width/2+h.r})
   const cum=[0]
   for(const {a,b} of segments(t.path))cum.push(cum.at(-1)+Math.hypot(a[0]-b[0],a[1]-b[1]))
   let best,gain=.05
   for(const {moved,i,j,delta} of shifts(t.path,t.width)){
    if(!before.ranges.some(r=>!r.terminal&&r.endMil>=cum[i]&&r.startMil<=cum[j+1]))continue
    const after=measure(moved),diff=before.interiorMil-after.interiorMil
    if(diff<=gain||!noWorse(after,before))continue
    if(t.bounds&&moved.some(([x,y])=>x<40||y> -40||x>t.bounds[0]-40||y<40-t.bounds[1]))continue
    const parts=segments(moved)
    if(parts.some(({a,b},k)=>[moved[0],moved.at(-1)].some((v,n)=>
     k!==(n?parts.length-1:0)&&!safe(a,b,{a:v,b:v},8+t.width/2))))continue
    if(parts.slice(i,j+1).some(({a,b},k)=>walls.some(o=>!safe(a,b,o,o.gap))||
     parts.some((o,l)=>Math.abs(i+k-l)>1&&!safe(a,b,o,t.width))))continue
    if(!noWorse(measure(moved,0),center))continue
    if(!protectsClearance(t.path,moved,holes.filter(h=>h.net!==t.net),t.width))continue
    gain=diff
    best={net:t.net,pass,i,j,delta,moved,gain}
   }
   if(best){
    const {moved,...info}=best
    log.push(info);t.path=moved
   }
  }
  if(start===log.length)break
 }
 return {routes,log}
}
export function design(plan,files,b){
 const {area}=planeIndex(plan,files,b)
 const tracks=plan.routes.map(t=>({net:t.net,layer:t.physical,ref:adjacent[t.physical],
  width:5,path:t.points.map(pos),locked:pairs.flat().includes(t.name),bounds:[mil(plan.W),mil(plan.H)]}))
 const {routes,log}=improve(tracks,b.shapes.filter(t=>t.via),area)
 const candidate=structuredClone(plan)
 for(const [i,t] of candidate.routes.entries()){
  if(!log.some(a=>a.net===t.net))continue
  assert.ok(!tracks[i].locked)
  t.points=routes[i].path.map(([x,y])=>[x*.0254/.4,-y*.0254/.4])
  assert.deepEqual(t.points.map(pos),routes[i].path)
 }
 return {candidate,log}
}
