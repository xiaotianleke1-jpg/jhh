// Search intact straight sections on the same net. No cross-net length
// borrowing, inferred timing budget or implicit change to an approved route.
import {offsetGoals,offsetSites,offsetCheck,excludeSites} from './offset.mjs'
import {readFileSync} from 'node:fs'
import {isDeepStrictEqual as eq} from 'node:util'
import {memoryInspection,clearanceRules,sameTrack,searchWindows} from './memory.mjs'
import {checkReplacements,rejoin} from './clearance.mjs'
import {topology,parseBoard,sha} from '../skills/routemind/scripts/copper.mjs'
import {boardRules} from '../skills/routemind/scripts/terminals.mjs'
import {laneMap,laneNets,laneAudit} from '../skills/routemind/scripts/lanes.mjs'
import {requireOrdinary,nativeBus} from '../skills/routemind/scripts/bus.mjs'
import {gap} from '../skills/routemind/scripts/escape.mjs'

const check=(v,m)=>{if(!v)throw Error(m)}
const round=n=>+n.toFixed(6)
const length=t=>Math.hypot(t.a[0]-t.b[0],t.a[1]-t.b[1])
const line=t=>({a:t.a,b:t.b,width:t.r*2})
const pathOf=j=>j.copper.map(line)
const inner=t=>t.type==='LINE'&&t.layer>=15&&!t.via

// Never split into the middle of an existing segment or cut past a T.
export function straightWindows(graph,net,layer){
 const {tracks,pads}=graph,sites=[]
 for(const t of tracks){
  if(!inner(t)||t.layer!==layer||t.net!==net||length(t)<32||t.value.locked!==false||
   t.value.groupId||t.value.partitionId||t.value.ruleName)continue
  const dx=t.b[0]-t.a[0],dy=t.b[1]-t.a[1]
  if(dx&&dy&&Math.abs(Math.abs(dx)-Math.abs(dy))>1e-7)continue
  const tips=[t.a,t.b].map(p=>{
   const found=tracks.filter(s=>s!==t&&inner(s)&&s.layer===layer&&s.r===t.r&&(eq(p,s.a)||eq(p,s.b)))
   if(found.length!==1)return
   const q=found[0],side=eq(q.a,p)?'a':'b'
   return {id:q.id,side,at:p,width:2*q.r,layer,locked:q.value.locked}
  })
  const [from,to]=tips
  if(!from||!to||from.id===to.id||tracks.some(s=>s!==t&&s.id!==from.id&&s.id!==to.id&&
    (s.via||s.layer===layer)&&gap(t,s)<=1e-7))continue
  sites.push({net,layer,old:[t],span:length(t),pads,seed:tracks.filter(s=>s!==t),
   breaks:[{from,to,layer,width:2*t.r}]})
 }
 return sites.sort((a,b)=>b.span-a.span||a.old[0].id.localeCompare(b.old[0].id))
}

export function targets(request,template,allowed){
 const {targets,skip}=request??{}
 check(eq(request,{...template,targets,skip})&&Array.isArray(targets)&&targets.length>0&&targets.length<=32&&
  Array.isArray(skip)&&skip.length<=128&&new Set(skip).size===skip.length&&
  skip.every(id=>typeof id==='string'&&id.length>0&&id.length<=128),'请使用同一板图、图纸和分组的补长请求，最多 32 条')
 const extras=new Map()
 for(const row of targets){
  const n=row?.[0],total=row?.[1]
  check(Array.isArray(row)&&row.length===2&&allowed.has(n)&&!extras.has(n)&&Number.isFinite(total)&&
   round(total)===total,'无效或重复的补长目标 '+n)
  const more=round(total-allowed.get(n))
  check(more>=1&&more<=200,'目标总长需比当前长 1 至 200 mil '+n)
  extras.set(n,more)
 }
 return extras
}

export function lengthInputs(audit,sheetHash,previous){
 const template={action:'plan-lengths',sha256:audit.source,schematicHash:sheetHash,mapping:audit.mapping,targets:[],skip:[]}
 if(previous)check(previous.hash===audit.source&&previous.schematic===sheetHash,'复检记录与当前工程不符')
 const old=new Map(previous?.repairs?.map(t=>[t.net,round(t.after-t.delta)]))
 const rows=audit.groups.flatMap(g=>g.members.slice(0,8).map(t=>({
  net:t.net,lane:g.id,layer:t.layer,from:t.from+'.'+t.pin,to:t.to+'.'+t.dest,
  strobe:g.assignment,before:t.lengthMil,former:old.get(t.net),offset:g.offsetMil,
  reference:g.members.length===10?(g.members[8].lengthMil+g.members[9].lengthMil)/2:undefined
 })))
 return {template,rows}
}

// Search individual candidates first. Jointly test the entire proposed
// set. If an occupied corridor blocks it, try changing one or more sites.
export function firstCollision(paths,clearance){
 for(let i=0;i<paths.length;i++)for(let j=i+1;j<paths.length;j++){
  const a=paths[i],b=paths[j]
  if(a.layer===b.layer&&a.copper.some(s=>b.copper.some(t=>gap(s,t)<clearance-1e-7)))return [i,j]
 }
}

export function selectSites(groups,attempt,limit=160,collision,names){
 let tests=0
 const options=groups.map(sites=>({sites,next:0,ok:[]}))
 function test(jobs){
  check(++tests<=limit,'已到本轮选段试算上限，缩小本批网络范围后再试')
  return attempt(jobs)
 }
 function get(i,rank){
  const opt=options[i]
  while(opt.ok.length<=rank&&opt.next<opt.sites.length){
   const j=opt.sites[opt.next++]
   if(test([j]))opt.ok.push(j)
  }
  return opt.ok[rank]
 }
 // In preview mode collect all individually blocked nets. Never return
 // partial jobs or an approval. A smaller batch requires a new request.
 const blocked=[],ready=[]
 const start=groups.map((sites,i)=>{
  if(get(i,0))ready.push(names?.[i])
  else{
   check(names,'未找到可行直段，请核对目标或排除项 '+(sites[0]?.net??''))
   blocked.push({net:names[i],tried:sites.length})
  }
  return 0
 })
 if(blocked.length)return {issues:{blocked,ready,tests}}
 const queue=[start],seen=new Set([start.join(',')])
 for(let k=0;k<queue.length;k++){
  const ranks=queue[k],jobs=ranks.map((v,i)=>get(i,v))
  if(jobs.some(v=>!v))continue
  // With the two conflicting paths fixed, changing only unrelated jobs
  // cannot make this combination feasible. Explore both sides of the pair.
  const clash=collision?.(jobs)
  const solved=clash?null:test(jobs)
  if(clash)check(++tests<=limit,'达到联合选段上限')
  if(solved)return {jobs,solved,tests}
  for(const i of clash??ranks.keys()){
   const next=ranks.slice()
   next[i]++
   const key=next.join(',')
   if(next[i]<groups[i].length&&!seen.has(key)){seen.add(key);queue.push(next)}
  }
 }
 if(names)return {issues:{blocked,ready,tests}}
 throw Error('各目标无法同时完成，请修改补长量或排除项')
}

export function lengthPlan(exe,src,data,sch,command){
 const original=memoryInspection(src,data,sch),{proof,b,link,cam}=original
 const map=laneMap(src),audit=laneAudit(src,data,map),all=laneNets(map)
 const lengths=nativeBus(b,proof.state.target,data.bus,all)
 const {template,rows}=lengthInputs(audit,sch.digest)
 const approved=command?.action==='tune-lengths'
 const request=approved?command.plan:command
 const band=Object.hasOwn(request??{},'bands')?offsetGoals(request,template,rows):null
 const extras=band?.goals??targets(request,template,new Map(rows.map(t=>[t.net,lengths.get(t.net)])))
 const idx=boardRules(b),memory=clearanceRules(idx),baseline=proof.errors
 check(!proof.rats.length&&baseline.every(e=>['Netlist Error','Clearance Error in the same footprint'].includes(e.errorType)&&
  !extras.has(e.net)),'只能对已连通、没有其他布线故障的板图选段')
 const native=new Map(data.lines.value.shapes.map(v=>[v[0],v]))
 const widths=Object.values(proof.netlist.designRule.trackPhysics).filter(t=>t.isDefault)
 check(widths.length===1&&widths[0].unit==='mil','缺少唯一的线宽规则')
 const settings=widths[0].strokeValue
 const skip=new Set(request.skip),excluded=[]
 const order=all.filter(n=>extras.has(n))
 if(band&&!order.length){
  check(!approved&&!skip.size,'没有需要调整的网络')
  return {template,rows,retry:{bands:request.bands,targets:[],pairs:[],excluded:[],blocked:[],ready:[],tests:0,met:true}}
 }
 const groups=order.map(n=>{
  const t=rows.find(t=>t.net===n),g=topology(b,n),{layer}=t
  requireOrdinary(proof,idx,n)
  check(!b.lockedLayers.has(layer)&&g.parts===1&&!g.ends.length&&g.pads.length===2&&
   g.tracks.filter(s=>s.via).length===1&&g.tracks.every(s=>s.via||sameTrack(native.get(s.id),s))&&
   !link.mismatch.includes(n)&&!link.differences.some(d=>[d.pcb,d.sch].includes(n)||
    [t.from,t.to].includes(d.ref+'.'+d.num)),'布线、引脚或原生数据不完整 '+n)
  const rule=settings[layer]
  const sites=(band?offsetSites(g,t,extras.get(n),straightWindows):straightWindows(g,n,layer)).filter(j=>j.breaks[0].width>=Math.max(rule.min,3)&&j.breaks[0].width<=rule.max)
  const eligible=band?g.tracks.filter(s=>inner(s)&&s.layer===layer):sites.map(j=>j.old[0])
  for(const t of eligible)if(skip.has(t.id))excluded.push([n,t.id])
  const available=excludeSites(sites,skip)
  if(approved)check(available.length,'该网络没有可替换的普通内层直段 '+n)
  return available
 })
 for(const [,k] of excluded)skip.delete(k)
 check(!skip.size,'排除的线段不在所选网络内')
 const fixed=!approved||command.method==='fixed'
 check(!band||fixed,'分组调整必须逐线确认路径')
 const saved=new Map(),clashes=new Set()
 const collision=jobs=>{
  const hit=firstCollision(jobs.map(j=>saved.get(j)),memory.clearance)
  if(hit)clashes.add(JSON.stringify(hit.map(i=>jobs[i].net)))
  return hit
 }
 const attempt=jobs=>{
  const remove=new Set(jobs.flatMap(j=>j.old.map(t=>t.id))),layers=[1,...new Set(jobs.map(j=>j.layer))]
  const rules=layers.slice(1).map(layer=>settings[layer])
  const rule={stroMin:Math.min(...rules.map(r=>r.min)),stroMax:Math.max(...rules.map(r=>r.max))}
  const proxy={...b,shapes:b.shapes.filter(s=>!remove.has(s.id))}
  const c={b:proxy,jobs,layers,widthList:[4],guards:[],rule,memory,diameter:18,hole:10}
  const plans=fixed&&jobs.length>1?new Map(jobs.map(j=>{
   const p=saved.get(j).copper
   return [j.net,[p[0].a,...p.map(t=>t.b)]]
  })):jobs[0].fixedPath?new Map([[jobs[0].net,jobs[0].fixedPath]]):undefined
  const amounts=band?new Map(jobs.filter(j=>j.extension>0).map(j=>[j.net,j.extension])):extras
  const result=searchWindows(exe,c,amounts,[],plans)
  if(result.paths&&jobs.length===1)saved.set(jobs[0],result.paths[0])
  return result.paths?result:null
 }
 const {jobs,solved,tests,issues}=selectSites(groups,attempt,160,fixed?collision:undefined,approved?undefined:order)
 if(issues)return {template,rows,retry:{...issues,bands:request.bands,targets:request.targets,excluded,pairs:[...clashes].map(s=>JSON.parse(s))}}
 const changes=jobs.map((j,i)=>{
  const t=j.old[0],cut=j.breaks[0]
  return {net:j.net,id:t.id,...(band?{remove:j.old.map(s=>s.id)}:{}),from:cut.from.id,to:cut.to.id,copper:pathOf(solved.paths[i])}
 })
 const approval={action:'tune-lengths',sha256:b.digest,plan:request,changes,...(fixed?{method:'fixed'}:{})}
 if(approved)check(eq(approval,command),'直段、目标或求解路线变化，请重新预览')
 const removed=new Set(jobs.flatMap(j=>j.old.map(t=>t.index)))
 const cut=b.rows.map((l,i)=>removed.has(i)?l.slice(0,l.indexOf('||'))+'|||':l).join('\n')
 const opened=parseBoard(cut)
 check(opened.shapes.length===b.shapes.length-removed.size,'开窗记录数量不符')
 const records=jobs.map((j,i)=>{
  const t=j.old[0],{net,layer}=t
  const g=topology(opened,net),{from,to,copper}=changes[i]
  check(g.parts===2&&g.ends.length===2&&eq(g.ends.map(([id])=>id).sort(),[from,to].sort()),
   '实际走线断点不符合计划 '+net)
  const item=rows.find(r=>r.net===net)
  const spec=band?.goals.get(net)
  const extra=band?round(j.extension-(j.saving??0)):extras.get(net)
  const target=round(lengths.get(net)+extra)
  if(spec)check(Math.abs(target-spec.target)<spec.tolerance,'方案不满足组内目标')
  const points=[...j.old,...copper].flatMap(t=>[t.a,t.b])
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),pad=35
  const nearby=b.shapes.filter(s=>!j.old.includes(s)&&(s.via||s.layer===layer)&&s.left<Math.max(...xs)+pad&&
   s.right>Math.min(...xs)-pad&&s.low<Math.max(...ys)+pad&&s.high>Math.min(...ys)-pad)
  return {...item,target,layer,remove:j.old.map(s=>s.id),tips:[j.breaks[0].from.at,j.breaks[0].to.at],
   removedMil:j.removed??j.span,old:line(t),copper,extra,
   ...(band?{prior:j.old.map(line),extension:j.extension,spec}:{}),rank:groups[i].indexOf(j)+1,locations:groups[i].length,
   nearby:nearby.map(s=>({...line(s),same:s.net===net,locked:s.value.locked,replaced:removed.has(s.index)}))}
 })
 const summary={count:records.length,tests,...(band?{shorter:records.filter(t=>t.extra<0).length,removed:removed.size,
  constraints:request.bands,untouched:band.members.size-records.length}:{}),...(fixed?{conflictingPairs:clashes.size}:{}),changedSite:records.filter(r=>r.rank>1).length,
  added:changes.reduce((sum,c)=>sum+c.copper.length,0),locked:b.shapes.filter(t=>t.value.locked).length,
  bridges:cam.report.cases.filter(t=>t.kind==='BRIDGE_REVIEW').length}
 return {approval,template,cut,original,all,baseline,lengths,records,summary,rows,band}
}

export function realizeLengths(exe,plan,data,opened,sch,command){
 check(eq(command,plan.approval),'需要同一组确认后的目标和线段')
 const extensions=plan.records.map(t=>[t.net,t.extension??t.extra]).filter(([,n])=>n>0)
 const directions=new Map(command.changes.map(t=>[t.net,t.from]))
 const input={action:'memory-gaps',sha256:sha(plan.cut),schematicHash:sch.digest,zones:[],extensions}
 const plans=command.method==='fixed'?new Map(command.changes.map(({net,copper})=>
  [net,[copper[0].a,...copper.map(t=>t.b)]])):undefined
 const stage=rejoin(exe,plan,data,opened,sch,input,directions,plans)
 check(eq(stage.paths.map(pathOf),command.changes.map(t=>t.copper)),'实测断点重算后与确认方案不同')
 // Limit any provisional fill checks to IDs generated for these exact
 // confirmed paths. The post-repour and reopen gates always use all rows.
 if(plans){
  const b=parseBoard(stage.candidate)
  stage.lengthTracks=new Map(stage.ids.map(id=>{
   const t=b.items.get(id)
   check(t?.type==='LINE'&&t.layer>=15&&plans.has(t.net),'非补长线段')
   return [id,t.layer]
  }))
 }
 return stage
}

export function lengthVerify(plan,stage,opened,sch,trial,saved,raw,isolated,last){
 const {verified:v,audit}=checkReplacements(plan,stage,opened,sch,trial,saved,raw,isolated,last,
  (t,tracks,b,after)=>{
   check(eq(tracks.map(line),t.copper)&&t.remove.every(id=>!b.items.has(id))&&Math.abs(t.target-after)<=.003,
    '实际线长、图元或路线与已确认请求不符 '+t.net)
   return {target:t.target,error:round(after-t.target)}
  })
 const limits=plan.band?offsetCheck(plan.band.members,plan.rows,lengthInputs(audit,sch.digest).rows):null
 const errors=v.repairs.map(t=>Math.abs(t.error))
 return {verified:{...v,engine:'jhh-lengths-v1',...(limits?{limits}:{}),selection:plan.summary,maxError:Math.max(...errors),
  warning:'仅复核平面走线几何及长度。原有图纸差异和 DRC 仍需处理，时序、阻抗与回流待验证。'},audit}
}

export function lengthPage(input,v){
 const {template,rows,records,approval,summary,retry}=input
 const payload=JSON.stringify({template,rows,records,approval,summary,retry,verified:v}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./lengths.html',import.meta.url),'utf8').replace('/*LENGTHS*/',()=>payload)
}
