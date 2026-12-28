// A placed but unrouted project can contain unrelated schematic problems.
// Never send a net to the editor without affirmative pin-level evidence.
// Rebuild the candidate by copying only verified LINE/VIA atoms into the
// original text. An editor save can silently migrate a complete library.
import {isDeepStrictEqual as equal} from 'node:util'
import {readFileSync} from 'node:fs'
import {parseBoard,topology} from './copper.mjs'
import {inspected,formatData,netData} from './legacy.mjs'
import {schematicCheck} from './schematic.mjs'
import {hostVias,viaFlashes} from './via-verify.mjs'
import {matchHoles} from './cam.mjs'
import {drillFile,readArchive,plotStream} from './cam-files.mjs'
import {drawnTracks,matchTracks} from './terminal-plots.mjs'
import {connectorEvidence} from './blank-connectors.mjs'
import {machineHoles,nearestDrill} from './blank-obstacles.mjs'
import {routedPaths} from './blank-paths.mjs'
import {connectorGuide,guideSource,verifyGuide,branchComparison} from './blank-guide.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
const close=(x,y)=>Math.abs(x-y)<1e-5
const identity=({projectId,...n})=>n
// Some native pin objects are rounded to 0.1 mil. The unrounded ratline
// coordinates must independently agree with the source pad center.
const rounded=(n,x)=>close(n,x)||close(n,Math.round(x*10)/10)
const sortById=rows=>rows.toSorted((a,b)=>a.id.localeCompare(b.id))
function snapshot(b,data){
 const target=data.net?.value?.target
 const pcb=netData(b.uuid,data.net)
 for(const k of ['pads','lines','pair']){
  const item=data[k]
  check(item?.ok&&['uuid','documentType','tabId','parentProjectUuid'].every(n=>target[n]&&item.value?.target?.[n]===target[n]),
   '缺少同一图页的原生记录 '+k)
 }
 const {rows,rats}=inspected(data.drc,target)
 const errors=rows.filter(t=>t.errorType!=='Connection Error'||!t.net)
 check(!errors.length,'发现 '+errors.length+' 项非断路问题，首项 '+errors[0]?.errorObjType+' · '+
  (errors[0]?.objs??[]).join(' / ')+'，请检查间距或器件位置')
 check(rats.every(r=>r.net&&r.locked===false),'飞线缺少网络或处于锁定状态')
 const host=data.pads.value.components
 const pads=host.flatMap(c=>c.pads.map(p=>({...p,label:c.ref+'.'+p.num,ref:c.ref})))
 const map=new Map(pads.map(t=>[t.id,t]))
 check(host.length===b.inventory.COMPONENT&&pads.length===b.inventory.PAD_NET&&map.size===pads.length,'原生焊盘数与源文件不符')
 const lines=data.lines.value
 check(lines.source===b.digest&&Array.isArray(lines.shapes)&&lines.ids.length===lines.shapes.length&&
  equal(lines.ids.toSorted(),lines.shapes.map(s=>s[0]).sort()),'原生走线未完整回读')
 return {pcb,host,pads,map,rows,rats,lines:lines.shapes,target}
}
export function selectBlank(plan,request){
 const selected=request?.selected??plan.jobs.map(t=>t.net)
 const payload={action:'route-blank',sha256:plan.source,schematic:plan.schematic,selected}
 if(request&&Object.hasOwn(request,'priority')){
  const p=request.priority
  check(Array.isArray(p)&&p.length>0&&p.length<=320&&Array.isArray(selected)&&
   p.every(n=>typeof n==='string'&&n&&!/[*?]/.test(n)&&!n.startsWith('/')&&selected.includes(n))&&
   new Set(p).size===p.length,'优先网络必须是所选清单中的唯一明确网名')
  payload.priority=p
 }
 if(request&&Object.hasOwn(request,'guide')){
  const nets=plan.pairGuide?.nets
  check(nets?.length===2&&equal(nets,request.guide)&&Array.isArray(selected)&&selected.length>2&&
   nets.every(n=>selected.includes(n)&&!payload.priority?.includes(n)),'引导线须同时选中两个模板网络及其他待布网络，且不能与优先网络重复')
  payload.guide=nets
 }
 check(Array.isArray(selected)&&selected.length&&new Set(selected).size===selected.length&&
  selected.every(n=>plan.jobs.some(t=>t.net===n))&&(!request||equal(request,payload)),'布线清单含未核实的网络或来自其他工程')
 return payload
}
export function blankPlan(src,data,sch){
 const b=parseBoard(src),s=snapshot(b,data)
 check(!b.shapes.length&&!b.inventory.LINE&&!b.inventory.VIA&&!b.inventory.ARC&&!b.inventory.POUR&&!b.inventory.POURED&&
  !b.inventory.FILL&&!s.lines.length&&s.rats.length,'仅适用已放置、未铺铜且完全未布线的 PCB')
 const audit=schematicCheck(src,data,sch)
 check(!audit.channels.length&&audit.issues.every(i=>
   (i.kind==='PIN_NET'&&i.schematic===i.pcb&&i.source?.length===0)||
   (i.kind==='PROPERTY'&&i.key==='Footprint'&&i.schematic===i.pcb&&!i.source)),'原理图与 PCB 的逻辑连接或器件不一致')
 const connectors=connectorEvidence(b,data,audit)
 const bad=new Set(connectors.failed.map(t=>t.ref))
 const proof=new Map(connectors.ok.flatMap(c=>c.proof.map(p=>[p.id,p])))
 const format=formatData(src,b,data.fmt)
 const groups=new Map()
 for(const r of s.rats){
  if(!groups.has(r.net))groups.set(r.net,[])
  groups.get(r.net).push(r)
 }
 const jobs=[],skipped=[]
 for(const [net,rats] of groups){
  const pads=s.pads.filter(t=>t.net===net),pins=audit.rows.filter(t=>t.pcb===net||t.schematic===net)
  const errors=s.rows.filter(t=>t.net===net)
  const endpoint=(id,xy)=>{
   const p=s.map.get(id),center=proof.get(id)?.center??(p&&pins.find(t=>t.label===p.label)?.points[0]?.xy)
   return p?.net===net&&center&&close(center[0],xy.x)&&close(center[1],xy.y)
  }
  const refs=[...new Set(pads.filter(p=>bad.has(p.ref)).map(t=>t.ref))]
  let reason
  if(refs.length)reason='器件封装待核对 '+refs.map(ref=>ref+' · '+connectors.failed.find(c=>c.ref===ref).reason).join('、')
  else if(!b.nets.has(net)||b.specialNets.has(net))reason='专用网络或工程分组'
  else if(pads.length<2||!pins.every(t=>pads.some(p=>p.label===t.label))||!pads.every(p=>{
   const same=pins.filter(t=>t.label===p.label)
   if(same.length!==1)return false
   const t=same[0],resolved=proof.get(p.id)
   if(resolved)return resolved.label===t.label&&resolved.net===net&&t.schematic===net&&t.pcb===net
   return t.ok&&t.points.length===1&&pads.filter(q=>q.label===p.label).length===1&&
    rounded(p.x,t.points[0].xy[0])&&rounded(p.y,t.points[0].xy[1])&&(t.points[0].layer??12)===p.layer
  }))reason='双网表、层或焊盘位置不一致'
  else if(errors.length!==pads.length||!pads.every(p=>errors.some(t=>equal(t.objs,[p.id])))||
   rats.length!==pads.length-1||!rats.every(r=>endpoint(r.startId,r.start)&&endpoint(r.endId,r.end)&&r.startId!==r.endId))reason='断路记录或飞线端点不完整'
  else{
   const seen=new Set([pads[0].id])
   for(let i=0;i<rats.length;i++)for(const r of rats){
    if(seen.has(r.startId)||seen.has(r.endId)){seen.add(r.startId);seen.add(r.endId)}
   }
   if(seen.size!==pads.length)reason='飞线无法覆盖全部焊盘'
  }
  const row={net,count:rats.length,pins:pads.map(p=>proof.get(p.id)?.barrel?.slot?p.label+' ['+proof.get(p.id).local+']':p.label)}
  if(reason)skipped.push({...row,reason})
  else jobs.push(row)
 }
 check(jobs.length,'没有通过原生端点核对的网络')
 const pairGuide=connectorGuide(b,jobs)
 return {source:b.digest,schematic:sch.digest,folder:sch.folder,jobs,skipped,drc:s.rows.length,opens:s.rats.length,
  ...(pairGuide?{pairGuide}:{}),
  obstacles:machineHoles(b,data),
  format:format.counts.error,unresolved:audit.issues.length,connectors:connectors.ok.map(({extra,...c})=>c),
  pads:s.pads.map(({id,label,x,y,net,layer})=>({label,x,y,net,layer,...(proof.has(id)?{contact:proof.get(id)}:{})})),
  rats:s.rats.map(({net,start,end})=>[net,start.x,start.y,end.x,end.y])}
}

export function adoptTracks(src,saved,selection){
 const b=parseBoard(src),c=parseBoard(saved),nets=new Set(selection)
 check(!b.items.size&&!b.inventory.ARC&&b.uuid===c.uuid&&nets.size&&
  c.shapes.length&&c.shapes.length===c.items.size&&!c.inventory.ARC,'不是同一张空板的直线及通孔结果')
 const used=new Set(b.rows.filter(s=>s.trim()).map(l=>JSON.parse(l.slice(0,l.indexOf('||'))).id))
 const insert=[],original=b.rows.slice()
 for(const t of c.shapes){
  const v=t.value
  check(!used.has(t.id)&&nets.has(t.net)&&b.nets.has(t.net)&&!b.specialNets.has(t.net)&&
   !v.partitionId&&!v.groupId&&!v.locked&&(t.via?v.holeDiameter<v.viaDiameter:
    !b.lockedLayers.has(t.layer)&&b.layers.get(t.layer)===c.layers.get(t.layer)&&
    Math.hypot(t.b[0]-t.a[0],t.b[1]-t.a[1])>1e-6),'候选超出所选网络或存在重复编号、图层或铜线异常 '+t.net)
  used.add(t.id)
  const atom=c.rows[t.index].trimEnd()
  insert.push(atom+(atom.endsWith('|')?'':'|')+(original[b.routeIndex-1]?.endsWith('\r')?'\r':''))
 }
 // The last record of a document often omits the final |. Keep it last.
 original.splice(b.routeIndex,0,...insert)
 const candidate=original.join('\n'),after=parseBoard(candidate)
 check(equal(after.ignored,b.ignored)&&after.shapes.length===insert.length&&after.deleted===b.deleted,'新走线未完整解析')
 return candidate
}

// Diameter readouts can be rounded by the editor. Verify physical dimensions
// independently using every copper layer and the plated through-via drill.
export function blankPlots(b,data){
 const files=readArchive(data.cam,data.net.value.target)
 let active=false,origin
 for(const row of b.rows){
  if(!row.trim())continue
  const sep=row.indexOf('||'),{type}=JSON.parse(row.slice(0,sep))
  if(type!=='DOCHEAD'&&type!=='CANVAS')continue
  const value=JSON.parse(row.slice(sep+2).trim().replace(/\|$/,''))
  if(type==='DOCHEAD')active=value.docType==='PCB'
  else if(active){
   check(!origin&&[value.originX,value.originY].every(Number.isFinite),'PCB 原点不唯一或无效')
   origin=[value.originX,value.originY]
  }
 }
 check(origin,'缺少 PCB 原点')
 const rel=pt=>pt.map((v,i)=>v-origin[i])
 const vias=b.shapes.filter(t=>t.via),drill=files.get('Drill_PTH_Through_Via.DRL')
 const holes=kind=>vias.map(t=>{
  const d=t.value[kind]
  return {id:t.id,xy:rel(t.a),diameter:d,length:d,slot:false}
 })
 matchHoles(drill?drillFile(drill,'PTH_Through_Via'):[],holes('holeDiameter'),'板级通孔')
 let layers=0,tracks=0
 for(const [id,type] of b.layers){
  check(type!=='PLANE','尚不支持负片内电层')
  if(!['TOP','BOTTOM','SIGNAL','INTERNAL'].includes(type))continue
  const file=id===1?'Gerber_TopLayer.GTL':id===2?'Gerber_BottomLayer.GBL':'Gerber_InnerLayer'+(id-14)+'.G'+(id-14)
  const text=files.get(file)
  check(text,'缺少铜层 '+file)
  const stream=plotStream(text).commands
  matchHoles(stream.includes('G04 Via Start*')?viaFlashes(text):[],holes('viaDiameter'),file)
  const expected=b.shapes.filter(t=>!t.via&&t.layer===id).map(t=>({a:rel(t.a),b:rel(t.b),width:2*t.r}))
  tracks+=matchTracks([],stream.includes('G04 Track Start*')?drawnTracks(text):[],expected)
  layers++
 }
 check(layers>=2&&tracks===b.shapes.length-vias.length,'未核实全部走线曝光')
 return {layers,tracks,viaFlashes:layers*vias.length,drills:vias.length}
}

export function verifyBlank(src,data,sch,request,saved,candidate,after){
 const plan=blankPlan(src,data,sch),choice=selectBlank(plan,request),{selected,priority,guide}=choice
 check(candidate===adoptTracks(src,saved,selected),'候选板含新增铜线以外的改动')
 if(guide)verifyGuide(guideSource(src,plan,choice),candidate,guide)
 const b=parseBoard(src),c=parseBoard(candidate),a=snapshot(b,data),z=snapshot(c,after)
 const before=schematicCheck(src,data,sch),end=schematicCheck(candidate,after,sch)
 const evidence=connectorEvidence(c,after,end)
 const required=plan.connectors.filter(q=>q.proof.some(t=>selected.includes(t.net)))
 check(required.every(q=>evidence.ok.some(({extra,...z})=>equal(q,z))),'复检时连接器焊盘、铜面或钻孔证据变化')
 const model={...c,features:c.features.concat(evidence.ok.flatMap(t=>t.extra))}
 check(a.target.parentProjectUuid!==z.target.parentProjectUuid&&equal(before.rows,end.rows)&&equal(before.issues,end.issues)&&
  equal(before.channels,end.channels)&&equal(identity(a.pcb),identity(z.pcb))&&
  equal(identity(data.pair.value.schematic),identity(after.pair.value.schematic))&&
  equal(sortById(a.host),sortById(z.host)),'独立复检发现网络、器件或引脚变化')
 const issues=(s,board,d)=>formatData(s,board,d.fmt).problems.map(({offset,fileLine,recordIndex,...p})=>p)
 check(equal(issues(src,b,data),issues(candidate,c,after)),'出现新的格式问题')
 const lines=c.shapes.filter(t=>!t.via)
 check(z.lines.length===lines.length&&new Set(z.lines.map(t=>t[0])).size===lines.length&&z.lines.every(([id,n,l,x,y,X,Y,w,k])=>{
  const s=c.items.get(id)
  return s&&!s.via&&n===s.net&&l===s.layer&&close(w,2*s.r)&&!k&&
   close(s.a[0],x)&&close(s.a[1],y)&&close(s.b[0],X)&&close(s.b[1],Y)
 }),'原生走线与新增记录不符')
 hostVias(c,after,{embedded:[]},new Set([...new Set([...(priority??[]),...selected])].slice(0,320)))
 const plots=blankPlots(c,after)
 check(equal(plan.obstacles,machineHoles(c,after)),'非金属化钻孔变化')
 const counts=rows=>Object.groupBy(rows,t=>t.net)
 const r=counts(z.rats),d=counts(z.rows),old=counts(a.rows),done=[],remaining=[]
 check(z.rats.every(t=>old[t.net])&&z.rows.every(t=>old[t.net])&&z.rats.length<a.rats.length&&z.rows.length<a.rows.length,
  '未减少断路或出现新的异常网络')
 for(const p of [...plan.jobs,...plan.skipped]){
  const n=p.net,open=r[n]?.length??0,errors=d[n]?.length??0
  if(!selected.includes(n)){
   const prior=rows=>rows.filter(t=>t.net===n).map(t=>JSON.stringify(t.objs??[t.startId,t.endId])).sort()
   check(equal(prior(a.rows),prior(z.rows))&&equal(prior(a.rats),prior(z.rats)),'未选网络的断路记录改变 '+n)
  }else{
   check(open<=p.count&&errors<=old[n].length,'断路增加 '+n)
   if(open||errors){remaining.push(n);continue}
   const g=topology(model,n)
   check(g.parts===1&&!g.ends.length&&g.pads.length===p.pins.length&&g.tracks.length,'原生结果与本地连通性不一致 '+n)
   done.push(n)
  }
 }
 check(done.length,'没有完整布通的所选网络')
 if(guide)check(guide.every(n=>done.includes(n)),'引导网络未完整连接')
 const metrics=priority?.map(net=>{
  const tracks=c.shapes.filter(t=>t.net===net)
  return {net,complete:done.includes(net),vias:tracks.filter(t=>t.via).length,
   lengthMil:+tracks.reduce((sum,t)=>sum+Math.hypot(t.a[0]-t.b[0],t.a[1]-t.b[1]),0).toFixed(5)}
 })
 return {status:'HOLD',type:'route-blank',source:b.digest,hash:c.digest,selected,done,remaining,
  drc:[a.rows.length,z.rows.length],opens:[a.rats.length,z.rats.length],ratlines:z.rats.length,
  lines:lines.length,vias:c.shapes.length-lines.length,pins:z.pads.length,unresolved:end.issues.length,plots,
  ...(priority?{priority:metrics}:{}),
  ...(guide?{guide}:{}),
  ...(required.length?{nearestHoleMil:nearestDrill(c,plan.obstacles),connectors:required.map(t=>({ref:t.ref,verified:t.proof.length,recovered:t.proof.filter(p=>p.recovered).length,
   slots:t.proof.filter(p=>p.barrel?.slot).length,inherited:t.inherited})),warning:'请复核继承的格式和封装提示。物理连通不代表电源、回流或差分信号合格，不能直接投产。'}:
   {warning:'仍须复核未布网络、继承的格式提示、封装和电气性能。不可直接投产。'})}
}

export function blankPage(plan,candidate,verified){
 const board=candidate?parseBoard(candidate):null
 const tracks=board?board.shapes.map(t=>[t.net,t.layer,...t.a,...t.b,t.r*2]):[]
 const paths=board&&verified?routedPaths(board,plan,verified.done):[]
 const comparison=branchComparison(plan.pairGuide,paths)
 const payload=JSON.stringify({...plan,tracks,paths,verified,comparison}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./blank.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload)
}
