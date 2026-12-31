// Downward memory escapes. Temporary dividers exist only in the search
// lattice. The caller checks the full group together against the original
// obstacles, then all groups together in the shared window.
import {channelGrid} from './bus-grid.mjs'
import {length,leadLength,total} from './bus-length.mjs'

export function downTurn(plan,db,r){
 if(plan.links.length!==8||!plan.lane?.strobe?.length||!plan.links.every(t=>t.at[0]<t.pad.center[0]))return
 const pair=db.shapes.filter(t=>!t.via&&t.layer===r.layer&&plan.lane.strobe.includes(t.net))
 const points=pair.flatMap(t=>[t.a,t.b])
 if(!points.length)return
 const top=points.reduce((a,b)=>a[1]>b[1]?a:b),right=points.reduce((a,b)=>a[0]>b[0]?a:b)
 const low=plan.links.filter(t=>t.pad.center[1]<right[1]).sort((a,b)=>b.pad.center[1]-a.pad.center[1])
 const high=plan.links.filter(t=>t.pad.center[1]>right[1]).sort((a,b)=>a.pad.center[1]-b.pad.center[1])
 if(low.length!==4||high.length!==4||Math.max(...plan.links.map(t=>t.pad.center[1]))>=Math.min(...plan.links.map(t=>t.at[1])))return
 const steep=plan.lane.strobe.every(n=>pair.some(t=>t.net===n&&Math.abs(t.a[0]-t.b[0])<.0001&&Math.abs(t.a[1]-t.b[1])>12*r.pitchMil))
 return {low,high,top,right,pair,steep}
}

// Temporary separators keep the earlier byte out of its neighbour's
// escape. Use existing launch rows and strobe bends, never net IDs.
export function launchBand(plan,db,r){
 const a=downTurn(plan,db,r)
 if(!a)return
 const minX=Math.min(...plan.links.map(t=>t.at[0])),maxX=Math.max(...plan.links.map(t=>t.at[0]))
 const padX=Math.min(...plan.links.map(t=>t.pad.center[0]))
 const horizontal=a.pair.filter(t=>t.a[1]===t.b[1]&&Math.max(t.a[0],t.b[0])<(maxX+padX)/2&&Math.abs(t.a[0]-t.b[0])>r.pitchMil*4)
 const span=t=>Math.abs(t.b[0]-t.a[0])
 const rails=plan.lane.strobe.map(n=>horizontal.filter(t=>n===t.net).sort((a,b)=>span(b)-span(a))[0])
 const average=fn=>(fn(rails[0])+fn(rails[1]))/2
 const elbow=rails.every(Boolean)?[average(t=>Math.max(t.a[0],t.b[0])),average(t=>t.a[1])]:null
 return {minX,maxX,padX,elbow,steep:a.steep,minY:Math.min(...plan.links.map(t=>t.at[1])),maxY:Math.max(...plan.links.map(t=>t.at[1])),
   first:Math.min(...plan.links.map(t=>t.pad.center[1])),last:Math.max(...plan.links.map(t=>t.pad.center[1]))}
}
export function byteBarrier(a,b,r,box){
 if(!a||!b||a.last>=b.first)return []
 const p=r.pitchMil,mid=(u,v)=>(u+v)/2,snap=u=>Math.round(u/r.stepMil)*r.stepMil
 const apart=a.maxX<b.minX
 const x=mid(a.maxX,b.minX)+p-r.widthMil/2
 // When the starts overlap in X the two connector rows need a divider
 // all the way across. Side-by-side launches need an open end instead.
 const gateY=mid(a.last,b.first),gateX=Math.min(a.padX,b.padX)
 let knots
 if(apart&&a.steep)knots=[[x,box[3]],[x,b.minY-14*p]]
 else if(a.elbow&&b.elbow&&(apart||a.maxY<b.minY)){
  const y=snap(apart?mid(a.elbow[1],b.elbow[1])-p/2:mid(a.maxY,b.minY))
  const start=snap(mid(a.elbow[0],b.elbow[0]))
  const end=snap(gateX-(apart?13:7)*p)
  const level=snap(gateY+(apart?3*p:0))
  const bend=snap(y-(apart?30:24)*p)
  if(y<=bend||bend<=level||end-start<=y-level||apart&&x>=start)return []
  knots=[...(apart?[[x,box[3]],[x,y]]:[[box[0],y]]),[start,y],[start+y-bend,bend],[end+level-bend,bend],[end,level]]
  if(!apart)knots.push([box[2],level])
 }
 if(!knots||knots.some(([x,y])=>x<box[0]||x>box[2]||y<box[1]||y>box[3]))return []
 return knots.slice(1).map((b,i)=>({a:knots[i],b,layer:r.layer,r:0}))
}

function follow(previous,strobe,r){
 if(!previous)return strobe
 return previous.slice(1).map((b,i)=>({a:previous[i],b,layer:r.layer,r:r.widthMil/2}))
}
function match(paths,grid,finish){
 for(const mode of [0,.32]){
  const result=finish(paths,grid,mode,true)
  if(result)return result.tracks
 }
}
// Prefer the inside conductor, from the connector back to its escape.
// If the strobe rises above the other starts, try the opposite direction.
function turnSide(side,shape,grid,r,finish){
 const lower=side===shape.low
 const forward=!lower&&shape.top[0]<Math.min(...side.map(t=>t.at[0]))
 const variants=forward?[[0,2,1,3],[0,1,2,3]]:
  lower?[[0,2,1,3],[0,1,2,3],[1,0,2,3],[0,2,3,1]]:[[0,1,2,3],[0,2,1,3],[1,0,2,3],[1,0,3,2]]
 // A congested outside track may have to stay closer to the preceding
 // trace around the bend. Try tighter following before abandoning it.
 const styles=[{gain:forward ? .4 : .23,bend:1.6},{gain:.35,bend:.08}]
 for(const style of styles)for(const order of variants){
  const paths=[]
  for(const j of order){
   const link=side[j],pull=follow(paths.at(-1)?.path,shape.pair,r)
   const step=grid.solve(link,paths,{...style,reverse:!forward,bias:1.04,pull})
   if(!step.path)break
   paths.push({...step,link})
  }
  if(paths.length!==4)continue
  for(const seq of [[],[3,2,1,0],[0,1,2,3]]){
   for(const i of seq){
    const t=paths[i],others=paths.filter(q=>t!==q),high=total(t)>r.targetMil+r.stepMil
    const style=high?{bias:.98,bend:.08}:{roomMil:65,repulsion:.26,bend:1.55,bias:1.04,reverse:seq[0]===3}
    const alt=grid.solve(t.link,others,style)
    if(alt.path&&(high?length(alt.path)<length(t.path):length(alt.path)+leadLength(t.link)<=r.targetMil-r.stepMil))t.path=alt.path
   }
   if(paths.some(t=>total(t)>r.targetMil+r.toleranceMil+.1))continue
   const tracks=match(paths,grid,finish)
   if(tracks)return tracks
  }
 }
}
// A long vertical strobe pins the outside escape against the next byte.
// Lay the outside track free of attraction, shorten it, then reseat the
// inner tracks to make room for the remaining length compensation.
function steepSide(side,shape,grid,r,finish){
 const outer=side===shape.low
 const order=outer?[0,1,2,3]:[0,2,3,1]
 for(const [gain,bias] of outer?[[.125,1.05],[.16,1.075]]:[[.22,1.04],[.16,1.05]]){
  const paths=[]
  for(const [i,j] of order.entries()){
   const link=side[j],pull=follow(paths.at(-1)?.path,shape.pair,r),tip=outer&&i===3
   const step=grid.solve(link,paths,{gain:tip?0:gain,reverse:!tip,bias,pull,bend:1.55})
   if(!step.path)break
   paths.push({...step,link})
  }
  if(paths.length!==4)continue
  if(outer){
   const tighten=(i,options)=>{
    const t=paths[i],alt=grid.solve(t.link,paths.filter(q=>q!==t),options)
    if(alt.path&&total({...t,path:alt.path})<Math.min(r.targetMil-r.stepMil,total(t)))t.path=alt.path
   }
   tighten(3,{bias:.65,bend:.08})
   for(const i of [2,1,0,3])tighten(i,{roomMil:60,repulsion:.28,bend:2,bias:1.04,reverse:true})
  }
  const tracks=match(paths,grid,finish)
  if(tracks)return tracks
 }
}
// If the outer net is too long, try exchanging the last two escapes.
// Only the short launch changes grid resolution. All fixed bores remain
// present at both resolutions. Keep that handoff fixed during tuning.
export function joinEscape(head,tail){
 if(!head?.length||!tail?.length)return
 const point=q=>q.map(n=>+n.toFixed(4)),a=point(head.at(-1)),b=point(tail[0])
 if(a[0]!==b[0]||a[1]!==b[1])return
 const path=[]
 for(const p of head.slice(0,-1).concat(tail).map(point)){
  const u=path.at(-2),v=path.at(-1)
  if(v&&p[0]===v[0]&&p[1]===v[1])return
  if(u){
   const dx=v[0]-u[0],dy=v[1]-u[1],x=p[0]-v[0],y=p[1]-v[1]
   if(dx*x+dy*y< -1e-7)return
   if(Math.abs(dx*y-dy*x)<1e-7)path.pop()
  }
  path.push(p)
 }
 return path
}
function fineEscape(plan,r,box,shape,deck,grid,finish){
 const [first,second,third,outer]=shape.low
 const {layer,stepMil:step,widthMil:width,pitchMil:p}=r
 const bore=(link,extra=0)=>({a:link.at,b:link.at,r:link.drill.r+extra,layer})
 const target=third.pad.center
 const fence=(a,b,r=0)=>({a,b,r,layer})
 const run=(link,g,prev,options)=>{
  const t=g.solve(link,prev,options)
  if(t.path)return {...t,link}
 }
 const x=Math.ceil((third.at[0]+third.drill.r+r.clearanceMil+width/2)/step)*step
 const y=Math.round((third.at[1]-4*p-width)/step)*step
 const port=[x,y],margin=40,fine=step/10
 const [w,h]=port.map((n,i)=>Math.ceil((Math.abs(n-outer.at[i])+2*margin)/fine)+3)
 if(w*h>3200000||x<=box[0]||x>=box[2]||y<=box[1]||y>=box[3]||p<=width/2)return
 const inner={gain:.125,reverse:true,bias:1.05,bend:1.55}
 const one=run(first,grid,[],{...inner,pull:shape.pair})
 if(!one)return
 const guarded=(extra,links=plan.links,policy=r)=>channelGrid({...deck,shapes:deck.shapes.concat(extra)},links,policy)
 const space=guarded([bore(third,width+r.clearanceMil),fence(target,target,third.pad.r+p-width/2)])
 const two=run(second,space,[one],{...inner,pull:follow(one.path,shape.pair,r)})
 if(!two)return
 const fixed=[one,two],shortest={bias:.98,bend:.1}
 const lead={...outer,pad:{a:port,b:port,center:port,r:0}}
 const mask=plan.links.filter(t=>t!==outer).flatMap(t=>[bore(t),fence(t.pad.a,t.pad.b,t.pad.r)])
 const launch=guarded([fence(third.at,[box[0],third.at[1]]),...mask],[lead],{...r,stepMil:fine,marginMil:margin})
 const head=run(lead,launch,fixed,shortest)
 if(!head)return
 const rest={...outer,at:port}
 const span=guarded([fence(target,[target[0],box[1]],step),bore(outer)],plan.links.map(t=>t===outer?rest:t))
 const tail=run(rest,span,fixed,shortest)
 const path=joinEscape(head.path,tail?.path)
 if(!path)return
 const tip={net:outer.net,link:outer,path,jogs:0}
 const three=run(third,grid,[one,two,tip],{bias:1,bend:.1})
 if(!three)return
 for(const mode of [.32,0]){
  const result=finish([one,two,three],grid,mode,true,[tip])
  if(result)return result.tracks
 }
}
export function descendingByte(plan,r,scope,reserve,finish){
 const {db,box}=scope,shape=downTurn(plan,db,r)
 if(!shape)return
 const {low,high,top,right}=shape
 const caps=[{a:top,b:[top[0],box[3]],r:r.stepMil,layer:r.layer},
   {a:right,b:[box[2],right[1]],r:r.stepMil,layer:r.layer}]
 const split=shape.steep||top[0]<Math.min(...high.map(t=>t.at[0]))
 const deck={...db,shapes:db.shapes.concat(reserve,split?caps:caps.slice(1))}
 const grid=channelGrid(deck,plan.links,r)
 const solve=shape.steep?steepSide:turnSide
 let a=solve(low,shape,grid,r,finish)
 if(!a&&shape.steep)a=fineEscape(plan,r,box,shape,deck,grid,finish)
 if(!a)return
 const b=solve(high,shape,grid,r,finish)
 if(b)return a.concat(b)
}
