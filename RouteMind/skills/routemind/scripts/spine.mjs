// Generate a pair together. Work in the forward axis of the ordered
// pads and offset each corner at the intersection of the two parallels.
import {apart,segment} from './chain-search.mjs'
import {overlap} from './pairs.mjs'
const eps=1e-6
const round=x=>+x.toFixed(6)
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]]
const norm=v=>Math.hypot(...v)
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]
function simplify(points){
 const path=[]
 for(const p of points){
  const a=path.at(-1)
  if(a&&norm(sub(p,a))<eps)continue
  if(path.length>1){
   const u=sub(a,path.at(-2)),v=sub(p,a)
   if(dot(u,v)<=eps)return
   if(Math.abs(u[0]*v[1]-u[1]*v[0])<eps)path.pop()
  }
  path.push(p)
 }
 return path
}

export function offsetLine(path,h,exact=false){
 const dirs=path.slice(1).map((b,i)=>{
  const d=sub(b,path[i]),l=norm(d)
  return d.map(x=>x/l)
 })
 if(!Number.isFinite(h)||!dirs.length||dirs.some(([x,y])=>!Number.isFinite(x)||x<0||
  (Math.abs(x)>eps&&Math.abs(y)>eps&&Math.abs(x-Math.abs(y))>eps)))return
 const coords=[]
 for(const [i,p] of path.entries()){
  const a=dirs[i-1]??[1,0],b=dirs[i]??[1,0],c=dot(a,b)
  if(c<.7)return
  const d=h/(1+c)
  let dx=-d*(a[1]+b[1]),dy=d*(a[0]+b[0])
  // For pitch-matched terminals a wider horizontal landing is impossible.
  // Offset only the diagonal outward before rounding the intersection.
  if(exact&&c<1-eps){
   const margin=v=>v[0]&&v[1]?Math.sign(h)*2*eps:0
   const u=(margin(a)-c*margin(b))/(1-c*c)
   const v=(margin(b)-c*margin(a))/(1-c*c)
   dx-=u*a[1]+v*b[1];dy+=u*a[0]+v*b[0]
  }
  const q=[round(p[0]+dx),round(p[1]+dy)]
  if(i&&dot(a,sub(q,coords[i-1]))<eps)return
  coords.push(q)
 }
 return coords
}

// Each change of lateral position starts and finishes with a straight.
// Use a vertical section if there is not enough room for a single diagonal.
function ramp(a,b,width,mode){
 const [x,y]=a,[X,Y]=b
 const dx=X-x,dy=Math.abs(Y-y),sy=Math.sign(Y-y)
 if(dx<=0)return
 if(dy<eps)return [a,b]
 const run=Math.min(dy,dx*.52)
 const extra=dy-run
 const vertical=dy>dx-width*3
 const span=vertical?run:dy
 const left=x+(dx-span)*mode
 if(!vertical)return [a,[left,y],[left+dy,Y],b]
 if(extra<width||run<2*width)return
 const mid=left+run/2
 return [a,[left,y],[mid,y+sy*run/2],[mid,Y-sy*run/2],[left+run,Y],b]
}

function fans(pads,dir,env,pitch){
 const {project,rule:{width}}=env
 const [[x,y],[X,Y]]=pads.map(t=>project(t.center))
 const gap=Math.abs(Y-y),dy=(gap-pitch)/2,mid=(y+Y)/2
 if(Math.abs(x-X)>eps||dy<0)return []
 if(dy<eps)return [{root:[x,mid],paths:[[[x,y]],[[x,Y]]]}]
 const runs=[dy]
 if(dy>=width*2)runs.push(width/Math.SQRT2+.01,dy/2)
 const out=[]
 for(const run of runs){
  if(run&&run*Math.SQRT2<width)continue
  for(const lead of run===dy?[0,width*1.25]:[0]){
   const root=[x+dir*(run+lead),mid]
   const paths=[y,Y].map(h=>[[x,h],[x+dir*lead,h+Math.sign(mid-h)*(dy-run)]])
   out.push({root,paths})
  }
 }
 // Move the meeting point off the pad midline. This can clear a
 // nearby obstacle without changing pitch through the bend.
 const sign=Math.sign(y-Y)
 for(const bias of [-1,-.75,-.5,-.25,.25,.5,.75,1].map(k=>k*width)){
  if(dy-Math.abs(bias)<width/Math.SQRT2)continue
  const root=[x+dir*(dy+Math.abs(bias)),mid+bias]
  const paths=[y,Y].map((h,j)=>{
   const height=root[1]+(j?-1:1)*sign*pitch/2
   return [[x,h],[x+dir*Math.abs(h-height),height]]
  })
  out.push({root,paths})
 }
 return out
}

function guides(a,b,env,pitch){
 const [x,y]=a,[X,Y]=b,{project,obstacles,rule}=env
 const span=X-x,margin=(rule.width+pitch)/2+rule.pad
 if(span<=0)return []
 const columns=new Map()
 for(const t of obstacles){
  if(t.kind!=='PAD')continue
  const at=round(project(t.center)[0])
  if(at<x+rule.width*2||at>X-rule.width*2)continue
  if(!columns.has(at))columns.set(at,[])
  const [low,high]=rule.axis?[t.left,t.right]:[t.low,t.high]
  columns.get(at).push([low-margin,high+margin])
 }
 let paths=[[]]
 for(const [u,spans] of [...columns].sort(([u],[v])=>u-v)){
  const v=y+(Y-y)*(u-x)/span
  const merged=[]
  for(const [l,h] of spans.sort(([l],[r])=>l-r)){
   const last=merged.at(-1)
   if(!last||l>last[1])merged.push([l,h])
   else last[1]=Math.max(h,last[1])
  }
  const k=merged.findIndex(([l,h])=>v>=l&&v<=h)
  if(k===-1)continue
  const [low,high]=merged[k],p=merged[k-1]?.[1],q=merged[k+1]?.[0]
  const ys=[p!==undefined&&low-p<margin?(p+low)/2:low-.1,
   q!==undefined&&q-high<margin?(q+high)/2:high+.1]
  paths=paths.flatMap(t=>ys.filter(j=>Math.abs(j-v)<=54).map(j=>[...t,[u,j]]))
   .sort((a,b)=>cost(a)-cost(b)).slice(0,12)
  function cost(arr){
   const points=[a,...arr,b]
   return points.slice(1).reduce((n,z,i)=>n+norm(sub(z,points[i])),0)
  }
 }
 return paths[0]?.length?[[],...paths]:[[]]
}

// This window is for ranking geometry, not an impedance tolerance.
export const nominalRange=gap=>({minGapMil:Math.max(0,gap-.01),maxGapMil:gap+.01})
export function atPitch(sides,rule){
 const range=nominalRange(rule.gap)
 const nominal=sides.map((s,i)=>overlap(s.links,sides[1-i].links,range))
 const total=sides[0].length+sides[1].length
 const sum=nominal[0]+nominal[1]
 return {share:round(100*sum/total),outside:round(total-sum)}
}

export function spineLinks(env,group,index){
 // Leave room for six-decimal rounding of the two miter intersections.
 const {width,gap}=env.rule
 const starts=group.legs.map(l=>l.pads[index]),ends=group.legs.map(l=>l.pads[index+1])
 const spacing=p=>Math.abs(env.project(p[0].center)[1]-env.project(p[1].center)[1])
 const pitch=Math.min(width+gap+.00001,spacing(starts),spacing(ends))
 if(pitch+eps<width+gap)return []
 const left=fans(starts,1,env,pitch),right=fans(ends,-1,env,pitch)
 const seen=new Set(),result=[]
 const ys=[...starts,...ends].map(t=>env.project(t.center)[1])
 const low=Math.min(...ys)-54,high=Math.max(...ys)+54
 const common=(x,y)=>overlap(x.links,y.links,{minGapMil:gap,maxGapMil:width+gap})
 function offer(a,b){
  if(!a||!b||!apart(a.links,b.links,width+gap))return
  const free=a.length+b.length-common(a,b)-common(b,a)
  const score=a.length+b.length+2*(a.links.length+b.links.length)+2.5*free
  result.push({a,b,delta:a.length-b.length,score})
 }
 const parallel=starts.every((t,i)=>Math.abs(t.center[1-env.rule.axis]-ends[i].center[1-env.rule.axis])<eps)
 if(parallel){
  const lines=starts.map((s,j)=>{
   const t=ends[j],a=s.center,b=t.center,length=norm(sub(b,a))
   if(length>=width&&env.clear(a,b,s.id,t.id))return {path:[a,b],links:[segment(a,b,width)],length}
  })
  offer(...lines)
  const size=p=>env.rule.axis?p.high-p.low:p.right-p.left
  if(result.length&&lines[0].length<2*width+Math.max(...starts.map((s,i)=>(size(s)+size(ends[i]))/2)))return result
 }
 const direction=Math.sign(env.project(starts[0].center)[1]-env.project(starts[1].center)[1])
 function make(path,l,r,j){
  const offset=offsetLine(path,direction*(j?-1:1)*pitch/2,pitch<width+gap+.00001)
  if(!offset)return
  const points=simplify([...l.paths[j],...offset,...r.paths[j].slice().reverse()])
  if(!points||points.some(p=>p[1]<low||p[1]>high))return
  const q=points.map(([u,v])=>env.unproject(u,v))
  q[0]=starts[j].center;q[q.length-1]=ends[j].center
  const links=q.slice(1).map((b,i)=>segment(q[i],b,width))
  let length=0
  for(const {a,b} of links){
   const d=norm(sub(b,a))
   const [x,y]=sub(a,b).map(Math.abs)
   if(d+eps<width||Math.min(x,y,Math.abs(x-y))>2*eps||!env.clear(a,b,starts[j].id,ends[j].id))return
   length+=d
  }
  return {path:q,links,length}
 }
 for(const l of left)for(const r of right){
  if(r.root[0]<=l.root[0])continue
  for(const via of guides(l.root,r.root,env,pitch)){
   const knots=[l.root,...via,r.root]
   for(const mode of [.5,.4,.6,.25,.75,.33,.67,.125,.875]){
    const steps=knots.slice(1).map((b,i)=>ramp(knots[i],b,width,mode))
    if(steps.some(t=>!t))continue
    const path=simplify(steps.flat())
    if(!path||seen.has(path.join(';')))continue
    seen.add(path.join(';'))
    const a=make(path,l,r,0)
    if(!a)continue
    const b=make(path,l,r,1)
    offer(a,b)
   }
  }
 }
 return result.sort((a,b)=>a.score-b.score)
}
