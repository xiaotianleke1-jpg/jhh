// A post-pass on already length-matched memory paths. The optimizer
// never adds or removes segments, pads or drills. Recreate the original
// paths from reversible shifts and measure both on the reopened CAM.
import {isDeepStrictEqual as same} from 'node:util'
import {preparePlane,projectionSummary,planeChoice} from './reference-layer.mjs'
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
// A slide changes just two interior vertices by at most 48 mil on each
// axis. Cull only obstacles outside the bounding box of the entire sweep.
// Keep the exact capsule distance and the independent checks on the result.
const travel=48
export function sweepCandidates(path,index,items,radius,gap){
 const slice=path.slice(index-1,index+3)
 requireCheck(slice.length===4&&index>=1&&Number.isFinite(radius)&&radius>=0&&
  Number.isFinite(gap)&&gap>=0,'平移范围或间距无效')
 const xs=slice.map(t=>t[0]),ys=slice.map(t=>t[1]),pad=travel+gap+radius+.000001
 const x=Math.min(...xs)-pad,X=Math.max(...xs)+pad,y=Math.min(...ys)-pad,Y=Math.max(...ys)+pad
 return items.filter(t=>Math.max(t.a[0],t.b[0])+t.r>=x&&Math.min(t.a[0],t.b[0])-t.r<=X&&
  Math.max(t.a[1],t.b[1])+t.r>=y&&Math.min(t.a[1],t.b[1])-t.r<=Y)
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
function shiftPlane(tracks,r,scope,ink,area,check,min,widthPass=false){
 const out=tracks.slice(),radius=r.widthMil/2,fixed=fixedCopper(scope,r.layer)
 const changes=[]
 for(const [slot,task] of out.entries()){
  const baseline=coverage(ink,task.path,0)
  if(!widthPass&&baseline.max<.1)continue
  const full=coverage(area,task.path,r.widthMil)
  const focus=widthPass?full:baseline
  if(focus.max<.1)continue
  const parts=new Set(focus.ranges.filter(t=>!t.terminal).flatMap(t=>affected(task.path,t)))
  const walls=fixed.filter(t=>t.net!==task.net)
  const reserved=(r.reserved??[]).filter(t=>t.layer===r.layer)
  const others=out.filter(t=>t.net!==task.net).flatMap(t=>t.path.slice(1).map((b,i)=>({a:t.path[i],b,r:radius})))
  const seen=new Set(),sweep=new Map()
  let best,gain=0
  for(const i of parts)for(const {index,moved,amount} of slideChoices(task.path,[i],[],r.widthMil)){
   if(amount>travel||seen.size>=1500)break
   const key=index+'/'+moved[1].join(',')
   if(seen.has(key))continue
   seen.add(key)
   if(!sweep.has(index)){
    const nearby=(items,gap)=>items.length?sweepCandidates(task.path,index,items,radius,gap):[]
    sweep.set(index,[nearby(walls,min.toExistingMil),nearby(others,min.betweenMil),nearby(reserved,r.crossGap)])
   }
   const [obstacles,adjacent,across]=sweep.get(index)
   if(moved.slice(1).some((b,j)=>!clearOf(moved[j],b,obstacles,radius,min.toExistingMil)||
     !clearOf(moved[j],b,adjacent,radius,min.betweenMil)||
     across.length&&!clearOf(moved[j],b,across,radius,r.crossGap)))continue
   const candidate=task.path.slice()
   candidate[index]=moved[1];candidate[index+1]=moved[2]
   if(round(length(candidate))!==round(length(task.path))||round(total({...task,path:candidate}))!==round(total(task)))continue
   const after=widthPass?coverage(area,candidate,r.widthMil):coverage(ink,candidate,0)
   const delta=focus.total-after.total
   if(delta<=gain+.05||!better(after,focus))continue
   const other=widthPass?coverage(ink,candidate,0):coverage(area,candidate,r.widthMil)
   if(!better(other,widthPass?baseline:full))continue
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
export function originalTracks(tracks,steps,width,both=false){
 requireCheck(Array.isArray(steps)&&steps.length>0&&steps.length<=tracks.length*(both?8:4),'缺少等长平移记录')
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
   if(q.amount>travel)break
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
function record(before,after,steps,r,layer,picture,both=false){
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
  let improved=false
  for(const [index,width] of [[picture.area,r.widthMil],[picture.ink,0]]){
   const a=coverage(index,old.path,width),b=coverage(index,t.path,width)
   requireCheck(better(b,a),'待查区间增加 '+t.net)
   if((both||width===0)&&b.total+.05<a.total)improved=true
  }
  requireCheck(improved,'待查区间没有缩短 '+t.net)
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

// Evaluate every physical route layer independently against a common
// adjacent plane. We cannot test two independent layers as if they were
// coplanar. Fixed copper and the other bank are already in each window.
function widthProof(tracks,r,view,picture,layer,steps,validate){
 const {order}=picture
 const prior=[],layers=[],found=new Set()
 for(const [id,scope] of view.windows){
  const physical=planeChoice(order,id,layer)
  const now=tracks.filter(t=>(view.assigned?.get(t.net)??r.layer)===id)
  const chosen=steps.filter(t=>t.layer===id)
  const rule={...r,layer:id}
  requireCheck(now.length,'缺少本层布线数据')
  const original=chosen.length?originalTracks(now,chosen,r.widthMil,true):now
  checkGaps(validate(original,id,rule,scope),validate(now,id,rule,scope))
  for(const t of original){
   requireCheck(!found.has(t.net),'跨层重复的走线')
   found.add(t.net)
  }
  prior.push(...original)
  layers.push({layer:id,physical:physical.route,nets:now.length,slides:chosen.length,
   changed:new Set(chosen.map(t=>t.net)).size})
 }
 requireCheck(prior.length===tracks.length&&steps.length>0&&steps.every(t=>view.windows.has(t.layer))&&
  layers.reduce((n,t)=>n+t.slides,0)===steps.length,'未能核实逐层平移记录')
 return {...record(prior,tracks,steps,r,layer,picture,true),strategy:'full-width',layers}
}

export function guideWidth(tracks,r,view,s,layer,validate){
 const picture=preparePlane(s,r.layer,layer),steps=[],results=[]
 for(const [id,scope] of view.windows){
  planeChoice(picture.order,id,layer)
  const rule={...r,layer:id}
  let current=ordered(tracks.filter(t=>(view.assigned?.get(t.net)??r.layer)===id))
  requireCheck(current.length,'缺少工作层线路')
  const floor=validate(current,id,rule,scope)
  for(const width of [false,true]){
   for(let i=0;i<4;i++){
    const {out,changes}=shiftPlane(current,rule,scope,picture.ink,picture.area,validate,floor,width)
    if(!changes.length)break
    current=out
    steps.push(...changes.map(t=>({...t,layer:id})))
   }
  }
  results.push(...current)
 }
 requireCheck(results.length===tracks.length&&steps.length,'全宽投影没有找到可验证的改善，保留原候选')
 const out=ordered(results)
 const reference=widthProof(out,r,view,picture,layer,steps,validate)
 const prior=originalTracks(out,steps,r.widthMil,true)
 requireCheck(same(prior,ordered(tracks)),'全宽复核的原始路径不符')
 return {tracks:out,reference}
}
export function verifyWidth(reference,tracks,r,view,final,validate){
 requireCheck(reference?.strategy==='full-width','缺少逐层投影记录')
 const {layer,steps}=reference
 const picture=preparePlane(final,r.layer,layer)
 const record=widthProof(tracks,r,view,picture,layer,steps,validate)
 requireCheck(same(record,reference),'独立重开后的全宽投影与逐层平移记录不一致')
}
