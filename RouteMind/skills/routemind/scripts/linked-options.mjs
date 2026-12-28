// Tune two adjacent bends along their original 45-degree arms. Changes
// are confined to a single unsplit link between known terminal centers.
import {apart,segment} from './chain-search.mjs'
import {compatible,coverage,chooseBank,priorChoice} from './chain-joint.mjs'
import {atPitch} from './spine.mjs'

const round=n=>+n.toFixed(6)
const diff=(a,b)=>[b[0]-a[0],b[1]-a[1]]
const norm=a=>Math.hypot(...a)
const unit=a=>a.map(x=>x/norm(a))
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]
const shift=(p,d,k)=>p.map((x,i)=>round(x+k*d[i]))
const length=path=>round(path.slice(1).reduce((sum,b,j)=>sum+norm(diff(path[j],b)),0))
const shape=(r,w)=>({length:r.length,links:r.path.slice(1).map((b,i)=>segment(r.path[i],b,w))})

export function moveSpan(path,i,delta,width){
 if(!Number.isInteger(i)||i<1||i+2>=path.length||!Number.isFinite(width)||width<=0||!Number.isFinite(delta)||!delta)return
 const [a,b,c,d]=path.slice(i-1,i+3)
 if(![a,b,c,d].every(p=>p.length===2&&p.every(Number.isFinite)))return
 const u=unit(diff(a,b)),v=unit(diff(b,c)),w=unit(diff(c,d))
 if(Math.abs(cross(v,w))<1e-7)return
 const k=cross(v,u)/cross(v,w)
 const gain=1-k+k*dot(v,w)-dot(v,u)
 if(!Number.isFinite(gain)||Math.abs(gain)<1e-6)return
 const m=shift(b,u,delta/gain),n=shift(c,w,k*delta/gain)
 for(const [dir,x,y] of [[u,a,m],[v,m,n],[w,n,d]]){
  if(dot(dir,diff(x,y))<width||Math.abs(cross(dir,diff(x,y)))>1e-6)return
 }
 const copy=path.slice()
 copy.splice(i,2,m,n)
 return copy
}

function variants(q,r,env,delta){
 const {width}=env.rule,paths=[],path=r.path
 const at=q.pads.map(p=>path.findIndex(t=>norm(diff(t,p.center))<1e-6))
 if(at.some((n,i)=>n<0||i&&n<=at[i-1]))throw Error('串接焊盘次序不明确')
 for(let j=0;j<at.length-1;j++){
  const a=q.pads[j],z=q.pads[j+1]
  for(let i=at[j]+1;i+1<at[j+1];i++){
   const next=moveSpan(path,i,delta,width)
   if(!next)continue
   let clear=true
   for(let m=i-1;m<=i+1;m++)if(!env.clear(next[m],next[m+1],a.id,z.id)){clear=false;break}
   if(!clear)continue
   const len=length(next)
   if(Math.abs(len-r.length-delta)>.000003)continue
   paths.push({...r,path:next,length:len,added:len})
  }
 }
 return paths
}

export function linkScore(routes,tails){
 const sums=routes.map((r,i)=>round(r.length+tails[i].length))
 return {sums,delta:round(sums[0]-sums[1]),skew:round(Math.abs(sums[0]-sums[1]))}
}

export function jointOptions(head,links,tails){
 const {bank,rule,env}=head
 const map=new Map(tails.map(t=>[t.net,t]))
 const options=head.options.map((list,i)=>{
  const group=bank[i],ends=links[i].legs.map(l=>map.get(l.tailNet))
  const seen=new Set(),pool=[]
  function consider(routes,origin,change){
   const key=JSON.stringify(routes.map(r=>r.path))
   if(seen.has(key))return
   seen.add(key)
   const skew=round(Math.abs(routes[0].length-routes[1].length))
   if(skew+.000002>rule.limit)return
   const sides=routes.map(r=>shape(r,rule.width))
   if(!apart(sides[0].links,sides[1].links,rule.gap+rule.width))return
   const metrics=coverage(sides,rule),matched=linkScore(routes,ends)
   const segments=sides.flatMap(s=>s.links)
   const score=round(routes[0].length+routes[1].length+2*segments.length+2.5*metrics.unpairedMil+12*skew)
   pool.push({routes,origin,change,skew,segments,coverage:metrics,matched,score,
    spine:!!list[origin].spine,pitch:atPitch(sides,rule)})
  }
  for(const [k,t] of list.entries()){
   const {routes}=t
   consider(routes,k,0)
   const {delta}=linkScore(routes,ends)
   for(let j=0;j<2;j++){
    const correction=(j?1:-1)*delta
    for(const route of variants(group.legs[j],routes[j],env,correction)){
     const next=routes.slice()
     next[j]=route
     consider(next,k,round(correction))
    }
   }
  }
  const byMethod=paired=>{
   const group=pool.filter(t=>t.spine===paired)
   const cost=t=>t.score+(paired?1.25*t.pitch.outside:0)
   const adjusted=group.filter(t=>t.change).sort((a,b)=>cost(a)-cost(b))
   return group.filter(t=>!t.change).concat(adjusted.slice(0,24))
  }
  return [...byMethod(false),...byMethod(true)]
 })
 const conflicts=[]
 for(const [i,arr] of options.entries())for(let j=0;j<i;j++){
  for(const [a,t] of arr.entries())for(const [b,q] of options[j].entries()){
   if(!apart(t.segments,q.segments,rule.width+rule.track))conflicts.push([i,a,j,b])
  }
 }
 // Favor close parallel coverage and a small copper-length difference
 // without imposing a made-up end-to-end timing constraint.
 if(options.some(arr=>!arr.length))throw Error('没有同时满足线距与单侧长度差的路径')
 const localSet=options.map((arr,i)=>arr.findIndex(q=>q.origin===head.defaultSet[i]&&!q.change))
 if(!compatible(options,conflicts,localSet))throw Error('单侧方案无法在联合候选中复现')
 const cost=t=>t.score+160*t.matched.skew
 const priorSet=priorChoice(options,conflicts,cost)
 const defaultSet=chooseBank(options.map(arr=>arr.map(t=>({score:cost(t)+1.25*t.pitch.outside}))),conflicts)
 return {options:options.map(arr=>arr.map(({segments,...t})=>t)),conflicts,defaultSet,localSet,priorSet}
}
