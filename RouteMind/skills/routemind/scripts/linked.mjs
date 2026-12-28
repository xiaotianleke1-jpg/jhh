// Both subsets must be independently provable and every error must have
// one owner. Keep the nets on the two sides of each capacitor distinct.
import {isDeepStrictEqual as eq} from 'node:util'
import {topology} from './copper.mjs'
import {cornerEvidence,cornerOptions,insertPairLines} from './corners.mjs'
import {chainOptions} from './chains.mjs'
import {compatible} from './chain-joint.mjs'
import {jointOptions,linkScore} from './linked-options.mjs'

const check=(ok,m)=>{if(!ok)throw Error(m)}
const round=n=>+n.toFixed(6)

export function partition(p){
 const missing=new Set(),broken=new Set()
 const nets=new Set(p.rats.map(t=>t.net))
 for(const q of p.scan.pairs){
  if(!q.legs.some(t=>nets.has(t.net)))continue
  check(q.legs.length===2&&q.legs[0].net!==q.legs[1].net,'差分网络缺失或重复')
  const empty=q.legs.every(l=>!l.lines&&!l.vias&&!l.arcs)
  const cut=q.legs.every(l=>l.lines&&l.parts===2&&l.looseEnds?.length===2)
  check((empty||cut)&&q.legs.every(t=>nets.has(t.net)&&!missing.has(t.net)&&!broken.has(t.net)),
   '差分组不完整，或混有未支持的断口')
  for(const t of q.legs)(empty?missing:broken).add(t.net)
 }
 check(missing.size>0&&missing.size===broken.size&&missing.size+broken.size===nets.size,
  '需一一对应的空网络及折角断口，不得夹杂其他网络')
 const head={rats:[],errors:[]},tail={rats:[],errors:[]}
 for(const r of p.rats)(missing.has(r.net)?head:tail).rats.push(r)
 for(const e of p.errors){
  if(e.errorType==='Connection Error'&&missing.has(e.net))head.errors.push(e)
  else if(e.errorType==='Connection Error'&&broken.has(e.net)||
   e.errorType==='Differential Pair Error'&&e.objs?.length===2&&e.objs.every(n=>broken.has(n)))tail.errors.push(e)
  else throw Error('原生错误不能唯一归属到待布差分组')
 }
 return {head,tail}
}

export function readBridge(pcb,schematic,pads,net){
 const [a,z]=[pcb,schematic]
 const ref=a?.props?.Designator
 check(/^C[0-9]+$/i.test(ref)&&z?.props?.Designator===ref&&a.props.Device&&a.props.Device===z.props.Device&&
  a.props.Value===z.props.Value&&/^[0-9]+(?:[.]\d+)?\s*(?:[pnuμµm])?F$/i.test(a.props.Value)&&
  parseFloat(a.props.Value)>0&&pads.length===2&&pads.every(t=>t.ref===ref&&t.num&&t.net)&&
  pads[0].num!==pads[1].num&&pads[0].net!==pads[1].net,'未核实两脚串联电容 '+(ref??''))
 for(const c of [a,z]){
  const points=Object.values(c.pinInfoMap??{})
  check(points.length===2&&pads.every(p=>points.some(x=>x.net===p.net&&x.number===p.num)),
   '原理图和板图中的串联器件连接不一致 '+ref)
 }
 const from=pads.find(t=>t.net===net),to=pads.find(t=>t.net!==net)
 check(from&&to,'串联网络无法对应 '+ref)
 return {ref,value:a.props.Value,inPin:from.num,outPin:to.num,net,tailNet:to.net}
}

function channels(evidence,data,head,tail){
 const {b,p}=evidence
 const parts=['pcb','schematic'].map(side=>Object.values(data.pair.value[side].components))
 const used=new Set(),mapped=new Set()
 const result=head.bank.map(group=>{
  const legs=group.legs.map(t=>{
   const end=t.pads.at(-1),row=p.state.rows.find(r=>r.id===end.id)
   check(row&&!used.has(row.ref),'串接末端不唯一')
   const [pcb,sch]=parts.map(arr=>{
    const match=arr.filter(c=>c.props.Designator===row.ref)
    check(match.length===1,'两份网表中的位号不唯一 '+row.ref)
    return match[0]
   })
   const entry=readBridge(pcb,sch,p.state.rows.filter(r=>r.ref===row.ref),t.net)
   const mate=tail.bank.find(q=>q.legs.some(l=>l.net===entry.tailNet))
   const pads=topology(b,entry.tailNet).pads
   check(mate&&pads.length===2&&pads.some(r=>r.label===row.ref+'.'+entry.outPin),'电容另一端没有唯一的折角断路 '+row.ref)
   const receiver=pads.find(k=>k.label!==row.ref+'.'+entry.outPin)
   check(receiver?.mapped,'另一端焊盘不明确')
   used.add(row.ref)
   return {...entry,start:t.pads[0].label,end:receiver.label,tail:mate.name,
    sourceSide:mate.legs.findIndex(l=>l.net===entry.tailNet)}
  })
  const [l,r]=legs
  check(l.tail===r.tail&&!mapped.has(l.tail)&&l.sourceSide!==r.sourceSide&&l.value===r.value,
   '两侧未对应同一差分对，或电容值不同')
  mapped.add(l.tail)
  return {name:group.name,tail:l.tail,reversed:l.sourceSide===1,legs}
 })
 check(mapped.size===tail.bank.length,'存在未对应的处理器端网络')
 return result
}

export function linkedLengths(links,legs){
 const byNet=new Map(legs.map(t=>[t.net,t]))
 check(byNet.size===legs.length,'网络的长度记录重复')
 return links.map(t=>{
  const first=t.legs.map(l=>byNet.get(l.net)),last=t.legs.map(l=>byNet.get(l.tailNet))
  check([...first,...last].every(r=>Number.isFinite(r?.length)&&r.length>=0),'缺少串联网络的走线长度')
  const before=linkScore(first,last)
  return {name:t.name,tail:t.tail,reversed:t.reversed,skew:before.skew,sums:before.sums,
   local:[first,last].map(([a,b])=>round(Math.abs(a.length-b.length)))}
 })
}

export function linkedChoice(plan,request){
 const {solver,head,tail,links,evidence:{b,sch}}=plan
 const {options,conflicts,defaultSet}=solver,selection=request?.selection??defaultSet
 const corner=request?.corner??0
 check(compatible(options,conflicts,selection)&&Number.isInteger(corner)&&tail.plans[corner],'跨通道冲突或方案索引无效')
 const chosen=selection.map((n,i)=>options[i][n])
 const groups=[{layer:head.rule.layer,width:head.rule.width,routes:chosen.flatMap(t=>t.routes)},
  {layer:tail.bank[0].layer,width:tail.bank[0].width,routes:tail.plans[corner].routes}]
 const routes=groups.flatMap(({layer,width,routes})=>routes.map(t=>({...t,layer,width})))
 const choice={action:'route-linked',sha256:b.digest,schematic:sch.digest,links,selection,corner,routes}
 check(!request||eq(choice,request),'请重新导出本次完整的两层布线请求')
 return {choice,groups,chosen}
}

export function linkedPlan(src,data,sch,request){
 const evidence=cornerEvidence(src,data,sch),{b,p}=evidence
 const split=partition(p)
 const sub=label=>({...evidence,p:{...p,...split[label]}})
 const tail=cornerOptions(sub('tail')),head=chainOptions(sub('head'))
 const upper=head.rule,lower=tail.bank[0]
 check(upper.layer!==lower.layer&&upper.limit===tail.rule.limit,'两组需要不同的外层和相同的默认差分规则')
 const links=channels(evidence,data,head,tail)
 const solver=jointOptions(head,links,tail.plans[0].routes)
 const {options}=solver
 const {choice,groups,chosen}=linkedChoice({solver,head,tail,links,evidence:{b,sch}},request)
 const {routes}=choice
 const at=b.shapes.find(s=>s.type==='LINE')?.index
 const {candidate,ids,scan,c}=insertPairLines(p,choice,undefined,undefined,at,'linked')
 for(const t of routes){
  const q=scan.pairs.find(pair=>pair.legs.some(r=>r.net===t.net))
  const leg=q?.legs.find(l=>l.net===t.net)
  check(leg&&eq(q.issues,t.pads?['ENDPOINT_REVIEW']:[])&&leg.parts===1&&!leg.looseEnds.length&&
   leg.pads===(t.pads?.length??2)&&q.skewMil<=upper.limit&&Math.abs(leg.lengthMil-t.length)<.000003,
   '合并后拓扑或长度不符 '+t.net)
  const before=topology(b,t.net),after=topology(c,t.net)
  check(after.tracks.length===before.tracks.length+t.path.length-1&&
   eq(after.pads.map(t=>t.label),before.pads.map(t=>t.label)),'合并后走线或焊盘清单不符')
 }
 const summary={rule:upper.rule,limit:upper.limit,added:ids.length,drc:p.errors.length,ratlines:p.rats.length,
  pads:head.pads.length,pairs:links.length,options:options.map(t=>t.length),corners:tail.plans.length,
  layers:groups.map(t=>({layer:t.layer,width:t.width,count:t.routes.reduce((n,r)=>n+r.path.length-1,0)})),
  coverage:chosen.map((o,i)=>({name:links[i].name,...o.coverage})),channels:linkedLengths(links,routes)}
 return {evidence,head,tail,links,solver,groups,choice,summary,candidate,ids}
}
