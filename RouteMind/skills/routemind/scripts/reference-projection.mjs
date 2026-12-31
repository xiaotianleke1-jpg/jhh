// Conservative copper witnesses from positive Gerber regions. Work in
// mil. Partition each segment by the exact intersections with capsules
// around polygon edges, rather than sampling points along the trace.
const check=(ok,why)=>{if(!ok)throw Error(why)}
const eps=1e-8
const pt=p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<1e6)
const hit=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
const round=n=>+n.toFixed(6)
const dot=(x,y,a,b)=>x*a+y*b
const cross=(x,y,a,b)=>x*b-y*a
const point=(q,t)=>[q.a[0]+t*q.dx,q.a[1]+t*q.dy]
function ray(a,b){
 const length=hit(a,b)
 check(pt(a)&&pt(b)&&length>eps,'投影线段端点无效')
 return {a,b,length,dx:(b[0]-a[0])/length,dy:(b[1]-a[1])/length}
}
function band(range,base,speed,lo,hi){
 if(Math.abs(speed)<1e-12)return base>=lo-eps&&base<=hi+eps
 const a=(lo-base)/speed,b=(hi-base)/speed
 range[0]=Math.max(range[0],Math.min(a,b))
 range[1]=Math.min(range[1],Math.max(a,b))
 return range[1]>=range[0]
}
// A capsule is a rectangle plus two discs. Its intersection with a
// straight line is convex. Parameters measure distance along the trace.
function capsule(q,a,b,r){
 const x=a[0]-q.a[0],y=a[1]-q.a[1],u=b[0]-a[0],v=b[1]-a[1]
 const n=Math.hypot(u,v)
 let lo=Infinity,hi=-Infinity
 const disk=(x,y)=>{
  const d=cross(q.dx,q.dy,x,y)
  if(Math.abs(d)>r)return
  const m=dot(x,y,q.dx,q.dy),half=Math.sqrt(Math.max(0,r*r-d*d))
  lo=Math.min(lo,m-half);hi=Math.max(hi,m+half)
 }
 disk(x,y)
 if(n>eps){
  disk(x+u,y+v)
  const range=[0,q.length]
  if(band(range,-dot(x,y,u,v)/n,dot(q.dx,q.dy,u,v)/n,0,n)&&
     band(range,-cross(u,v,x,y)/n,cross(u,v,q.dx,q.dy)/n,-r,r)){
    lo=Math.min(lo,range[0]);hi=Math.max(hi,range[1])
  }
 }
 lo=Math.max(lo,0);hi=Math.min(hi,q.length)
 if(hi>lo+eps)return [lo,hi]
}
function merge(spans){
 const out=[]
 for(const [a,b] of spans.sort((u,v)=>u[0]-v[0])){
  if(b-a<=eps)continue
  const last=out.at(-1)
  if(last&&a<=last[1]+eps)last[1]=Math.max(last[1],b)
  else out.push([a,b])
 }
 return out
}
function inverse(covered,length){
 let last=0
 const open=[]
 for(const [a,b] of merge(covered)){
  if(a>last+eps)open.push([last,a])
  last=b
 }
 if(last<length-eps)open.push([last,length])
 return open
}
const row=y=>Math.floor(y/32)
function index(items){
 const bins=new Map()
 let entries=0
 for(const s of items){
  const {a,b,r=0}=s
  check(pt(a)&&pt(b)&&Number.isFinite(r)&&r>=0&&r<1e5,'参考面轮廓或孔无效')
  const i=row(Math.min(a[1],b[1])-r),j=row(Math.max(a[1],b[1])+r)
  check((entries+=j-i+1)<=2000000,'参考面轮廓超出查询预算')
  for(let k=i;k<=j;k++){
   if(!bins.has(k))bins.set(k,[])
   bins.get(k).push(s)
  }
 }
 const edges=(q,r)=>{
  const left=Math.min(q.a[0],q.b[0])-r,right=Math.max(q.a[0],q.b[0])+r
  const lo=Math.min(q.a[1],q.b[1])-r,hi=Math.max(q.a[1],q.b[1])+r
  const selected=new Set()
  for(let i=row(lo);i<=row(hi);i++)for(const s of bins.get(i)??[]){
   const {a,b,r:width=0}=s
   if(Math.min(a[0],b[0])<=right+width&&Math.max(a[0],b[0])>=left-width&&
      Math.min(a[1],b[1])<=hi+width&&Math.max(a[1],b[1])>=lo-width)selected.add(s)
  }
  return selected
 }
 const contains=([x,y])=>{
  let odd=false
  for(const {a:[a,b],b:[u,v]} of bins.get(row(y))??[]){
   if((y<b)!==(y<v)&&x<a+(u-a)*(y-b)/(v-b))odd=!odd
  }
  return odd
 }
 return {edges,contains}
}
function contour(path){
 check(path?.length>=4&&path.length<=500000&&path.every(pt)&&hit(path[0],path.at(-1))<eps,
   '参考面轮廓未闭合或超出范围')
 // Some Gerbers cut from the outside edge to a hole and back along
 // precisely the same segment. The retraced slit has no physical width.
 const byEdge=new Map()
 let bridges=0
 for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i]
  if(hit(a,b)<eps)continue
  const key=a+'|'+b,rev=b+'|'+a,opposite=byEdge.get(rev)
  if(opposite?.length){opposite.pop();bridges++;continue}
  if(!byEdge.has(key))byEdge.set(key,[])
  byEdge.get(key).push({a,b})
 }
 const edges=[...byEdge.values()].flat()
 check(edges.length>=3,'参考面没有可用边界')
 return {...index(edges),bridges}
}
function confirmed(q,area,r){
 const excluded=[]
 for(const {a,b} of area.edges(q,r)){
  const span=capsule(q,a,b,r)
  if(span)excluded.push(span)
 }
 return inverse(excluded,q.length).filter(([a,b])=>area.contains(point(q,(a+b)/2)))
}
export function referenceIndex(regions,bores=[],strokes=[],margin=.025){
 check(Array.isArray(regions)&&regions.length>0&&regions.length<=1024&&
  Number.isFinite(margin)&&margin>=.02&&margin<=1,'缺少可验证的参考面或光绘容差无效')
 const areas=regions.map(t=>contour(t.path))
 const drills=index(bores.map(({xy,r})=>({a:xy,b:xy,r}))),lines=index(strokes)
 // Length-neutral shifts repeatedly revisit the unchanged spans.
 // Cache distances only, keyed by both endpoints and the exact width.
 const cache=new Map()
 const unresolved=(q,r)=>{
  const key=q.a+'|'+q.b+'|'+r
  if(cache.has(key))return cache.get(key)
  const good=areas.flatMap(a=>confirmed(q,a,r))
  for(const t of lines.edges(q,0)){
   if(t.r<=r)continue
   const span=capsule(q,t.a,t.b,t.r-r)
   if(span)good.push(span)
  }
  const gaps=inverse(good,q.length)
  for(const t of drills.edges(q,r)){
   const span=capsule(q,t.a,t.b,t.r+r)
   if(span)gaps.push(span)
  }
  if(cache.size>=12000)cache.clear()
  cache.set(key,gaps)
  return gaps
 }
 const trace=(path,width)=>{
  check(Array.isArray(path)&&path.length>=2&&path.length<100000&&path.every(pt)&&
   Number.isFinite(width)&&width>=0&&width<1000,'走线或线宽无效')
  const r=width/2+margin,missing=[],parts=[]
  let length=0
  for(let i=1;i<path.length;i++){
   const q=ray(path[i-1],path[i]),gaps=unresolved(q,r)
   parts.push({q,start:length})
   for(const [a,b] of gaps)missing.push([a+length,b+length])
   length+=q.length
  }
  let k=0,interior=0,terminal=0,longest=0
  const ranges=merge(missing).map(([a,b])=>{
   const whole=a<=eps&&b>=length-eps,end=!whole&&(a<=eps||b>=length-eps),mid=(a+b)/2
   if(end)terminal+=b-a
   else{interior+=b-a;longest=Math.max(longest,b-a)}
   while(k<parts.length-1&&parts[k+1].start<=mid)k++
   const here=parts[k]
   return {startMil:round(a),endMil:round(b),spanMil:round(b-a),terminal:end,whole,at:point(here.q,mid-here.start).map(round)}
  })
  return {lengthMil:round(length),interiorMil:round(interior),terminalMil:round(terminal),
    confirmedMil:round(length-interior-terminal),longestInteriorMil:round(longest),ranges}
 }
 return {trace,bridges:areas.reduce((s,t)=>s+t.bridges,0),margin}
}
