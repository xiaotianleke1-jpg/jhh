// User-defined planar data-to-strobe offsets. Keep the per-lane target,
// tolerance and the untouched members binding through the final readback.
import {isDeepStrictEqual as equal} from 'node:util'
import {gap} from '../skills/routemind/scripts/escape.mjs'

const check=(v,msg)=>{if(!v)throw Error(msg)}
const round=n=>+n.toFixed(6)
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
const key=p=>p.join(',')
const valid=n=>Number.isFinite(n)&&round(n)===n

export function offsetGoals(request,template,rows){
 const {bands,skip}=request??{}
 check(Array.isArray(bands)&&bands.length>=1&&bands.length<=4&&Array.isArray(skip)&&skip.length<=128&&
  skip.every(s=>typeof s==='string'&&s.length>0&&s.length<=128)&&new Set(skip).size===skip.length&&
  equal(request,{...template,bands,skip}),'请使用同一工程的组目标，最多四组，不能混用其他目标')
 const goals=new Map(),seen=new Set(),members=new Map()
 for(const item of bands){
  const [lane,offset,tolerance]=Array.isArray(item)?item:[]
  const group=rows.filter(t=>t.lane===lane)
  check(item?.length===3&&!seen.has(lane)&&group.length===8&&valid(offset)&&valid(tolerance)&&
   tolerance>=.01&&tolerance<=100,'需要唯一分组、偏差和 0.01 至 100 mil 的容差')
  seen.add(lane)
  const reference=group[0].reference
  const target=round(reference+offset)
  check(Number.isFinite(reference)&&reference>0&&Number.isFinite(target)&&target>tolerance&&
   group.every(t=>t.reference===reference&&Number.isFinite(t.before)&&t.strobe!=='CONFLICT'),
   '选通声明冲突、缺少完整选通长度或目标无效 '+lane)
  for(const t of group){
   check(!members.has(t.net),'重复网络')
   const change=round(target-t.before)
   const spec={lane,reference,target,change,tolerance,offset}
   members.set(t.net,spec)
   if(Math.abs(change)>tolerance)goals.set(t.net,spec)
  }
 }
 return {goals,members}
}

// Find a continuous meander between two retained tracks. Neither the path
// nor its new chord may contact a branch, via, or another retained segment
// of this net. The solver separately checks the actual proposed copper.
export function bends(graph,net,layer,needed){
 const {tracks,pads}=graph,chain=tracks.filter(t=>t.layer===layer&&!t.via)
 const allowed=t=>t.type==='LINE'&&t.net===net&&t.r>0&&t.value.locked===false&&
  !t.value.groupId&&!t.value.partitionId&&!t.value.ruleName&&dist(t.a,t.b)>0
 const adjacent=new Map()
 for(const t of chain)for(const p of [t.a,t.b]){
  if(!adjacent.has(key(p)))adjacent.set(key(p),[])
  adjacent.get(key(p)).push(t)
 }
 function next(t,p){
  const pair=adjacent.get(key(p))
  if(pair?.length!==2)return
  const u=pair.find(q=>q!==t)
  if(u?.net!==net||u.r!==t.r||u.type!=='LINE')return
  const side=equal(p,u.a)?'a':'b'
  return {t:u,other:side==='a'?u.b:u.a,tip:{id:u.id,side,at:p,width:2*u.r,layer,locked:u.value.locked}}
 }
 const result=[]
 for(const first of chain)for(const start of [first.a,first.b]){
  if(!allowed(first))continue
  const left=next(first,start)
  if(!left)continue
  const items=new Set()
  let t=first,p=start,removed=0
  while(t&&items.size<128&&allowed(t)&&!items.has(t)){
   const end=equal(p,t.a)?t.b:t.a
   removed+=dist(p,end)
   items.add(t)
   const right=next(t,end)
   if(!right)break
   p=end
   const last=t
   t=right.t
   if(items.size<2||first.id>=last.id||left.t===t||items.has(left.t)||items.has(t))continue
   const dx=end[0]-start[0],dy=end[1]-start[1],span=dist(start,end),saving=removed-span
   if(span<8||saving+1e-7<needed||dx&&dy&&Math.abs(Math.abs(dx)-Math.abs(dy))>1e-7)continue
   const smooth=(a,z)=>((z[0]-a[0])*dx+(z[1]-a[1])*dy)>=dist(a,z)*span*Math.cos(45.05*Math.PI/180)
   if(!smooth(left.other,start)||!smooth(end,right.other))continue
   const old=[...items],seed=tracks.filter(s=>!items.has(s))
   const side=seed.filter(s=>(s.via||s.layer===layer)&&s!==left.t&&s!==right.t)
   if(old.some((s,i)=>side.some(q=>gap(s,q)<=1e-7)||
    i!==0&&gap(s,left.t)<=1e-7||i!==old.length-1&&gap(s,right.t)<=1e-7||
    old.slice(0,Math.max(0,i-1)).some(q=>gap(s,q)<=1e-7)))continue
   result.push({net,layer,old,span,pads,seed,removed,saving,
    breaks:[{from:left.tip,to:right.tip,layer,width:first.r*2}]})
  }
 }
 return result
}

// Translate the middle of an existing loop toward its base. The first
// and last legs must be parallel, equal and oppositely directed. All
// intermediate angles stay unchanged, even on diagonal meanders.
export function trimLoop(job,delta){
 if(job.old.length<3||delta>=0)return
 const {from,to}=job.breaks[0]
 const points=[from.at]
 for(const s of job.old){
  const p=points.at(-1)
  if(!equal(p,s.a)&&!equal(p,s.b))return
  points.push(equal(p,s.a)?s.b:s.a)
 }
 const a=points[0],u=points[1],z=points.at(-1),v=points.at(-2)
 const dx=u[0]-a[0],dy=u[1]-a[1],size=dist(a,u)
 if(!equal(z,to.at)||Math.abs(v[0]-z[0]-dx)>1e-6||Math.abs(v[1]-z[1]-dy)>1e-6||
   Math.abs((z[0]-a[0])*dx+(z[1]-a[1])*dy)>1e-5||size+delta/2<from.width+.01)return
 const grid=x=>Math.round(x*10000)/10000
 return [a,...points.slice(1,-1).map(([x,y])=>[grid(x+dx*delta/(2*size)),grid(y+dy*delta/(2*size))]),z]
}

// Preserve every original primitive of a rejected window. A different
// window spanning even one of them is still a change to the rejected site.
export function excludeSites(sites,skip){
 return sites.filter(j=>!j.old.some(s=>skip.has(s.id)))
}

// A shorter overall route can still require extra length over its chord.
// Prefer the requested centre, but allow a straight replacement inside
// the explicit band. Leave room for the 0.003 mil readback check.
export function offsetSites(graph,row,spec,straight){
 const {change,tolerance}=spec
 const sites=change>0?straight(graph,row.net,row.layer):bends(graph,row.net,row.layer,-change-tolerance)
 const options=[]
 for(const j of sites){
  const saved=j.saving??0,wanted=change+saved
  const low=wanted-tolerance+.0031,high=wanted+tolerance-.0031
  const exact=round(wanted)
  const offer=extension=>{
   if(extension<low||extension>high||extension!==0&&(extension<1||extension>200))return
   const fixedPath=extension===0?[j.breaks[0].from.at,j.breaks[0].to.at]:change<0?trimLoop(j,change):undefined
   if(!fixedPath&&change<0&&(extension<2||j.span<31))return
   options.push({...j,extension,fixedPath,miss:Math.abs(extension-wanted)})
  }
  if(change>0){
   // A valid band may intersect the solver's limits even when its centre
   // cannot be reached. Keep enough room for both sides of the first ramp.
   const minimum=round(Math.max(1,j.breaks[0].width*(2-Math.SQRT2)+.001))
   offer(Math.max(minimum,Math.min(200,exact)))
  }else if(exact>=1&&exact<=200)offer(exact)
  if(Math.abs(wanted)<=tolerance-.0031)offer(0)
 }
 return options.sort((a,b)=>Number(!a.fixedPath)-Number(!b.fixedPath)||Math.round(a.miss*1000)-Math.round(b.miss*1000)||
  a.old.length-b.old.length||b.span-a.span)
}

export function offsetCheck(members,rows,after){
 const outcomes=[]
 for(const [net,spec] of members){
  const item=rows.find(t=>t.net===net),actual=after.find(t=>t.net===net)
  check(item&&actual&&actual.lane===spec.lane&&actual.reference===spec.reference&&
   actual.strobe===item.strobe,'选通线长度或分组变化 '+net)
  const error=round(actual.before-spec.target)
  check(Math.abs(error)<=spec.tolerance,'重开后数据线超出指定偏差范围 '+net)
  outcomes.push({net,group:spec.lane,target:spec.target,tolerance:spec.tolerance,
   before:item.before,after:actual.before,error})
 }
 return outcomes
}
