// Validate multi-pad high-speed chains against the two netlists, editor
// ratlines, pad coordinates and every Connection Error before any search.
import {isDeepStrictEqual as equal} from 'node:util'
import {topology} from './copper.mjs'
import {cornerEvidence,rulesFor,insertPairLines} from './corners.mjs'
import {limits} from './terminals.mjs'
import {corridor} from './chain-search.mjs'
import {chainChoices,compatible} from './chain-joint.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const near=(a,b)=>dist(a,b)<1e-6

export function padOrder(rows,rats,errors){
 const byId=new Map(rows.map(r=>[r.hostId,r])),edges=new Map(rows.map(r=>[r.hostId,[]]))
 const n=rows.length,net=rows[0]?.net
 check(n>=3&&n<=8&&net&&byId.size===n&&rows.every(r=>r.hostId&&r.net===net&&r.ref&&r.num)&&
  new Set(rows.map(r=>r.ref+'.'+r.num)).size===n&&errors.length===n&&rats.length===n-1,
  '需要三至八个有唯一编号的独立焊盘及完整原生记录 '+net)
 for(const t of rows){
  const kind=t.layer===12?'TH Pad':'SMD Pad'
  check(t.layer===12?t.plated&&t.hole==='ROUND':[1,2].includes(t.layer)&&!t.plated&&!t.hole,'焊盘层或孔型不支持')
  check(errors.some(e=>{
   const d=e.explanation?.errData
   return e.errorType==='Connection Error'&&e.errorObjType===kind&&e.net===net&&equal(e.objs,[t.hostId])&&
    e.explanation?.param?.type==='ConnectError'&&d?.obj1===t.hostId&&d.net===net&&d.obj1Type===kind&&
    d.layerIds?.includes(t.layer)
  }),'原生断路错误未对应到具体引脚 '+t.ref+'.'+t.num)
 }
 for(const r of rats){
  const a=byId.get(r.startId),z=byId.get(r.endId)
  check(a&&z&&a!==z&&r.locked===false&&r.net===net&&r.length>0&&Math.abs(dist(a.xy,z.xy)-r.length)<1e-6&&
   near(a.xy,[r.start.x,r.start.y])&&near(z.xy,[r.end.x,r.end.y])&&!edges.get(r.startId).includes(r.endId),
   '飞线锁定、重复或端点与焊盘不一致 '+net)
  edges.get(r.startId).push(r.endId);edges.get(r.endId).push(r.startId)
 }
 const ends=rows.filter(t=>edges.get(t.hostId).length===1)
 const holes=rows.filter(t=>t.layer===12)
 check(ends.length===2&&holes.length<=1&&(!holes.length||ends.includes(holes[0])),'飞线含分支或多通孔')
 const largest=(a,b)=>Math.abs(a[0]-b[0])>=Math.abs(a[1]-b[1])?0:1
 const axis=largest(ends[0].xy,ends[1].xy)
 const first=holes[0]??ends.sort((a,b)=>a.xy[axis]-b.xy[axis])[0]
 const order=[],seen=new Set()
 let id=first.hostId
 while(id&&!seen.has(id)){
  seen.add(id);order.push(byId.get(id))
  id=edges.get(id).find(k=>!seen.has(k))
 }
 const sign=Math.sign(order.at(-1).xy[axis]-order[0].xy[axis])
 check(order.length===n&&order.every((t,i)=>!i||(t.xy[axis]-order[i-1].xy[axis])*sign>0),
  '飞线存在孤岛或需要折返，无法确定串接顺序')
 return {axis,sign,order}
}

function inspectChain(a){
 const {b,p}=a,{rats,errors,state}=p,nets=new Set(rats.map(r=>r.net))
 const groups=p.scan.pairs.filter(g=>g.legs.some(l=>nets.has(l.net)))
 check(groups.length&&groups.length<=8&&nets.size===groups.length*2&&groups.every(g=>g.legs.every(t=>
  nets.has(t.net)&&!a.bus.has(t.net)))&&errors.every(e=>nets.has(e.net)&&e.errorType==='Connection Error'),
  '飞线需仅覆盖完整的未布差分组，且不含其他违规')
 const layers=new Set(state.rows.filter(t=>nets.has(t.net)&&t.layer!==12).map(t=>t.layer))
 const [layer]=layers
 check(layers.size===1&&[1,2].includes(layer)&&!b.lockedLayers.has(layer),'需要同一未锁定外层的表贴焊盘')
 const {rule,index,ctx,limit,track,via,other}=rulesFor(b)
 const width=ctx.stroWidth.content.find(t=>t.layerId===layer)?.stroDef
 const {spacDef:gap,spacMin:minGap}=ctx.spacing.content.find(t=>t.layerId===layer)??{}
 check([width,gap,track,via].every(t=>Number.isFinite(t)&&t>0)&&minGap>=0&&gap>=minGap&&gap>=track,'缺少可用的线宽或对内间距')
 let direction
 const bank=groups.map(q=>{
  const legs=q.legs.map(({net})=>{
   limits(index,p,{rule,clearanceMil:gap,maxSkewMil:limit},{name:q.name,net,layer,widthMil:width},true)
   const g=topology(b,net),rows=state.rows.filter(r=>r.net===net)
   check(!g.tracks.length&&g.pads.length===rows.length&&g.parts===rows.length,'网络已有局部铜或存在无法编号的焊盘 '+net)
   const {axis,sign,order}=padOrder(rows,rats.filter(r=>r.net===net),errors.filter(e=>e.net===net))
   direction??={axis,sign}
   check(axis===direction.axis&&sign===direction.sign,'仅支持同向排列的差分组')
   const pads=order.map(t=>{
    const pad=g.pads.find(k=>k.id===t.id)
    check(pad?.kind==='PAD'&&pad.mapped&&pad.label===t.ref+'.'+t.num&&near(t.xy,pad.center)&&
     (pad.layer===layer||pad.layer===null&&t.layer===12)&&Math.min(pad.right-pad.left,pad.high-pad.low)>=width,
     '焊盘依据不完整 '+t.ref+'.'+t.num)
    return pad
   })
   return {net,pads}
  })
  const [u,v]=legs.map(t=>t.pads),{axis}=direction
  check(u.length===v.length&&u.every((t,i)=>t.layer===v[i].layer&&
   Math.abs(t.center[axis]-v[i].center[axis])<1e-6&&
   (t.center[1-axis]-v[i].center[1-axis])*(u[0].center[1-axis]-v[0].center[1-axis])>0),
   '焊盘数、位置顺序或极性不匹配 '+q.name)
  return {name:q.name,legs}
 })
 return {bank,rule:{...direction,rule,layer,width,gap,minGap,limit,track,via,pad:via,guard:other}}
}

export function chainOptions(evidence){
 const {bank,rule}=inspectChain(evidence)
 const pads=bank.flatMap(g=>g.legs.flatMap(t=>t.pads))
 const env=corridor(evidence.b,pads,rule)
 return {bank,rule,pads,env,...chainChoices(env,bank)}
}

export function chainPlan(src,data,sch,request){
 const evidence=cornerEvidence(src,data,sch),{b,p}=evidence
 const {bank,rule,pads,env,options,conflicts,defaultSet,shortSet,priorSet}=chainOptions(evidence),{width,layer}=rule
 const selection=request?.selection??defaultSet
 check(compatible(options,conflicts,selection),'组合有跨对冲突或超出可选范围')
 const routes=bank.flatMap((q,i)=>options[i][selection[i]].routes)
 const choice={action:'route-chains',sha256:b.digest,schematic:sch.digest,selection,routes}
 check(!request||equal(choice,request),'需用本次原工程和完整已核对路径重新导出请求')
 const at=b.shapes.find(s=>s.type==='LINE')?.index
 const {candidate,scan,ids,c}=insertPairLines(p,choice,width,layer,at,'chain')
 for(const q of bank){
  const z=scan.pairs.find(t=>t.name===q.name)
  check(equal(z.issues,['ENDPOINT_REVIEW'])&&z.skewMil<=rule.limit&&z.legs.every(t=>{
   const r=routes.find(l=>l.net===t.net),g=topology(c,t.net)
   return Math.abs(r.length-t.lengthMil)<0.000003&&g.parts===1&&!g.ends.length&&
    t.pads===r.pads.length&&t.lines===r.path.length-1&&!t.vias
  }),'候选板的实际连接或长度不符 '+q.name)
 }
 const coverage=bank.map(({name},i)=>({name,...options[i][selection[i]].coverage}))
 const summary={rule:rule.rule,limit:rule.limit,width,gap:rule.gap,layer,pairs:bank.length,pads:pads.length,coverage,
  options:options.map(t=>t.length),added:ids.length,drc:p.errors.length,ratlines:p.rats.length}
 return {evidence,bank,env,summary,choice,defaultSet,shortSet,priorSet,options,conflicts,candidate,ids}
}
