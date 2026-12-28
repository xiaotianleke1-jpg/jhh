import {isDeepStrictEqual as eq} from 'node:util'
import {cornerPlan,cornerEvidence} from './corners.mjs'
import {chainPlan} from './chains.mjs'
import {linkedLengths,linkedPlan} from './linked.mjs'
import {checkMirrorDisk,compareElectrical} from './footprint-pages.mjs'
import {captureGeometry,schematicCheck} from './schematic.mjs'
import {drawnTracks,matchTracks,compareProbe} from './terminal-plots.mjs'
import {plotStream} from './cam-files.mjs'
import {inspected} from './legacy.mjs'
import {isolatePours} from './pair-pours.mjs'
import {sha} from './copper.mjs'
import {pairScan} from './pairs.mjs'
import {nominalRange} from './spine.mjs'

const check=(ok,m)=>{if(!ok)throw Error(m)}
const strip=({projectId,...v})=>v
const probe='FlyingProbeTesting.json'
const warning='仅供复核。请检查回流路径、阻抗、通道间时序及原有图纸提示，尚未进行仿真或实板测试。'

export function verifyLengths(before,after,routes,limit){
 const requested=new Map(routes.map(t=>[t.net,t])),seen=new Set(),skews=[]
 const table=new Map(after.map(t=>[t.name,t.legs]))
 check(table.size===before.length&&table.size===after.length,'差分名称重复或缺失')
 for(const {name,legs} of before){
  const last=table.get(name)
  check(last?.length===2&&legs.length===2,'差分长度缺失')
  const actual=[]
  for(const t of legs){
   const z=last.find(l=>l.net===t.net),r=requested.get(t.net)
   check(z&&Number.isFinite(z.lengthMil)&&!seen.has(t.net),'差分网络缺失或重复')
   seen.add(t.net)
   if(!r)check(z.lengthMil===t.lengthMil,'非目标差分线长度改变')
   else{
    check(Math.abs(z.lengthMil-r.length)<0.000003&&Math.abs(z.lengthMil-t.lengthMil-r.added)<0.000003,
     '新增长度与原生测量不一致')
    actual.push(z.lengthMil)
   }
  }
  if(actual.length){
   const skew=Math.abs(actual[0]-actual[1])
   check(skew<=limit,'实测长度差超限或单边变更')
   skews.push({name,skew:+skew.toFixed(6)})
  }
 }
 check(skews.length*2===routes.length&&skews.length,'未覆盖全部差分修改')
 return skews
}

function outsideTracks(s){
 return plotStream(s).commands.replace(/^G04 EasyEDA Pro v[\w.]+, [\d: -]+\*$/gm,'')
  .replace(/G04 Track Start\*[\s\S]*?G04 Track End\*/,'')
}

function validateGeometry(plan,old,sample,data,z){
 const {summary:{layer,width},evidence:a,choice,ids}=plan
 check(eq(a.cam.report.origin,z.cam.report.origin)&&eq(a.cam.report.holes,z.cam.report.holes),'工程原点或钻孔变化')
 const files=new Set(),counts=[]
 const [f,g]=[a.cam.files,z.cam.files]
 compareProbe(f.get(probe),g.get(probe),[a.p.rats.length,0])
 const rel=xy=>xy.map((v,i)=>v-a.cam.report.origin[i])
 for(const group of plan.groups??[{layer,width,routes:choice.routes}]){
  const file=group.layer===1?'Gerber_TopLayer.GTL':'Gerber_BottomLayer.GBL'
  check([1,2].includes(group.layer)&&!files.has(file),'目标铜层重复或无效')
  files.add(file)
  const expected=group.routes.flatMap(({path})=>path.slice(1).map((v,i)=>({a:rel(path[i]),b:rel(v),width:group.width})))
  const count=matchTracks(drawnTracks(f.get(file)),drawnTracks(g.get(file)),expected)
  check(count&&outsideTracks(f.get(file))===outsideTracks(g.get(file)),'目标铜层的其他曝光发生变化')
  counts.push({layer:group.layer,width:group.width,count})
 }
 const added=counts.reduce((n,c)=>n+c.count,0)
 check(added===ids.length&&(!plan.groups||eq(counts,plan.summary.layers)),'新增曝光与分层记录不匹配')
 const now=captureGeometry(sample.src,data,z.summary),fresh=new Set(ids)
 check(now.lines.length===old.lines.length+fresh.size&&eq(old.lines,now.lines.filter(t=>!fresh.has(t[0])))&&
  eq(old.components,now.components)&&eq(old.diskOnly,now.diskOnly)&&eq(old.format,now.format),
  '既有原生走线、焊盘、封装或格式变化')
 const stable=t=>t.problems.map(({fileLine,recordIndex,...v})=>v)
 const keep=t=>Object.fromEntries(Object.entries(t.files).filter(([k])=>!files.has(k)&&k!==probe))
 check(eq(keep(old),keep(now))&&eq(stable(old),stable(now)),'其他制版输出或格式诊断变化')
 return {...(plan.groups?{layers:counts}:{layer}),added,otherFiles:Object.keys(keep(old)).length,lines:now.lines.length}
}

export const verifyCorners=(...args)=>verifyPairRoutes(cornerPlan,...args)
export const verifyChains=(...args)=>verifyPairRoutes(chainPlan,...args)
export const verifyLinked=(...args)=>verifyPairRoutes(linkedPlan,...args)

function verifyPairRoutes(make,input,data,request,trial,middle,rebuild,raw,poured,last){
 const {src,schematic:sch}=input
 const plan=make(src,data,sch,request),{candidate,evidence:a,choice,summary}=plan
 check(candidate===trial.src&&input.meta===trial.meta&&input.meta===poured.meta,'重开工程与确认方案不符')
 for(const q of [trial,rebuild,poured])checkMirrorDisk(sch,q.schematic)
 const iso=isolatePours(candidate,rebuild.src,raw,true,true)
 check(iso.candidate===poured.src,'重铺后含有额外修改')
 const ids=[a.p.projectId,middle.net.value.target.parentProjectUuid,raw.value.target.parentProjectUuid,last.net.value.target.parentProjectUuid]
 check(ids.every(Boolean)&&new Set(ids).size===4,'需四个独立工程复检')
 for(const before of [raw.value.before,raw.value.after]){
  const q=inspected({ok:true,value:{action:'inspect',target:raw.value.target,before}},raw.value.target)
  check(!q.rows.length&&!q.rats.length,'重铺期间存在原生违规或飞线')
 }
 const old=captureGeometry(src,data,a.summary)
 let checked
 for(const [q,d] of [[trial,middle],[poured,last]]){
  const z=cornerEvidence(q.src,d,q.schematic)
  check(!z.p.errors.length&&!z.p.rats.length&&eq(a.p.netlist,z.p.netlist)&&eq(a.bus,z.bus)&&
   eq(a.pins.differences,z.pins.differences)&&eq(a.pins.anonymous,z.pins.anonymous)&&
   eq(a.pins.channelRefs,z.pins.channelRefs)&&eq(strip(data.pair.value.schematic),strip(d.pair.value.schematic)),
   '复检仍有违规，或网表、内存线长、原理图与焊盘不一致')
  const skews=verifyLengths(data.lengths.value.pairs,d.lengths.value.pairs,choice.routes,summary.limit)
  if(choice.selection){
   const {minGapMil,maxGapMil}=summary.coverage[0]
   const scan=pairScan(z.b,{minGapMil,maxGapMil})
   const rule=plan.head?.rule??plan.env.rule,options=plan.solver?.options??plan.options
   const nominal=pairScan(z.b,nominalRange(rule.gap))
   for(const [idx,t] of summary.coverage.entries()){
    const expected=options[idx][choice.selection[idx]].pitch.outside
    const free=nominal.pairs.find(g=>g.name===t.name)?.legs.reduce((n,l)=>n+l.unpairedMil,0)
    check(Math.abs(free-expected)<.000004,'重开后设定净距附近的平行段不一致 '+t.name)
    const legs=scan.pairs.find(g=>g.name===t.name)?.legs
    check(legs?.length===2&&legs.every((l,i)=>Math.abs(l.lengthMil-l.unpairedMil-t.parallelMil[i])<.000003&&
     l.parts===1&&!l.looseEnds.length&&!l.vias&&l.pads===choice.routes.find(r=>r.net===l.net).pads.length),
     '重开后差分平行段或串接焊盘不一致')
   }
  }
  const geometry=validateGeometry(plan,old,q,d,z)
  const electrical=compareElectrical(data.pair.value.schDrc,d.pair.value.schDrc,0)
  const result={skews,electrical,geometry}
  if(plan.links){
   const legs=d.lengths.value.pairs.flatMap(q=>q.legs.map(l=>({net:l.net,length:l.lengthMil})))
   result.channels=linkedLengths(plan.links,legs)
   for(const [i,t] of result.channels.entries()){
    const q=summary.channels[i]
    check(t.sums.every((n,j)=>Math.abs(n-q.sums[j])<.000006)&&Math.abs(t.skew-q.skew)<.000008&&
     t.local.every((n,j)=>n<=summary.limit&&Math.abs(n-q.local[j])<.000006),'电容两侧实际长度或组合结果不匹配')
   }
   for(const r of choice.routes){
    const leg=z.p.scan.pairs.flatMap(t=>t.legs).find(t=>t.net===r.net)
    check(leg?.parts===1&&!leg.looseEnds.length&&leg.pads===(r.pads?.length??2),'重铺后通道出现断口或额外引脚')
   }
  }
  check(!checked||eq(checked,result),'重铺前后复检不一致')
  checked=result
 }
 const strict=schematicCheck(poured.src,last,poured.schematic)
 const verified={type:choice.action,items:choice.routes.map(t=>t.net),status:'HOLD',source:sha(src),hash:sha(candidate),
  schematic:sch.digest,added:plan.ids.length,
  ...(choice.selection?{selection:choice.selection,contacts:summary.pads,reviewChains:summary.pairs,coverage:summary.coverage}:{offsets:choice.offsets}),drc:[a.p.errors.length,0,0],ratlines:0,
  opens:[a.p.rats.length,0,0],pads:a.summary.pads,drills:a.cam.report.holes.total,strict:strict.summary,
  ...(plan.links?{links:plan.links,corner:choice.corner}:{}),
  differences:a.pins.differences.length,files:a.cam.files.size,pairLegs:a.p.lengths.matched,memoryNets:a.bus.size,
  ...checked,poured:{hash:sha(poured.src),outlines:iso.report.outlines,changed:iso.report.changed,drc:0,ratlines:0},warning}
 for(const dir of [input,trial,rebuild,poured])dir.unchanged()
 return {verified,strict,plan}
}
