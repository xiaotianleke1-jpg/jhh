// Locked vias whose drills are wholly inside an existing plated
// component drill. Never infer containment from a zero DRC gap alone.
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {sha,parseBoard,lineDistance} from './copper.mjs'
import {plotStream,fileDigests} from './cam-files.mjs'
import {verifiedCopperSnapshot,spacingPlan,verifyHoleTrial,fieldLabels} from './stitch-spacing.mjs'
import {verifyDrawing} from './locked-options.mjs'
import {schematicCheck} from './schematic.mjs'
import {plotDrills,netEvidence} from './board-evidence.mjs'
import {slotDocuments} from './slot-evidence.mjs'
import {mount,libraryOrigin} from './mount.mjs'
const check=(v,msg)=>{if(!v)throw Error(msg)}
const one=(arr,m)=>{check(arr.length===1,m);return arr[0]}
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
const rnd=v=>+v.toFixed(5)
const near=(a,b,e=.001)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<e
const pair=ids=>JSON.stringify(ids.toSorted())
const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
export function containedMargin(hole,pad,via){
 const d=dist(hole.xy,via.xy)
 const drill=(hole.diameter-via.diameter)/2-d
 const copper=pad/2-via.r-d
 check(hole.plated&&via.plated&&!hole.slot&&!via.slot&&hole.diameter<pad&&
  via.diameter>0&&via.diameter<2*via.r&&drill>.05&&copper>.05,'孔壁或铜环未完全包含')
 return {offset:rnd(d),drill:rnd(drill),copper:rnd(copper)}
}
// Some layers include other polygon pads. Consider only explicit D03
// flashes with the active circular aperture outside positive regions.
export function circlePads(text,origin){
 const cmd=plotStream(text).commands,parts=cmd.split('G04 Pad Start*'),tail=parts[1]?.split('G04 Pad End*')
 check(parts.length===2&&tail?.length===2&&!cmd.includes('%LP')&&cmd.includes('%FSLAX45Y45*%')&&
  cmd.includes('%MOMM*%')&&cmd.includes('G04 Scale: 100 percent, Rotated: No, Reflected: No*'),'焊盘光绘比例、极性或分段不符')
 const flashes=[]
 let region=false,pen
 for(const line of tail[0].trim().split('\n')){
  if(line.startsWith('SELECT ')){pen=line;continue}
  if(line==='G36*'||line==='G37*'){
   check(region===(line==='G37*'),'光绘区域不成对')
   region=!region;continue
  }
  if(!line.endsWith('D03*'))continue
  const p=/^G01X(-?\d+)Y(-?\d+)D03\*$/.exec(line)
  check(p&&pen&&!region,'焊盘曝光没有已知光圈')
  const circle=/^SELECT C,(\d+(?:\.\d+)?)$/.exec(pen)
  flashes.push({xy:[+p[1]/2540+origin[0],+p[2]/2540+origin[1]],diameter:circle?+circle[1]/.0254:null})
 }
 check(!region,'焊盘光绘区域未关闭')
 return flashes
}
function source(s,data,scan){
 const drills=plotDrills(s,data),logic=netEvidence(scan,data.pair.value)
 const read=slotDocuments(s.b.rows),pcb=read(s.b.uuid,'PCB')
 const flashes=[...s.layers].map(([id,text])=>[id,circlePads(text,s.origin)])
 return {s,data,drills,logic,read,pcb,flashes}
}
function padProof(q,id){
 const {s,data,drills,logic,read,pcb,flashes}=q
 const h=drills.match(id),owner=h?.owners?.[0],net=owner?.net
 check(owner?.kind==='pad'&&h.owners.length===1&&h.plated&&!h.slot&&net&&logic.nets.has(net),'器件金属化孔或网表对应不明')
 const pin=one(s.pads.filter(p=>p.id===id),'实体焊盘不唯一')
 const c=one(data.pads.value.components.filter(c=>c.id===pin.parent),'缺少焊盘器件')
 const label=c.ref+'.'+pin.num
 check(eq([c.ref,pin.num,net],[owner.ref,owner.pin,pin.net])&&logic.nets.get(net).filter(t=>t===label).length===1&&
  pin.plated&&pin.layer===12&&pin.pad[0]==='ELLIPSE'&&pin.pad[1]===pin.pad[2]&&pin.hole?.[0]==='ROUND'&&
  pin.dx===0&&pin.dy===0&&dist(h.xy,[pin.x,pin.y])<.075,'仅支持同网单一圆孔焊盘')
 const attr=key=>pcb.filter(t=>t.type==='ATTR'&&t.v.key===key&&t.v.parentId===c.id)
 const device=one(attr('Device'),'器件库引用不明').v.value
 const fp=attr('Footprint')
 const meta=one(read(device,'DEVICE').filter(t=>t.type==='META'),'器件属性不唯一').v
 check(c.fp&&device&&(!fp.length||one(fp,'封装引用重复').v.value===c.fp)&&
  (meta.attributes?.Footprint===c.fp||fp.length===1&&!meta.attributes?.Footprint),'封装引用不明或冲突')
 for(const k of ['schematic','pcb']){
  const dev=data.pair.value[k].components[c.uid],entry=dev?.pinInfoMap?.[pin.num]
  check(dev?.props?.Designator===c.ref&&dev.props.Device===device&&dev.props.Footprint===c.fp&&
   entry?.number===pin.num&&entry.net===net,'图纸与 PCB 引脚记录不一致')
 }
 const map=one(c.map.filter(m=>m.padNumber===pin.num),'同号焊盘映射不唯一')
 const instance=one(pcb.filter(t=>t.type==='COMPONENT'&&t.id===c.id),'器件实例不唯一').v
 const link=one(pcb.filter(t=>t.type==='PAD_NET'&&eq(JSON.parse(t.id),['PAD_NET',c.id,pin.num,map.primitiveId])),'焊盘绑定不一致')
 check(map.net===net&&c.id+map.primitiveId===id&&link.v.padNet===net&&
  instance.attrs['Unique ID']===c.uid&&instance.layerId===1&&c.layer===1&&instance.angle===c.angle&&
  !instance.pinSwap&&!Object.keys(instance.layerIdReplacements??{}).length&&dist([instance.x,instance.y],[c.x,c.y])<.075,
  '器件放置、换脚或焊盘编号不符')
 const library=read(c.fp,'FOOTPRINT')
 const pad=one(library.filter(t=>t.type==='PAD'&&t.v.num===pin.num),'封装焊盘不唯一'),v=pad.v
 const xy=mount([v.centerX,v.centerY],instance,libraryOrigin(library))
 const diameter=v.defaultPad.width
 check(pad.id===map.primitiveId&&v.layerId===12&&v.plated&&v.padType==='NORMAL'&&!v.specialPad?.length&&
  v.defaultPad.padType==='ELLIPSE'&&diameter===v.defaultPad.height&&v.hole.holeType==='ROUND'&&
  v.hole.width===v.hole.height&&near(v.hole.width,h.diameter)&&near(pin.hole[1],v.hole.width,.051)&&
  near(diameter,pin.pad[1],.051)&&!v.padOffsetX&&!v.padOffsetY&&dist(xy,h.xy)<.001,'封装孔中心或尺寸与钻孔指令不一致')
 const layers=flashes.map(([layer,items])=>{
  const f=one(items.filter(t=>dist(t.xy,xy)<.001),'没有唯一的制版焊盘曝光 '+label)
  check(near(f.diameter,diameter),'焊盘曝光直径和封装不符 '+label)
  return layer
 })
 check(layers.includes(1)&&layers.includes(2),'缺少板面曝光')
 return {id,label,net,center:xy,hole:h.diameter,diameter,layers}
}
function checkVia(s,v,pad,h){
 const r=v.value
 check(v.via&&h?.owners.length===1&&h.owners[0].kind==='via'&&h.owners[0].net===pad.net&&
  r.locked===true&&r.viaType==='NORMAL'&&!r.partitionId&&!r.groupId&&!r.ruleName&&!r.unusedInnerLayers?.length&&
  r.topSolderExpansion===null&&r.bottomSolderExpansion===null&&r.holeDiameter>0&&r.viaDiameter>=r.holeDiameter+4&&
  v.net===pad.net&&near(h.diameter,r.holeDiameter)&&dist(v.a,h.xy)<.001&&r.viaDiameter===2*v.r,
  '过孔类型、锁定状态或孔径不受支持')
 check(!s.b.arcs.length&&!s.b.shapes.some(t=>!t.via&&lineDistance(v.a,v.a,t.a,t.b)<=v.r+t.r+.01),
  '存在接触引线或圆弧，须人工复核')
 const margin=containedMargin({xy:pad.center,diameter:pad.hole,plated:true,slot:false},pad.diameter,{...h,r:v.r})
 return {id:v.id,from:v.a,hole:r.holeDiameter,width:2*v.r,margin}
}
function makeJob(q,id,ids,labels,rule){
 const {s,drills}=q,pad=padProof(q,id),net=pad.net
 const drop=ids.map(k=>({...checkVia(s,s.b.items.get(k),pad,drills.match(k)),display:labels.get(k)})).sort(byId)
 const links=s.rows.filter(t=>t.objs?.some(k=>ids.includes(k)))
 const pairs=links.map(t=>{
  const d=t.explanation?.errData
  check(t.errorType==='Clearance Error'&&t.errorObjType==='Hole to Hole'&&t.ruleName===rule.name&&
   d?.name===rule.name&&near(10*d.clearance,rule.gap,.00001)&&eq(t.objs,[d.obj1,d.obj2])&&
   d.obj1Type==='Hole'&&d.obj2Type==='Hole'&&t.objs.every(k=>k===id||ids.includes(k)),'有未识别或跨组冲突')
  const [a,b]=t.objs.map(k=>drills.match(k))
  const gap=dist(a.xy,b.xy)-(a.diameter+b.diameter)/2
  check(gap<rule.gap&&near(d.minDistance*10,Math.max(gap,0),.002),'孔距读数与钻孔指令不符')
  return pair(t.objs)
 }).sort()
 check(new Set(pairs).size===pairs.length&&drop.every(t=>t.display&&pairs.includes(pair([id,t.id]))),'缺少原生孔距报错或编号')
 const job={key:id,kind:'nested',pad,net,drop,pairs,changes:[]}
 return {...job,digest:sha(JSON.stringify(job))}
}
export function nestedPlan(s,data,scan,spacing){
 check(spacing.sha256===s.b.digest&&spacing.sheets&&s.rows.length===spacing.total+s.rows.filter(t=>t.errorObjType!=='Hole to Hole').length,
  '原始间距证据不一致')
 const q=source(s,data,scan),groups=new Map(),blocked=[]
 const labels=fieldLabels(s.b,s.rows,[])
 for(const hit of q.drills.pairs){
  const sides=[hit.a,hit.b],owners=sides.map(h=>h.owners[0])
  const i=owners.findIndex(t=>t?.kind==='pad'),j=1-i
  if(i>=0&&owners[j]?.kind==='via'&&hit.reported&&sides.every(t=>t.owners.length===1)){
   if(!groups.has(owners[i].id))groups.set(owners[i].id,[])
   groups.get(owners[i].id).push(owners[j].id)
  }else blocked.push({owners:owners.filter(Boolean),gap:hit.gap,reported:hit.reported,coincident:hit.coincident})
 }
 const jobs=[]
 for(const [id,ids] of groups){
  try{jobs.push(makeJob(q,id,ids,labels,spacing.rule))}
  catch(e){blocked.push({id,ids,reason:e.message})}
 }
 jobs.sort((a,b)=>a.key.localeCompare(b.key,'en'))
 return {sha256:s.b.digest,sheets:spacing.sheets,jobs,blocked,summary:q.drills.summary,rule:spacing.rule.gap}
}

export function nestedTicket(plan,keys){
 check(Array.isArray(keys)&&keys.length>0&&new Set(keys).size===keys.length,'请按焊盘选择不重复的孔组')
 const items=plan.jobs.filter(j=>keys.includes(j.key)).map(j=>({key:j.key,digest:j.digest}))
 check(items.length===keys.length,'存在不可处理的孔组')
 return {action:'review-nested-drills',sha256:plan.sha256,sheets:plan.sheets,items,
  copyOnly:true,confirmLocked:true,confirmFewerDrills:true,reviewPads:true}
}
export function chooseNested(src,plan,request){
 const expected=nestedTicket(plan,request?.items?.map?.(i=>i?.key))
 check(plan.sha256===sha(src)&&eq(request,expected),'重叠孔请求、板图、原理图或确认项变化')
 const b=parseBoard(src),jobs=plan.jobs.filter(j=>expected.items.some(i=>i.key===j.key)),skip=new Set()
 for(const {digest,...j} of jobs){
  check(j.kind==='nested'&&sha(JSON.stringify(j))===digest&&j.drop.length,'孔组摘要无效')
  for(const t of j.drop){
   const v=b.items.get(t.id)
   check(v?.via&&v.value.locked===true&&v.net===j.net&&eq(v.a,t.from)&&v.value.holeDiameter===t.hole&&
    2*v.r===t.width&&!skip.has(v.index),'不能省去此过孔')
   skip.add(v.index)
  }
 }
 return {jobs,candidate:b.rows.filter((_,i)=>!skip.has(i)).join('\n')}
}

// Include the selected power nets in the host's length capture, without
// accepting net names, object coordinates or edits from the review file.
export function nestedNets(b,request,base=[]){
 const keys=new Set(request.items.map(t=>t.key)),matches=new Map()
 for(const t of slotDocuments(b.rows)(b.uuid,'PCB')){
  if(t.type!=='PAD_NET')continue
  const [type,parent,,primitive]=JSON.parse(t.id),key=parent+primitive
  if(!keys.has(key))continue
  check(type==='PAD_NET'&&!matches.has(key)&&t.v.padNet&&b.nets.has(t.v.padNet),'焊盘网络不唯一')
  matches.set(key,t.v.padNet)
 }
 const nets=[...new Set([...base,...matches.values()])]
 check(matches.size===keys.size&&nets.length<=320,'所选焊盘无网络或超过测量上限')
 return nets
}
export function outsideFlashes(text){
 const plot=plotStream(text).commands.replace(/^(G04 EasyEDA Pro v[\w.]+, )\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\*$/gm,'$1*')
 const a=plot.split('G04 Via Start*'),b=a[1]?.split('G04 Via End*')
 check(a.length===2&&b?.length===2,'铜层缺少唯一的过孔曝光段')
 return [sha(a[0]),sha(b[1])]
}
// For diagnostics only. Never accept a regenerated copper layer on
// geometric similarity. Retained artwork must match outside Via exactly.
function fillEdges(text){
 const a=plotStream(text).commands.split('G04 Copper Start*'),b=a[1]?.split('G04 Copper End*')
 check(a.length===2&&b?.length===2,'铺铜光绘分段异常')
 let at,region=false,repeat=0
 const edges=new Map()
 for(const line of b[0].split('\n')){
  if(line==='G36*'){region=true;at=null;continue}
  if(line==='G37*'){region=false;continue}
  if(!region)continue
  const m=/^(G0[123])(X-?\d+Y-?\d+)(I-?\d+J-?\d+)?D0([12])\*$/.exec(line)
  check(m&&(at?m[4]==='1':m[4]==='2'),'铜面轮廓指令不完整')
  if(at){
   if(at===m[2]&&m[1]==='G01'&&!m[3])repeat++
   else{
    const key=at+' '+line
    edges.set(key,(edges.get(key)??0)+1)
   }
  }
  at=m[2]
 }
 return {edges,repeat}
}
export function pourDelta(left,right){
 const l=fillEdges(left),r=fillEdges(right)
 const minus=(a,b)=>{
  let n=0
  for(const [k,v] of a)n+=Math.max(0,v-(b.get(k)??0))
  return n
 }
 return {before:minus(l.edges,r.edges),after:minus(r.edges,l.edges),repeats:[l.repeat,r.repeat]}
}
function verifySites(left,right,jobs,data,last,sch,isolated,diagnostic){
 const drops=jobs.flatMap(j=>j.drop),removed=new Set(drops.map(t=>t.id))
 check(removed.size===drops.length&&left.vias.length-right.vias.length===removed.size,'省去的过孔数量不符')
 for(const v of left.vias){
  const w=right.b.items.get(v.id)
  if(removed.has(v.id))check(!w&&v.value.locked,'选定的锁定过孔没有消除')
  else check(w?.via&&left.b.rows[v.index]===right.b.rows[w.index],'未选过孔记录变化 '+v.id)
 }
 const q=source(right,last,schematicCheck(isolated,last,sch))
 for(const j of jobs)check(eq(padProof(q,j.key),j.pad),'重开后器件孔、焊盘或网络变化')
 const prior=plotDrills(left,data)
 const keep=prior.pairs.filter(t=>![...t.a.owners,...t.b.owners].some(o=>removed.has(o.id)))
 check(keep.length+drops.length===prior.pairs.length&&eq(keep,q.drills.pairs),'其他钻孔重叠情况变化')
 const fixed=s=>fileDigests(new Map([...s.files].filter(([k])=>
  !/^Drill_PTH_Through(?:_Via)?\.DRL$/.test(k)&&!/\.(?:GTL|GBL|G\d+|GDD)$/.test(k))),true)
 const files=fixed(left)
 check(eq(files,fixed(right)),'其他制版文件变化')
 const altered=[]
 for(const [id,text] of left.layers){
  const end=right.layers.get(id)
  if(eq(outsideFlashes(text),outsideFlashes(end)))continue
  check(diagnostic,'过孔以外的铜层光绘变化 '+id)
  altered.push({id,...pourDelta(text,end)})
 }
 const marks=verifyDrawing(left,right,jobs)
 const locked=s=>s.vias.filter(v=>v.value.locked).length
 const measured=[...new Set(jobs.map(j=>j.net))].map(net=>{
  const length=last.bus.value.lengths.find(t=>t.net===net)?.length
  const lines=right.b.shapes.filter(t=>!t.via&&t.net===net)
  const total=lines.reduce((sum,t)=>sum+dist(t.a,t.b),0)
  return {net,lines:lines.length,mil:rnd(total),native:length!==undefined}
 })
 return {type:'review-nested-drills',altered,removed:removed.size,retained:jobs.map(j=>j.pad.label),
  overlapCounts:[prior.pairs.length,keep.length],plated:[left.holes.length,right.holes.length],
  lockedBefore:locked(left),lockedAfter:locked(right),fixedFiles:Object.keys(files).length,fixedMarks:marks,
  tracks:right.b.inventory.LINE,lengths:last.bus.value.lengths.length,pairCount:last.lengths.value.pairs.length,measured,
  warning:'仅复核所选焊盘内的锁定过孔。其余报错保留，须由设计者与板厂复核孔壁、回流、载流与工艺，未打样。'}
}
export function verifyNested(src,data,sch,request,saved,raw,isolated,last,retained){
 const plan=spacingPlan(src,data,sch),s=verifiedCopperSnapshot(parseBoard(src),data)
 const review=nestedPlan(s,data,schematicCheck(src,data,sch),plan)
 const choice=chooseNested(src,review,request)
 const checked=verifyHoleTrial(src,data,sch,plan,choice,saved,raw,isolated,last,
  (left,right,jobs,capture,text,rebuilt)=>verifySites(left,right,jobs,data,capture,sch,text,rebuilt&&!!retained),retained)
 if(!retained)return checked
 const {poured,retained:fixed}=checked
 const compare=({altered,hash,pours,...rest})=>rest
 check(eq(compare(poured),compare(fixed))&&!fixed.altered.length,'保留铺铜副本与重铺对照的复核结果不一致')
 return {...fixed,proofCopy:'retained',repourCheck:{hash:poured.hash,pours:poured.pours,
  drc:poured.drc.at(-1),altered:poured.altered,rejected:poured.altered.length>0}}
}
export function nestedPage(plan,verified){
 const payload=JSON.stringify({...plan,verified}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./nested-drills.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload)
}
