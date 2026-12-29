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
function reseat(paths,grid,r){
 for(const i of [3,2,1,0,7,6,5,4]){
  const t=paths[i],other=paths.filter(q=>q!==t)
  const alt=grid.solve(t.link,other,{roomMil:60,repulsion:.15,bend:2,bias:1.01})
  if(alt.path&&total({link:t.link,path:alt.path})<=r.targetMil-1)t.path=alt.path
 }
}

// Start the two half-bytes next to their strobe, then follow the last
// conductor on that side. Caps discourage wrapping around the entire bus.
// The caller still verifies each path on the original continuous geometry.
export function* turnSeeds(profile,links,db,box,r,shared){
 const pair=profile.pair
 const extreme=(axis,sign)=>pair.flatMap(q=>[q.a,q.b])
  .reduce((p,q)=>sign*(p[axis]-q[axis])>0?p:q)
 const a=extreme(1,-1),b=extreme(0,1)
 const caps=[block(a,[a[0],box[1]],r.layer,r.stepMil),block(b,[box[2],b[1]],r.layer,r.stepMil)]
 const grid=channelGrid({...db,shapes:db.shapes.concat(caps)},links,r)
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
