// Forward octilinear links between two ordered pads. Work in projected
// coordinates, but test every candidate against the original board shapes.
import {lineDistance} from './copper.mjs'
import {trackDistance} from './arcs.mjs'
import {hit} from './features.mjs'
const eps=1e-7
const round=t=>+t.toFixed(6)
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])

export function corridor(board,pads,rule){
 const {axis,sign,layer,width,guard,track,pad,via}=rule
 const project=p=>[sign*p[axis],p[1-axis]]
 const unproject=(u,v)=>axis?[round(v),round(sign*u)]:[round(sign*u),round(v)]
 const pts=pads.map(t=>t.center),xs=pts.map(t=>t[0]),ys=pts.map(t=>t[1])
 const margin=guard+width+54
 const bounds=[Math.min(...xs)-margin,Math.min(...ys)-margin,Math.max(...xs)+margin,Math.max(...ys)+margin]
 const [x,y,X,Y]=bounds
 const visible=t=>(t.layer==null||t.layer===layer||t.via)&&!(t.right<x||t.left>X||t.high<y||t.low>Y)
 const obstacles=[...board.features,...board.guards].filter(t=>t.kind==='OUTLINE'||visible(t))
 const copper=[...board.shapes,...board.arcs].filter(visible)
 const props={clearanceMil:pad,edgeMarginMil:guard,keepoutMarginMil:guard}
 const tube={...props,clearanceMil:guard},r=width/2
 function clear(a,b,start,end){
  const s={a,b,layer,r}
  for(const t of obstacles){
   if(t.kind==='PAD'&&(t.id===start||t.id===end))continue
   if(hit(s,t,t.guard?tube:props,lineDistance,true)!==undefined)return false
  }
  const d=Math.max(via,track)+r
  const left=Math.min(a[0],b[0])-d,right=Math.max(a[0],b[0])+d
  const low=Math.min(a[1],b[1])-d,high=Math.max(a[1],b[1])+d
  for(const t of copper){
   if(t.right<left||t.left>right||t.high<low||t.low>high)continue
   if(trackDistance(s,t,lineDistance)+eps<r+t.r+(t.via?via:track))return false
  }
  return true
 }
 return {project,unproject,clear,obstacles,copper,bounds,rule}
}

export function segment(a,b,width){
 return {a,b,r:width/2,x:Math.min(a[0],b[0]),X:Math.max(a[0],b[0]),y:Math.min(a[1],b[1]),Y:Math.max(a[1],b[1])}
}
export function apart(as,bs,d){
 for(const a of as)for(const b of bs){
  if(a.X+d<=b.x||b.X+d<=a.x||a.Y+d<=b.y||b.Y+d<=a.y)continue
  if(lineDistance(a.a,a.b,b.a,b.b)+eps<d)return false
 }
 return true
}

function simplify(points){
 const path=[]
 for(const q of points){
  if(path.length&&dist(path.at(-1),q)<eps)continue
  if(path.length>1){
   const [x,y]=path.at(-2),[X,Y]=path.at(-1)
   const a=X-x,b=Y-y,c=q[0]-X,d=q[1]-Y
   if(a*c+b*d< -eps)return
   if(Math.abs(a*d-b*c)<eps)path.pop()
   else if(a*c+b*d<eps)return
  }
  path.push(q)
 }
 return path
}
function sample(a,num){
 if(a.length<=num)return a
 return Array.from({length:num},(_,i)=>a[Math.round(i*(a.length-1)/(num-1))])
}

export function chainLinks(env,start,end){
 const {rule,project,unproject:p,clear,obstacles}=env
 const {width,gap}=rule
 const [x,y]=project(start.center),[X,Y]=project(end.center)
 const dx=X-x,dy=Math.abs(Y-y),sy=Math.sign(Y-y)
 if(dx<width||dx>2000||dy>dx*2+width)return []
 const good=(a,b)=>clear(a,b,start.id,end.id)
 const bins=new Map(),seen=new Set()
 const step=Math.max(2,Math.ceil(dx/105))
 function save(points){
  const path=simplify(points)
  if(!path||path.length<2)return
  const key=path.join(';')
  if(seen.has(key))return
  seen.add(key)
  const links=path.slice(1).map((v,i)=>segment(path[i],v,width))
  const lengths=links.map(t=>dist(t.a,t.b))
  if(lengths.some(t=>t+eps<width))return
  const length=lengths.reduce((a,b)=>a+b,0)
  const idx=round(length)+'/'+(path.length>4?project(path[2])[1]:0)
  if(!bins.has(idx))bins.set(idx,[])
  const center=path.slice(1,-1).map(project)
  const balance=Math.abs((center[0]?.[0]??x)-x-(X-(center.at(-1)?.[0]??X)))
  bins.get(idx).push({path,links,length,score:length+2*links.length+.02*balance})
 }
 const a=start.center,b=end.center
 if(dy<eps&&good(a,b))return [{path:[a,b],links:[segment(a,b,width)],length:dx,score:dx}]
 const runs=(u,v,sign)=>{
  const vals=[0]
  for(let delta=step;delta<dx;delta+=step){
   if(delta<width)continue
   if(!good(p(u,v),p(u+sign*delta,v)))break
   vals.push(delta)
  }
  return vals
 }
 const left=runs(x,y,1),right=runs(X,Y,-1)
 // Two opposing diagonal escapes joined by a straight track. Narrow
 // passages get exact half-pitch and edge-tangent coordinates as well.
 const heights=new Set([y,Y,(y+Y)/2])
 const low=Math.min(y,Y)-Math.min(44,dx/2),high=Math.max(y,Y)+Math.min(44,dx/2)
 for(let h=Math.ceil(low);h<high;h+=Math.max(1,Math.ceil((high-low)/150)))heights.add(h)
 const edges=[]
 for(const t of obstacles){
  if(t.kind!=='PAD')continue
  const u=project(t.center)[0]
  if(u<=x||u>=X)continue
  const [l,h]=rule.axis?[t.left,t.right]:[t.low,t.high]
  if(l>high+40||h<low-40)continue
  edges.push([l,h,u])
 }
 for(const [l,h,u] of edges){
  heights.add(round(l-rule.pad-width/2));heights.add(round(h+rule.pad+width/2))
  for(const [q,,v] of edges)if(q>h&&Math.abs(u-v)<width&&q-h<100){
   for(const k of [-1,0,1])heights.add(round((h+q+k*(width+gap))/2))
  }
 }
 for(const h of heights){
  if(h<low||h>high)continue
  const dy1=Math.abs(h-y),dy2=Math.abs(h-Y)
  if(dy1+dy2>dx+eps||dy1<width/Math.SQRT2&&dy1>eps||dy2<width/Math.SQRT2&&dy2>eps)continue
  function ends(u,v,sign,leads,change){
   if(change<eps)return [{at:p(u,v),exit:p(u,v),used:0}]
   const choices=[]
   for(const lead of leads){
    if(lead+dy1+dy2>dx+eps)break
    const at=p(u+sign*lead,v),exit=p(u+sign*(lead+change),h)
    if(good(at,exit))choices.push({at,exit,used:lead+change})
   }
   return choices
  }
  const l=ends(x,y,1,left,dy1)
  if(!l.length)continue
  const r=ends(X,Y,-1,right,dy2)
  for(const f of sample(l,9))for(const g of sample(r,9)){
   if(dx-f.used-g.used<width||!good(f.exit,g.exit))continue
   save([a,f.at,f.exit,g.exit,g.at,b])
  }
 }
 // When the transverse displacement exceeds the available diagonal,
 // use a vertical section between two parallel diagonal arms.
 if(dy>width*2){
  for(const l of left)for(const r of right){
   const run=dx-l-r,rise=dy-run
   if(run<width*2||rise<width)continue
   const aa=p(x+l,y),bb=p(X-r,Y)
   for(let w=width;w<=run-width;w+=step){
    const z=p(x+l+w,y+sy*w),zz=p(x+l+w,Y-sy*(run-w))
    if(good(aa,z)&&good(z,zz)&&good(zz,bb))save([a,aa,z,zz,bb,b])
   }
  }
 }
 const all=[]
 for(const paths of bins.values()){
  paths.sort((a,b)=>a.score-b.score)
  all.push(...paths.slice(0,4),...sample(paths.slice(4),8))
 }
 return all.sort((a,b)=>a.score-b.score)
}
