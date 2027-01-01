// D10B: choose a set of non-overlapping serpentine windows jointly per
// layer. Distances in this file are lattice steps (0.4 mm), y down.
import assert from 'node:assert/strict'
import {route,length} from './ddr-ten.mjs'

export function lane(name){
 const m=/^D(\d+)$/.exec(name)
 if(m)return Math.floor(+m[1]/8)
 const c=/^DQ(?:M|Sn?)([01])$/.exec(name)
 return c?+c[1]:-1
}
const span=a=>Math.max(...a)-Math.min(...a)
export function groupStats(routes){
 return [0,1].map(i=>{
  const byte=routes.filter(t=>lane(t.name)===i)
  assert.equal(byte.length,11)
  const [x,y]=[0,1].map(j=>.4*Math.max(...byte.map(t=>Math.abs(t.ends[0][j]-t.ends[1][j]))))
  return {index:i,x,y,target:x+y,spread:span(byte.map(t=>t.mm))}
 })
}
const k=Math.SQRT2-1
function patterns(t,stop,gap,start){
 const out=[]
 // A common unobstructed cross-section in the inter-package channel.
 const i=t.points.findIndex(([x,y],j)=>x<=start&&t.points[j+1]?.[0]>=stop&&t.points[j+1][1]===y)
 assert.ok(i>=0,t.name)
 const y=t.points[i][1],extra=(t.target-t.mm)/.8
 // Symmetric 45 degree entry and exit. Each U-turn is chamfered at
 // four corners. Its excess half-length is h - (4-2 sqrt(2))*corner.
 for(let shift=-12;shift<=12;shift+=.25){
  const d=Math.abs(shift),need=extra-k*d
  if(need<.25||d>0&&d<.5)continue
  for(let n=1;n<=9;n++){
   let corner=Math.min(.62,need/(n*2*k))
   if(need/n-2*k*corner>1e-6&&need/n-2*k*corner<.55)corner=(need/n-.55)/(2*k)
   const height=need/n+(4-2*Math.SQRT2)*corner
   if(corner<.32||height>7.5)continue
   const run=4*corner+gap,total=n*(run+gap)-gap
   const room=stop-start-2*d-total
   if(room<2)continue
   for(const sign of [-1,1]){
    const z=y+shift,hi=z+sign*height
    const low=Math.min(z,hi),high=Math.max(z,hi)
    if(high>62||low<7)continue
    const points=t.points.slice(0,i+1)
    if(d)points.push([start,y],[start+d,z])
    for(let j=0;j<n;j++){
     const l=start+d+room/2+j*(run+gap),r=l+run,c=corner,s=c*sign
     points.push([l,z],[l+c,z+s])
     if(height>2*c+1e-6)points.push([l+c,hi-s])
     points.push([l+2*c,hi],[r-2*c,hi],[r-c,hi-s])
     if(height>2*c+1e-6)points.push([r-c,z+s])
     points.push([r,z])
    }
    if(d)points.push([stop-d,z],[stop,y])
    points.push(...t.points.slice(i+1))
    out.push({low,high,points,cost:n*4+d+height*height*.3})
   }
  }
 }
 return {t,y,out}
}

function fit(rows){
 let options=[{high:-1,cost:0,items:[]}]
 for(const {out,t} of rows.sort((a,b)=>a.y-b.y)){
  const next=[]
  for(const item of out){
   const prev=options.find(v=>item.low-v.high>=1)
   if(prev)next.push({high:item.high,cost:item.cost+prev.cost,items:prev.items.concat({t,item})})
  }
  // Pareto frontier: keep only a strictly cheaper solution at each
  // increasing extent. Reverse to find the cheapest admissible prefix.
  let best=Infinity
  options=next.sort((a,b)=>a.high-b.high||a.cost-b.cost).filter(a=>{
   if(a.cost>=best)return false
   best=a.cost;return true
  }).reverse()
  if(!options.length)throw Error('no corridor '+t.name)
 }
 for(const {t,item} of options[0].items){
  t.points=item.points
  t.mm=length(t.points)+.8*Math.SQRT2
  assert.ok(Math.abs(t.mm-t.target)<1e-6)
 }
}
export function tune(supply){
 const plan=route(false,supply),original=route(true,supply)
 plan.variant=supply?'P':'B'
 for(const t of plan.routes){
  if(lane(t.name)<0){
   const a=original.routes.find(r=>r.name===t.name)
   t.points=a.points;t.mm=a.mm
  }
  t.before=original.routes.find(r=>r.name===t.name).mm
 }
 const stats=groupStats(plan.routes)
 for(const physical of [3,5,6,8,10]){
  const rows=[]
  let boundary=0
  for(const t of plan.routes.filter(t=>t.physical===physical)){
   const group=lane(t.name)
   if(group<0){
    const yy=t.points.filter(([x])=>x>33&&x<53).map(([,y])=>y)
    const i=t.points.findIndex(([x])=>x>=35)
    yy.push(t.points[i-1][1],t.points[i][1])
    boundary=Math.max(boundary,...yy)
   }else{
    t.target=stats[group].target
    const stop=supply?({3:57,5:60,6:50.6,8:59,10:59})[physical]:([3,5,10].includes(physical)?59:51)
    rows.push(patterns(t,stop,supply?(physical===6?1:1.35):1.4,supply?33:32))
   }
  }
  for(const r of rows)r.out=r.out.filter(p=>p.low>=boundary+1)
  fit(rows)
 }
 return plan
}
