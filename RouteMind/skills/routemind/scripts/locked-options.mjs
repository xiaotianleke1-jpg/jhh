// Explicit, per-group review of locked vias on a COPY. Never included
// in ordinary auto repair, spacing or draft requests.
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {parseBoard,sha,lineDistance} from './copper.mjs'
import {plotStream,fileDigests} from './cam-files.mjs'
import {drawnTracks} from './terminal-plots.mjs'
import {contactArtwork} from './contact-artwork.mjs'
import {viaField,fieldLimit} from './via-field.mjs'
import {verifyHoleTrial,fieldLabels} from './stitch-spacing.mjs'
import {inside,copperRegions} from './pour-region.mjs'
import {spacingScope,spread,samePolygon,verifiedCopperSnapshot,spacingPlan,drillOverlaps,padBound} from './stitch-spacing.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
const round=x=>+x.toFixed(4)
const viaGap=(v,w,p=v.a,q=w.a)=>dist(p,q)-(v.value.holeDiameter+w.value.holeDiameter)/2
const body=row=>JSON.parse(row.slice(row.indexOf('||')+2).trim().replace(/\|$/,''))
const pair=ids=>JSON.stringify(ids.toSorted())
const compare=(a,b)=>a<b?-1:a>b?1:0
function pcbRows(b){
 const i=b.rows.findLastIndex(l=>l.startsWith('{"type":"DOCHEAD"')&&body(l).docType==='PCB')
 check(i>=0,'未定位 PCB')
 const rows=[]
 for(const row of b.rows.slice(i+1)){
  if(row.startsWith('{"type":"DOCHEAD"'))break
  if(row.trim())rows.push(row)
 }
 return rows
}
export function plottedFills(text,origin){
 const parts=plotStream(text).commands.split('G04 PolygonModel Start*')
 if(parts.length!==2||parts[0].includes('%LP'))return []
 const section=parts[1].split('G04 ')[0]
 if(!/^G04 (?:Rect Start|Pad Start|PolygonModel End)\*/.test(parts[1].slice(section.length))||section.includes('%')||section.split('G36*')[0].trim())return []
 const shapes=[]
 for(const chunk of section.split('G36*').slice(1)){
  const path=[],rows=chunk.split('G37*')
  if(rows.length!==2||rows[1].trim())return []
  for(const [i,row] of rows[0].trim().split('\n').entries()){
   const m=/^G01X(-?\d+)Y(-?\d+)D0([12])\*$/.exec(row)
   if(!m||m[3]!==(!i?'2':'1'))return []
   path.push([+m[1]/2540+origin[0],+m[2]/2540+origin[1]])
  }
  if(path.length<4||!eq(path[0],path.at(-1)))return []
  shapes.push(path)
 }
 return shapes
}
export function lockedSolids(s){
 const fills=new Map(),seen=new Map(),guards=new Map(s.b.guards.filter(g=>g.reason==='实心铜区').map(g=>[g.id,g]))
 const plots=new Map([...s.layers].map(([k,t])=>[k,plottedFills(t,s.origin)]))
 for(const row of pcbRows(s.b)){
  if(!row.startsWith('{"type":"FILL"'))continue
  const {id}=JSON.parse(row.split('||')[0]),g=guards.get(id),v=body(row)
  if(!g?.vertices||v?.isBridgingCopper!==false||!v.netName||!plots.has(v.layerId)||
     v.fillStyle!=='SOLID'||v.networkList?.length||v.refs?.length||v.path?.length!==1||
     !Array.isArray(v.path[0])||v.path[0].some(x=>x!=='L'&&!Number.isFinite(x)))continue
  const hits=plots.get(v.layerId).filter(p=>samePolygon(g.vertices,p,.0006))
  if(hits.length!==1)continue
  const path=hits[0]
  if(seen.has(path)){fills.delete(seen.get(path));continue}
  seen.set(path,g)
  fills.set(g,{net:v.netName,layer:v.layerId,path,bounds:[g.left,g.low,g.right,g.high]})
 }
 return fills
}
// Restrict coalescing to a physically single drill site. Keep a real
// existing center and never synthesize a replacement via or reroute lines.
const spec=({centerX,centerY,zIndex,...rest})=>rest
export function nearStack(vs){
 check(vs.length>=2&&vs.length<=8,'重叠组大小不支持')
 const a=vs[0],x=a.value
 check(a.via&&a.net&&x.locked===true&&x.viaType==='NORMAL'&&!x.ruleName&&!x.partitionId&&
  !x.groupId&&!x.unusedInnerLayers?.length&&x.topSolderExpansion===null&&x.bottomSolderExpansion===null&&
  x.holeDiameter>0&&x.viaDiameter>=x.holeDiameter+4,'需要无附加约束的普通锁定过孔')
 const d=Math.max(...vs.flatMap(v=>vs.map(t=>dist(t.a,v.a))))
 check(d<=Math.min(.2,x.holeDiameter/40)&&vs.every(t=>t.via&&t.net===a.net&&eq(spec(t.value),spec(x))&&
  t.r===x.viaDiameter/2&&eq([t.value.centerX,t.value.centerY],t.a)),'孔心分散或过孔属性不一致')
 return d
}
function planes(s){
 return [...s.layers].map(([layer,text])=>[layer,copperRegions(text,s.origin)])
}
function fixedContacts(s,coords,net,r){
 const touches=(p,t)=>lineDistance(p,p,t.a,t.b)<t.r+r+.002
 const lines=s.b.shapes.filter(t=>!t.via&&coords.some(p=>touches(p,t)))
 const tracks=lines.map(t=>{
  check(t.net===net&&coords.every(p=>lineDistance(p,p,t.a,t.b)<r+t.r-.5),'引线接触余量不足或异网')
  return [t.id,t.layer]
 })
 const pads=[]
 for(const t of s.pads){
  const [type,w,h]=t.pad
  if(type==='POLYGON'){
   const bound=padBound(t)
   check(coords.every(p=>dist(p,bound.pos)>bound.r+r+.1),'邻近多边形焊盘')
   continue
  }
  const ds=coords.map(p=>dist(p,[t.x,t.y]))
  if(Math.min(...ds)>r+Math.hypot(w,h)/2+1)continue
  check(w>0&&h>0,'焊盘尺寸未知')
  if(type==='ELLIPSE'&&w===h&&Math.min(...ds)>r+w/2+.1)continue
  check(t.net===net&&(!t.plated||!t.hole)&&!t.dx&&!t.dy&&['RECT','ELLIPSE','OVAL'].includes(type)&&
   Math.max(...ds)<r+Math.min(w,h)/2-.5,'无法确认焊盘接触')
  pads.push([t.id,t.layer])
 }
 check(tracks.length,'未发现可核实的引线')
 const order=(a,b)=>compare(a[0],b[0])
 return {tracks:tracks.sort(order),pads:pads.sort(order)}
}
function witnesses(s,coords,net,r,regions,solids){
 const {tracks,pads}=fixedContacts(s,coords,net,r)
 const pours=[]
 for(const [k,rs] of regions){
  const has=coords.map(p=>rs.some(t=>inside(t,p,.15)))
  if(!has.some(Boolean))continue
  check(rs.some(t=>coords.every(p=>inside(t,p,.15))),'重合孔跨越铜区边界')
  pours.push(k)
 }
 const fills=[]
 for(const g of s.b.guards){
  if(coords.every(([x,y])=>g.left>x+r||g.right<x-r||g.low>y+r||g.high<y-r))continue
  const t=solids.get(g)
  check(t&&t.net===net&&coords.every(p=>inside(t,p,.35)),'重合孔邻近未知铜区或避让区')
  fills.push([g.id,t.layer])
 }
 const layers=[...new Set([...tracks,...pads,...fills].map(t=>t[1]).concat(pours))].sort((a,b)=>a-b)
 check(layers.length>=2&&layers.every(l=>s.layers.has(l)),'缺少跨层接触证据')
 return {tracks,pads,pours,fills,layers}
}
function stackJob(s,vs,rows,regions,solids){
 const d=nearStack(vs),net=vs[0].net,coords=vs.map(v=>v.a)
 const sites=coords.map(p=>p.map((x,i)=>x-s.origin[i]))
 const near=h=>sites.some(p=>dist(p,h.xy)<h.length/2+vs[0].r)
 const nearby=s.holes.filter(near)
 check(!s.np.some(near)&&nearby.length===vs.length,'钻孔点有额外的实体孔')
 for(const p of sites){
  const i=nearby.findIndex(h=>!h.slot&&Math.abs(h.diameter-vs[0].value.holeDiameter)<.001&&dist(h.xy,p)<.0005)
  check(i>=0,'未核实重叠位置的全部 PTH 钻孔');nearby.splice(i,1)
 }
 const contacts=witnesses(s,coords,net,vs[0].r,regions,solids)
 const ids=vs.map(v=>v.id),refs=pcbRows(s.b).filter(row=>!row.startsWith('{"type":"VIA"')).join('\n')
 const viaIds=new Set(s.vias.map(v=>v.id))
 const incident=rows.filter(t=>t.objs.some(id=>ids.includes(id)))
 check(incident.every(t=>t.errorObjType==='Hole to Hole'&&t.objs.every(id=>viaIds.has(id)&&s.b.items.get(id).net===net&&s.b.items.get(id).value.locked)),'重叠孔涉及其他问题')
 check(incident.filter(t=>t.objs.every(id=>ids.includes(id))).length===ids.length*(ids.length-1)/2,'孔对清单不完整')
 const rating=v=>[
  -s.pads.filter(t=>t.net===net&&dist([t.x,t.y],v.a)<.00001).length,
  -vs.filter(t=>eq(t.a,v.a)).length,
  -contacts.tracks.filter(([id])=>[s.b.items.get(id).a,s.b.items.get(id).b].some(p=>eq(p,v.a))).length,
  incident.filter(t=>t.objs.includes(v.id)&&!t.objs.every(id=>ids.includes(id))).length]
 const keep=vs.toSorted((a,b)=>{
  const x=rating(a),y=rating(b)
  for(const [i,n] of x.entries())if(n!==y[i])return n-y[i]
  return compare(a.id,b.id)
 })[0]
 const drop=vs.filter(v=>v!==keep)
 check(drop.every(v=>/^[\w-]{1,64}$/.test(v.id)&&!new RegExp('(?<![\\w])'+v.id+'(?![\\w])').test(refs)),'额外记录仍引用重合孔')
 const pairs=incident.filter(t=>drop.some(v=>t.objs.includes(v.id))).map(t=>pair(t.objs)).sort()
 return {key:'stack/'+ids.join('/'),kind:'stack',net,keep:{id:keep.id,xy:keep.a},coords,diameter:keep.r*2,
  maxOffset:round(d),contacts,changes:[],drop:drop.map(v=>({id:v.id,from:v.a,hole:v.value.holeDiameter})),pairs}
}

// Project only the free subset of a component. A locked object becomes
// a variable solely inside this solver, its board flags are never cleared.
function shifts(s,plan,g,eligible,all,checkMove,prior){
 const candidates=eligible.slice()
 while(candidates.length){
  const movable=candidates.map(v=>({...v,value:{...v.value,locked:false}}))
  const fixed=all.filter(t=>!candidates.includes(t))
  const points=spread(movable,fixed,plan.rule.gap),changes=[]
  let reject
  for(const [i,v] of candidates.entries()){
   const q=points[i]
   if(dist(q,v.a)<.00001)continue
   try{
    const evidence=checkMove(v,q)
    for(const t of prior)check(dist(q,t.to)>(v.value.holeDiameter+t.hole)/2+plan.rule.gap+.1,'不同孔组的目标位置冲突')
    changes.push({id:v.id,from:v.a,to:q,hole:v.value.holeDiameter,width:2*v.r,...evidence})
   }catch(e){reject=v;break}
  }
  if(reject){candidates.splice(candidates.indexOf(reject),1);continue}
  check(changes.length,'没有可试移位置')
  const nearest=t=>changes.find(c=>c.id===t.id)?.to??t.a
  const details=plan.findings.filter(r=>r.ids.every(id=>g.ids.includes(id))&&r.ids.some(id=>changes.some(t=>t.id===id))).map(r=>{
   const [a,b]=r.ids.map(id=>s.b.items.get(id))
   return {ids:r.ids.toSorted(),before:round(viaGap(a,b)),after:round(viaGap(a,b,nearest(a),nearest(b)))}
  }).sort((a,b)=>compare(pair(a.ids),pair(b.ids)))
  check(details.length&&details.every(t=>t.after>plan.rule.gap),'孔距不足')
  check(changes.every(t=>details.some(d=>d.ids.includes(t.id))),'移动了无关过孔')
  return {kind:'shift',key:'shift/'+g.ids.join('/'),net:g.net,changes,drop:[],details,pairs:details.map(t=>pair(t.ids)).sort(),
   remaining:g.count-details.length,anchors:g.ids.filter(id=>!changes.some(t=>t.id===id)).map(id=>({id,xy:s.b.items.get(id).a}))}
 }
 throw Error('无完整可用方案')
}
// Some clusters are pinned down in the middle. Look for an independently
// feasible subset on their perimeter. Every incident edge of a moved via
// must clear the rule. Endpoints of all remaining failures stay byte-exact.
export function partialShift(s,plan,g,eligible,all,checkMove,prior){
 check(eligible.length<=32,'孔组过大')
 const candidates=[],pairs=plan.findings.filter(r=>r.ids.every(id=>g.ids.includes(id)))
 for(const [i,v] of eligible.entries()){
  candidates.push([v])
  for(const w of eligible.slice(i+1)){
   if(viaGap(v,w)<plan.rule.gap+.2)candidates.push([v,w])
  }
 }
 const trial=set=>{
  const variable=set.map(v=>({...v,value:{...v.value,locked:false}}))
  try{
   const targets=spread(variable,all.filter(q=>!set.includes(q)),plan.rule.gap)
   const cost=targets.reduce((total,t,i)=>total+dist(t,set[i].a),0)
   const cleared=pairs.filter(t=>t.ids.some(id=>set.some(q=>q.id===id))).length
   return {set,cleared,cost}
  }catch{return null}
 }
 const cmp=(a,b)=>b.cleared-a.cleared||a.cost-b.cost
 const order=candidates.map(trial).filter(Boolean).sort(cmp)
 let chosen=[],best
 for(const {set} of order){
  const next=[...new Set([...chosen,...set])]
  if(chosen.length===next.length)continue
  const fit=trial(next)
  if(!fit||best&&fit.cleared<=best.pairs.length)continue
  try{
   const option=shifts(s,plan,g,next,all,checkMove,prior)
   if(!best||option.pairs.length>best.pairs.length){
    chosen=next.filter(q=>option.changes.some(t=>t.id===q.id));best=option
   }
  }catch{ /* keep the last independently safe subset */ }
 }
 check(best,'无可完整移动的外侧孔组')
 return best
}
export function lockedOptions(s,plan){
 check(plan.sha256===s.b.digest&&plan.review.unverified===0&&plan.review.verified,'锁定孔距未完全核实')
 const solids=lockedSolids(s),regions=planes(s),checkMove=spacingScope(s,{allowLocked:true,solids})
 const jobs=[],blocked=[],prior=[],avoid=new Set()
 const via=id=>s.b.items.get(id)
 for(const r of s.rows)if(r.errorObjType!=='Hole to Hole'||!r.objs.every(id=>via(id)?.via&&via(id).value.locked&&via(id).net===via(r.objs[0]).net))
  for(const id of r.objs??[])avoid.add(id)
 const overlaps=new Set(plan.overlaps.flatMap(t=>t.ids))
 const visited=new Set()
 for(const start of [...overlaps].sort()){
  if(visited.has(start))continue
  const ids=new Set([start])
  for(const id of ids){
   visited.add(id)
   for(const t of plan.overlaps)if(t.ids.includes(id))t.ids.forEach(k=>ids.add(k))
  }
  const group=[...ids].sort(),net=via(start).net
  try{
   check(group.every(id=>!avoid.has(id)),'存在其他关联报错')
   jobs.push(stackJob(s,group.map(via),s.rows,regions,solids))
  }catch(e){blocked.push({net,kind:'stack',ids:group,reason:e.message})}
 }
 for(const g of plan.review.groups){
  if(g.ids.some(id=>overlaps.has(id)))continue
  try{
   let reason
   const eligible=g.ids.map(via).filter(v=>{
    if(avoid.has(v.id))return false
    try{checkMove(v,v.a);return true}catch(e){reason??=e.message;return false}
   })
   check(eligible.length,reason??'涉及其他冲突')
   const all=s.vias.filter(t=>eligible.some(v=>dist(t.a,v.a)<=plan.rule.gap+12+(v.value.holeDiameter+t.value.holeDiameter)/2))
   let job
   try{job=shifts(s,plan,g,eligible,all,checkMove,prior)}
   catch(original){
    try{job=partialShift(s,plan,g,eligible,all,checkMove,prior)}catch{throw original}
   }
   prior.push(...job.changes);jobs.push(job)
  }catch(e){blocked.push({kind:'shift',net:g.net,ids:g.ids,reason:e.message})}
 }
 const pairs=jobs.flatMap(j=>j.pairs)
 check(pairs.length===new Set(pairs).size,'不同方案重复处理相同孔对')
 jobs.sort((a,b)=>compare(a.kind,b.kind)||compare(a.net,b.net)||compare(a.key,b.key))
 for(const t of jobs)t.digest=sha(JSON.stringify(t))
 return {sha256:plan.sha256,sheets:plan.sheets,rule:plan.rule,count:plan.count,locked:plan.locked,
  overlapCount:plan.overlaps.length,jobs,blocked}
}

// Match each contact to an independently drawn, unique copper stroke.
// Some jobs include multiple contacts on the same track.
function trackEvidence(s){
 const plots=new Map(),known=new Set()
 return tracks=>{
  for(const t of tracks){
   if(known.has(t.id))continue
   const rel=p=>p.map((v,i)=>v-s.origin[i])
   const hit=(a,q)=>dist(rel(a),q.map(n=>n/2540))<.001
   if(!plots.has(t.layer))plots.set(t.layer,drawnTracks(s.layers.get(t.layer)))
   const match=plots.get(t.layer).filter(f=>!f.arc&&Math.abs(f.tool/.0254-t.width)<.001&&
    (hit(t.a,f.at)&&hit(t.b,f.to)||hit(t.b,f.at)&&hit(t.a,f.to)))
   check(match.length===1,'接触走线与铜层曝光不能唯一对应 '+t.id)
   known.add(t.id)
  }
 }
}
function fieldScope(s,solids,rings=false){
 const inspect=spacingScope(s,{allowLocked:true,solids,traceProof:true,rings}),confirm=trackEvidence(s)
 return (v,q)=>{
  const proof=inspect(v,q)
  confirm(proof.tracks)
  return proof
 }
}
export function fieldOptions(s,plan,rings=false){
 const options=viaField(s,plan,fieldScope(s,lockedSolids(s),rings),rings)
 if(rings)options.rings=true
 const labels=fieldLabels(s.b,s.rows,options.jobs.flatMap(j=>j.changes))
 options.serial=Object.fromEntries(options.jobs.flatMap(j=>[...j.changes,...j.anchors].map(t=>
  [t.id,labels.get(t.id).split(': ').at(-1)])))
 // Keep the display context outside the per-job requests. Only show actual
 // neighboring drill coordinates. Slots have orientation-specific geometry.
 const coords=s.holes.concat(s.np).filter(t=>!t.slot).map(t=>({a:t.xy.map((n,i)=>n+s.origin[i]),d:t.diameter}))
 options.nearby=options.jobs.map(j=>{
  const sites=[...j.changes.map(t=>t.from),...j.anchors.map(t=>t.xy)]
  return coords.filter(t=>sites.some(x=>dist(x,t.a)<t.d/2+34)&&sites.every(x=>dist(x,t.a)>.001))
 })
 return options
}
// Bind the complete per-group proposal, not just a list of selected IDs.
const touchesRing=j=>j.changes.some(t=>t.tracks.some(q=>q.ring))
const extendedMove=t=>dist(t.from,t.to)>Math.min(8,t.hole,t.width/2)
export function lockTicket(plan,keys){
 const selected=plan.jobs.filter(t=>keys.includes(t.key))
 check(keys.length&&selected.length===keys.length,'未选择可处理的锁定孔组')
 return {action:'review-locked-vias',sha256:plan.sha256,sheets:plan.sheets,copyOnly:true,
  acceptPositionChanges:selected.some(t=>t.kind==='shift'),acceptStackRemoval:selected.some(t=>t.kind==='stack'),
  ...(plan.field?{field:true,acceptTraceReview:selected.some(j=>j.changes.some(c=>c.tracks.length))}:{}),
  ...(plan.rings?{rings:true,acceptContactReview:true,acceptAnnular:selected.some(touchesRing),
   acceptLongMove:selected.some(j=>j.changes.some(extendedMove))}:{}),
  reviewed:selected.map(t=>({key:t.key,digest:t.digest}))}
}
// Only take net names from the input PCB. The reviewed keys are checked
// again against a reconstructed proposal before any trial moves.
export function contactNets(b,request,base=[]){
 check(request?.sha256===b.digest&&request.field===true&&request.rings===true&&request.acceptContactReview===true&&
  Array.isArray(request.reviewed)&&request.reviewed.length,'扩展移孔请求缺少逐组复核或与源板不符')
 const nets=new Set(base),seen=new Set()
 for(const t of request.reviewed){
  const [tag,...ids]=String(t.key).split('/')
  check(tag==='contacts'&&ids.length>=2&&ids.length<=32,'扩展移孔组不符')
  let net
  for(const id of ids){
   const v=b.items.get(id)
   check(v?.via&&v.value.locked&&v.net&&b.nets.has(v.net)&&(!net||net===v.net)&&!seen.has(id),'扩展移孔网络或编号不符')
   net=v.net;seen.add(id)
  }
  nets.add(net)
 }
 check(nets.size<=320,'扩展孔组超过测量上限')
 return [...nets]
}
export function chooseLocked(src,plan,request){
 check(sha(src)===plan.sha256&&Array.isArray(request?.reviewed),'缺少逐组确认的锁定孔请求')
 const keys=request.reviewed.map(t=>t.key)
 check(eq(request,lockTicket(plan,keys)),'逐组确认内容、顺序或图纸已变化')
 const jobs=plan.jobs.filter(t=>keys.includes(t.key)),b=parseBoard(src),rows=b.rows.slice(),changed=new Set()
 for(const job of jobs){
  const {digest,...proposal}=job
  check(digest===sha(JSON.stringify(proposal)),'复核方案已变更')
  for(const t of [...job.changes,...job.drop]){
   const v=b.items.get(t.id)
   check(v?.via&&v.value.locked===true&&v.net===job.net&&eq(v.a,t.from)&&!changed.has(v.id),'过孔变化或重复选择')
   changed.add(v.id)
   if(job.kind==='stack'){
    const keep=b.items.get(job.keep.id)
    check(keep&&keep.id!==v.id&&eq(keep.a,job.keep.xy),'保留孔变化')
    nearStack([keep,v])
    rows[v.index]=null
   }else{
    const field=job.method==='field'
    check(field===!!plan.field&&!!plan.rings===!!job.rings&&job.kind==='shift'&&dist(t.from,t.to)<=(field?fieldLimit(v,!!job.rings):5),'移动量超出范围')
    const row=rows[v.index]
    rows[v.index]=row.slice(0,row.indexOf('||')+2)+JSON.stringify({...v.value,centerX:t.to[0],centerY:t.to[1]})+'|'+(row.endsWith('\r')?'\r':'')
   }
  }
 }
 return {jobs,request,candidate:rows.filter(row=>row!==null).join('\n')}
}

// A new batch of matching holes changes the vector text for the drill
// quantity. Localize it for review. Never ignore a mark or a drawing line.
export function drillTextChange(a,b){
 const x=a.trim().split('\n'),y=b.trim().split('\n')
 check(x[0]==='G04 Text Start*'&&y[0]===x[0],'缺少钻孔图文字区')
 let i=0,j=0
 while(i<x.length&&x[i]===y[i])i++
 while(j<Math.min(x.length,y.length)-i&&x.at(-1-j)===y.at(-1-j))j++
 const points=lines=>{
  const changed=lines.slice(i,lines.length-j)
  const end=lines.findIndex(t=>t==='G04 Text End*'||t==='G04 Image Start*')
  check(i>2&&i+changed.length<=end&&changed.length>0&&changed.length<=200,
   '钻孔图变化超出文字区')
  return changed.map(t=>{
   const m=/^G01X(-?\d+)Y(-?\d+)D0[12]\*$/.exec(t)
   check(m,'钻孔图文字变化含未核实指令')
   return [+m[1]/2540,+m[2]/2540]
  })
 }
 const l=points(x),r=points(y),all=l.concat(r)
 const box=[0,1].map(k=>[Math.min(...all.map(p=>p[k])),Math.max(...all.map(p=>p[k]))])
 check(box[0][1]-box[0][0]<300&&box[1][1]-box[1][0]<100,'钻孔图文字变化范围过大')
 return {boxMil:box.map(t=>t.map(round)),strokes:[l.length,r.length]}
}
export function verifyDrawing(left,right,jobs,addition){
 const drawing=s=>{
  const raw=s.files.get('Gerber_DrillDrawingLayer.GDD')
  check(raw,'缺少钻孔图')
  const parts=plotStream(raw).commands.replace(/^G04 EasyEDA Pro v[\w.]+, \d{4}-\d\d-\d\d \d\d:\d\d:\d\d\*$/gm,'').split('G04 Drill Drawing Start*')
  const tail=parts[1]?.split('G04 Drill Drawing End*')
  check(parts.length===2&&tail.length===2,'钻孔图分段不完整')
  const marks=[],symbols=[]
  for(const line of tail[0].trim().split('\n')){
   if(line.startsWith('SELECT ')){symbols.push(line);continue}
   const m=/^G01X(-?\d+)Y(-?\d+)D03\*$/.exec(line)
   check(m&&symbols.length,'钻孔图包含未核实的曝光指令')
   marks.push({symbol:symbols.at(-1),xy:[+m[1]/2540+s.origin[0],+m[2]/2540+s.origin[1]],line})
  }
  return {marks,common:[parts[0],tail[1],symbols]}
 }
 const l=drawing(left),r=drawing(right)
 if(addition&&!eq(l.common[1],r.common[1])){
  addition.text=drillTextChange(r.common[1],l.common[1])
  l.common[1]=r.common[1]
 }
 check(eq(l.common,r.common),'钻孔图的图例或图标发生变化')
 const take=(marks,p)=>{
  const near=marks.filter(t=>dist(t.xy,p)<.0005).sort((a,b)=>dist(a.xy,p)-dist(b.xy,p))
  check(near.length&&near.every(t=>t.symbol===near[0].symbol),'缺失或重叠的不同钻孔图标')
  return marks.splice(marks.indexOf(near[0]),1)[0].symbol
 }
 const reference=addition&&take([...r.marks],addition.witness)
 for(const j of jobs)for(const t of [...j.changes,...j.drop]){
  const tag=take(l.marks,t.from)
  if(addition)check(tag===reference,'新增过孔的钻孔图标与同径孔不符')
  if(t.to)check(take(r.marks,t.to)===tag,'移孔图标发生变化')
 }
 const keep=items=>items.map(t=>JSON.stringify([t.symbol,t.line])).sort()
 check(eq(keep(l.marks),keep(r.marks)),'未选钻孔图标发生变化')
 return l.marks.length
}
function verifyLockedSites(left,right,jobs,last){
 const drops=jobs.flatMap(t=>t.drop),stacks=jobs.filter(t=>t.kind==='stack'),removed=new Set(drops.map(c=>c.id))
 const shifted=new Map(jobs.flatMap(j=>j.changes.map(t=>[t.id,t])))
 check(left.vias.length===right.vias.length+removed.size&&removed.size===drops.length,'过孔数量变化不符')
 const field=jobs.some(j=>j.method==='field')
 check(!field||jobs.every(j=>j.method==='field'&&j.kind==='shift'&&!j.drop.length),'密集孔组应单独核对')
 const rings=jobs.some(j=>j.rings)
 check(!rings||field&&jobs.every(j=>j.rings),'扩展孔组须单独复核')
 const solids=lockedSolids(right),regions=planes(right),reverse=field?fieldScope(right,solids,rings):spacingScope(right,{allowLocked:true,solids})
 let fillLinks=0
 for(const v of left.vias){
  const w=right.b.items.get(v.id),m=shifted.get(v.id)
  if(removed.has(v.id)){check(v.value.locked&&!w,'原重合过孔仍在');continue}
  check(w?.via&&w.value.locked===v.value.locked,'锁定标记变化')
  if(!m){
   check(left.b.rows[v.index]===right.b.rows[w.index],'未选择过孔发生变化 '+v.id)
   continue
  }
  check(w.value.locked&&eq(w.value,{...v.value,centerX:m.to[0],centerY:m.to[1]}),'移孔属性不符')
  check(eq(reverse(w,m.from),{layers:m.layers,extra:m.extra,...(field?{tracks:m.tracks}:{})}),'重开后铜区或走线接触变化 '+m.id)
  fillLinks+=m.extra.length
 }
 const overlaps=drillOverlaps(left.vias),after=drillOverlaps(right.vias)
 check(eq(overlaps.filter(t=>!t.ids.some(id=>removed.has(id))),after),'出现新重叠或未清除目标重叠')
 for(const j of stacks){
  const kept=right.b.items.get(j.keep.id)
  check(kept?.value.locked&&eq(kept.a,j.keep.xy)&&eq(j.contacts,witnesses(right,j.coords,j.net,kept.r,regions,solids)),'合并后引线、焊盘或接触层变化 '+j.net)
 }
 const fixed=s=>fileDigests(new Map([...s.files].filter(([k])=>!/^Drill_PTH_Through(?:_Via)?\.DRL$/.test(k)&&
  !/\.(?:GTL|GBL|G\d+|GDD)$/.test(k))),true)
 const fixedMarks=verifyDrawing(left,right,jobs)
 const a=fixed(left),b=fixed(right)
 check(eq(a,b),'未选制版文件变化')
 for(const [layer,t] of left.layers){
  const fixedPart=text=>plotStream(text).commands.split('G04 Copper End*')[1]?.split('G04 Pad Start*')[0]
  check(fixedPart(t)&&fixedPart(t)===fixedPart(right.layers.get(layer)),'固定铜区制版图形变化')
 }
 let contactStats
 if(rings){
  const changes=[...shifted.values()],contacts=changes.flatMap(t=>t.tracks).filter(q=>q.ring)
  const measured=[...new Set(jobs.map(j=>j.net))].map(net=>{
   const hits=last.bus.value.lengths.filter(t=>t.net===net)
   check(hits.length===1&&Number.isFinite(hits[0].length),'缺少扩展移孔网络的原生长度 '+net)
   return {net,length:hits[0].length}
  })
  const artwork=contactArtwork(left,right,changes)
  contactStats={rings:true,artwork,reviewOnly:artwork.outside>0,longMoves:changes.filter(extendedMove).length,annular:contacts.length,
   contactRadiusMil:contacts.length?Math.min(...contacts.map(q=>q.ring.radius)):null,measured,
   tracks:right.b.inventory.LINE,lengths:last.bus.value.lengths.length,pairCount:last.lengths.value.pairs.length}
 }
 return {type:'review-locked-vias',lockedBefore:left.vias.filter(v=>v.value.locked).length,
  lockedAfter:right.vias.filter(v=>v.value.locked).length,
  removed:drops.length,sites:stacks.length,retained:stacks.map(t=>[t.net,t.keep.id,t.contacts.layers]),
  overlapCounts:[overlaps.length,after.length],fixedFiles:Object.keys(a).length,fillLinks,fixedMarks,
  ...(field?{field:true,withTraces:[...shifted.values()].filter(t=>t.tracks.length).length,
   traceCount:new Set([...shifted.values()].flatMap(t=>t.tracks.map(q=>q.id))).size}:{}),
  ...contactStats,
  warning:contactStats?.reviewOnly?'有铺铜边界或描边差异无法限定在已选孔位附近。仅保留检查记录，请勿采用本次重铺副本。':
   field?'密集孔组仍锁定，未改走线、孔径或孔数。须复核回流、铜区、工艺与载流，不能直接投产。':'仅在副本中按组试算锁定过孔。保留孔仍锁定。合并会改变钻孔数量，须复核设计意图、回流、时序、过孔工艺和载流，不能直接投产。'}
}
export function verifyLocked(src,data,sch,request,saved,raw,isolated,last){
 const plan=spacingPlan(src,data,sch)
 const state=verifiedCopperSnapshot(parseBoard(src),data)
 const options=request.field===true?fieldOptions(state,plan,request.rings===true):lockedOptions(state,plan)
 const selection=chooseLocked(src,options,request)
 return verifyHoleTrial(src,data,sch,plan,selection,saved,raw,isolated,last,verifyLockedSites)
}
export function lockedPage(plan,verified){
 const text=JSON.stringify({...plan,verified}).replaceAll('<','\\u003c')
 return readFileSync(new URL(plan.field?'./via-field.html':'./locked-options.html',import.meta.url),'utf8').replace('/*DATA*/',()=>text)
}
