// Two perpendicular arrays on the same surface. Use the remaining drive
// connections as fixed copper. No old route or component names are inputs.
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {lineDistance,parseBoard,topology,sha} from './copper.mjs'
import {boardRules} from './terminals.mjs'
import {padBound} from './stitch-spacing.mjs'
const check=(ok,m)=>{if(!ok)throw Error(m)}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const rnd=x=>+x.toFixed(6)
const vector=(axis,u,v)=>axis?[rnd(v),rnd(u)]:[rnd(u),rnd(v)]
const move=(p,axis,u,v)=>vector(axis,p[axis]+u,p[1-axis]+v)
const pairs=ps=>ps.slice(1).map((p,i)=>[ps[i],p])
const lines=(layer,path)=>pairs(path).filter(([a,b])=>dist(a,b)>1e-5).map(([a,b])=>[layer,a,b])
const mil=ss=>ss.reduce((total,[,a,b])=>total+dist(a,b),0)
const route=(mode,segments,vias=[])=>({mode,segments,vias,mil:rnd(mil(segments))})
export function matrixProfile(b,groups,rules,blank=false){
 const {layer,widthMil}=groups[0],gap=Math.max(...rules.map(t=>t.gap))
 check((rules.length===2||blank&&rules.length>2)&&rules.every(t=>t.max>=widthMil&&t.min<=widthMil&&t.gap===gap)&&
  groups.every(t=>t.feed&&t.widthMil===widthMil&&t.layer===layer),'两面线宽、间距或固定引线不一致')
 // Every selected two-terminal site must participate on both axes.
 const sites=new Map()
 for(const g of groups)for(const p of g.pads){
  const ref=p.label.slice(0,p.label.lastIndexOf('.'))
  if(!sites.has(ref))sites.set(ref,[])
  sites.get(ref).push(g)
 }
 check(sites.size&&[...sites.values()].every(v=>v.length===2&&v[0].axis!==v[1].axis),'行与列的实体器件不能一一配对')
 const viaRows=b.shapes.filter(t=>t.via&&t.value.viaType==='NORMAL'&&!t.value.unusedInnerLayers?.length&&
  !t.value.ruleName&&t.value.topSolderExpansion===null&&t.value.bottomSolderExpansion===null)
 const sizes=Object.values(Object.groupBy(viaRows,t=>[2*t.r,t.value.holeDiameter].join('/'))).sort((a,b)=>b.length-a.length)
 const idx=boardRules(b),read=kind=>{
  const values=[...idx.rules].filter(([id,t])=>JSON.parse(id)[1]===kind&&t.ruleState==='DEFAULT')
  check(values.length===1,'未找到唯一的过孔或孔距规则')
  return values[0][1].ruleContext
 }
 const limit=read('RADIUS'),holeGap=read('OTHER').holeClearance
 if(blank)check(!b.shapes.length&&!b.inventory.ARC,'整板试布需要未布线板')
 else check(sizes[0]?.length>=2&&sizes[0].length>(sizes[1]?.length??0),'保留板上没有明确的通孔规格')
 const first=sizes[0]?.[0],hole=blank?2*limit.defInner:first.value.holeDiameter,diameter=blank?2*limit.defRadius:2*first.r
 check(limit.minRadius<=diameter/2&&diameter/2<=limit.maxRadius&&limit.minInner<=hole/2&&hole/2<=limit.maxInner&&
  diameter>hole&&hole>0&&Number.isFinite(holeGap)&&holeGap>0,'原始贯通过孔不在板级规则内')
 return {layer,other:3-layer,widthMil,gap,diameter,hole,holeGap,sites:sites.size}
}
function shape(a,b,r,layer,net,extra={}){
 return {a,b,r,layer,net,...extra}
}
function geometry(v,g,p){
 return v.segments.map(([l,a,b])=>shape(a,b,p.widthMil/2,l,g.net)).concat(
  v.vias.map(a=>shape(a,a,p.diameter/2,0,g.net,{hole:p.hole})))
}
function intersects(a,b,gap,holeGap){
 if(a.layer&&b.layer&&a.layer!==b.layer)return false
 if(a.hole&&b.hole&&dist(a.a,b.a)<(a.hole+b.hole)/2+holeGap+.1)return true
 if(a.net&&a.net===b.net&&!a.hole&&!b.hole)return false
 const min=a.r+b.r+gap
 if(Math.max(a.a[0],a.b[0])+min<Math.min(b.a[0],b.b[0])||Math.max(b.a[0],b.b[0])+min<Math.min(a.a[0],a.b[0])||
    Math.max(a.a[1],a.b[1])+min<Math.min(b.a[1],b.b[1])||Math.max(b.a[1],b.b[1])+min<Math.min(a.a[1],a.b[1]))return false
 return lineDistance(a.a,a.b,b.a,b.b)<min-1e-6
}
function fixedShapes(s,rules){
 const out=s.b.shapes.map(t=>shape(t.a,t.b,t.r,t.via?0:t.layer,t.net,t.via?{hole:t.value.holeDiameter}:{}))
 const circle=(pos,r,layer=0,extra={})=>out.push(shape(pos,pos,r,layer,null,extra))
 for(const r of rules)for(const d of r.regionsToAvoid)circle(d.pos,d.r,r.layer)
 for(const g of s.b.guards)circle([(g.left+g.right)/2,(g.low+g.high)/2],Math.hypot(g.right-g.left,g.high-g.low)/2)
 for(const h of [...s.holes,...s.np]){
  if(!h.slot&&s.drills.some(t=>dist(t.xy,h.xy)<.001&&Math.abs(t.diameter-h.diameter)<.001))continue
  circle(h.xy.map((v,i)=>v+s.origin[i]),h.length/2+6,0,{hole:h.length})
 }
 for(const pad of s.pads){
  const {pos,r}=padBound(pad)
  // All vias must stay out of even their own pads. A track may touch
  // its own net's pad, but never a foreign pad on the same surface.
  circle(pos,r,pad.layer===12?0:pad.layer,{net:pad.net})
 }
 return out
}
export function clearanceIndex(blockers,p,outline){
 const cells=new Map()
 const visit=(t,add,fn)=>{
  const r=t.r+add
  const bound=(k,lower)=>Math.floor(((lower?Math.min:Math.max)(t.a[k],t.b[k])+(lower?-r:r))/64)
  for(let x=bound(0,true),X=bound(0,false);x<=X;x++)for(let y=bound(1,true),Y=bound(1,false);y<=Y;y++){
   if(fn(x+':'+y))return true
  }
  return false
 }
 const add=t=>visit(t,0,id=>{
  if(!cells.has(id))cells.set(id,[])
  cells.get(id).push(t)
 })
 blockers.forEach(add)
 const {x,y,width,height,inset}=outline
 const free=t=>{
  if([t.a,t.b].some(([u,v])=>Math.min(u-x,x+width-u,y-v,v-y+height)<inset+p.gap+t.r))return false
  return !visit(t,Math.max(p.gap,p.holeGap+.1),id=>cells.get(id)?.some(q=>intersects(t,q,p.gap,p.holeGap)))
 }
 return {free,add}
}
function front(g,p,free){
 const ps=g.pads.map(t=>t.xy)
 const valid=ss=>ss.every(([l,a,b])=>free(shape(a,b,p.widthMil/2,l,g.net)))
 const direct=lines(p.layer,ps)
 if(valid(direct))return route('straight',direct)
 for(const amount of [26,-26,32,-32,40,-40]){
  const rail=ps.map(a=>move(a,g.axis,0,amount))
  const path=lines(p.layer,rail).concat(rail.map((a,i)=>[p.layer,ps[i],a]))
  if(valid(path))return route(amount>0?'positive':'negative',path)
 }
}
// Pad escape with a short diagonal and a straight segment, in both orders.
// All candidate coordinates are recomputed from source pad centres.
function taps(g,p,pad,free){
 const opts=[],at=pad.xy
 const R=p.diameter/2,W=p.widthMil/2
 const reach=Math.ceil(Math.hypot(...pad.size)/2+R+p.gap+1)
 const offsets=[0,5,-5,10,-10,14,-14,18,-18,22,-22,26,-26,reach,-reach]
 for(const x of offsets)for(const y of offsets){
  if(Math.hypot(x,y)<reach||Math.hypot(x,y)>reach+9)continue
  const target=move(at,g.axis,x,y)
  if(!free(shape(target,target,R,0,g.net,{hole:p.hole})))continue
  const d=Math.min(Math.abs(x),Math.abs(y)),u=d*Math.sign(x),v=d*Math.sign(y)
  for(const bend of [move(at,g.axis,u,v),move(target,g.axis,-u,-v)]){
   const branch=lines(p.layer,[at,bend,target])
   if(!branch.every(([l,a,b])=>free(shape(a,b,W,l,g.net))))continue
   opts.push({target,branch,x,y,cost:mil(branch)+2*(branch.length-1)})
   break
  }
 }
 return opts
}
// Monotone paths between adjacent taps. Try both diagonal orders, then
// bend around the end of an existing feeder with a bounded excursion.
function bridge(g,p,a,b,free){
 const k=g.axis,dx=b[k]-a[k],dy=b[1-k]-a[1-k]
 if(dx<p.diameter+p.gap||dist(a,b)<p.hole+p.holeGap+.1)return
 const leg=Math.min(dx,Math.abs(dy)),rise=Math.sign(dy)*leg
 const test=ps=>{
  const links=lines(p.other,ps)
  return links.every(([l,u,v])=>free(shape(u,v,p.widthMil/2,l,g.net)))?links:undefined
 }
 const basic=test([a,move(a,k,leg,rise),b])||test([a,move(b,k,-leg,-rise),b])
 if(basic)return basic
 for(let delta=8;delta<=64;delta+=8){
  for(const sign of [1,-1]){
   const y=(sign>0?Math.max(0,dy):Math.min(0,dy))+delta*sign
   if(Math.abs(y)+Math.abs(dy-y)>dx)continue
   const path=test([a,move(a,k,Math.abs(y),y),move(b,k,-Math.abs(dy-y),y-dy),b])
   if(path)return path
  }
 }
}
// Costs are additive for pad escapes and links. Keep the best predecessor
// for every reachable tap, rather than fixing the first legal hole.
export function chooseTaps(options,join,sign=0){
 let pool=[]
 for(const [i,sites] of options.entries()){
  const next=[]
  for(const t of sites){
   const cost=t.cost+(sign?Math.max(0,18-sign*t.y)*1.5:0)
   if(!i){next.push({site:t,cost});continue}
   let best
   for(const prev of pool){
    if(best&&prev.cost+cost+dist(prev.site.target,t.target)>=best.cost)continue
    const edge=join(prev.site,t)
    if(!edge)continue
    const variation=Math.abs(prev.site.x-t.x)+Math.abs(prev.site.y-t.y)
    const total=prev.cost+cost+mil(edge)+3*(edge.length-1)+.25*variation
    if(!best||best.cost>total)best={site:t,cost:total,prev,edge}
   }
   if(best)next.push(best)
  }
  if(!next.length)return {failed:i}
  pool=next
 }
 let last=pool.sort((a,b)=>a.cost-b.cost)[0]
 const taps=[],edges=[]
 while(last){
  taps.unshift(last.site)
  if(last.edge)edges.unshift(...last.edge)
  last=last.prev
 }
 return {taps,edges}
}
function cross(g,p,free){
 const candidates=g.pads.map(a=>taps(g,p,a,free))
 const memo=new Map()
 const join=(a,b)=>{
  if(!memo.has(a))memo.set(a,new Map())
  const row=memo.get(a)
  if(!row.has(b))row.set(b,bridge(g,p,a.target,b.target,free))
  return row.get(b)
 }
 const choices=[]
 for(const sign of [0,1,-1]){
  const result=chooseTaps(candidates,join,sign)
  if(result.failed!==undefined)throw Error('没有可用的过孔或背面通路 '+g.net+' · '+g.pads[result.failed].label)
  const vias=result.taps.map(t=>t.target)
  if(choices.some(t=>eq(t.vias,vias)))continue
  const segments=result.taps.flatMap(t=>t.branch).concat(result.edges)
  choices.push(route(sign===0?'auto':sign>0?'positive':'negative',segments,vias))
 }
 return choices
}
function attempt(groups,first,p,blockers,outline){
 const index=clearanceIndex(blockers,p,outline),out=[]
 const load=new Map(p.allocation?.channels.map(id=>[id,0]))
 const sequence=[...groups.filter(t=>t.axis===first),...groups.filter(t=>t.axis!==first)]
 for(const g of sequence){
  const same=front(g,p,index.free)
  let options=same?[same]:undefined
  if(!same&&!load.size)options=cross(g,p,index.free)
  if(!options){
   // Through vias bridge layers. Keep an entire rail on one layer and
   // balance by actual copper length, trying another if the rail is blocked.
   const failures=[]
   for(const [other,used] of [...load].sort((a,b)=>a[1]-b[1])){
    try{options=cross(g,{...p,other},index.free)}
    catch(e){failures.push(other+' '+e.message);continue}
    load.set(other,used+mil(options[0].segments.filter(([l])=>l===other)))
    break
   }
   check(options,'没有可用的内层通路 '+g.net+' · '+failures.join(' / '))
  }
  const sites=geometry(options[0],g,p)
  sites.forEach(index.add)
  out.push({...g,options})
 }
 // Retain only manual options that may be combined in any order. Recheck
 // against the fixed choices of later rows and all prior retained options.
 for(const [i,g] of out.entries()){
  const other=out.flatMap((t,k)=>k===i?[]:(k<i?t.options:t.options.slice(0,1)).flatMap(v=>geometry(v,t,p)))
  const scope=clearanceIndex(other,p,outline)
  g.options=g.options.filter((v,k)=>!k||geometry(v,g,p).every(scope.free))
 }
 return out.sort((a,b)=>a.net.localeCompare(b.net,'en',{numeric:true}))
}
export function matrixPlanGeometry(s,groups,rules,blank=false,allocation){
 const p=matrixProfile(s.b,groups,rules,blank),fixed=fixedShapes(s,rules)
 if(allocation){
  check(blank&&allocation.channels.length&&eq(allocation.channels,rules.slice(2).map(r=>r.layer))&&
   rules.every(r=>eq(r.outline,rules[0].outline)),'内层通道或边界不符')
  p.allocation={...allocation,outline:rules[0].outline}
 }else check(rules.length===2,'缺少内层分配计划')
 const failed=[]
 const firstCount=groups.filter(t=>t.axis===1).length
 // Favor the axis with more groups, to reduce transverse rail count.
 const first=firstCount*2>=groups.length?1:0
 for(const axis of [first,1-first]){
  try{return {groups:attempt(groups,axis,p,fixed,rules[0].outline),profile:p,primary:axis}}
  catch(e){failed.push(e.message)}
 }
 throw Error(failed.join(' · '))
}
export function matrixTicket(report,overrides=[]){
 check(Array.isArray(overrides),'缺少行列选路清单')
 const reviewed=[]
 for(const g of report.groups){
  const input=overrides.find(t=>t.net===g.net)
  if(!input)continue
  check(g.options.slice(1).some(v=>v.mode===input.mode),'没有该行的备选方案 '+g.net)
  reviewed.push({net:g.net,mode:input.mode})
 }
 check(eq(overrides,reviewed),'未核实的路径、网络或重复选择')
 return {action:'route-pad-array',matrix:true,sha256:report.source,sheets:report.sheets,choices:report.fingerprint,
  acceptExisting:true,acceptVias:true,copyOnly:true,overrides:reviewed}
}
const selected=(g,ticket)=>g.options.find(t=>t.mode===ticket.overrides.find(v=>v.net===g.net)?.mode)??g.options[0]
export function matrixPlan(s,scan,sch,groups,rules,request){
 const {b}=s
 const result=matrixPlanGeometry(s,groups,rules),p=result.profile
 const report={...result,matrix:true,source:b.digest,sheets:sch.digest,layer:p.layer,widthMil:p.widthMil,
  issues:scan.issues,existing:s.rows.filter(t=>t.errorType!=='Connection Error').length,
  fingerprint:sha(JSON.stringify([result,scan.issues,rules]))}
 const ticket=matrixTicket(report,request?.overrides)
 check(!request||eq(request,ticket),'请重新确认阵列、跨层过孔和固定引线')
 return placeMatrix(s,rules,report,ticket,false)
}
export function guideMatrix(s,groups,rules,overrides=[],allocation){
 const result=matrixPlanGeometry(s,groups,rules,true,allocation)
 return placeMatrix(s,rules,result,matrixTicket(result,overrides),true)
}
function placeMatrix(s,rules,report,ticket,blank){
 const {b}=s,p=report.profile
 const index=clearanceIndex(fixedShapes(s,rules),p,rules[0].outline)
 const created=[],ids=new Set(),jobs=[]
 const cr=b.rows[b.routeIndex].endsWith('\r')?'\r':''
 const append=(type,v)=>{
  const id=sha(JSON.stringify(['matrix',b.digest,v])).slice(0,16)
  check(!ids.has(id)&&!b.items.has(id),'新增布线记录重复')
  ids.add(id)
  created.push(JSON.stringify({type,id,ticket:1})+'||'+JSON.stringify(v)+'|'+cr)
  return id
 }
 for(const g of report.groups){
  const v=selected(g,ticket),netName=g.net
  const features=geometry(v,g,p)
  for(const t of features){
   check(index.free(t),'选路与其他网络或固定几何冲突 '+netName)
  }
  features.forEach(t=>index.add(t))
  const added=v.segments.map(([layerId,[startX,startY],[endX,endY]])=>{
   const dx=Math.abs(startX-endX),dy=Math.abs(startY-endY)
   check(Math.max(dx,dy)>.001&&(Math.min(dx,dy)<1e-5||Math.abs(dx-dy)<1e-5),'新增线段角度不符合要求')
   return append('LINE',{partitionId:'',groupId:0,netName,layerId,startX,startY,endX,endY,width:p.widthMil,locked:false,zIndex:-1})
  })
  const vias=v.vias.map(([centerX,centerY])=>append('VIA',{partitionId:'',groupId:0,netName,ruleName:'',centerX,centerY,
   holeDiameter:p.hole,viaDiameter:p.diameter,viaType:'NORMAL',topSolderExpansion:null,bottomSolderExpansion:null,
   locked:false,unusedInnerLayers:[],propagationDelay:0}))
  jobs.push({net:netName,added,vias,mil:v.mil})
 }
 const rows=b.rows.slice()
 rows.splice(b.routeIndex,0,...created)
 const candidate=rows.join('\n'),done=parseBoard(candidate)
 const positions=new Set([...ids].map(id=>done.items.get(id)?.index))
 check(!positions.has(undefined)&&positions.size===created.length&&done.rows.filter((_,i)=>!positions.has(i)).join('\n')===b.rows.join('\n'),
  '行列布线产生了额外的更改')
 for(const job of jobs){
  const graph=topology(done,job.net)
  if(blank){
   const g=report.groups.find(t=>t.net===job.net)
   const drive=graph.pads.find(t=>t.label===g.feed.pin)
   check(graph.parts===2&&!graph.ends.length&&drive&&graph.pads.length===g.pads.length+1&&
    graph.tracks.length&&graph.tracks.every(t=>!graph.connected(t,drive)&&graph.connected(t,graph.tracks[0])),
    '阵列预布后须仅留下独立的驱动端 '+job.net)
  }else check(graph.parts===1&&!graph.ends.length,'仍有孤立引脚或悬空线 '+job.net)
 }
 check(jobs.some(t=>t.vias.length),'未检测到需要过孔的跨层阵列')
 report.context=b.shapes.map(t=>[t.a,t.b,t.layer,t.r,t.via])
 return {report,ticket,jobs,candidate,hash:done.digest}
}
export function matrixPage(report,ticket,verified){
 const text=JSON.stringify({report,ticket,verified}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./pad-matrix.html',import.meta.url),'utf8').replace('/*DATA*/',()=>text)
}
