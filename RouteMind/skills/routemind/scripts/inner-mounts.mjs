// Non-target through pads are obstacles only. Enclose both the physical
// footprint and the independent CAM outputs. Never infer usable contact
// area on a shaped or slotted pad from its outline.
import {arcGeometry,chords} from './arcs.mjs'
import {lineDistance} from './copper.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const parallel=(a,b)=>Math.abs(Math.sin((a-b)*Math.PI/180))<.0001
const close=(x,y,tol=.001)=>Math.abs(x-y)<tol
const points=a=>a.length>0&&a.length<=2048&&a.every(p=>p.length===2&&p.every(Number.isFinite))

// Open the corners of a bounding box only for a single, simple closed
// keep-out or solid fill. The copper itself always stays off limits.
export function innerGuard(g,layer,solid=false){
 const v=g.vertices
 if(!g.guard||g.manual||!(g.reason==='约束区域'||solid&&g.reason==='实心铜区')||g.kind!=='KEEP_OUT'||!g.track||
  g.layer!==layer||g.r!==0||!Array.isArray(v)||v.length<4||v.length>256||
  !points(v)||dist(v[0],v.at(-1))!==0||!Number.isFinite(g.padding)||g.padding<0)return g
 const x=v.map(q=>q[0]),y=v.map(q=>q[1])
 if(![g.left,g.low,g.right,g.high].every((n,i)=>close(n,
   [Math.min(...x)-g.padding,Math.min(...y)-g.padding,Math.max(...x)+g.padding,Math.max(...y)+g.padding][i],1e-6)))return g
 let area=0
 for(let i=1;i<v.length;i++){
  const a=v[i-1],b=v[i]
  if(dist(a,b)<.001)return g
  area+=a[0]*b[1]-a[1]*b[0]
  for(let j=1;j<i-1;j++){
   if(j===1&&i===v.length-1)continue
   if(lineDistance(a,b,v[j-1],v[j])<.001)return g
  }
 }
 return Math.abs(area)>1?{...g,contour:true}:g
}

// Native polygons alternate coordinate pairs, line markers and arcs.
// Chord error is below 0.01 mil on each outline.
export function mountPath(raw){
 check(Array.isArray(raw)&&raw.length>=6&&raw.length<=1024,'多边形焊盘路径不完整')
 const path=[raw.slice(0,2)]
 check(points(path),'多边形焊盘起点无效')
 for(let i=2;i<raw.length;){
  const type=raw[i],arc=type==='ARC'
  if(arc||type==='L')i++
  const angle=arc?raw[i++]:null
  const to=raw.slice(i,i+2)
  check(points([to]),'多边形焊盘坐标或指令不符')
  if(arc){
   const out=chords(arcGeometry(path.at(-1),to,angle))
   check(out.error<.01001&&path.length+out.points.length<=2049,'弧形焊盘超出精度范围')
   path.push(...out.points.slice(1))
  }else path.push(to)
  i+=2
 }
 check(path.length>=4&&points(path)&&dist(path[0],path.at(-1))<.001,'多边形焊盘未闭合')
 return path
}
function follows(path,curve){
 return path.every(([x,y])=>curve.some(([a,b],i)=>{
  if(!i)return false
  const [u,v]=curve[i-1],dx=a-u,dy=b-v
  const k=Math.min(1,Math.max(0,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy||1)))
  return Math.hypot(x-u-k*dx,y-v-k*dy)<.035
 }))
}
export function throughObstacle(p,hits,regions,holes,guard){
 const center=[p.x,p.y],problem='内层异形焊盘、钻孔或光绘不符 '+p.id
 check(p.layer===12&&p.plated===true&&p.dx===0&&p.dy===0&&points([center])&&
  Array.isArray(p.pad)&&Array.isArray(p.hole)&&Number.isFinite(p.angle)&&Number.isFinite(p.holeAngle),problem)
 const [kind,w,h]=p.pad,[bore,d,l]=p.hole,slot=bore==='SLOT'
 const drilled=holes.filter(t=>dist(center,t.xy)<.075),hole=drilled[0]
 check(drilled.length===1&&d>0&&Number.isFinite(d)&&close(d,hole.diameter)&&
  (slot?hole.slot===true&&Number.isFinite(l)&&l>d&&close(l,hole.length)&&
    parallel(p.angle+p.holeAngle,hole.angle):bore==='ROUND'&&hole.slot===false&&close(d,hole.length)),problem)
 const distance=dist(center,hole.xy)
 let radius=Math.max(hole.length/2+distance,(slot?l:d)/2),exposure
 if(kind==='POLYGON'){
  check(!hits.length&&guard?.reason==='多边形焊盘包络'&&dist(guard.a,center)<.075&&
   guard.layer===null&&guard.r>0&&Number.isFinite(guard.r),problem)
  const native=mountPath(w)
  const matches=regions.filter(t=>points(t.path)&&dist(t.path[0],t.path.at(-1))<.001&&
   t.path.every(q=>dist(q,center)<guard.r+.15)&&follows(native,t.path)&&follows(t.path,native))
  check(matches.length===1,problem)
  exposure=matches[0]
  radius=Math.max(radius,guard.r+dist(center,guard.a),...native.map(a=>dist(a,center)+.025),
   ...exposure.path.map(a=>dist(a,center)+.025))
 }else{
  // The host plots an equal-axis OVAL as a circular flash. It is an
  // obstacle only. Check the slot independently, including its full span.
  const disk=kind==='OVAL'&&w===h&&hits[0]?.kind==='ELLIPSE'&&hits[0].w===hits[0].h
  check(['OVAL','RECT'].includes(kind)&&Number.isFinite(w)&&Number.isFinite(h)&&w>0&&h>0&&
   p.angle%90===0&&hits.length===1&&(hits[0].kind===kind||disk)&&(!slot||disk||parallel(p.holeAngle,w<h?90:0)),problem)
  exposure=hits[0]
  const [X,Y]=p.angle%180?[h,w]:[w,h]
  check(close(X,exposure.w)&&close(Y,exposure.h)&&dist(hole.xy,exposure.xy)<.001&&
   dist(center,exposure.xy)<.075,problem)
  radius=Math.max(radius,Math.hypot(w,h)/2,Math.hypot(exposure.w,exposure.h)/2+dist(center,exposure.xy))
 }
 check(!exposure.matched&&Number.isFinite(radius),problem)
 exposure.matched=true
 return {a:center,b:center,r:radius+.002,layer:null,id:p.id,kind,slot}
}
