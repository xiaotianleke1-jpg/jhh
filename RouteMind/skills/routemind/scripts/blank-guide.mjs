// Optional guide for a specific *geometry*, never a net-name-only rule.
// Four interleaved vertical contacts on the left, a horizontal MCU pair,
// and a twin through-header below/right. All dimensions here are mil.
import {isDeepStrictEqual as equal} from 'node:util'
import {writeTrees} from './tree-route.mjs'
import {parseBoard,lineDistance,topology} from './copper.mjs'
import {hit} from './features.mjs'
const check=(ok,m='不适合该四触点走线模板')=>{if(!ok)throw Error(m)}
const round=n=>+n.toFixed(4)
const eps=(a,b)=>Math.abs(a-b)<.0002
const pitch=16,width=8,fan=25
const spec={width,diameter:24.0158,hole:12.0078}
function terminals(b,net){
 const pads=b.features.filter(p=>p.kind==='PAD'&&p.net===net)
 check(pads.length===4&&pads.every(p=>p.mapped&&p.center))
 const through=pads.filter(p=>p.layer===null)
 const smd=pads.filter(p=>p.layer===1).sort((p,q)=>p.center[0]-q.center[0]||q.center[1]-p.center[1])
 check(through.length===1&&smd.length===3)
 const [a,d,m]=smd,h=through[0]
 check(a.componentId===d.componentId&&new Set([a.componentId,m.componentId,h.componentId]).size===3)
 check(eps(a.center[0],d.center[0])&&m.center[0]-a.center[0]>400&&h.center[0]>m.center[0]&&
  h.center[1]<m.center[1]-125&&m.center[1]<d.center[1]-35)
 return {a,d,m,h,net}
}
function build(b,nets,drop,escape){
 const pins=nets.map(n=>terminals(b,n))
 const [neg,pos]=pins
 for(const k of ['a','d','m','h'])check(neg[k].componentId===pos[k].componentId)
 const column=[neg.a,pos.a,neg.d,pos.d].map(p=>p.center)
 check(column.every(([x,y],i)=>eps(x,column[0][0])&&(!i||Math.abs(column[i-1][1]-y-19.685)<.06)))
 const [[mx,my],[px,py]]=pins.map(t=>t.m.center)
 check(eps(my,py)&&px-mx>=18&&px-mx<25&&neg.h.center[0]<pos.h.center[0]&&eps(neg.h.center[1],pos.h.center[1]))
 const offset=6,qx=round(px+offset)
 const x=column[0][0],lo=my-drop-fan,hi=lo+pitch,dy=fan-pitch
 const left=x-48,right=x+48,out=right+escape
 const mid=p=>.5*(p.a.center[1]+p.d.center[1])
 const yn=mid(neg),yp=mid(pos)
 // Match the two planar centerline paths between the common taps and MCU.
 // The second track's launch via can slide vertically. Its path length
 // increases by sqrt(2) mil for every mil of rise (orthogonal + diagonal).
 const k=Math.SQRT2-1
 const length=mx-left+k*(yn-lo)+my-lo
 const fixed=escape-12+12*Math.SQRT2-yp-12+qx-out+k*(dy-hi+offset)+py-hi-dy
 const launch=round((length-fixed)/Math.SQRT2)
 const turn=out+launch-yn-pitch*Math.SQRT2
 check(launch>yp+32&&turn>left+20&&turn+yn-lo<mx-80&&out+launch-hi<px-90)
 return pins.map(({a,d,m,h,net},i)=>{
  const copper=[],side=i?right:left,sign=i?1:-1,tap=[side,mid(pins[i])]
  const point=p=>p.map(round)
  function path(layer,...pts){
   const points=pts.map(point)
   for(let j=1;j<points.length;j++){
    const a=points[j-1],b=points[j],dx=Math.abs(a[0]-b[0]),dy=Math.abs(a[1]-b[1])
    check((dx||dy)&&(!dx||!dy||eps(dx,dy)))
    copper.push({a,b,layer,via:false,net,r:width/2})
   }
  }
  function via(p){
   const a=point(p)
   copper.push({a,b:a,layer:null,via:true,net,r:spec.diameter/2})
  }
  for(const [p,s] of [[a,1],[d,-1]])path(1,p.center,[side-sign*10,p.center[1]],[side,p.center[1]-s*10],tap)
  const start=i?[out,launch]:tap,finish=i?[qx,hi+dy]:[mx,lo]
  if(i)path(1,tap,[out-12,yp],[out,yp+12],start)
  via(start)
  if(i)path(2,start,[out+launch-hi,hi],[px-60-dy,hi],[px-60,hi+dy],finish)
  else path(2,start,[turn,yn],[turn+yn-lo,lo],finish)
  via(finish)
  if(i)path(1,finish,[qx,py-29-offset],[px,py-29],m.center)
  else path(1,finish,m.center)
  const [X,Y]=h.center,s=Math.min(X-finish[0],finish[1]-Y)
  check(s>40)
  const bend=[finish[0]+s,finish[1]-s]
  path(2,finish,...(Math.hypot(bend[0]-X,bend[1]-Y)>.001?[bend]:[]),h.center)
  return {net,old:[],unwired:true,spec,copper}
 })
}
const gaps={clearanceMil:6,edgeMarginMil:10,keepoutMarginMil:10}
function supportedOutline(b){
 // For this geometry accept only one axis-aligned board rectangle. The
 // inset below keeps all copper away from its rounded corners as well.
 const outline=b.rows.filter(l=>l.includes('"type":"POLY"')&&l.includes('"layerId":11,'))
 if(outline.length!==1)return
 const [h,raw]=outline[0].split('||'),v=JSON.parse(raw.trim().replace(/\|$/,''))
 if(!b.guardFailures.every(t=>t===JSON.parse(h).id)||!Array.isArray(v.path)||v.path.length!==7)return
 const [kind,x,y,w,height,angle,r]=v.path
 if(kind!=='R'||angle||![x,y,w,height,r].every(Number.isFinite)||r<0||Math.min(w,height)<=2*r)return
 return t=>[t.a,t.b].every(([X,Y])=>Math.min(X-x,x+w-X,y-Y,Y-y+height)>=r+t.r+6)
}
function clear(b,routes){
 const inside=supportedOutline(b)
 const all=routes.flatMap(t=>t.copper)
 for(const t of all){
  if(!inside(t))return false
  for(const p of [...b.features,...b.guards])if(hit(t,p,gaps,lineDistance)!==undefined)return false
  for(const u of all)if(t.net!==u.net&&(t.via||u.via||t.layer===u.layer)&&
   lineDistance(t.a,t.b,u.a,u.b)-t.r-u.r<6-1e-6)return false
 }
 return true
}
export function connectorGuide(b,jobs){
 if(b.shapes.length||b.layers.get(1)!=='TOP'||b.layers.get(2)!=='BOTTOM'||b.lockedLayers.has(1)||b.lockedLayers.has(2)||
  [...b.layers.values()].some(t=>['SIGNAL','INTERNAL','PLANE'].includes(t)))return
 const options=[/(^|_)USB_DM$/i,/(^|_)USB_DP$/i].map(re=>jobs.filter(t=>re.test(t.net)&&t.pins.length===4))
 if(options.some(list=>list.length!==1))return
 const nets=options.map(([t])=>t.net)
 if(nets.some(n=>/[*?]/.test(n)||n.startsWith('/')))return
 for(const drop of [42,40,45,50,55])for(const escape of [24,30,36,18]){
  try{
   const routes=build(b,nets,drop,escape)
   if(!clear(b,routes))continue
   const pins=nets.map(n=>{
    const {m,a,d,h}=terminals(b,n)
    return [m.label,a.label,d.label,h.label]
   })
   return {nets,pins,drop,escape,pitch,...spec,preview:routes.flatMap(({net,copper})=>copper.map(t=>[net,t.layer,...t.a,...t.b,t.r*2]))}
  }catch{ /* No preview on unsupported geometry. The ordinary job remains available. */ }
 }
}
export function guideSource(src,plan,choice){
 if(!choice.guide)return src
 const b=parseBoard(src),g=connectorGuide(b,plan.jobs)
 check(g&&equal(g,plan.pairGuide)&&equal(choice.guide,g.nets)&&b.digest===plan.source,'引导线与原板不一致')
 const routes=build(b,g.nets,g.drop,g.escape)
 return writeTrees(b,routes,{}).candidate
}
export function verifyGuide(seed,candidate,nets){
 const before=parseBoard(seed),after=parseBoard(candidate)
 const shape=t=>[t.id,t.net,t.layer,t.a,t.b,t.r,t.via?t.value.holeDiameter:null]
 const sorted=board=>board.shapes.filter(t=>nets.includes(t.net)).sort((a,b)=>a.id.localeCompare(b.id)).map(shape)
 check(before.shapes.length>0&&equal(sorted(before),sorted(after)),'预布线被改写或出现额外走线')
 for(const n of nets){
  const g=topology(after,n)
  check(g.pads.length===4&&g.parts===1&&!g.ends.length,'未保留四个引脚的完整连接')
 }
}

// Describe separate contacts, not the length of an entire branched net.
export function branchComparison(guide,paths){
 if(!guide)return []
 return [1,2,3].map(i=>{
  const pair=guide.nets.map((net,j)=>{
   const pins=guide.pins[j],from=pins[0],to=pins[i]
   const path=paths.find(t=>t.net===net)?.paths?.find(p=>
    p.from===from&&p.to===to||p.from===to&&p.to===from)
   return {net,from,to,...(path?{mm:path.mil*.0254,vias:path.vias}:{})}
  })
  const delta=pair.every(p=>Number.isFinite(p.mm))?Math.abs(pair[0].mm-pair[1].mm):null
  return {pair,delta}
 })
}
