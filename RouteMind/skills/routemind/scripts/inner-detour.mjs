// Read-only explanation of a length refusal. Diagnostic probes solve just
// one net. They are never passed to insertRoutes, a request or the editor.
import {readFileSync} from 'node:fs'
import {channelGrid} from './bus-grid.mjs'
import {total} from './bus-length.mjs'
import {lineDistance} from './copper.mjs'

const round=n=>+n.toFixed(6)
export class LengthMiss extends Error {
 constructor(net,actual,r,target){
  super('长度未达要求 '+net+'，当前 '+round(actual)+' mil，目标 '+target+' ± '+r.toleranceMil+' mil')
  this.net=net
  this.actual=actual
 }
}

// Mark an existing segment at its crossing with the hypothetical path.
// If the strokes only approach, project onto the nearest point instead.
export function conflictPoint(a,b,c,d){
 const dx=b[0]-a[0],dy=b[1]-a[1],u=d[0]-c[0],v=d[1]-c[1]
 const cross=dx*v-dy*u
 if(cross){
  const t=((c[0]-a[0])*v-(c[1]-a[1])*u)/cross
  const s=((c[0]-a[0])*dy-(c[1]-a[1])*dx)/cross
  if(t>=0&&t<=1&&s>=0&&s<=1)return [a[0]+t*dx,a[1]+t*dy].map(round)
 }
 const project=p=>{
  const k=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)))
  return [a[0]+dx*k,a[1]+dy*k]
 }
 const distance=p=>lineDistance(p,p,c,d)
 return [a,b,project(c),project(d)].sort((p,q)=>distance(p)-distance(q))[0].map(round)
}

function collisions(lines,path,r){
 const hits=[]
 for(const t of lines){
  let best=Infinity,at
  for(let i=1;i<path.length;i++){
   const gap=lineDistance(t.a,t.b,path[i-1],path[i])-t.r-r.widthMil/2
   if(gap<best&&gap<4-1e-6){
    best=gap
    at=conflictPoint(t.a,t.b,path[i-1],path[i])
   }
  }
  if(at)hits.push({id:t.id,xy:at,locked:t.value.locked===true})
 }
 return hits.sort((a,b)=>a.xy[0]-b.xy[0]||a.xy[1]-b.xy[1])
}

export function detourReview(plan,scope,r,miss){
 if(!(miss instanceof LengthMiss)||!plan.partial||!(miss.actual>r.targetMil+r.toleranceMil))return
 const {links,partial,lane,layer}=plan
 const link=links.find(t=>t.net===miss.net)
 if(!link||links.length>=8||partial.retained.length+links.length!==8)return
 const {db}=scope
 const keep=partial.retained.map(t=>t.net)
 const lines=db.shapes.filter(t=>t.type==='LINE'&&!t.via&&t.layer===layer&&keep.includes(t.net))
 // No other open is routed. All original fixed vias, through pads, strobe,
 // keepouts and manual zones remain hard barriers, including on comparison.
 function probe(omit){
  const filtered=omit?{...db,shapes:db.shapes.filter(t=>!omit.has(t))}:db
  const step=channelGrid(filtered,links,r).solve(link,[],{bias:1,bend:0})
  if(!step.path)return
  return {path:step.path,rawMil:round(total({...step,link}))}
 }
 const base=probe()
 if(!base||base.rawMil<=r.targetMil+r.toleranceMil)return
 const probes=[]
 for(const net of keep){
  const skipped=lines.filter(t=>t.net===net)
  if(!skipped.length)continue
  const alt=probe(new Set(skipped))
  const delta=alt?round(base.rawMil-alt.rawMil):null
  const hits=delta>=r.stepMil?collisions(skipped,alt.path,r):[]
  probes.push({net,rawMil:alt?.rawMil??null,shorterMil:delta,hits})
 }
 const spots=probes.filter(t=>t.hits.length).sort((a,b)=>b.shorterMil-a.shorterMil)
 if(!spots.length)return
 const actual=round(miss.actual)
 return {type:'inner-detour',status:'HOLD',source:plan.s.b.digest,group:lane.channel+'/'+lane.index,layer,
  net:link.net,from:link.source,to:link.dest,missing:partial.routed.slice(),targetMil:r.targetMil,toleranceMil:r.toleranceMil,
  lastMil:actual,overMil:round(actual-r.targetMil-r.toleranceMil),stepMil:r.stepMil,baseMil:base.rawMil,
  anchors:[link.at,link.pad.center],avoid:db.guards.filter(t=>t.manual).map(t=>[t.left,t.low,t.right,t.high]),
  obstacles:lines.map(t=>({net:t.net,a:t.a,b:t.b,width:round(t.r*2)})),probes}
}

// Publish only scalar counts for the controlled example, never its design
// geometry, private paths, identifiers or a route for the probe.
export function detourSummary(review){
 const {net,baseMil,stepMil,probes,bound}=review
 const measures={}
 if(review.bundle){
  measures.byGroup=review.bundle.byGroup.map(({group,routed})=>({group,routed:routed.slice()}))
 }
 if(bound){
  const {net,stepMil,widthMil,gapMil,lowerMil,limitMil,excessMil}=bound
  measures.bound={net,stepMil,widthMil,gapMil,lowerMil,limitMil,excessMil}
  if(review.reduced){
   const {fixed,ignored,lowerMil,excessMil}=review.reduced
   const describe=({net,segments})=>({net,segments})
   measures.reduced={fixed:fixed.map(describe),ignored:ignored.map(describe),lowerMil,excessMil}
  }
 }
 return {net,baseMil,stepMil,...measures,probes:probes.map(({net,rawMil,shorterMil,hits})=>
  ({net,rawMil,shorterMil,segments:hits.length,locked:hits.filter(t=>t.locked).length}))}
}

// Same explanation in the native board report and the public example.
export function retainedExplanation(reduced){
 if(!reduced)return ''
 const describe=list=>list.map(t=>t.net.replace(/^M_DATA_/,'')).join('、')+' 共 '+
  list.reduce((sum,t)=>sum+t.segments,0)+' 段'
 return '保持 '+describe(reduced.fixed)+' 内层走线不动。即使在计算中同时忽略同组的 '+
  describe(reduced.ignored)+' 内层走线，仍至少需要 '+reduced.lowerMil+' mil，超出上限至少 '+
  reduced.excessMil+' mil。只调整这些被忽略的线无法解决超长问题。此结论仅限当前窗口、端点、布线层和规则。板上没有移动或解锁任何走线。'
}

export function detourPage(review){
 const raw=readFileSync(new URL('./inner-detour.html',import.meta.url),'utf8')
 return raw.replace('/*RETAINED*/',()=>retainedExplanation.toString())
  .replace('/*INPUT*/',()=>JSON.stringify(review).replaceAll('<','\\u003c'))
}
