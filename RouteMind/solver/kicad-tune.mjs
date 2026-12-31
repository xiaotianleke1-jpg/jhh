// Recover a user-supplied planar length. The optimizer never receives a
// reference drawing. It can only see scalar targets, tips and obstacles.
import {distance,round,digest,requireValue as check} from './kicad-stack.mjs'
import {nativeGaps,routingScene,obstacles,len} from './kicad-gaps.mjs'
import {search,checkPath,clearLine,indexed,links} from './route-window.mjs'
const vector=(a,b)=>b.map((n,i)=>(n-a[i])/distance(a,b))
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0]
const move=(a,v,s)=>a.map((x,k)=>round(x+v[k]*s))
const tiny=path=>path.slice(1).filter((v,i)=>distance(v,path[i])<.035).length
const total=(m,net)=>m.segments.filter(t=>t.net===net).reduce((a,s)=>a+distance(s.a,s.z),0)

function valid(path,t,obs,box){
 try{checkPath(t,path,obs,box);return true}catch{return false}
}

function trim(path,t,obs,box){
 for(let i=0;i<path.length-1;){
   let changed=false
   for(let k=path.length-1;k>i+1&&!changed;k--){
     for(const step of [[path[k]],...links(path[i],path[k])]){
       if(step.length>=k-i)continue
       const next=path.slice(0,i+1).concat(step,path.slice(k+1))
       if(tiny(next)<=tiny(path)&&valid(next,t,obs,box)){
         path=next;changed=true;break
       }
     }
   }
   if(!changed)i++
 }
 return path
}

// Shift a straight between two bends while preserving its direction
// and both lead directions. The change in length is linear until a
// neighbouring segment collapses.
function* slides(path,delta){
 for(let i=1;i+2<path.length;i++){
  const [a,b,c,d]=path.slice(i-1,i+3)
  const u=vector(a,b),v=vector(b,c),w=vector(c,d)
  if(Math.min(Math.abs(cross(v,w)),Math.abs(cross(v,u)))<.1)continue
  const ratio=cross(v,u)/cross(v,w)
  const gain=1-ratio+ratio*dot(v,w)-dot(v,u)
  if(Math.abs(gain)<.1)continue
  const s=delta/gain,p=move(b,u,s),q=move(c,w,s*ratio)
  if(distance(a,b)+s<.05||distance(c,d)-s*ratio<.05||distance(p,q)<.05||dot(vector(p,q),v)<.999)continue
  yield path.toSpliced(i,2,p,q)
 }
}

// Chamfer every corner. Keep the two returning legs apart, and only
// occupy space that was free before the change. Units throughout are mm.
function* folds(path,delta,t,obs,box,budget){
 const indexedObs=indexed(obs)
 const legs=path.slice(1).map((z,i)=>({i,a:path[i],z,l:distance(z,path[i])})).sort((p,q)=>q.l-p.l)
 const shapes=[]
 const height=delta/(2*(Math.SQRT2-1))
 if(height>=.04&&height<=2)shapes.push({b:height*2,d:[[height,height]]})
 for(const c of [.15,.1,.07]){
   const h=(delta+(8-4*Math.SQRT2)*c)/2
   if(h-2*c>=.05&&h<=2)shapes.push({b:4*c,d:[[c,c],[c,h-c],[2*c,h]]})
 }
 for(const shape of shapes)for(const {a,z,i,l} of legs){
   if(l<shape.b+.36)continue
   const ux=vector(a,z),vy=[-ux[1],ux[0]]
   for(const flat of [.42,.26,.7,1.1,1.6,2.4]){
     const width=shape.b+flat,available=l-width-.1
     if(available<0)continue
     const slots=Math.min(Math.ceil(available/.07),360)
     for(let k=0;k<=slots;k++)for(const side of [1,-1]){
       if(budget.attempts>=budget.maxAttempts)return
       budget.attempts++
       const fraction=slots===0 ? .5 : (k%2?1:-1)*Math.ceil(k/2)/(slots+1)+.5
       const x=.05+available*fraction
       const pts=[[0,0],...shape.d,...shape.d.toReversed().map(([s,h])=>[width-s,h]),[width,0]]
         .map(([s,h])=>a.map((n,j)=>round(n+ux[j]*(x+s)+vy[j]*side*h)))
       if(!pts.every((p,k)=>p.every((v,j)=>v>=box[j][0]+t.width/2&&v<=box[j][1]-t.width/2)&&
          (!k||clearLine(pts[k-1],p,indexedObs))))continue
       const adjacent=path.slice(1).some((end,j)=>j!==i&&pts.slice(1,-1).some((p,k)=>
         !clearLine(pts[k],p,indexed([{a:path[j],z:end,r:t.width}]))))
       if(!adjacent)yield path.toSpliced(i+1,0,...pts)
     }
   }
 }
}

// When a small transverse offset at a tip would become a sliver,
// distribute it over a pair of opposing 45-degree bends.
function* spread(t,path){
 for(const reverse of [false,true]){
   const p=reverse?path.toReversed():path
   if(p.length<3||distance(p[0],p[1])>=.035||distance(p[1],p[2])<.8)continue
   const u=vector(p[0],p[1]),v=vector(p[1],p[2])
   if(Math.abs(dot(u,v)-Math.SQRT1_2)>.00001)continue
   const w=v.map((x,i)=>2*dot(u,v)*x-u[i])
   for(const length of [.12,.18,.08,.24])for(const flat of [.4,.25,.55]){
     const a=move(p[1],u,length),b=move(a,v,flat),c=move(b,w,length)
     const next=p.toSpliced(1,1,a,b,c)
     yield reverse?next.toReversed():next
   }
 }
}

function improve(t,initial,obs,box,goal,budget){
 let best=initial,extraStates=0
 const score=p=>tiny(p)*.1+Math.abs(len(p)-goal)
 function accept(path){
   if(score(path)+1e-9<score(best)&&valid(path,t,obs,box))best=path
   return score(best)<.00001
 }
 function attempt(path){
   if(accept(path))return true
   const d=goal-len(path)
   for(const alt of slides(path,d))if(accept(alt))return true
   if(d>.03){
     for(const alt of folds(path,d,t,obs,box,budget))if(accept(alt))return true
   }
   return false
 }
 attempt(trim(initial,t,obs,box))
 if(tiny(best))for(const alt of spread(t,initial)){
   if(valid(alt,t,obs,box)&&attempt(alt))break
 }
 if(score(best)>.02){
   for(const step of [.02,.0125,.025,.01])for(const reversed of [false,true]){
     if(score(best)<.005)return {path:best,extraStates}
     const job=reversed?{...t,a:t.z,z:t.a}:t
     if(budget.remaining<=0)return {path:best,extraStates}
     const r=search(job,obs,box,{step,budget:Math.min(850000,budget.remaining),weight:1.01,bend:.01,margin:3.8})
     budget.remaining-=r.states
     extraStates+=r.states
     if(r.path&&attempt(trim(reversed?r.path.toReversed():r.path,t,obs,box)))return {path:best,extraStates}
   }
 }
 return {path:best,extraStates}
}

export function tuneKiCad(m,drc,project,plan,targets,{limit=16000000,maxAttempts=250000}={}){
 check(plan?.status==='HOLD'&&plan.source===m.hash&&plan.rules===digest(project),'无有效候选')
 check(Number.isSafeInteger(limit)&&limit>=0&&limit<=50000000&&Number.isSafeInteger(maxAttempts)&&
  maxAttempts>=0&&maxAttempts<=1000000,'补长搜索预算无效')
 const budget={attempts:0,maxAttempts,remaining:limit}
 const gaps=nativeGaps(m,drc),scene=routingScene(m,gaps,project)
 check(plan.routes.length===gaps.length&&targets&&typeof targets==='object'&&!Array.isArray(targets)&&
  Object.keys(targets).length===gaps.length&&gaps.every((t,i)=>{
   const v=plan.routes[i]
   return t.net===v.net&&t.width===v.width&&t.layer===v.layer&&Array.isArray(v.path)&&v.path.length<=100
  }),'目标长度数量或候选范围不符')
 const routes=structuredClone(plan.routes),changes=[]
 let states=0
 for(const [i,t] of gaps.entries()){
   const item=routes[i],base=total(m,t.net)
   const target=targets[t.net],goal=target-base
   check(item.net===t.net&&Object.hasOwn(targets,t.net)&&Number.isFinite(target)&&goal>0&&goal<250,'目标长度无效 '+t.net)
   const obs=obstacles(scene,t,routes.filter(s=>s!==item))
   checkPath(t,item.path,obs,scene.box)
   const before=round(base+len(item.path))
   const {path,extraStates}=improve(t,item.path,obs,scene.box,goal,budget)
   states+=extraStates
   item.path=path
   const after=round(base+len(path))
   changes.push({net:t.net,targetMm:target,initialMm:before,finalMm:after,deltaMm:round(after-target),shortSegments:tiny(path)})
 }
 return {...plan,routes,tuning:{states,attempts:budget.attempts,changes}}
}
