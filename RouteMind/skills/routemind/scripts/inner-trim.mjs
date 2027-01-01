// Sub-grid matching of already legal planar routes. Both outer arms of
// a tuning bay extend in their own directions. Translating its interior
// by d changes the length by 2*d. A single chamfer has a similar exact
// linear derivative. No change to path topology, layer or number of bends.
import {total} from './bus-length.mjs'
import {lineDistance} from './copper.mjs'
import {fixedCopper,innerGap} from './inner-bound.mjs'

const check=(ok,m)=>{if(!ok)throw Error(m)}
const dir=(a,b)=>[Math.sign(b[0]-a[0]),Math.sign(b[1]-a[1])]
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1]
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]
const step=(p,u,s)=>p.map((x,k)=>+(x+u[k]*s).toFixed(6))
const norm=v=>Math.hypot(...v)
const dist=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
const quantum=.0002
function* adjustments(path){
 const d=path.slice(1).map((p,i)=>dir(path[i],p))
 for(const span of [3,1,4,5,6,7,8,9,10,11,12]){
  for(let i=1;i+span+1<path.length;i++){
   const j=i+span,u=d[i-1],v=d[j]
   if(!cross(u,d[i])||!cross(d[j-1],v))continue
   if(span===1){
    // A to B remains parallel to the initial chamfer. The two signed
    // outer displacements are determined by the same normal offset.
    const w=d[i],k=cross(u,w)/cross(v,w)
    if(k!==-1)continue
    const gain=norm(u)-k*norm(v)+(k*dot(w,v)-dot(w,u))/norm(w)
    if(gain>0.1)yield {i,j,u,z:v.map(x=>k*x),gain}
   }else if(same(u,[-v[0],-v[1]])){
    yield {i,j,u,z:u,gain:2*norm(u)}
   }
  }
 }
}
function revise(path,{i,j,u,z},amount){
 const src=path.slice(i-1,j+2)
 const dst=src.map((p,k)=>k===0||k===src.length-1?p:step(p,k===src.length-2?z:u,amount))
 for(let k=1;k<src.length;k++){
  if(!same(dir(src[k-1],src[k]),dir(dst[k-1],dst[k]))||
    dist(dst[k-1],dst[k])+1e-7<Math.min(3.5,dist(src[k-1],src[k])))return
 }
 return dst
}
function stroke(a,b,r,net){
 return {a,b,r,net,x:Math.min(a[0],b[0])-r,y:Math.min(a[1],b[1])-r,X:Math.max(a[0],b[0])+r,Y:Math.max(a[1],b[1])+r}
}
function walls(t,r){
 return t.path.slice(1).map((p,i)=>stroke(t.path[i],p,r,t.net))
}
function clear(path,net,r,obstacles,limit){
 for(let i=1;i<path.length;i++){
  const {a,b,x,X,y,Y}=stroke(path[i-1],path[i],r)
  for(const f of obstacles){
   if(net===f.net||f.x-X>=limit||x-f.X>=limit||f.y-Y>=limit||y-f.Y>=limit)continue
   if(lineDistance(a,b,f.a,f.b)-r-f.r<limit-1e-7)return false
  }
 }
 return true
}
function improve(t,target,r,scope,fixed,others,limits,validate){
 const change=target-total(t)
 const moves=[...adjustments(t.path)]
 for(const fraction of [1,.5,.25,.125,.0625,.03125]){
  for(const move of moves){
   const units=Math.round(change*fraction/(move.gain*quantum))
   if(!units)continue
   const dst=revise(t.path,move,units*quantum)
   if(!dst||!clear(dst,t.net,r.widthMil/2,fixed,limits.toExistingMil)||
     !clear(dst,t.net,r.widthMil/2,others,limits.betweenMil))continue
   const path=t.path.slice()
   path.splice(move.i,move.j-move.i+1,...dst.slice(1,-1))
   const trial={...t,path}
   if(Math.abs(total(trial)-target)>=Math.abs(change)-1e-7)continue
   try{validate([trial],r.layer,r,scope)}catch{continue}
   return trial
  }
 }
}
// A stricter request must fail closed. Preserve board rule checks and
// the previous clearance at tight points, then recheck every segment.
export function trimLengths(tracks,r,scope,tolerance,validate){
 check(Number.isFinite(tolerance)&&tolerance>=.001&&tolerance<r.toleranceMil,
  '精调目标必须小于普通线长容差且不低于 0.001 mil')
 const before=validate(tracks,r.layer,r,scope)
 const limit=x=>Math.max(innerGap,Math.min(x??innerGap,4.3))
 const limits={toExistingMil:limit(before.toExistingMil),betweenMil:limit(before.betweenMil)}
 const fixed=fixedCopper(scope,r.layer).map(t=>stroke(t.a,t.b,t.r,t.net))
 const result=new Map(tracks.map(t=>[t.net,t]))
 const target=t=>r.targets.get(t.net)
 const err=t=>Math.abs(total(t)-target(t))
 check(result.size===tracks.length&&tracks.every(t=>Number.isFinite(target(t))),'精调需要逐网目标及唯一网络')
 for(let k=0;k<12;k++){
  const todo=[...result.values()].filter(t=>err(t)>tolerance).sort((a,b)=>err(b)-err(a)||a.net.localeCompare(b.net,'en'))
  if(!todo.length)break
  let moved=0
  for(const t of todo){
   const others=[...result.values()].filter(w=>w!==t).flatMap(w=>walls(w,r.widthMil/2))
   const trial=improve(t,target(t),r,scope,fixed,others,limits,validate)
   if(trial){result.set(t.net,trial);moved++}
  }
  if(!moved)break
 }
 const out=[...result.values()]
 const after=validate(out,r.layer,r,scope)
 check(after.toExistingMil>=limits.toExistingMil&&(after.betweenMil===null||after.betweenMil>=limits.betweenMil),
  '精调后最小净距低于要求')
 const missed=out.filter(t=>err(t)>tolerance).sort((a,b)=>err(b)-err(a))
 check(!missed.length,'精调目标不可达，'+missed.length+' 条线超出 ±'+tolerance+' mil · '+
   missed.slice(0,10).map(t=>t.net+' '+err(t).toFixed(6)).join('、'))
 return out
}
