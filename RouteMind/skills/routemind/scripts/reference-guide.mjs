// A post-pass on already length-matched memory paths. The optimizer
// never adds or removes segments, pads or drills. Recreate the original
// paths from reversible shifts and measure both on the reopened CAM.
import {isDeepStrictEqual as same} from 'node:util'
import {preparePlane,projectionSummary} from './reference-layer.mjs'
import {slideChoices} from './inner-slide.mjs'
import {length,total} from './bus-length.mjs'
import {fixedCopper} from './inner-bound.mjs'
import {lineDistance} from './copper.mjs'

const requireCheck=(ok,m)=>{if(!ok)throw Error(m)}
const round=n=>+n.toFixed(6)
function coverage(index,path,width){
 const result=index.trace(path,width)
 return {total:result.interiorMil,end:result.terminalMil,
  max:result.longestInteriorMil,count:result.ranges.filter(t=>!t.terminal).length,ranges:result.ranges}
}
function affected(path,span){
 const ids=[]
 let pos=0
 for(let i=1;i<path.length;i++){
  const next=pos+Math.hypot(path[i][0]-path[i-1][0],path[i][1]-path[i-1][1])
  if(next>span.startMil&&pos<span.endMil)ids.push(i-1)
  pos=next
 }
 return ids
}
function clearOf(a,b,others,radius,floor){
 const innerGap=floor
 const x=Math.min(a[0],b[0])-radius-innerGap,X=Math.max(a[0],b[0])+radius+innerGap
 const y=Math.min(a[1],b[1])-radius-innerGap,Y=Math.max(a[1],b[1])+radius+innerGap
 for(const g of others){
  if(x>Math.max(g.a[0],g.b[0])+g.r||X<Math.min(g.a[0],g.b[0])-g.r||
    y>Math.max(g.a[1],g.b[1])+g.r||Y<Math.min(g.a[1],g.b[1])-g.r)continue
  if(lineDistance(a,b,g.a,g.b)-radius-g.r<innerGap-1e-6)return false
 }
 return true
}
function better(after,before){
 return after.count<=before.count&&after.max<=before.max+.000001&&after.end<=before.end+.000001&&
  after.total<=before.total+.000001
}
function shiftPlane(tracks,r,scope,ink,area,check,min){
 const out=tracks.slice(),radius=r.widthMil/2,fixed=fixedCopper(scope,r.layer)
 const changes=[]
 for(const [slot,task] of out.entries()){
  const baseline=coverage(ink,task.path,0)
  if(baseline.max<.1)continue
  const parts=new Set(baseline.ranges.filter(t=>!t.terminal).flatMap(t=>affected(task.path,t)))
  const walls=fixed.filter(t=>t.net!==task.net)
  const others=out.filter(t=>t.net!==task.net).flatMap(t=>t.path.slice(1).map((b,i)=>({a:t.path[i],b,r:radius})))
  const full=coverage(area,task.path,r.widthMil)
  const seen=new Set()
  let best,gain=0
  for(const i of parts)for(const {index,moved,amount} of slideChoices(task.path,[i],[],r.widthMil)){
   if(amount>48||seen.size>=1500)break
   const key=index+'/'+moved[1].join(',')
   if(seen.has(key))continue
   seen.add(key)
   if(moved.slice(1).some((b,j)=>!clearOf(moved[j],b,walls,radius,min.toExistingMil)||!clearOf(moved[j],b,others,radius,min.betweenMil)))continue
   const candidate=task.path.slice()
   candidate[index]=moved[1];candidate[index+1]=moved[2]
   if(round(length(candidate))!==round(length(task.path))||round(total({...task,path:candidate}))!==round(total(task)))continue
   const after=coverage(ink,candidate,0)
   const delta=baseline.total-after.total
   if(delta<=gain+.05||!better(after,baseline))continue
   const width=coverage(area,candidate,r.widthMil)
   if(!better(width,full))continue
   const trial={...task,path:candidate}
   try{check([trial],r.layer,r,scope)}catch{continue}
   gain=delta;best={trial,index}
  }
  if(best){
   out[slot]=best.trial
   changes.push({net:task.net,index:best.index,original:task.path.slice(best.index,best.index+2)})
  }
 }
 return {out,changes}
}
export function originalTracks(tracks,steps,width){
 requireCheck(Array.isArray(steps)&&steps.length>0&&steps.length<=tracks.length*4,'缺少等长平移记录')
 const restored=tracks.map(t=>({...t,path:t.path.slice()}))
 const byName=new Map(restored.map(t=>[t.net,t]))
 for(const {net,index,original} of steps.toReversed()){
  const t=byName.get(net)
  requireCheck(t&&Number.isInteger(index)&&index>=1&&index<=t.path.length-3&&
   Array.isArray(original)&&original.length===2&&original.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)),
   '平移区间或顶点编号不符')
  const prior=t.path.splice(index,2,...original)
  let legal=false
  for(const q of slideChoices(t.path,[index],[],width)){
   if(q.amount>48)break
   if(q.index===index&&same(prior,q.moved.slice(1,3))){legal=true;break}
  }
  requireCheck(legal,'无法复原等长平移 '+net)
 }
 return restored
}
const ordered=tracks=>tracks.toSorted((a,b)=>a.net.localeCompare(b.net,'en'))
function evaluate(tracks,r,{area,ink}){
 const rows=ordered(tracks).map(t=>({net:t.net,full:area.trace(t.path,r.widthMil),center:ink.trace(t.path,0)}))
 return {center:projectionSummary(rows,'center'),full:projectionSummary(rows,'full')}
}
function record(before,after,steps,r,layer,picture){
 const prior=evaluate(before,r,picture),final=evaluate(after,r,picture)
 const beforeByNet=new Map(before.map(t=>[t.net,t]))
 const changed=new Set(steps.map(t=>t.net))
 for(const t of after){
  const old=beforeByNet.get(t.net)
  requireCheck(old&&old.path.length===t.path.length&&round(total(old))===round(total(t))&&
   round(length(old.path))===round(length(t.path)),'平移改变了平面长度 '+t.net)
  if(!changed.has(t.net)){
   requireCheck(same(old.path,t.path),'未指定网络发生变化')
   continue
  }
  for(const [index,width] of [[picture.area,r.widthMil],[picture.ink,0]]){
   const a=coverage(index,old.path,width),b=coverage(index,t.path,width)
   requireCheck(better(b,a)&&(width>0||b.total+.05<a.total),'待查区间增加或没有缩短 '+t.net)
  }
 }
 return {layer,physical:picture.physical,steps,changed:changed.size,before:prior,after:final}
}
function checkGaps(a,b){
 requireCheck(b.toExistingMil>=a.toExistingMil&&b.betweenMil>=a.betweenMil,'相邻层优化降低了最小间距')
}
export function guidePlane(tracks,r,scope,s,layer,validate){
 const floor=validate(tracks,r.layer,r,scope)
 const picture=preparePlane(s,r.layer,layer)
 let current=ordered(tracks)
 const steps=[]
 for(let i=0;i<4;i++){
  const {out,changes}=shiftPlane(current,r,scope,picture.ink,picture.area,validate,floor)
  if(!changes.length)break
  current=out;steps.push(...changes)
 }
 requireCheck(steps.length,'本次等长平移没有改善中途覆盖，保留原有规划')
 checkGaps(floor,validate(current,r.layer,r,scope))
 const reference=record(tracks,current,steps,r,layer,picture)
 return {tracks:current,reference}
}
export function verifyPlaneGuide(reference,tracks,r,scope,final,validate){
 const prior=originalTracks(tracks,reference.steps,r.widthMil)
 checkGaps(validate(prior,r.layer,r,scope),validate(tracks,r.layer,r,scope))
 const picture=preparePlane(final,r.layer,reference.layer)
 const reviewed=record(prior,tracks,reference.steps,r,reference.layer,picture)
 requireCheck(same(reviewed,reference),'独立重开后的相邻铜层投影结果与预览不符')
}
