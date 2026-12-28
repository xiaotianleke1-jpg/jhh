import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {parseBoard,sha,lineDistance} from './copper.mjs'
import {inspected,stableFindings,formatData} from './legacy.mjs'
import {drawnTracks} from './terminal-plots.mjs'
import {plotStream,fileDigests,redundantTrackMoves} from './cam-files.mjs'
import {orderedPourStrokes} from './tie-plots.mjs'
import {topEvidence} from './board-evidence.mjs'
import {verifiedCopperSnapshot,padBound} from './stitch-spacing.mjs'
import {schematicCheck} from './schematic.mjs'
import {isolatePours} from './pair-pours.mjs'
import {localBoundary} from './end-boundary.mjs'
const check=(ok,m)=>{if(!ok)throw Error(m)}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const near=(a,b)=>Number.isFinite(a)&&Math.abs(a-b)<.001
const r=n=>+n.toFixed(6)
const sameTab=(a,b)=>['tabId','uuid','parentProjectUuid','documentType'].every(k=>a?.[k]&&a[k]===b?.[k])
const otherNet=({projectId,...rest})=>rest
const sorted=items=>items.toSorted((a,b)=>a.id.localeCompare(b.id,'en'))
const pairLengths=(s,data)=>{
 const target=data.net.value.target,resp=data.lengths
 check(resp?.ok&&sameTab(target,resp.value?.target)&&Array.isArray(resp.value.pairs),'缺少同页差分线长')
 const map=new Map(),pairs=data.net.value.netlist.differentialPair
 for(const g of resp.value.pairs){
  const pair=pairs[g.name]
  check(!map.has(g.name)&&pair?.name===g.name&&eq(g.legs.map(t=>t.net),[pair.positiveNet,pair.negativeNet])&&
   g.legs.every(t=>Number.isFinite(t.lengthMil)&&t.lengthMil>=0),'差分对或长度不一致')
  map.set(g.name,g)
 }
 check(map.size===Object.keys(pairs).length,'原生差分清单不完整')
 return map
}
function pairFor(s,data,line){
 const name=s.b.nets.get(line.net)?.differentialName
 const pair=pairLengths(s,data).get(name)
 check(pair&&pair.legs[0].net!==pair.legs[1].net&&pair.legs.some(t=>t.net===line.net),'没有唯一的差分对')
 const legs=pair.legs.map((t,i)=>{
  const meta=s.b.nets.get(t.net)
  const length=s.b.shapes.filter(q=>!q.via&&q.net===t.net).reduce((sum,v)=>sum+dist(v.a,v.b),0)
  check(meta?.differentialName===name&&meta.isPositiveNet===!i&&!meta.equalLengthGroupName&&near(t.lengthMil,length),'差分标识、等长约束或原生线长不符')
  return {...t,positive:!i}
 })
 const difference=legs.find(t=>t.net===line.net).lengthMil-legs.find(t=>t.net!==line.net).lengthMil
 return {name,legs,difference:r(difference),flagConflict:/_N$/i.test(legs[0].net)||/_P$/i.test(legs[1].net)}
}
// Keep the entire via annulus inside the round trace cap. Only shorten a
// straight terminal, never narrow it, move its hole or extend any copper.
export function endChoices({end,other,own,pad,via,half,rule,difference}){
 check([half,rule,difference,via.r,own.w,own.h,pad.w,pad.h].every(n=>Number.isFinite(n)&&n>0)&&
  own.kind==='RECT'&&pad.kind==='RECT'&&eq(end,via.a),'需要较长差分线、正交焊盘和同心线端过孔')
 const axis=end.findIndex((x,i)=>x!==other[i]),cross=1-axis
 check(axis>=0&&other[cross]===end[cross]&&dist(end,other)>half*2,'只支持轴向直线端部')
 const dir=Math.sign(other[axis]-end[axis]),size=(p,i)=>(i?p.h:p.w)/2
 const dx=(pad.xy[axis]-end[axis])*(-dir),before=dx-size(pad,axis)-half
 check(Math.abs(pad.xy[cross]-end[cross])<size(pad,cross)-.1&&dx>0&&before>0&&before<rule,'报错不在圆形线端的正对面')
 const inside=q=>q.every((x,i)=>Math.abs(x-own.xy[i])<size(own,i)-.05)
 check(inside(end),'线端不在本焊盘内部')
 const trials=[]
 for(let i=1;i<=200;i++){
  const trim=i/100,after=r(before+trim),skew=r(Math.abs(difference-trim))
  if(after<rule+.2||skew>difference||half-via.r-trim<.25)continue
  const to=end.map((x,j)=>j===axis?r(x+trim*dir):x)
  if(!inside(to))continue
  trials.push({trim,to,after,skew,cover:r(half-via.r-trim)})
 }
 check(trials.length,'无法同时保留过孔覆盖、间距余量和差分线长差')
 return {before:r(before),trials}
}
function verifyTrace(s,data,id){
 const item=s.b.items.get(id),lines=data.lines?.value
 check(item?.type==='LINE'&&item.layer===1&&item.net&&item.value.locked===true&&
  !item.value.groupId&&!item.value.partitionId&&data.lines.ok&&lines.source===s.b.digest&&
  sameTab(lines.target,data.net.value.target)&&!lines.absent.length&&lines.shapes.length===s.b.inventory.LINE&&
  !s.b.inventory.ARC,'需要顶层未分组的锁定直线和完整走线报告')
 const hits=lines.shapes.filter(t=>t[0]===id)
 check(hits.length===1&&eq(hits[0],[id,item.net,1,...item.a,...item.b,2*item.r,true]),'未能核实原生端点和锁定标志')
 return item
}
function plotted(s,line){
 const tracks=drawnTracks(s.layers.get(1))
 const rel=p=>p.map((n,i)=>n-s.origin[i]),start=rel(line.a),end=rel(line.b)
 const match=(pt,xy)=>dist(pt,xy.map(n=>n/2540))<.001
 const found=tracks.filter(t=>near(t.tool/.0254,line.r*2)&&!t.arc&&
  (match(start,t.at)&&match(end,t.to)||match(start,t.to)&&match(end,t.at)))
 check(found.length===1&&tracks.length===s.b.shapes.filter(t=>t.layer===1&&t.type==='LINE').length,'顶层光绘中对应走线不唯一')
 const t=found[0],pts=[t.at,t.to].map(a=>a.map(n=>n/2540))
 return {others:tracks.filter(q=>q!==t).map(t=>JSON.stringify(t)).sort(),pts,r:t.tool/.0254/2}
}
function camGap(plot,pad){
 const f=pad.flash
 const ax=plot.pts[0][0]!==plot.pts[1][0]?0:1
 const d=Math.min(...plot.pts.map(t=>Math.abs(t[ax]-f.xy[ax])))
 return r(d-(ax?f.h:f.w)/2-plot.r)
}
function ruleRead(index,row,line,pad){
 const d=row.explanation?.errData
 const list=index.rules.filter(t=>t.key[1]==='SAFE'&&t.key[2]===row.ruleName)
 const ctx=list[0]?.ruleContext
 const rules=ctx?.safeSpacing?.filter(t=>t.layerId===1)
 const rule=rules?.[0]?.content?.[0]?.[0]
 check(list.length===1&&list[0].ruleState==='DEFAULT'&&ctx.unit==='mil'&&ctx.isForAll==='ALL'&&rules.length===1&&rules[0].isOpen&&
   row.errorType==='Clearance Error'&&row.errorObjType==='SMD Pad to Track'&&eq(row.objs,[line.id,pad.id])&&
   d?.errorType==='Safe Spacing'&&d.name===row.ruleName&&eq(d.layerIds,[1])&&d.obj1===line.id&&d.obj1Type==='Track'&&
   d.obj2===pad.id&&d.obj2Type==='SMD Pad'&&near(d.clearance*10,rule),'规则、层或物理目标不符')
 return rule
}
function planOne(s,data,ev,row,scan){
 const [id,padId]=row.objs,trace=verifyTrace(s,data,id),pair=pairFor(s,data,trace)
 const components=data.pads.value.components.filter(c=>c.pads.some(t=>t.id===padId))
 check(components.length===1&&components[0].pads.length===2,'需要唯一双焊盘器件')
 const part=components[0],pads=part.pads.map(t=>ev.pad(part,t)),pad=pads.find(t=>t.id===padId),own=pads.find(t=>t.id!==padId)
 check(own.net===trace.net&&pad.net&&pad.net!==trace.net&&own.num!==pad.num,'同网焊盘及相邻异网焊盘不匹配')
 const pages=scan.rows.filter(t=>t.ref===part.ref)
 check(pages.length===2&&pages.every(t=>t.pages.length&&t.schematic===t.pcb&&!t.channel),'引脚或页关联不一致')
 const vs=s.vias.filter(v=>eq(v.a,trace.a)||eq(v.a,trace.b))
 check(vs.length===1&&vs[0].net===own.net&&vs[0].value.viaType==='NORMAL'&&!vs[0].value.ruleName&&
  !vs[0].value.unusedInnerLayers?.length&&vs[0].value.holeDiameter<vs[0].r*2,'缺少唯一同网贯通孔')
 const via=vs[0],start=eq(trace.a,via.a),end=via.a,other=start?trace.b:trace.a
 check(!s.rows.some(t=>t!==row&&t.objs.some(o=>[via.id,trace.id,padId,own.id].includes(o))),'涉及其他违规')
 const rule=ruleRead(ev.index,row,trace,pad)
 const coverage=endChoices({end,other,own,pad,via,half:trace.r,rule,difference:pair.difference})
 const gap=camGap(plotted(s,trace),pad)
 check(near(coverage.before,row.explanation.errData.minDistance*10)&&near(gap,coverage.before),'原生 DRC、板图和顶层光绘间距不一致')
 const others=s.b.shapes.filter(t=>t!==trace&&t!==via&&(t.layer===1||t.via))
 check(!others.some(t=>lineDistance(end,end,t.a,t.b)<trace.r+t.r+.1),'线端还有其他图元接触')
 const margin=trace.r+.1
 const center=end.map((n,i)=>n-s.origin[i])
 const touches=h=>dist(h.xy,center)<h.length/2+margin
 const through=s.holes.filter(touches)
 check(!s.np.some(touches)&&through.length===1&&!through[0].slot&&near(through[0].diameter,via.value.holeDiameter)&&
  dist(through[0].xy,center)<.001,'钻孔文件的线端位置还有其他孔')
 check(!s.b.guards.some(g=>g.left<end[0]+margin&&g.right>end[0]-margin&&g.low<end[1]+margin&&g.high>end[1]-margin),
  '线端邻近固定铜面、禁布区或额外焊盘')
 for(const t of s.pads){
  if(t.id===pad.id||t.id===own.id||![1,12].includes(t.layer))continue
  const bound=padBound(t)
  check(dist(bound.pos,end)>bound.r+margin,'线端还涉及其他焊盘')
 }
 const anchors=s.b.shapes.filter(t=>t.type==='LINE'&&t.net===trace.net&&t.layer!==1&&(eq(t.a,end)||eq(t.b,end)))
 check(anchors.length,'未定位过孔另一层走线')
 const entry={id,ref:part.ref,pages:pages[0].pages,net:trace.net,width:trace.r*2,own,pad,rule,start,end,other,
  via:{id:via.id,diameter:2*via.r,hole:via.value.holeDiameter,locked:via.value.locked},related:anchors.map(t=>[t.id,t.layer]),
  pair,before:coverage.before,plottedGap:gap,trials:coverage.trials}
 return {...entry,digest:sha(JSON.stringify(entry))}
}
export function trackEndPlan(src,data,sch){
 const scan=schematicCheck(src,data,sch),s=verifiedCopperSnapshot(parseBoard(src),data),ev=topEvidence(s,data)
 const rows=s.rows.filter(row=>row.errorObjType==='SMD Pad to Track')
 const sites=[],blocked=[]
 for(const row of rows){
  try{sites.push(planOne(s,data,ev,row,scan))}catch(err){blocked.push({id:row.objs[0],reason:err.message})}
 }
 return {sha256:s.b.digest,sheets:sch.digest,count:s.rows.length,sites,blocked}
}
export function endTicket(plan,key,trim){
 const site=plan.sites.find(t=>t.id===key)
 check(site&&site.trials.some(t=>t.trim===trim),'无此走线或调整量')
 return {action:'review-track-end',sha256:plan.sha256,sheets:plan.sheets,id:site.id,digest:site.digest,trim,
  confirmLockedEnd:true,acceptPairReview:true}
}
export function chooseEnd(src,plan,req){
 check(plan.sha256===sha(src)&&req&&eq(req,endTicket(plan,req.id,req.trim)),'需确认锁定走线、图纸和差分对')
 const site=plan.sites.find(t=>t.id===req.id),choice=site.trials.find(t=>t.trim===req.trim)
 const b=parseBoard(src),line=b.items.get(req.id),value={...line.value},row=b.rows[line.index]
 check(line.type==='LINE'&&line.value.locked&&line.net===site.net&&eq(site.start?line.a:line.b,site.end),'原始线端已变动')
 const prefix=site.start?'start':'end'
 value[prefix+'X']=choice.to[0]
 value[prefix+'Y']=choice.to[1]
 const replacement=row.slice(0,row.indexOf('||')+2)+JSON.stringify(value)+'|'+(row.endsWith('\r')?'\r':'')
 b.rows[line.index]=replacement
 return {candidate:b.rows.join('\n'),site,choice}
}

function fixedCopper(text,top){
 const commands=redundantTrackMoves(plotStream(text).commands).replace(/^G04 EasyEDA Pro v[\w.]+, \d{4}-\d\d-\d\d \d\d:\d\d:\d\d\*$/gm,'')
 const lines=commands.split('\n').filter(Boolean)
 if(top){
  const a=lines.indexOf('G04 Track Start*'),b=lines.indexOf('G04 Track End*')
  check(a>=0&&b>a&&lines.lastIndexOf('G04 Track Start*')===a&&lines.lastIndexOf('G04 Track End*')===b,'顶层走线曝光段有歧义')
  lines.splice(a+1,b-a-1)
 }
 // Compare the whole plot outside of the reviewed top-layer strokes.
 // Only independent absolute line triplets at the end of positive pours
 // may be shuffled when re-exporting an otherwise identical region.
 check(!commands.includes('%LP'),'不支持极性切换')
 const normalized=lines.map(l=>l.startsWith('SELECT C,')?l.slice(7):l)
 return orderedPourStrokes(normalized)
}
// A difference always blocks the trial. Only describe endpoint shifts when
// there is a one-to-one match of absolute draw instructions in the pour.
export function copperDifference(left,right,origin){
 if(eq(left,right))return null
 const unknown={kind:'other',commands:[left.length,right.length]}
 if(left.length!==right.length)return unknown
 const start=left.indexOf('G04 Copper Start*'),end=left.indexOf('G04 Copper End*')
 if(start<0||end<=start||left.lastIndexOf(left[start])!==start||left.lastIndexOf(left[end])!==end)return unknown
 const draw=/^G0([123])X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D01\*$/
 const changes=[]
 for(let i=0;i<left.length;i++){
  if(left[i]===right[i])continue
  if(i<=start||i>=end||changes.length>=32)return unknown
  const a=draw.exec(left[i]),b=draw.exec(right[i])
  if(!a||!b||a[1]!==b[1]||[a,b].some(t=>(t[1]==='1')!==(t[4]===undefined)))return unknown
  const xy=t=>[+t[2],+t[3]]
  changes.push({instruction:i+1,arc:a[1]!=='1',shiftMicrons:r(dist(xy(a),xy(b))*.01),
   fromEndMil:r(dist(xy(a).map(n=>n/2540),origin)),before:a[0],after:b[0]})
 }
 return {kind:'pour',count:changes.length,arcs:changes.filter(t=>t.arc).length,
  maxEndpointMicrons:Math.max(...changes.map(t=>t.shiftMicrons)),changes}
}
export function verifyEnd(src,data,sch,request,saved,raw,isolated,last){
 const plan=trackEndPlan(src,data,sch)
 const {candidate,site,choice}=chooseEnd(src,plan,request)
 const cache=isolatePours(candidate,saved,raw,true,true,true)
 check(cache.candidate===isolated,'提交的走线或重铺缓存与重开板图不一致')
 const a=verifiedCopperSnapshot(parseBoard(src),data),z=verifiedCopperSnapshot(parseBoard(isolated),last)
 const x=verifyTrace(a,data,site.id),y=verifyTrace(z,last,site.id)
 const {target,before,after}=raw.value
 const sessions=[data.net.value.target,target,last.net.value.target].map(t=>t.parentProjectUuid)
 check(sessions.every(Boolean)&&new Set(sessions).size===3,'需要原板、重铺和重开三个独立会话')
 const expected=a.rows.filter(t=>!(t.errorObjType==='SMD Pad to Track'&&eq(t.objs,[site.id,site.pad.id])))
 check(expected.length+1===a.rows.length,'目标间距报错不唯一')
 for(const stage of [before,after]){
  const s=inspected({ok:true,value:{action:'inspect',target,before:stage}},target)
  check(!s.rats.length&&eq(stableFindings(s.rows),stableFindings(expected)),'重铺前后仍有目标报错或其他检查变化')
 }
 check(!z.rats.length&&eq(stableFindings(z.rows),stableFindings(expected)),'独立重开报错清单不符')
 const scan=(src,d)=>{
  const {project,...rest}=schematicCheck(src,d,sch)
  return rest
 }
 check(eq(scan(src,data),scan(isolated,last))&&eq(otherNet(data.pair.value.schematic),otherNet(last.pair.value.schematic))&&
  eq(otherNet(data.pair.value.pcb),otherNet(last.pair.value.pcb)),'逻辑引脚、器件、焊盘或电气网络变化')
 const format=(s,d,text)=>formatData(text,s.b,d.fmt).problems.map(({offset,...t})=>t)
 const fmt=format(a,data,src)
 check(eq(fmt,format(z,last,isolated)),'格式检查变化')
 check(eq(a.origin,z.origin)&&eq(sorted(a.pads),sorted(z.pads))&&eq(a.vias.map(v=>v.value),z.vias.map(v=>v.value))&&
  eq(data.lines.value.shapes.filter(t=>t[0]!==site.id),last.lines.value.shapes.filter(t=>t[0]!==site.id)),'其他走线、过孔、焊盘或图纸原点变化')
 const lpair=pairLengths(a,data),rpair=pairLengths(z,last)
 const right=pairFor(z,last,y)
 check(rpair.size===lpair.size&&right.name===site.pair.name&&r(Math.abs(right.difference))===choice.skew,'复检差分线长与预期不符')
 for(const [name,g] of lpair){
  const f=rpair.get(name)
  check(f&&eq({...g,legs:g.legs.map(t=>t.net===x.net?{...t,lengthMil:r(t.lengthMil-choice.trim)}:t)},f),'其他差分对、极性或长度发生变化 '+name)
 }
 const leftPlot=plotted(a,x),rightPlot=plotted(z,y)
 check(eq(leftPlot.others,rightPlot.others),'有其他顶层走线曝光变化')
 const rightEv=topEvidence(z,last)
 const part=last.pads.value.components.find(c=>c.ref===site.ref)
 for(const p of [site.own,site.pad]){
  const f=rightEv.pad(part,part.pads.find(t=>t.id===p.id))
  check(eq(f,p),'重开后焊盘或曝光变化')
 }
 const gap=camGap(rightPlot,site.pad)
 const via=z.b.items.get(site.via.id),center=via.a.map((v,i)=>v-z.origin[i])
 const margin=rightPlot.r-Math.min(...rightPlot.pts.map(p=>dist(center,p)))-via.r
 check(near(gap,choice.after)&&gap>site.rule&&near(margin,choice.cover)&&margin>0,'制版线端间距或过孔铜环覆盖不符')
 const rest=s=>fileDigests(new Map([...s.files].filter(([n])=>!/^Gerber_.*\.(GTL|GBL|G\d+)$/.test(n))),true)
 check(eq(rest(a),rest(z))&&eq([...a.layers.keys()],[...z.layers.keys()]),'钻孔、阻焊、钢网、飞针或图层变化')
 const changes=[]
 for(const [id,plot] of a.layers){
  const difference=copperDifference(fixedCopper(plot,id===1),fixedCopper(z.layers.get(id),id===1),site.end.map((x,i)=>x-a.origin[i]))
  if(difference)changes.push({layer:id,...difference})
 }
 const result={type:'review-track-end',status:'HOLD',items:[site.id],ref:site.ref,pad:site.pad.num,net:site.net,
  source:plan.sha256,hash:z.b.digest,drc:[a.rows.length,z.rows.length],ratlines:[0,0],rule:site.rule,
  width:site.width,trim:choice.trim,before:site.before,after:choice.after,cam:[site.plottedGap,gap],cover:r(margin),
  pair:right.name,flagConflict:right.flagConflict,lengths:[site.pair.legs,right.legs],skew:[site.pair.difference,choice.skew],
  pairsChecked:rpair.size,tracksUnchanged:a.b.inventory.LINE-1,vias:a.vias.length,pads:a.pads.length,files:a.files.size,
  layers:a.layers.size,pours:cache.report.outlines,formatErrors:fmt.filter(q=>q.severity==='error').length,
  copperChanges:changes,warning:'仅在副本中缩回一处锁定线端。应核实差分极性、采样精度、回流与阻抗。平面长度不能代替实际时序和电气验证。'}
 if(changes.length){
  const err=Error('其余铜层光绘变化 '+changes.map(c=>c.layer).join('、')+'，未通过复检')
  err.review={...result,failed:true}
  if(changes.length===1&&changes[0].layer===1&&changes[0].kind==='pour'){
   try{
    const origin=site.end.map((x,i)=>x-a.origin[i])
    err.boundary=localBoundary(a.layers.get(1),z.layers.get(1),origin,changes[0].changes)
   }catch(e){err.reason=e.message}
  }
  throw err
 }
 return result
}
export function splitEndRequest(request){
 const {reviewPour,...base}=request
 if(Object.hasOwn(request,'reviewPour')){
  check(typeof reviewPour?.fingerprint==='string'&&/^[0-9a-f]{64}$/.test(reviewPour.fingerprint)&&
   eq(reviewPour,{fingerprint:reviewPour.fingerprint,acceptLocalChange:true,repeatOnCopy:true}),
   '需逐一确认局部铺铜变化及再次重铺，不能传入其他参数')
 }
 return {base,reviewPour}
}
// A second explicit request is checked only *after* running the original
// strict verification. An exact diff must recur, then stabilize on repour.
export function checkEndTrial(src,data,sch,request,first,again){
 const {base,reviewPour}=splitEndRequest(request)
 let review,boundary
 try{
  const clean=verifyEnd(src,data,sch,base,first.saved,first.raw,first.isolated,first.last)
  check(!reviewPour,'未复现已审阅的铺铜变化')
  return clean
 }catch(e){
  if(!reviewPour||!e.boundary||!e.review?.failed)throw e
  check(reviewPour.fingerprint===e.boundary.fingerprint,'铺铜变化与已确认的光绘不符，请重新检查')
  review=e.review
  boundary=e.boundary
 }
 const previous=first.last,comparison=data.pair.value.comparison
 check(eq(otherNet(data.net.value.netlist),otherNet(previous.net.value.netlist))&&
  comparison&&!comparison.error&&comparison.pcbUuid===data.pair.value.pcbUuid&&eq(comparison.self,[])&&
  Array.isArray(comparison.diff)&&eq(comparison,previous.pair.value.comparison)&&
  eq(data.bus.value.lengths,previous.bus.value.lengths)&&eq(data.bus.value.vias,previous.bus.value.vias),
  '局部铺铜复核前网表、内存长度或过孔变化')
 const second=again(first.isolated)
 const {saved,raw,isolated,last}=second
 const cache=isolatePours(first.isolated,saved,raw,true,true,true)
 check(cache.candidate===isolated,'再次重铺的缓存和复检工程不符')
 const sessions=[data.net.value.target,first.raw.value.target,first.last.net.value.target,raw.value.target,last.net.value.target]
  .map(t=>t.parentProjectUuid)
 check(sessions.every(Boolean)&&new Set(sessions).size===5,'需五次独立的原生会话')
 const a=verifiedCopperSnapshot(parseBoard(first.isolated),previous),z=verifiedCopperSnapshot(parseBoard(isolated),last)
 const expected=stableFindings(a.rows)
 const {target,before,after}=raw.value
 for(const step of [before,after]){
  const s=inspected({ok:true,value:{action:'inspect',target,before:step}},target)
  check(!s.rats.length&&eq(stableFindings(s.rows),expected),'二次重铺时飞线或报错变化')
 }
 check(!z.rats.length&&eq(stableFindings(z.rows),expected),'二次重开后飞线或报错变化')
 const scan=(src,raw)=>{
  const {project,...fields}=schematicCheck(src,raw,sch)
  return fields
 }
 const fmt=(text,b,d)=>formatData(text,b,d.fmt).problems.map(({offset,...q})=>q)
 verifyTrace(z,last,review.items[0])
 check(eq(scan(first.isolated,previous),scan(isolated,last))&&
  eq(fmt(first.isolated,a.b,previous),fmt(isolated,z.b,last))&&
  eq(otherNet(previous.net.value.netlist),otherNet(last.net.value.netlist))&&
  eq(otherNet(previous.pair.value.schematic),otherNet(last.pair.value.schematic))&&
  eq(otherNet(previous.pair.value.pcb),otherNet(last.pair.value.pcb))&&
  eq(previous.pair.value.comparison,last.pair.value.comparison),'二次重开后网表、图纸或格式变化')
 check(eq(previous.lines.value.shapes,last.lines.value.shapes)&&eq(sorted(a.pads),sorted(z.pads))&&
  eq(a.vias.map(v=>v.value),z.vias.map(v=>v.value))&&eq(a.origin,z.origin)&&eq(pairLengths(a,previous),pairLengths(z,last))&&
  eq(previous.bus.value.lengths,last.bus.value.lengths)&&eq(previous.bus.value.vias,last.bus.value.vias),
  '二次重开后走线、过孔、焊盘或长度变化')
 check(eq(fileDigests(a.files,true),fileDigests(z.files,true)),'重复重铺后仍有制版输出变化')
 const {failed,...result}=review
 return {...result,boundary,repeat:{hash:z.b.digest,files:z.files.size,ratlines:0,errors:z.rows.length,
  pours:cache.report.outlines,sessions:sessions.length},warning:'本次按单独确认的顶层铺铜变化复检。'+review.warning}
}
export function trackEndPage(plan,verified,boundary=verified?.boundary,reason){
 const text=JSON.stringify({...plan,verified,boundary,reason}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./track-ends.html',import.meta.url),'utf8').replace('/*DATA*/',()=>text)
}
