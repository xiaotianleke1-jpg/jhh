// Reuse a complete five-session trace repair. The chart and measurement
// use only the final re-opened project and the corresponding CAM stream.
import {readFileSync} from 'node:fs'
import {isDeepStrictEqual as same} from 'node:util'
import {parseBoard,sha} from './copper.mjs'
import {verifiedCopperSnapshot} from './stitch-spacing.mjs'
import {originalTracks} from './reference-guide.mjs'
import {checkLayerRecord} from './inner-directions.mjs'
import {preparePlane,planeChoice,combinedWidth,projectionSummary as summary} from './reference-layer.mjs'
export {planeEvidence,planeChoice} from './reference-layer.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
const round=n=>+n.toFixed(6)
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
// Every route, including a single outlier on a secondary layer, needs
// a physically adjacent reference. Never assume all jobs use v.layer.
export function projectionLayers(order,v,reference){
 checkLayerRecord(v)
 const routes=[...new Set(v.jobs.map(j=>j.layer??v.layer))]
 check(routes.includes(v.layer),'缺少主走线层')
 return routes.sort((a,b)=>order.indexOf(a)-order.indexOf(b)).map(layer=>{
  const nets=v.jobs.filter(j=>(j.layer??v.layer)===layer)
  return {layer,physical:planeChoice(order,layer,reference).route,nets:nets.length,
   tracks:nets.reduce((s,t)=>s+t.added.length,0)}
 })
}
export function verifiedWires(b,v){
 checkLayerRecord(v)
 const ids=new Set()
 for(const j of v.jobs){
  check(j.path.length===j.added.length+1&&j.added.length,'投影路径不完整')
  for(const [i,id] of j.added.entries()){
   const t=b.items.get(id)
   check(!ids.has(id)&&t?.type==='LINE'&&t.net===j.net&&t.layer===(j.layer??v.layer)&&2*t.r===v.widthMil&&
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
// Include only older repairs whose individual wires are still present
// on this exact final board. Project everything on the final plot, once.
export function projectionRoster(b,reports,order,layer){
 const routes=new Map(),names=new Set(),lines=new Set(),jobs=[]
 for(const v of reports){
  check(v.status==='HOLD'&&v.type==='route-inner-bank'&&v.ratlines.at(-1)===0&&v.sheets===reports[0].sheets,
   '需要完整且独立重开的内层布线记录')
  verifiedWires(b,v)
  for(const r of projectionLayers(order,v,layer)){
   const old=routes.get(r.layer)
   routes.set(r.layer,{...r,nets:r.nets+(old?.nets??0),tracks:r.tracks+(old?.tracks??0)})
  }
  for(const t of v.jobs){
   check(!names.has(t.net)&&t.added.every(id=>!lines.has(id)),'合并投影时网络或线段重复')
   names.add(t.net)
   for(const id of t.added)lines.add(id)
   jobs.push({net:t.net,path:t.path,layer:t.layer??v.layer,widthMil:v.widthMil})
  }
 }
 const box=[0,1,2,3].map(i=>(i<2?Math.min:Math.max)(...reports.map(t=>t.box[i])))
 check(jobs.length&&box.every(Number.isFinite),'投影范围缺失')
 return {jobs,box,tracks:lines.size,routes:[...routes.values()].sort((a,b)=>a.physical-b.physical)}
}

// Replay only the reversible moves bound to this final layer roster.
// Validate the old traces against the same final CAM before showing a
// comparison. Keep these coordinates confined to the local viewer.
export function projectionHistory(reports,area,ink,expected){
 const before=[],prior=[],terminals=[]
 for(const t of reports){
  const q=t.reference
  check(q?.strategy==='full-width'&&Array.isArray(q.refresh?.terminals),'缺少重开后的全线宽实测记录')
  terminals.push(...q.refresh.terminals)
  const old=originalTracks(t.jobs,q.steps,t.widthMil,true)
  const selected=new Set(q.steps.map(step=>step.net))
  for(const [i,x] of old.entries()){
   const {net,path}=x,j=t.jobs[i]
   const full=area.trace(path,t.widthMil),center=ink.trace(path,0)
   before.push({net,full,center})
   if(!selected.has(net)){
    check(same(j.path,path),'未指定的旧走线有变动')
    continue
   }
   const changed=path.flatMap((p,n)=>same(p,j.path[n])?[]:[n])
   check(changed.length&&changed.every(n=>n>0&&n<path.length-1),'平移端点位置不符')
   prior.push({net,path,changed,center:center.interiorMil,full:full.interiorMil,
    spans:full.ranges.filter(t=>!t.terminal).map(t=>t.spanMil)})
  }
 }
 check(prior.length===expected.changed&&same({center:summary(before,'center'),full:summary(before,'full')},expected.before),
  '原始路径重建的相邻层投影与复检不符')
 return {prior,terminals}
}

export function referenceReport({report:v,output},layer,previous=[]){
 check(v.isolatedSha256===sha(output.src),'必须使用独立重开的原始输出')
 const b=parseBoard(output.src),s=verifiedCopperSnapshot(b,output.data)
 const primary=v.type==='route-inner-pair'?v.banks[0].layer:v.layer
 const {physical,order,text,regions,strokes,trusted,witnesses,holes,area,ink}=preparePlane(s,primary,layer)
 const paired=v.type==='route-inner-pair'
 if(paired)check(v.status==='HOLD'&&!previous.length&&v.ratlines.at(-1)===0&&v.banks.length===2&&
  v.banks.every(t=>t.sheets===v.sheets&&t.source===v.source&&t.jobs.length===64),'联合投影需要同一次完整补线的结果')
 const reports=paired?v.banks.map(t=>({...t,ratlines:v.ratlines})):[v,...previous]
 const {jobs,tracks,box,routes}=projectionRoster(b,reports,order,layer)
 check(tracks===reports.reduce((n,t)=>n+t.lines,0)&&(!paired||v.lines===tracks),'投影分层段数不一致')
 const widths=[...new Set(jobs.map(t=>t.widthMil))].sort((a,b)=>a-b)
 const rows=jobs.map(t=>{
  const full=area.trace(t.path,t.widthMil),center=ink.trace(t.path,0)
  check(full.lengthMil===center.lengthMil&&full.confirmedMil<=center.confirmedMil+.00001,
   '整线宽投影与中心线核对矛盾')
  return {net:t.net,full,center,path:t.path,...(routes.length>1?{layer:t.layer}:{}),
   ...(widths.length>1?{widthMil:t.widthMil}:{})}
 }).sort((a,b)=>b.center.longestInteriorMil-a.center.longestInteriorMil||a.net.localeCompare(b.net,'en',{numeric:true}))
 const metrics={status:'HOLD',source:v.source,board:v.isolatedSha256,plot:sha(text),layers:order.length,
  layer:primary,reference:layer,physical,...(routes.length>1?{routes}:{}),
  ...(widths.length>1?{widthsMil:widths}:{widthMil:widths[0]}),tracks,nets:jobs.length,
  marginMil:area.margin,witnesses,regions:regions.length,groundRegions:trusted.length,
  retraced:area.bridges,full:summary(rows,'full'),center:summary(rows,'center')}
 const record=paired?combinedWidth(v.banks):v.reference
 const compare=!previous.length&&record?.layer===layer
 if(compare)check(same({center:metrics.center,full:metrics.full},record.after),
   '独立绘图的投影结果与等长平移记录不符')
 return {metrics,box,rows,...(compare?{comparison:{before:record.before,
   slides:record.slides??record.steps.length,changed:record.changed,
   ...(reports[0].reference?.strategy==='full-width'?projectionHistory(reports,area,ink,record):{})}}:{}),picture:picture(strokes,regions,holes,box,trusted)}
}
export function referencePage(result){
 const template=readFileSync(new URL('reference-review.html',import.meta.url),'utf8')
 return template.replace('/*DATA*/',()=>JSON.stringify(result).replaceAll('<','\\u003c'))
}
