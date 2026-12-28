// Use the editor's two track IDs, two connectivity findings and measured
// leg lengths. Never read a reference design or infer polarity from a name.
import {isDeepStrictEqual as eq} from 'node:util'
import {solveCorners} from './corner-solver.mjs'
import {parseBoard,sha} from './copper.mjs'
import {pairScan} from './pairs.mjs'
import {boardRules,limits} from './terminals.mjs'
import {camInspection} from './cam.mjs'
import {matchSheets} from './sense-link.mjs'
import {laneMap,laneNets} from './lanes.mjs'
import {nativeBus} from './bus.mjs'

const check=(c,m)=>{if(!c)throw Error(m)}
const near=(a,b)=>Math.abs(a-b)<1e-6

export function cornerEvidence(src,data,sch){
 const cam=camInspection(src,data),p=cam.proof,{b,target,rows}=p.state
 const pins=matchSheets(data,sch,[],cam)
 const covered=new Set([...b.guards,...b.arcs].map(t=>t.id))
 check(!b.unsupportedArcNets.size&&b.ignored.every(id=>covered.has(id))&&!b.guardFailures.length&&!pins.channels&&!pins.mismatch.length&&!pins.aliases.length&&
  pins.differences.every(t=>t.pcb===''&&t.sch===null||t.pcb===null&&t.sch===''),
  '请先核对未覆盖的障碍、通道、网名和引脚差异')
 const bus=[...b.nets.keys()].some(n=>/^M_(DATA_|DQS_)/.test(n))?
  nativeBus(b,target,data.bus,laneNets(laneMap(src))):new Map()
 return {b,p,pins,bus,cam,summary:{components:pins.components,pads:rows.length}}
}

export function cornerLeg(b,t,rats,errors){
 const {net,looseEnds}=t,rs=rats.filter(r=>r.net===net)
 check(t.parts===2&&t.pads===2&&looseEnds?.length===2&&rs.length===1&&rs[0].locked===false,
  '需要一条未锁定飞线和两个真实线头 '+net)
 const r=rs[0],e=errors.filter(v=>v.errorType==='Connection Error'&&v.net===net)
 check(e.length===2&&r.startId!==r.endId&&looseEnds[0][0]!==looseEnds[1][0],
  '缺少两处独立的原生断口 '+net)
 const ends=looseEnds.map(([id,k])=>{
  const o=b.items.get(id),v=o?.value
  check(o?.type==='LINE'&&v.locked===false&&!v.groupId&&!v.groupID&&!v.partitionId&&
   [1,2].includes(o.layer)&&!b.lockedLayers.has(o.layer)&&o.net===net&&o.r>0,'线头锁定、分组或层不支持 '+net)
  const q=o[k],pt=r.startId===id?r.start:r.endId===id?r.end:null
  check(pt&&near(q[0],pt.x)&&near(q[1],pt.y)&&e.some(row=>{
   const a=row.explanation?.errData
   return row.errorObjType==='Track'&&row.explanation.param?.type==='ConnectError'&&
    eq(row.objs,[id])&&a?.obj1===id&&a.net===net&&a.obj1Type==='Track'&&a.layerIds.includes(o.layer)
  }),'原生错误或飞线端点与几何不符 '+net)
  return {id,q,outer:o[k==='a'?'b':'a'],layer:o.layer,width:2*o.r}
 })
 const [a,z]=near(ends[0].q[0],ends[0].outer[0])?ends:ends.reverse()
 check(a.width===z.width&&a.layer===z.layer&&near(a.q[0],a.outer[0])&&near(z.q[1],z.outer[1])&&
  near(Math.hypot(a.q[0]-z.q[0],a.q[1]-z.q[1]),r.length),'需要同宽、同层的竖直和水平断口 '+net)
 return {net,width:a.width,layer:a.layer,length:t.lengthMil,first:a.id,prev:a.outer,from:a.q,last:z.id,next:z.outer,to:z.q}
}

export function rulesFor(b){
 const index=boardRules(b)
 function active(type){
  const found=[...index.rules].filter(([k,v])=>JSON.parse(k)[1]===type&&v.ruleState==='DEFAULT')
  check(found.length===1,'需要唯一的默认规则 '+type)
  return {name:JSON.parse(found[0][0])[2],ctx:found[0][1].ruleContext}
 }
 const {name,ctx}=active('DIFFER_ENTAIL'),s=active('SAFE').ctx
 const limit=ctx.differPairLenTolerMax,m=s.safeSpacing?.[0]?.content
 check(limit>0&&Number.isFinite(limit)&&s.unit==='mil'&&s.isForAll==='ALL'&&s.safeSpacing.length===1&&
  s.safeSpacing[0].isOpen===true&&m?.length===13&&m.every((row,i)=>row.length===(i<11?i+1:i)&&
  row.every(n=>Number.isFinite(n)&&n>=0)),'间距矩阵或长度差规则不支持')
 const track=m[0][0],via=Math.max(...m.slice(0,6).map(r=>r[0])),other=Math.max(...m.flat())
 return {index,rule:name,limit,track,via,other,ctx}
}

function identify(a){
 const {b,p}=a,{errors,rats,scan}=p,rule=rulesFor(b)
 const {index,limit,track}=rule,nets=new Set(rats.map(t=>t.net))
 const pairs=scan.pairs.filter(q=>q.legs.some(t=>nets.has(t.net)))
 check(nets.size&&nets.size===rats.length&&nets.size===pairs.length*2&&
  pairs.every(q=>q.legs.every(t=>nets.has(t.net)&&!a.bus.has(t.net))),'飞线需完整覆盖待修差分组，内存总线单独处理')
 const skew=errors.filter(e=>e.errorType==='Differential Pair Error')
 check(errors.length===rats.length*2+skew.length&&skew.every(e=>{
  const x=e.explanation?.errData
  return e.ruleName===rule.rule&&e.explanation?.param?.type==='DifferentPairLengthError'&&
   pairs.some(q=>eq([q.positive,q.negative].sort(),[x.net_P,x.net_N].sort())&&
    eq([q.positive,q.negative].sort(),e.objs?.toSorted()))
 }),'存在其他原生错误，请先排查')
 const inputs=pairs.map(q=>{
  const legs=q.legs.map(t=>cornerLeg(b,t,rats,errors)),[{width,layer}]=legs
  const clearance=Math.abs(legs[0].from[0]-legs[1].from[0])-width
  check(clearance>=track&&legs.every(t=>t.layer===layer&&t.width===width),'两侧层、线宽或净距不一致')
  for(const t of legs)limits(index,p,{rule:rule.rule,clearanceMil:clearance,maxSkewMil:limit},
   {net:t.net,name:q.name,layer,widthMil:width})
  return {name:q.name,layer,width,legs,limit,clearance}
 })
 return {inputs,rule}
}

export function cornerOptions(evidence){
 const {inputs,rule}=identify(evidence)
 return {...solveCorners(evidence.b,inputs,rule),rule}
}

export function cornerPlan(src,data,sch,request){
 const evidence=cornerEvidence(src,data,sch),{b,p}=evidence
 const {bank,plans,env,inter,counts,rule}=cornerOptions(evidence)
 const choices=plans.map(t=>({action:'route-corners',sha256:b.digest,schematic:sch.digest,
  offsets:t.offsets,routes:t.routes}))
 const i=request?choices.findIndex(c=>eq(c,request)):0
 check(i>=0,'请用原板和原理图重新导出完整的差分组方案')
 const choice=choices[i],{width,layer,pitch}=bank[0]
 const at=Math.min(...bank.flatMap(q=>q.legs.map(t=>b.items.get(t.first).index)))
 const {candidate,ids,scan}=insertPairLines(p,choice,width,layer,at,'corner')
 for(const q of bank){
  const z=scan.pairs.find(t=>t.name===q.name)
  check(!z.issues.length&&z.skewMil<=rule.limit&&z.legs.every(t=>
   Math.abs(choice.routes.find(l=>l.net===t.net).length-t.lengthMil)<0.000003),'差分组补线后拓扑或长度不符 '+q.name)
 }
 const summary={rule:rule.rule,limit:rule.limit,width,gap:pitch-width,layer,between:inter,
  counts,options:plans.length,added:ids.length,drc:p.errors.length,ratlines:p.rats.length}
 return {candidate,ids,evidence,bank,plans,env,summary,choices,selected:i,choice}
}

export function insertPairLines(p,choice,width,layer,at,domain){
 const {b,idx}=p.state,rows=b.rows.slice(),used=new Set(idx.used),insert=[],ids=[]
 check(Number.isInteger(at)&&at>=0&&at<rows.length,'缺少有效走线插入点')
 const cr=rows[at].endsWith('\r')?'\r':''
 for(const route of choice.routes){
  const {net,path}=route
  const lineWidth=width??route.width,lineLayer=layer??route.layer
  check(Number.isFinite(lineWidth)&&lineWidth>0&&[1,2].includes(lineLayer),'差分线宽或层无效')
  for(let j=1;j<path.length;j++){
   const [[startX,startY],[endX,endY]]=[path[j-1],path[j]]
   const v={partitionId:'',groupId:0,netName:net,layerId:lineLayer,startX,startY,endX,endY,width:lineWidth,locked:false,zIndex:-1}
   const id=sha(JSON.stringify([domain,b.digest,insert.length,v])).slice(0,16)
   check(!used.has(id),'新线编号冲突')
   ids.push(id);used.add(id)
   insert.push(JSON.stringify({type:'LINE',ticket:1,id})+'||'+JSON.stringify(v)+'|'+cr)
  }
 }
 rows.splice(at,0,...insert)
 const candidate=rows.join('\n'),c=parseBoard(candidate),scan=pairScan(c)
 check(c.shapes.length===b.shapes.length+ids.length&&eq(b.ignored,c.ignored)&&b.deleted===c.deleted,'回读走线数量变化')
 return {candidate,ids,scan,c}
}
