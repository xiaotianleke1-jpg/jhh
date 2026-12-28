// Joint 45-degree fan of parallel, perpendicular differential stubs. Coordinates
// are transformed only for ordering. All clearance checks use board coordinates.
import {lineDistance} from './copper.mjs'
import {trackDistance} from './arcs.mjs'
import {hit} from './features.mjs'

const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const eps=1e-7,near=(a,b)=>Math.abs(a-b)<eps,round=x=>+x.toFixed(6)
const gap=(s,t)=>trackDistance(s,t,lineDistance)-s.r-t.r
const spacing=(a,b,g)=>a.every(s=>b.every(t=>gap(s,t)+eps>=g))
const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])

function normalize(pair){
 const {legs,width,clearance}=pair
 const [a,b]=legs
 const dx=Math.sign(a.to[0]-a.from[0]),dy=Math.sign(a.to[1]-a.from[1])
 const pitch=Math.abs(a.from[0]-b.from[0])
 check(dx&&dy&&near(a.from[1],b.from[1])&&near(a.to[0],b.to[0])&&pitch-width+eps>=clearance&&
  near(dx*(a.from[0]-b.from[0]),-dy*(a.to[1]-b.to[1])),'断口不齐、极性相交或差分间距不足')
 for(const t of legs){
  check((t.from[1]-t.prev[1])*dy>0&&(t.next[0]-t.to[0])*dx>0&&
   near(t.prev[0],t.from[0])&&near(t.to[1],t.next[1])&&
   dx*(t.to[0]-t.from[0])>0&&dy*(t.to[1]-t.from[1])>0,'断口朝向或直线轴向不符')
 }
 return {...pair,dx,dy,pitch,u:dx*(a.from[0]+b.from[0])/2,v:dy*(a.to[1]+b.to[1])/2}
}

function localCopper(b,bank,margin){
 const pts=bank.flatMap(p=>p.legs.flatMap(t=>[t.from,t.to]))
 const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),layer=bank[0].layer
 const x0=Math.min(...xs)-margin,x1=Math.max(...xs)+margin
 const y0=Math.min(...ys)-margin,y1=Math.max(...ys)+margin
 const around=t=>(t.via||t.layer==null||t.layer===layer)&&
  !(t.right<x0||t.left>x1||t.high<y0||t.low>y1)
 const tracks=[...b.shapes,...b.arcs].filter(around)
 const obstacles=[...b.features,...b.guards].filter(t=>t.kind==='OUTLINE'||around(t))
 return {tracks,obstacles,bounds:[x0,y0,x1,y1]}
}

function option(p,d,env,other,track,via){
 const {width,layer,dx,dy,pitch,u,v}=p
 const rules={clearanceMil:other,edgeMarginMil:other,keepoutMarginMil:other}
 const routes=[]
 for(const t of p.legs){
  // In (u,v), diagonal center lines are u-v=const. Their intercepts
  // must differ by pitch*sqrt(2). Round outwards to preserve spacing.
  const f=t.from,z=t.to,offset=d-(dx*f[0]-u)*(2-Math.SQRT2)
  const m=(dx*f[0]>u?Math.ceil:Math.floor)(offset*1e6)/1e6
  const path=[f,[f[0],round(z[1]-dy*m)],[round(f[0]+dx*m),z[1]],z]
  if(m<width||dy*(path[1][1]-f[1])<width||dx*(z[0]-path[2][0])<width)return
  const segments=[]
  let added=0
  for(let i=1;i<=3;i++){
   const s={a:path[i-1],b:path[i],layer,r:width/2,net:t.net}
   for(const o of env.tracks){
    if(i===1&&o.id===t.first||i===3&&o.id===t.last)continue
    const min=o.via?via:p.legs.some(l=>l.net===o.net)?pitch-width:track
    if(gap(s,o)+eps<min)return
   }
   if(env.obstacles.some(o=>hit(s,o,rules,lineDistance,true)!==undefined))return
   segments.push(s)
   added+=length(s.a,s.b)
  }
  routes.push({net:t.net,path,segments,added:round(added),length:round(t.length+added)})
 }
 const [a,b]=routes,skew=round(Math.abs(a.length-b.length))
 if(skew+0.000002>p.limit||!spacing(a.segments,b.segments,pitch-width))return
 return {name:p.name,d,k:u-v+d,skew,routes,segments:routes.flatMap(t=>t.segments)}
}

// Solve the ordered corridor as a layered DAG. Each outer offset retains
// its best feasible continuation. A greedy first lane can trap later lanes.
export function solveCorners(board,pairs,{track,other,via=other}){
 check(pairs.length&&pairs.length<=12&&track>0&&other>=via&&via>=track,'差分组或间距规则无效')
 const bank=pairs.map(normalize).sort((a,b)=>a.u-b.u)
 const {layer,width,dx,dy,pitch}=bank[0]
 let between=Infinity
 for(const [i,p] of bank.entries()){
  check(p.layer===layer&&p.dx===dx&&p.dy===dy&&near(p.width,width)&&near(p.pitch,pitch),
   '只联合求解同层、同向、同线宽和同节距的差分组')
  if(i)between=Math.min(between,p.u-bank[i-1].u,bank[i-1].v-p.v)
 }
 check(between-pitch-width+eps>=track,'相邻差分对顺序冲突或距离过近')
 const margin=Math.max(width+other,pitch)
 const env=localCopper(board,bank,margin)
 // Preserve the smallest measured spacing between adjacent straight banks.
 const inter=bank.length>1?between-pitch-width:null
 const lists=bank.map(p=>{
  const span=Math.min(...p.legs.flatMap(t=>[Math.abs(t.to[0]-t.from[0]),Math.abs(t.to[1]-t.from[1])]))
  const opts=[],step=Math.max(1,Math.ceil(span/850))/8
  for(let d=step;d<span;d+=step){
   const q=option(p,d,env,other,track,via)
   if(q)opts.push(q)
  }
  check(opts.length,'没有满足障碍、间距和长度差限制的折角 '+p.name)
  // Prefer the interior of each contiguous range of legal offsets.
  for(let i=0;i<opts.length;){
   let j=i
   while(j+1<opts.length&&near(opts[j+1].d-opts[j].d,step))j++
   for(let n=i;n<=j;n++)opts[n].room=Math.min(n-i,j-n)*step
   i=j+1
  }
  if(opts.length<=480)return opts
  return Array.from({length:480},(_,i)=>opts[Math.round(i*(opts.length-1)/479)])
 })
 let suffix=lists.at(-1).map(q=>({qs:[q],cost:0}))
 for(let i=bank.length-2;i>=0;i--){
  const options=[]
  for(const q of lists[i]){
   let best
   for(const s of suffix){
    const next=s.qs[0],extra=(next.k-q.k)/Math.SQRT2-between
    if(extra<0)continue
    const cost=s.cost+extra*extra
    if(best&&best.cost<=cost||!spacing(q.segments,next.segments,inter))continue
    best={qs:[q,...s.qs],cost}
   }
   if(best)options.push(best)
  }
  check(options.length,'各对可单独布线，但没有可同时通过的折角')
  suffix=options
 }
 const plans=[]
 for(const {qs,cost} of suffix){
  if(!qs.every((q,i)=>qs.slice(i+1).every(t=>spacing(q.segments,t.segments,inter))))continue
  const routes=qs.flatMap(q=>q.routes)
  const added=round(routes.reduce((n,t)=>n+t.added,0))
  plans.push({offsets:qs.map(q=>q.d),added,room:Math.min(...qs.map(q=>q.room)),skews:qs.map(q=>q.skew),cost:round(cost),
   routes:routes.map(({segments,...t})=>t)})
 }
 check(plans.length,'没有通过整组复核的候选方案')
 plans.sort((a,b)=>b.room-a.room||a.cost-b.cost||a.added-b.added)
 return {bank,plans,env,inter,counts:lists.map(t=>t.length)}
}
