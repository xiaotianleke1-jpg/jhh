// A row of escape vias feeding a perpendicular connector cannot always be
// split by a straight horizontal guide. The retained strobe pair provides
// the direction and bends of this channel. Guides are search costs and
// temporary blockers only. They never become output copper.
import {channelGrid} from './bus-grid.mjs'
import {total} from './bus-length.mjs'

const minX=t=>Math.min(t.a[0],t.b[0])
const maxX=t=>Math.max(t.a[0],t.b[0])
const maxY=t=>Math.max(t.a[1],t.b[1])
const block=(a,b,layer,r=0)=>({a,b,r,layer})

export function turnProfile(plan,db,r){
 const {links,lane}=plan
 const pair=db.shapes.filter(t=>!t.via&&t.layer===r.layer&&lane.strobe.includes(t.net))
 const rise=pair.filter(t=>Math.abs(t.a[0]-t.b[0])<1e-6&&Math.abs(t.a[1]-t.b[1])>r.pitchMil*12)
 if(!lane.strobe.every(net=>rise.some(t=>t.net===net)))return
 const start=Math.max(...links.map(t=>t.at[1])),end=Math.min(...links.map(t=>t.pad.center[1]))
 const left=Math.max(...links.map(t=>t.at[0])),right=Math.min(...links.map(t=>t.pad.center[0]))
 if(!(start<end&&left<right&&rise.every(t=>maxY(t)<end)))return
 const stem=rise.toSorted((a,b)=>maxX(b)-maxX(a))[0]
 const flat=pair.filter(t=>Math.abs(t.a[1]-t.b[1])<1e-6&&
  minX(t)>maxX(stem)&&maxX(t)<right&&maxX(t)-minX(t)>r.pitchMil*10&&maxY(t)>maxY(stem))
  .toSorted((a,b)=>maxY(a)-maxY(b))[0]
 return {pair,stem,flat}
}

// Returns a divider in the empty launch gap. For two upward stems, just
// reserve the shared vertical runway during length tuning. Otherwise the
// guide follows the upper strobe's first horizontal run, leaving space
// for four conductors between it and the lower connector pads.
export function turnPartition(lower,upper,profile,next,r,box){
 if(!next)return
 const a=Math.min(...lower.links.map(t=>t.at[0])),b=Math.max(...upper.links.map(t=>t.at[0]))
 const y=Math.max(...lower.links.map(t=>t.pad.center[1])),Y=Math.min(...upper.links.map(t=>t.pad.center[1]))
 const lo=Math.min(...lower.links.map(t=>t.at[1])),hi=Math.max(...upper.links.map(t=>t.at[1]))
 const space=r.widthMil+r.clearanceMil
 if(!(a>b+2*space&&Y>y+2*space&&hi>=lo))return
 const step=r.stepMil,unit=(Math.ceil(space/step)+1)*step
 const coarse=v=>Math.round(v/unit)*unit
 const between=(a+b)/2
 const guide=path=>({reserve:path.slice(1).map((b,i)=>block(path[i],b,r.layer)),gates:new Map()})
 if(profile){
  const x=Math.round(between/step)*step
  const start=coarse(Math.max(...lower.links.map(t=>t.at[1]))+3*r.pitchMil)
  const finish=maxY(profile.stem)
  if(finish>start+4*unit)return guide([[x,start],[x,finish]])
  return
 }
 const {stem,flat}=next
 if(!flat)return
 const x=Math.ceil(between/step)*step
 const first=coarse(maxY(stem))-2*unit,level=coarse(maxY(flat))-5*unit
 const end=coarse((y+Y)/2),corner=coarse(maxX(flat)),landing=corner+end-level
 if(!(x>box[0]&&box[1]<first&&first<level&&level<end&&x+level-first<corner&&
  landing<Math.min(...lower.links.map(t=>t.pad.center[0]))-4*unit&&end<box[3]))return
 return guide([[x,box[1]],[x,first],[x+level-first,level],[corner,level],[landing,end],[box[2],end]])
}

// A partial byte next to a whole turning byte has no surviving outer
// track on that side to keep the two fanouts apart. Suggest a continuous
// divider halfway between the strobe runs, then leave a tuning bay before
// the staggered connector. None of these segments are candidate copper.
function parallelTurns(lower,upper,profile,next,x){
 const {local:r,scope:{box},plan}=lower
 const pitch=r.pitchMil
 const middle=(a,b)=>Math.round((a+b)/(2*r.stepMil))*r.stepMil
 const turn=middle(maxY(profile.stem),maxY(next.stem))
 const flat=middle(maxY(profile.flat),maxY(next.flat))
 const end=middle(maxX(profile.flat),maxX(next.flat))
 const land=middle(Math.max(...plan.links.map(t=>t.pad.center[1])),
  Math.min(...upper.plan.links.map(t=>t.pad.center[1])))
 // Leave eleven pitches at the pads and two spans of seven pitches
 // for the approach. A shorter channel falls back to the original search.
 const stop=Math.min(...plan.links.map(t=>t.pad.center[0]))-11*pitch
 const rise=14*pitch,level=land-rise
 if(!(box[0]<x&&box[1]<turn&&turn<flat&&flat<level&&land<box[3]&&
  x+flat-turn<end&&end+level-flat<stop-rise&&stop<box[2]))return
 const points=[[x,box[1]],[x,turn],[x+flat-turn,flat],[end,flat],
  [end+level-flat,level],[stop-rise,level],[stop,land],[box[2],land]]
 return points.slice(1).map((b,i)=>block(points[i],b,r.layer))
}

// At a perpendicular transition, leave two separate temporary edges
// one track pitch apart. The entering byte must not turn across the last
// two launches of its neighbour. Retain the original 45-degree slope.
function separateLaunches(lower,upper,profile,here,above){
 const {local:r,scope:{box}}=upper
 const [start,ramp]=here.reserve
 if(!start||!ramp||start.a[0]!==start.b[0]||start.b[0]!==ramp.a[0]||start.b[1]!==ramp.a[1]||
  ramp.b[0]<=ramp.a[0]||Math.abs(ramp.b[0]-ramp.a[0]-ramp.b[1]+ramp.a[1])>1e-6)return
 const snap=v=>Math.round(v/r.stepMil)*r.stepMil
 const pitch=r.pitchMil
 const x=snap(Math.min(...lower.plan.links.map(t=>t.at[0]))-pitch/2)
 const edge=x-Math.ceil((r.widthMil+r.clearanceMil)/r.stepMil)*r.stepMil
 const corner=[edge,start.b[1]+edge-start.b[0]]
 const first=Math.max(...upper.plan.links.map(t=>t.at[1]))+pitch
 const last=snap(maxY(profile.stem)-4*pitch),level=snap(maxY(profile.flat)-5*pitch)
 if(!(edge>start.a[0]&&edge<ramp.b[0]&&box[0]<x&&box[1]<first&&first<last&&
  last<level&&level<box[3]&&x+level-last<box[2]))return false
 here.reserve[0]={...start,a:[edge,start.a[1]],b:corner}
 here.reserve[1]={...ramp,a:corner}
 const bend=[x,last]
 above.reserve.push(block([x,first],bend,r.layer,r.widthMil/2),
  block(bend,[x+level-last,level],r.layer,r.widthMil/2))
 return true
}

// Prefer a protected bend only in a dense mixed bundle with a viable
// pilot. Clone the reservations so an unsuccessful attempt cannot affect
// the standard dividers, either unguided order, or the shared length bound.
export function denseTurnGuides(regions,bends,basic){
 if(!basic||regions.length<4||regions.some(t=>t.plan.links.length<5))return
 for(let i=1;i+2<regions.length;i++){
  const below=regions[i-1],mid=regions[i],upper=regions[i+1],top=regions[i+2]
  const profile=bends.get(upper.plan)
  if(!mid.plan.partial||bends.get(mid.plan)||!profile?.flat||top.plan.partial)continue
  const next=bends.get(top.plan)
  if(!next?.flat)continue
  const copy=new Map([...basic].map(([key,t])=>[key,{...t,reserve:t.reserve.slice()}]))
  const before=copy.get(below.plan),here=copy.get(mid.plan),above=copy.get(upper.plan)
  if(!before||!here||above?.reserve.length!==1)continue
  const pilot=pilotEscape(mid,here.reserve)
  if(!pilot)continue
  if(upper.plan.partial){
   const wall=parallelTurns(upper,top,profile,next,above.reserve[0].a[0])
   if(!wall)continue
   above.reserve=wall
   above.preferEscapes=true
  }else if(!separateLaunches(mid,upper,profile,here,above))continue
  before.reserve.push(...pilot.passage)
  here.reserve.push(...pilot.caps)
  here.preferEscapes=true
  here.pilot=true
  return copy
 }
}

export function turnOrders(links,pitch=12){
 const row=links.toSorted((a,b)=>b.pad.center[1]-a.pad.center[1])
 const top=row.slice(0,4).reverse(),base=row.slice(4)
 const low=[base[0],base[2],base[1],base[3]]
 // In a shared via column the rear escape can be trapped by the front
 // one even when the front pad is farther down the connector.
 const stagger=Math.abs(top[1].at[0]-top[0].at[0])<pitch&&top[1].at[1]+pitch<top[0].at[1]
 const lead=stagger?[top[1],top[0],top[2],top[3]]:top
 return [low.concat(lead),top.concat(low),stagger?low.concat(top):base.concat(top),top.concat(base)]
}

const duplicate=tracks=>tracks.map(t=>({...t,path:t.path.slice()}))
function reseat(paths,grid,r,order=[3,2,1,0,7,6,5,4],roomMil=60){
 for(const i of order){
  const t=paths[i],other=paths.filter(q=>q!==t)
  const alt=grid.solve(t.link,other,{roomMil,repulsion:.15,bend:2,bias:1.01})
  if(alt.path&&total({link:t.link,path:alt.path})<=r.targetMil-1)t.path=alt.path
 }
}

// Temporary caps discourage wrapping around the entire bus. The caller
// still verifies each path on the original continuous geometry.
function strobeCaps(pair,box,r){
 const extreme=(axis,sign)=>pair.flatMap(q=>[q.a,q.b])
  .reduce((p,q)=>sign*(p[axis]-q[axis])>0?p:q)
 const a=extreme(1,-1),b=extreme(0,1)
 const caps=[block(a,[a[0],box[1]],r.layer,r.stepMil),block(b,[box[2],b[1]],r.layer,r.stepMil)]
 return {divider:b[1],caps}
}
function turnChannel(profile,links,db,box,r){
 const {divider,caps}=strobeCaps(profile.pair,box,r)
 return {divider,makeGrid:()=>channelGrid({...db,shapes:db.shapes.concat(caps)},links,r)}
}

// A broken byte can have both a nearly intact side and an empty side.
// Follow existing copper on one side while growing a new bundle from the
// strobe on the other. Only newly routed conductors can be reseated.
export function* partialTurnSeeds(profile,plan,db,box,r){
 const {links,lane}=plan
 if(!profile||links.length<2)return
 const {divider,makeGrid}=turnChannel(profile,links,db,box,r)
 const row=links.toSorted((a,b)=>a.pad.center[1]-b.pad.center[1]||a.at[0]-b.at[0]||a.at[1]-b.at[1])
 const high=row.filter(t=>t.pad.center[1]>divider),low=row.filter(t=>t.pad.center[1]<divider).reverse()
 if(!high.length||!low.length||high.length>4||low.length>4||high.length+low.length!==links.length)return
 const intact=db.shapes.filter(t=>!t.via&&t.layer===r.layer&&lane.data.includes(t.net))
 if(!intact.length)return
 const grid=makeGrid()
 const rows=high.length>=low.length?[high,low]:[low,high]
 for(const [grow,follow] of [rows,rows.toReversed()]){
  for(const reverse of [false,true]){
   const paths=[]
   let pull=profile.pair
   for(const link of grow.concat(follow)){
    const growing=paths.length<grow.length
    const options=growing?{pull,reverse,bend:1.7,gain:reverse?.24:.1,bias:reverse?1.13:1.06}:
     {pull:intact,reverse:true,bend:1.5,gain:.24,bias:1.03}
    const t=grid.solve(link,paths,options)
    if(!t.path)break
    paths.push({...t,link})
    if(growing)pull=t.path.slice(1).map((b,j)=>block(t.path[j],b,r.layer,r.widthMil/2))
   }
   if(paths.length!==links.length)continue
   yield {paths,grid}
   const adjusted=paths.slice()
   for(let i=grow.length-1;i>=0;i--){
    const t=paths[i],others=adjusted.filter((_,j)=>i!==j)
    const alt=grid.solve(t.link,others,{roomMil:60,repulsion:.15,bend:2,bias:1.01})
    if(alt.path&&total({...alt,link:t.link})<=r.targetMil-1)adjusted[i]={...alt,link:t.link}
   }
   if(adjusted.some((t,i)=>t!==paths[i]))yield {paths:adjusted,grid}
  }
 }
}

// A staggered landing pad can be on the other side of the last strobe
// bend from its escape via. With a vertical stem, classify the escapes
// by their launch X instead of assuming an even split at the connector.
// Without that stem, start at the connector and also try its inner pair
// in reverse order. None of these guides are part of the copper mask.
export function escapeRows(links,profile,pair,pitch){
 if(!pair.length||links.length<3||links.length>=8)return []
 const end=pair.flatMap(t=>[t.a,t.b]).reduce((a,b)=>a[0]>b[0]?a:b)
 const side=t=>profile?maxX(profile.stem)-t.at[0]:t.pad.center[1]-end[1]
 const sorted=links.toSorted((a,b)=>a.pad.center[1]-b.pad.center[1]||a.at[0]-b.at[0])
 const high=sorted.filter(t=>side(t)>0),low=sorted.filter(t=>side(t)<0).reverse()
 if(!high.length||!low.length||high.length+low.length!==links.length)return []
 const swap=(row,i)=>row.with(i,row[i+1]).with(i+1,row[i])
 const stagger=high.findIndex((t,i)=>i+1<high.length&&Math.abs(high[i+1].at[0]-t.at[0])<pitch&&
   high[i+1].at[1]+pitch<t.at[1])
 const variants=[high]
 if(stagger>=0)variants.unshift(swap(high,stagger))
 if(!profile&&high.length>1&&stagger!==0)variants.unshift(swap(high,0))
 return variants.map(upper=>profile?[upper,low]:[low,upper])
}

const follow={bend:1.5,gain:.24,bias:1.03,reverse:true}
const traces=(db,nets,r)=>db.shapes.filter(t=>!t.via&&t.layer===r.layer&&nets.includes(t.net))

// Route the outer escape provisionally before the byte below it is tuned.
// Give the lower byte this one narrow passage to avoid, then discard the
// pilot and solve the entire row again against the actual lower copper.
export function pilotEscape({plan,scope,local:r},reserve){
 const {links,lane}=plan,{db,box}=scope
 const pair=traces(db,lane.strobe,r),intact=traces(db,lane.data,r)
 const sides=escapeRows(links,null,pair,r.pitchMil)[0]
 if(!sides||sides[0].length<2||!intact.length||!lane.strobe.every(n=>pair.some(t=>t.net===n)))return
 const {caps}=strobeCaps(pair,box,r)
 const grid=channelGrid({...db,shapes:db.shapes.concat(reserve,caps)},links,r)
 const edge=sides[0].at(-1)
 const {path}=grid.solve(edge,[],{...follow,pull:intact})
 if(!path)return
 return {caps,passage:path.slice(1).map((b,i)=>block(path[i],b,r.layer,r.widthMil/2))}
}

// When both groups turn, protect the next group's surviving data traces
// while the current group finds tuning bays. Taper the temporary buffer
// at launch and landing, where the fixed via/pad pattern sets the space.
export function reserveNeighbour({plan,scope,local:r}){
 const {links,lane}=plan
 const intact=traces(scope.db,lane.data,r)
 const pitch=r.pitchMil
 const start=Math.max(...links.map(t=>t.at[1]))+6*pitch
 const finish=Math.min(...links.map(t=>t.pad.center[0]))-10*pitch
 return intact.map(({a,b,r:radius})=>{
  const end=Math.min(a[1],b[1])<start||Math.max(a[0],b[0])>finish
  return block(a,b,r.layer,radius+(end?1.5:6)*pitch)
 })
}

// Grow from the strobe and then
// the last new trace on that side. On a perpendicular lane the second
// side can follow a retained neighbour instead. Retained copper is
// always a hard obstacle, including when used to compute a preference.
export function* escapeSeeds(profile,plan,db,r,pilot=false){
 const {links,lane}=plan
 const pair=profile?.pair??traces(db,lane.strobe,r)
 const orders=escapeRows(links,profile,pair,r.pitchMil)
 if(!orders.length)return
 const keep=traces(db,lane.data,r)
 if(!keep.length)return
 const grid=channelGrid(db,links,r)
 const reverse={bend:1.7,gain:.24,bias:1.13,reverse:true}
 const forward={bend:1.7,gain:.1,bias:1.06,reverse:false}
 const styles=pilot?[[forward,reverse]]:profile?[[reverse,follow],[forward,follow],[reverse,reverse]]:
  [[forward,reverse],[reverse,reverse],[follow,reverse]]
 for(const sides of orders)for(const style of styles){
  const paths=[]
  side:for(const [i,links] of sides.entries()){
   let pull=style[i]===follow?keep:pair
   for(const link of links){
    const edge=pilot&&i===0&&link===links.at(-1)
    const t=grid.solve(link,paths,edge?{...follow,pull:keep}:{...style[i],pull})
    if(!t.path)break side
    paths.push({...t,link})
    if(style[i]!==follow)pull=t.path.slice(1).map((b,j)=>block(t.path[j],b,r.layer,r.widthMil/2))
   }
  }
  yield {paths,grid}
  if(paths.length!==links.length)continue
  const adjusted=duplicate(paths)
  reseat(adjusted,grid,r,[...paths.keys()].reverse(),pilot?6*r.pitchMil:60)
  if(adjusted.some((t,i)=>t.path.length!==paths[i].path.length||
   t.path.some((p,k)=>p[0]!==paths[i].path[k][0]||p[1]!==paths[i].path[k][1])))yield {paths:adjusted,grid}
 }
}

// Start the two half-bytes next to their strobe, then follow the last
// conductor on that side.
export function* turnSeeds(profile,links,db,box,r,shared){
 const pair=profile.pair
 const grid=turnChannel(profile,links,db,box,r).makeGrid()
 const orders=turnOrders(links,r.pitchMil)
 for(const rank of shared?[0,1,2,3]:[1,0,3,2]){
  const mixed=rank%2===0,paths=[]
  for(const [i,link] of orders[rank].entries()){
   let pull=pair
   if(i%4){
    const {path}=paths.at(-1)
    pull=path.slice(1).map((b,j)=>block(path[j],b,r.layer,r.widthMil/2))
   }
   const options=mixed?{gain:i<4?.32:.1,bias:1.06,reverse:i<4}:{gain:.24,bias:1.13,reverse:true}
   const step=grid.solve(link,paths,{...options,pull,bend:1.7})
   if(!step.path)break
   paths.push({...step,link})
  }
  if(paths.length!==links.length)continue
  if(mixed)yield {paths,grid,mode:.32}
  const adjusted=duplicate(paths)
  reseat(adjusted,grid,r)
  yield {paths:adjusted,grid,mode:0,shortBays:true}
  yield {paths,grid,mode:0}
 }
}
