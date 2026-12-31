// Reuse a complete five-session trace repair. The chart and measurement
// use only the final re-opened project and the corresponding CAM stream.
import {readFileSync} from 'node:fs'
import {isDeepStrictEqual as same} from 'node:util'
import {parseBoard,sha} from './copper.mjs'
import {verifiedCopperSnapshot} from './stitch-spacing.mjs'
import {preparePlane,projectionSummary as summary} from './reference-layer.mjs'
export {planeEvidence,planeChoice} from './reference-layer.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
const round=n=>+n.toFixed(6)
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
export function verifiedWires(b,v){
 const ids=new Set()
 for(const j of v.jobs){
  check(j.path.length===j.added.length+1&&j.added.length,'投影路径不完整')
  for(const [i,id] of j.added.entries()){
   const t=b.items.get(id)
   check(!ids.has(id)&&t?.type==='LINE'&&t.net===j.net&&t.layer===v.layer&&2*t.r===v.widthMil&&
    same(t.a,j.path[i])&&same(t.b,j.path[i+1]),'重开后的线段与投影输入不一致 '+j.net)
   ids.add(id)
  }
 }
 check(ids.size===v.lines,'线段数与交付清单不符')
}
// Paths for local viewing only. All measurements above and below use
// unrounded CAM coordinates, even at the ends of arcs and long seams.
function picture(strokes,regions,holes,box,trusted){
 const [left,low,right,high]=box,paths=[]
 const visible=(a,b,r)=>Math.min(a[0],b[0])<=right+r&&Math.max(a[0],b[0])>=left-r&&
  Math.min(a[1],b[1])<=high+r&&Math.max(a[1],b[1])>=low-r
 const point=p=>p.map(n=>+n.toFixed(3))
 let prior
 for(const t of strokes){
  if(!visible(t.a,t.b,t.r))continue
  if(!prior||prior.r!==t.r||dist(prior.b,t.a)>.00001)paths.push([round(t.r*2),point(t.a)])
  paths.at(-1).push(point(t.b))
  prior=t
 }
 const bores=holes.filter(h=>visible(h.xy,h.xy,h.r)).map(h=>[...point(h.xy),round(h.r)])
 return {holes:bores,paths,regions:regions.map(t=>({trusted:trusted.includes(t),path:t.path.map(point)}))}
}
export function referenceReport({report:v,output},layer){
 check(v.type==='route-inner-bank'&&v.status==='HOLD'&&v.isolatedSha256===sha(output.src)&&
   v.ratlines.at(-1)===0,'需要完整且独立重开的内层布线记录')
 const b=parseBoard(output.src),s=verifiedCopperSnapshot(b,output.data)
 verifiedWires(b,v)
 const {physical,order,text,regions,strokes,trusted,witnesses,holes,area,ink}=preparePlane(s,v.layer,layer)
 const rows=v.jobs.map(t=>{
  const full=area.trace(t.path,v.widthMil),center=ink.trace(t.path,0)
  check(full.lengthMil===center.lengthMil&&full.confirmedMil<=center.confirmedMil+.00001,
   '整线宽投影与中心线核对矛盾')
  return {net:t.net,full,center,path:t.path}
 }).sort((a,b)=>b.center.longestInteriorMil-a.center.longestInteriorMil||a.net.localeCompare(b.net,'en',{numeric:true}))
 const metrics={status:'HOLD',source:v.source,board:v.isolatedSha256,plot:sha(text),layers:order.length,
  layer:v.layer,reference:layer,physical,widthMil:v.widthMil,tracks:v.lines,nets:v.jobs.length,
  marginMil:area.margin,witnesses,regions:regions.length,groundRegions:trusted.length,
  retraced:area.bridges,full:summary(rows,'full'),center:summary(rows,'center')}
 if(v.reference?.layer===layer)check(same({center:metrics.center,full:metrics.full},v.reference.after),
   '独立绘图的投影结果与等长平移记录不符')
 return {metrics,box:v.box,rows,...(v.reference?.layer===layer?{comparison:{before:v.reference.before,
   slides:v.reference.steps.length,changed:v.reference.changed}}:{}),picture:picture(strokes,regions,holes,v.box,trusted)}
}
export function referencePage(result){
 const template=readFileSync(new URL('reference-review.html',import.meta.url),'utf8')
 return template.replace('/*DATA*/',()=>JSON.stringify(result).replaceAll('<','\\u003c'))
}
