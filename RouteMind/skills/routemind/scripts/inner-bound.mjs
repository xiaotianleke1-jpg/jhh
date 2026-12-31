// A necessary length condition, never a route generator. The geometry used
// here must be a subset of the exact clearance checks in inner-bank.mjs.
// See INNER-BOUND.md for the continuous (off-grid) argument.
import {leadLength} from './bus-length.mjs'

export const innerGap=4
export function fixedCopper(scope,layer){
 const {db,box:[x,y,X,Y],contacts,holes}=scope
 return db.shapes.filter(t=>t.via||t.layer===layer).concat(contacts,holes,scope.anchors??[])
  .filter(t=>Math.max(t.a[0],t.b[0])+t.r+12>=x&&Math.min(t.a[0],t.b[0])-t.r-12<=X&&
   Math.max(t.a[1],t.b[1])+t.r+12>=y&&Math.min(t.a[1],t.b[1])-t.r-12<=Y)
}

// Integer costs rounded DOWN. For a legal 45° segment the slack also covers
// the host's < 1e-6 mil axis mismatch on segments longer than .1 mil.
const axial=10000,diagonal=14142
const octile=(x,y)=>axial*Math.max(x,y)+(diagonal-axial)*Math.min(x,y)
const coordinate=v=>Number.isFinite(v)&&Math.abs(v)<=1e6
const point=p=>Array.isArray(p)&&p.length===2&&coordinate(p[0])&&coordinate(p[1])
const down=x=>Math.floor(x*1e6)/1e6

// Mark just the interior of the eroded capsules. All four corners of
// every cell crossed by a legal continuous route must remain free.
// Never rasterize an arbitrary filled region or an unverified keepout.
function paint(cost,w,h,x,y,step,items,extra){
 let work=0
 for(const {a,b,r} of items){
  if(!point(a)||!point(b)||!coordinate(r)||r<0)return false
  const [u,v]=a,[U,V]=b,R=r+extra
  if(R<=0)continue
  const dx=U-u,dy=V-v,d2=dx*dx+dy*dy
  const first=Math.max(1,Math.ceil((Math.min(v,V)-R-y)/step))
  const last=Math.min(h-2,Math.floor((Math.max(v,V)+R-y)/step))
  for(let j=first;j<=last;j++){
   const q=y+j*step-v
   // Clip to the part of the segment that can reach this row.
   const left=dy?u+dx*((q-R)/dy):u,right=dy?u+dx*((q+R)/dy):U
   const lo=Math.max(1,Math.ceil((Math.max(Math.min(left,right),Math.min(u,U))-R-x)/step))
   const hi=Math.min(w-2,Math.floor((Math.min(Math.max(left,right),Math.max(u,U))+R-x)/step))
   work+=1+Math.max(0,hi-lo+1)
   if(work>32000000)return false
   for(let i=lo;i<=hi;i++){
    const p=x+i*step-u,t=d2?Math.max(0,Math.min(1,(p*dx+q*dy)/d2)):0
    if((p-t*dx)**2+(q-t*dy)**2<R*R)cost[j*w+i]=1
   }
  }
 }
 return true
}

// Consistent octile A*. A neighbour's f is in [f, f+2*diagonal], so a
// circular queue suffices. 0 = unseen, 1 = closed or blocked, g+2 otherwise.
// Corner cutting is intentional. A partial or disconnected search never
// supplies a bound. Caps also keep all stored scores below Uint32 limits.
function distance(cost,w,start,end){
 if(cost[start]||cost[end])return
 const gx=end%w,gy=Math.floor(end/w)
 const estimate=i=>octile(Math.abs(i%w-gx),Math.abs(Math.floor(i/w)-gy))
 const moves=[1,w,w+1,w-1,-1,-w,-w-1,1-w]
 const size=2*diagonal+1,queue=new Array(size)
 let key=estimate(start)+2,pending=1,visits=0
 const stop=key+48000000
 queue[key%size]=[start]
 cost[start]=2
 while(pending&&key<=stop){
  const bucket=queue[key%size]
  if(!bucket?.length){key++;continue}
  const u=bucket.pop(),g=cost[u]
  pending--
  if(g===1||g+estimate(u)!==key)continue
  if(u===end)return g-2
  if(++visits>4000000)return
  cost[u]=1
  for(let m=0;m<8;m++){
   const v=u+moves[m],k=g+((m&2)?diagonal:axial)
   if(cost[v]&&cost[v]<=k)continue
   cost[v]=k
   const slot=(k+estimate(v))%size
   if(!queue[slot])queue[slot]=[]
   queue[slot].push(v)
   if(++pending>1500000)return
  }
 }
}

// A half-mil step is independent of the router's grid. Restrict optional
// comparison steps to binary fractions so the window edges stay exact.
export function relaxedLength(box,a,b,items,width,step=.5){
 if(!Array.isArray(box)||box.length!==4||!box.every(v=>coordinate(v)&&Number.isInteger(v))||
    !point(a)||!point(b)||!Array.isArray(items)||items.length>200000||
    !coordinate(width)||width<=0||![.25,.5,.625,1].includes(step))return
 const [x0,y0,X,Y]=box
 if(X<=x0||Y<=y0||[a,b].some(([u,v])=>u<x0||v<y0||u>X||v>Y))return
 // The outside ring is a sentinel, never part of the closed window.
 const w=Math.ceil((X-x0)/step)+3,h=Math.ceil((Y-y0)/step)+3,n=w*h
 if(n>24000000||Math.max(w,h)>100000)return
 const x=x0-step,y=y0-step,cost=new Uint32Array(n)
 cost.fill(1,0,w);cost.fill(1,n-w)
 for(let j=1;j<h-1;j++)cost[j*w]=cost[j*w+w-1]=1
 const extra=width/2+innerGap-step*Math.SQRT2-1e-4
 if(!paint(cost,w,h,x,y,step,items,extra))return
 const index=([u,v])=>Math.round((u-x)/step)+w*Math.round((v-y)/step)
 const correction=([u,v],i)=>octile(Math.abs(u-x-(i%w)*step),Math.abs(v-y-Math.floor(i/w)*step))/axial
 const start=index(a),end=index(b),d=distance(cost,w,start,end)
 if(d===undefined)return
 const gridMil=d*step/axial,allowance=correction(a,start)+correction(b,end)
 return {stepMil:step,gridMil,endpointMil:allowance,innerMil:Math.max(0,down(gridMil-allowance-1e-4))}
}

export function excessBound(link,r,scope){
 const {targetMil,toleranceMil,widthMil,layer}=r
 if(![targetMil,toleranceMil].every(v=>coordinate(v)&&v>=0)||!link?.net||
    !Array.isArray(link.path)||!link.path.length||!link.path.every(point))return
 const items=fixedCopper(scope,layer).filter(t=>t.net!==link.net)
 const value=relaxedLength(scope.box,link.at,link.pad.center,items,widthMil)
 if(!value)return
 const tail=leadLength(link)
 if(!coordinate(tail))return
 const lowerMil=down(tail+value.innerMil-1e-6),limitMil=targetMil+toleranceMil
 const excessMil=(Math.round(lowerMil*1e6)-Math.ceil(limitMil*1e6))/1e6
 if(excessMil<=0)return
 return {net:link.net,stepMil:value.stepMil,widthMil,gapMil:innerGap,lowerMil,limitMil,excessMil}
}

// Ask a strictly easier question after a proved length refusal. Ignore
// all the other retained data tracks of this byte together, keeping the
// complete networks implicated by the probes. Only suppress LINEs on
// this layer in the relaxed calculation. Never edit the planner's map.
export function retainedBound(link,r,shared,retained,probes){
 const names=retained.map(t=>t.net),all=new Set(names)
 if(!link||all.has(link.net)||all.size!==names.length||names.some(n=>typeof n!=='string'||!n)||
  names.length>7||names.length<2||
  probes.length!==all.size||new Set(probes.map(t=>t.net)).size!==all.size||
  probes.some(t=>!all.has(t.net)))return
 const focus=new Set(probes.filter(t=>t.hits.length).map(t=>t.net))
 if(!focus.size||focus.size===all.size)return
 const lines=new Map(names.map(n=>[n,0]))
 const shapes=shared.db.shapes.filter(t=>{
  if(t.type!=='LINE'||t.via||t.layer!==r.layer||!all.has(t.net))return true
  lines.set(t.net,lines.get(t.net)+1)
  return focus.has(t.net)
 })
 if(names.some(n=>!lines.get(n)))return
 const value=excessBound(link,r,{...shared,db:{...shared.db,shapes}})
 if(!value)return
 const describe=net=>({net,segments:lines.get(net)})
 return {fixed:names.filter(n=>focus.has(n)).map(describe),ignored:names.filter(n=>!focus.has(n)).map(describe),
  lowerMil:value.lowerMil,excessMil:value.excessMil}
}

// Bind a single optional proof to a network for this entire solve. The
// caller supplies the common acceptance window BEFORE trying any
// group order. Temporary reservations, new wires and smaller search boxes
// from a failed attempt can never influence this calculation.
export function fixedWindowCheck(shared,regions){
 const originals=new Map(),cache=new Map()
 for(const {plan,local} of regions){
  if(!plan.partial)continue
  for(const link of plan.links){
   if(originals.has(link.net))return ()=>undefined
   originals.set(link.net,{link,local})
  }
 }
 return net=>{
  if(!originals.has(net))return
  if(!cache.has(net)){
   const {link,local}=originals.get(net)
   cache.set(net,excessBound(link,local,shared))
  }
  return cache.get(net)
 }
}
