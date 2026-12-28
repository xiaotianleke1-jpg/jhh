// Bounded search over alternative positions of a dense group. An untouched
// edge may retain its existing DRC. Every edge incident to a moved via must
// clear the full board rule, including edges outside the group.
import {sha} from './copper.mjs'
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const r4=n=>+n.toFixed(4)
const compare=(a,b)=>a<b?-1:a>b?1:0
const check=(v,m)=>{if(!v)throw Error(m)}
const key=ids=>JSON.stringify(ids.toSorted())
const hole=v=>v.value.holeDiameter
const radius=v=>hole(v)/2
export const fieldLimit=v=>Math.min(v.r,hole(v),8)
const offsets=[]
for(let x=-8;x<=8;x++)for(let y=-8;y<=8;y++)if((x||y)&&x*x+y*y<=64)offsets.push([x,y])
offsets.sort((u,v)=>Math.hypot(...u)-Math.hypot(...v))
function options(v){
 return offsets.map(([x,y])=>({p:[r4(v.a[0]+x),r4(v.a[1]+y)],cost:x*x+y*y,move:true}))
  .filter(t=>dist(t.p,v.a)<=fieldLimit(v))
}
// Keep several alternatives through tight rows. A score counts unresolved
// original conflicts first, then penalizes long moves. It is not an
// optimality proof. All chosen positions undergo continuous checks below.
function supported(members,domains,gap){
 const neighbors=new Map(members.map(v=>[v,members.filter(w=>v!==w&&dist(v.a,w.a)<=radius(v)+radius(w)+gap+16.2)]))
 // Propagate choices that lack support at a neighbouring via. In tight
 // arrays this rules out inward moves before choosing the first row.
 let changed=true
 while(changed){
  changed=false
  for(const v of members){
   let options=domains.get(v)
   for(const w of neighbors.get(v)){
    const min=gap+.15+radius(v)+radius(w),other=domains.get(w)
    options=options.filter(t=>!t.move||other.some(u=>dist(t.p,u.p)>=min))
   }
   if(options.length!==domains.get(v).length){domains.set(v,options);changed=true}
  }
 }
 return neighbors
}
export function fieldSearch(members,domains,edges,gap,beam=96){
 const neighbors=supported(members,domains,gap)
 const left=new Set(members),order=[]
 while(left.size){
  const score=v=>order.filter(w=>edges.has(key([v.id,w.id]))).length*200+
   (domains.get(v).length===1?100:0)+members.filter(w=>edges.has(key([v.id,w.id]))).length*10-domains.get(v).length/100
  const next=[...left].sort((a,b)=>score(b)-score(a)||compare(a.id,b.id))[0]
  order.push(next);left.delete(next)
 }
 let pool=[{path:[],remaining:0,cost:0,open:new Map(domains)}]
 const cmp=(a,b)=>a.remaining-b.remaining||a.pressure-b.pressure||a.cost-b.cost
 for(const [i,v] of order.entries()){
  const links=order.slice(0,i).map((w,k)=>({k,edge:edges.has(key([v.id,w.id])),min:gap+.15+radius(w)+radius(v),d:dist(v.a,w.a)}))
   .filter(t=>t.d<=t.min+16.001)
  const next=[],future=neighbors.get(v).filter(w=>order.indexOf(w)>i)
  for(const state of pool)for(const item of state.open.get(v)){
   let remaining=state.remaining,ok=true
   for(const {k,edge,min} of links){
    const old=state.path[k]
    if(!item.move&&!old.move){remaining+=Number(edge);continue}
    if(dist(item.p,old.p)<min){ok=false;break}
   }
   if(!ok)continue
   const open=new Map(state.open)
   open.delete(v)
   for(const w of future){
    const min=gap+.15+radius(v)+radius(w)
    const feasible=open.get(w).filter(t=>!item.move&&!t.move||dist(t.p,item.p)>=min)
    if(!feasible.length){ok=false;break}
    open.set(w,feasible)
   }
   if(!ok)continue
   const cost=state.cost+item.cost
   let pressure=cost
   for(const [w,choices] of open){
    const first=choices[0]
    if(first.move)pressure+=first.cost
    if(choices.length===1&&!first.move&&domains.get(w).length>1)pressure+=100
   }
   next.push({path:[...state.path,item],remaining,cost,open,pressure})
  }
  if(!next.length)return
  pool=next.sort(cmp).slice(0,beam)
  // Retain a path back to the unchanged suffix when a row is pinned.
  if(!pool.some(q=>!q.cost)){
   const unchanged=next.find(q=>!q.cost)
   if(unchanged)pool.push(unchanged)
  }
 }
 const winner=pool[0]
 if(!winner||winner.remaining>=edges.size)return
 return new Map(order.map((v,i)=>[v,winner.path[i]]))
}
export function fieldGroup(g,s,plan,inspect,avoid,prior){
 check(g.ids.length>=2&&g.ids.length<=32,'孔组尺寸超出搜索范围')
 const members=g.ids.map(id=>s.b.items.get(id)),original=new Map(members.map(v=>[v,{p:v.a,cost:0,move:false}]))
 const domains=new Map(),gap=plan.rule.gap
 const conflicts=plan.findings.filter(t=>t.ids.every(id=>g.ids.includes(id)))
 const edges=new Set(conflicts.map(t=>key(t.ids)))
 check(edges.size===g.count&&members.every(v=>v.via&&v.net===g.net&&v.value.locked),'锁定孔组与实际冲突不符')
 const nearby=s.vias.filter(v=>!original.has(v)&&members.some(w=>dist(v.a,w.a)<gap+radius(v)+radius(w)+10.5))
 const physical=p=>p.map((n,i)=>n+s.origin[i])
 // Protect unrelated PTHs, including footprint holes and slots. Exclude
 // only an individual matched drill for each member of this same group.
 const fixed=s.holes.map(t=>({a:physical(t.xy),r:t.length/2,diameter:t.diameter,slot:t.slot}))
  .filter(t=>members.some(v=>dist(t.a,v.a)<t.r+radius(v)+gap+9))
 for(const v of members){
  const hits=fixed.filter(t=>dist(t.a,v.a)<.001)
  check(hits.length===1&&!hits[0].slot&&Math.abs(hits[0].diameter-hole(v))<.001,'原有孔位存在重合或孔径不符')
  fixed.splice(fixed.indexOf(hits[0]),1)
 }
 const external=nearby.map(t=>({a:t.a,r:radius(t)})).concat(fixed,prior.map(t=>({a:t.to,r:t.hole/2})))
 let reason
 for(const v of members){
  const choices=[original.get(v)]
  domains.set(v,choices)
  if(avoid.has(v.id))continue
  try{inspect(v,v.a)}catch(e){reason??=e.message;continue}
  const near=external.filter(t=>dist(v.a,t.a)<gap+radius(v)+t.r+9)
  const incident=plan.findings.filter(t=>t.ids.includes(v.id))
  check(incident.every(t=>edges.has(key(t.ids))),'移动孔涉及其他钻孔报错')
  for(const t of options(v)){
   if(near.some(w=>dist(t.p,w.a)<gap+.15+radius(v)+w.r))continue
   choices.push(t)
  }
 }
 // Materialize expensive contour and contact proofs only as necessary.
 // A rejected site is removed from its domain and the whole group retries.
 for(let attempt=0;attempt<32;attempt++){
  const result=fieldSearch(members,domains,edges,gap)
  if(!result)break
  let invalid=false
  const changes=[],anchors=[]
  for(const v of members){
   const t=result.get(v)
   if(!t.move){anchors.push({id:v.id,xy:v.a,width:2*v.r,hole:hole(v)});continue}
   try{
    t.proof??=inspect(v,t.p)
    changes.push({id:v.id,from:v.a,to:t.p,hole:hole(v),width:2*v.r,...t.proof})
   }catch(e){
    reason=e.message;domains.set(v,domains.get(v).filter(q=>q!==t));invalid=true
   }
  }
  if(invalid)continue
  const details=conflicts.filter(t=>t.ids.some(id=>changes.some(c=>c.id===id))).map(t=>{
   const [a,b]=t.ids.map(id=>s.b.items.get(id))
   const after=dist(result.get(a).p,result.get(b).p)-radius(a)-radius(b)
   check(after>=gap+.149,'新孔距复核失败')
   return {ids:t.ids.toSorted(),before:t.gap,after:r4(after)}
  }).sort((a,b)=>compare(key(a.ids),key(b.ids)))
  check(details.length&&changes.every(t=>details.some(d=>d.ids.includes(t.id))),'移动方案含无关孔')
  const job={kind:'shift',method:'field',key:'field/'+g.ids.join('/'),net:g.net,changes,anchors,drop:[],
   details,pairs:details.map(t=>key(t.ids)),remaining:edges.size-details.length}
  return {...job,digest:sha(JSON.stringify(job))}
 }
 throw Error(reason||'在移动范围内未找到通过间距和接触检查的位置')
}
export function viaField(s,plan,inspect){
 check(plan.sha256===s.b.digest&&plan.review.unverified===0&&plan.review.verified,'孔距证据不完整')
 const jobs=[],prior=[],blocked=[],avoid=new Set(plan.overlaps.flatMap(t=>t.ids))
 for(const t of s.rows){
  const vs=t.objs.map(id=>s.b.items.get(id))
  if(t.errorObjType!=='Hole to Hole'||vs.length!==2||!vs.every(v=>v?.via&&v.value.locked&&v.net===vs[0].net))
   t.objs.forEach(id=>avoid.add(id))
 }
 for(const g of plan.review.groups){
  try{
   const job=fieldGroup(g,s,plan,inspect,avoid,prior)
   jobs.push(job);prior.push(...job.changes)
  }catch(e){blocked.push({kind:'shift',ids:g.ids,net:g.net,reason:e.message})}
 }
 jobs.sort((a,b)=>compare(a.net,b.net)||compare(a.key,b.key))
 return {field:true,sha256:plan.sha256,sheets:plan.sheets,rule:plan.rule,count:plan.count,locked:plan.locked,
  overlapCount:plan.overlaps.length,jobs,blocked}
}
