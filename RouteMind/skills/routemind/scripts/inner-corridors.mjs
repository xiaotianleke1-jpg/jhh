// Staged searches for a complete channel with shared, narrow escapes.
// No stage can edit the parsed PCB. Each returns polylines for a later
// joint check against the entire board on the assigned signal layer.
import {checkCorridors} from './inner-directions.mjs'
import {escapeBundle,strokes} from './inner-escape.mjs'
import {packSlots} from './inner-neck.mjs'
import {chooseRelief} from './inner-capacity.mjs'
import {spreadTracks} from './inner-margin.mjs'
import {terminalEnds} from './inner-gates.mjs'
import {channelGrid} from './bus-grid.mjs'
import {byteBarrier,launchBand,joinEscape} from './inner-channel.mjs'
import {length,total,matchLengths} from './bus-length.mjs'

const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const strobe=(plan,db,r)=>db.shapes.filter(t=>!t.via&&t.layer===r.layer&&plan.lane.strobe.includes(t.net))
const forJobs=(region,prior,r)=>({...region.scope,db:{...region.scope.db,
 shapes:region.scope.db.shapes.concat(strokes(prior,r))}})
function shoulders(step,{plan,above,scope,local:r},ctx){
 const {box,db}=scope,extra=[]
 if(step.divider){
  const a=launchBand(plan,db,r)
  const b=above?launchBand(above,ctx.byPlan.get(above).scope.db,ctx.r):undefined
  check(a,'未识别选通区分隔带')
  extra.push(...byteBarrier(a,b,r,box))
 }
 if(step.caps){
  const points=strobe(plan,db,r).flatMap(t=>[t.a,t.b])
  check(points.length,'没有选通走线')
  for(const side of step.caps){
   const k=['left','right'].includes(side)?0:1
   const sign=['up','right'].includes(side)?1:-1
   const a=points.reduce((a,b)=>sign*a[k]>sign*b[k]?a:b)
   const b=a.slice()
   b[k]=box[sign>0?k+2:k]
   extra.push({a,b,r:r.stepMil,layer:r.layer})
  }
 }
 if(step.reserve)extra.push(...strokes([{path:step.reserve}],r))
 return extra
}

function bevel(path){
 const points=[]
 for(const [i,p] of path.entries()){
  const a=path[i-1],b=path[i+1]
  if(a&&b){
   const u=a.map((v,k)=>v-p[k]),v=b.map((v,k)=>v-p[k])
   if(Math.abs(u[0]*v[0]+u[1]*v[1])<.0001){
    const d=Math.min(2,Math.max(...u.map(Math.abs))-.3,Math.max(...v.map(Math.abs))-.3)
    if(d>.1){
     for(const w of [u,v])points.push(p.map((n,j)=>+(n+Math.sign(w[j])*d).toFixed(4)))
     continue
    }
   }
  }
  points.push(p)
 }
 return points
}

// When a fine exit is used, keep its length in the objective but restore
// the original link before checking, labelling or writing any copper.
function middle(step,links,region,ctx){
 const {local:r,plan}=region
 const {outputs,snap,clear}=ctx
 const scope=forJobs(region,ctx.using(step),r)
 const {db}=scope
 const extras=shoulders(step,region,ctx)
 const starts=outputs.get(step.start)??[],ends=outputs.get(step.end)??[]
 const own=starts.filter(t=>links.includes(t.link))
 const heads=new Map(own.map(t=>[t.net,t])),tails=new Map(ends.map(t=>[t.net,t]))
 const shared=starts.filter(t=>!links.includes(t.link))
 const anchored=own.length>0
 const tasks=links.map(link=>{
  if(!anchored)return link
  const start=heads.get(link.net),end=tails.get(link.net)
  const p=end?.path[0]
  const fork={lengthMil:(link.fork?.lengthMil??0)+length(start.path)+(end?length(end.path):0)}
  const pad=p?{a:p,b:p,center:p,r:0}:link.pad
  return {...link,fork,pad,at:start.path.at(-1),drill:{r:0}}
 })
 const fixed=plan.links.filter(t=>!links.includes(t))
 const block=anchored?links.map(l=>({a:l.at,b:l.at,r:l.drill.r,layer:r.layer})):[]
 const deck={...db,features:db.features.concat(ends.map(t=>t.link.pad)),
  shapes:db.shapes.concat(block,extras,strokes(shared,r))}
 const grid=channelGrid(deck,anchored?tasks.concat(fixed):plan.links,r,anchored?links.map(l=>l.at):[])
 // Reserve the copper after exact pad alignment as well as the grid path.
 const shadows=others=>others.flatMap(t=>{
  if(!t.link||t.path.length<3)return []
  const q=t.path.slice(-3).reverse()
  try{snap(q,t.link.pad.center);return [{path:q}]}catch{return []}
 })
 const mask=(t,others)=>anchored?others.concat(own.filter(h=>h.net!==t?.net),
  ends.filter(h=>h.net!==t?.net),ends.length?[]:shadows(others)):others
 const tracks=[]
 for(const task of tasks){
  const opt={...step.search}
  if(opt.gain)opt.pull=tracks.length?strokes(tracks.slice(-1),r):strobe(plan,db,r)
  const v=grid.solve(task,mask(task,tracks),opt)
  check(v.path,'没有通过内层走廊 '+task.net)
  tracks.push({...v,link:task})
 }
 const tuning=anchored?{...grid,prepare:(t,others)=>grid.prepare(t,mask(t,others))}:grid
 matchLengths(tracks,tuning,{...r,shortBays:true},step.compact)
 for(const t of tracks){
  const head=heads.get(t.net),end=tails.get(t.net)
  if(!head)snap(t.path,t.link.at)
  if(end)t.path=joinEscape(t.path,end.path)
  else{snap(t.path.reverse(),t.link.pad.center);t.path.reverse()}
  check(t.path,'无法衔接连接器端 '+t.net)
  if(head){
   t.link=head.link
   t.path=joinEscape(head.path,t.path)
   check(t.path,'无法衔接已有过孔 '+t.net)
   t.path=bevel(t.path)
  }
 }
 clear(tracks,r.layer,r,scope)
 return tracks
}

export function guidedBundle(regions,r,scope,guide,tools){
 const links=regions.flatMap(t=>t.plan.links)
 const assigned=checkCorridors(guide,links)
 check(guide.layer===r.layer&&guide.widthMil===r.widthMil,'走廊层或线宽与原板不符')
 const byNet=new Map(links.map(t=>[t.net,t]))
 const byPlan=new Map(regions.map(t=>[t.plan,t]))
 const owner=net=>regions.find(t=>t.plan.links.includes(byNet.get(net)))
 const outputs=new Map(),alternates=[]
 const using=step=>(step.using??[]).flatMap(id=>outputs.get(id))
 const inspect=jobs=>{
  const temp=jobs.map(t=>({...t,link:{...t.link,pad:{...t.link.pad,center:t.path.at(-1)}}}))
  tools.clear(temp,r.layer,{...r,targets:new Map(temp.map(t=>[t.net,total(t)]))},scope)
 }
 const helpers={snap:tools.snap,inspect,strobe:net=>strobe(owner(net).plan,scope.db,r)}
 const ctx={...tools,outputs,using,r,byPlan}
 let tracks=[]
 for(const step of guide.steps){
  const list=step.nets.map(net=>byNet.get(net)),region=owner(step.nets[0])
  const {plan}=region
  let routes
  try{
   if(step.kind==='escape'){
    routes=escapeBundle(list,step.stages,scope,r,helpers)
   }else{
    check(list.every(t=>plan.links.includes(t)),'单步走线需属于同一字节组')
    if(step.kind==='terminal'){
     routes=terminalEnds(step,plan,forJobs(region,using(step),r),region.local,helpers)
    }else if(step.kind==='bank'){
     const all=tools.bank(region)
     routes=all.filter(t=>step.nets.includes(t.net))
    }else if(step.kind==='alternate'){
     const local={...r,layer:step.layer,targetMil:region.local.targetMil}
     const window=tools.window(plan,local)
     // Earlier groups on the same reserved layer remain real obstacles.
     const active=alternates.length?{...window,db:{...window.db,
      shapes:window.db.shapes.concat(strokes(alternates,local))}}:window
     routes=middle(step,list,{...region,local,scope:active},ctx)
     alternates.push(...routes)
    }else routes=middle(step,list,region,ctx)
   }
   check(routes.length===list.length&&list.every(l=>routes.some(t=>t.net===l.net&&t.link===l)),'局部网络与原孔映射不符')
   outputs.set(step.id,routes)
   if(!['terminal','escape'].includes(step.kind))tracks.push(...routes)
  }catch(e){throw Error('走廊步骤 '+step.id+' 失败，'+e.message,{cause:e})}
 }
 if(guide.autoSlot)return {automatic:chooseRelief(tracks,r,scope,guide)}
 if(guide.slots.length||guide.minimumMil!==undefined){
  let primary=tracks.filter(t=>!assigned.has(t.net))
  for(const slot of guide.slots)primary=packSlots(primary,slot,{...r,targets:tools.targets},scope,tools.clear)
  if(guide.minimumMil!==undefined)primary=spreadTracks(primary,{...r,targets:tools.targets},scope,guide.minimumMil,tools.clear)
  tracks=primary.concat(tracks.filter(t=>assigned.has(t.net)))
 }
 return {tracks,shiftMil:0}
}
