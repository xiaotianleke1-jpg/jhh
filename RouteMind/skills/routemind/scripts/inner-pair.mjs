// A pair always covers two complete, distinct channels. Authorization is
// bound to one original capture and one combined candidate. Partial banks
// and a pair of independently repaired directories are both rejected.
import {isDeepStrictEqual as eq} from 'node:util'
import {channelTable} from './inner-targets.mjs'
import {sameInnerControl,sameOpenArray} from './pair-pours.mjs'
import {lineDistance} from './copper.mjs'

const check=(v,m)=>{if(!v)throw Error(m)}
export function requestTable(request){
 const {sha256:source,plans,sheets,candidate}=request??{}
 const digest=t=>typeof t==='string'&&/^[0-9a-f]{64}$/.test(t)
 check(request?.action==='route-inner-pair'&&request.copyOnly===true&&[source,sheets,candidate].every(digest)&&
   Array.isArray(plans)&&plans.length===2,'双通道请求必须绑定一个原板和完整候选，只可在副本复核')
 const channels=plans.map((p,i)=>{
  const groups=p?.group?.split(' + ')
  check(p?.action==='route-inner-bank'&&p.sha256===source&&p.sheets===sheets&&p.confirmFixedEndpoints===true&&
   p.acknowledgeTiming===true&&(i===0||p.reviewedPlane===undefined||p.targets?.referencePolicy==='full-width')&&eq(p.avoid,p.targets?.corridors?.avoid??[]),
   '双通道请求的图纸、端点、时序确认或约束不符')
  check(!p.targets?.corridors?.autoSlot,'请先预览并确认具体的窄口分流方案')
  return channelTable(p.targets,source,groups)
 })
 check(channels[0].referencePolicy===channels[1].referencePolicy,'两个通道必须使用相同的参考层策略')
 if(channels[0].referencePolicy==='full-width'){
  const layer=plans[0].reviewedPlane?.layer
  check(Number.isInteger(layer)&&plans.every(p=>p.reviewedPlane?.layer===layer&&
   digest(p.reviewedPlane.candidate)&&Number.isInteger(p.reviewedPlane.changed)&&p.reviewedPlane.changed>0),
   '逐层复核需要同一参考层和两份已确认的候选')
 }
 check(channels[0].entries[0].group!==channels[1].entries[0].group,'双通道请求中不能出现相同通道')
 return {source,channels}
}
const names=bank=>Array.from({length:64},(_,i)=>'M_DATA_'+bank+i)
export function jointGroups(table,source,nets){
 check(Array.isArray(table?.channels)&&table.channels.length===2&&eq(table,{source,channels:table.channels}),
  '联合试算需要绑定同一原板的两份完整长度表')
 const banks=table.channels.map(t=>{
  const tag=t?.entries?.[0]?.group?.[0]
  channelTable(t,source,Array.from({length:8},(_,i)=>tag+'/'+i))
  return tag
 })
 check(table.channels[0].referencePolicy===table.channels[1].referencePolicy,'联合规划需两个通道使用相同的参考层策略')
 const groups=banks.map(names)
 check(banks[0]!==banks[1]&&eq(groups.flat().sort(),nets.toSorted()),'联合试算要求两个通道同时断开，精确覆盖 128 条内存数据线')
 return groups
}
export function sameJointControl(rats,expected,groups){
 if(!Array.isArray(groups)||groups.length!==2||!Array.isArray(expected)||expected.length!==128||
   !Array.isArray(rats)||rats.length!==128||!sameOpenArray(rats,expected))return false
 const endpoints=new Set(expected.flatMap(t=>[t.startId,t.endId]))
 const names=new Set(groups.flat())
 if(endpoints.size!==256||names.size!==128||expected.some(t=>!names.has(t.net)))return false
 return groups.every(list=>{
  const pick=rows=>rows.filter(t=>list.includes(t.net))
  return list.length===64&&pick(expected).length===64&&sameInnerControl(pick(rats),pick(expected))
 })
}

// Full closed-segment distance, with the actual copper width of each
// channel. A single crossing on a common layer vetoes the whole pair.
export function crossSpacing(a,b){
 let closest=Infinity,at=[]
 for(const x of a.jobs)for(const y of b.jobs){
  if((x.layer??a.layer)!==(y.layer??b.layer))continue
  let gap=Infinity
  for(let i=1;i<x.path.length;i++)for(let k=1;k<y.path.length;k++){
   const d=lineDistance(x.path[i-1],x.path[i],y.path[k-1],y.path[k])
   gap=Math.min(gap,d-(a.widthMil+b.widthMil)/2)
  }
  check(Number.isFinite(gap)&&gap>=4-1e-6,'同层跨通道间距不足')
  if(gap<closest-1e-6){closest=gap;at=[]}
  if(Math.abs(gap-closest)<=1e-6)at.push([x.net,y.net])
 }
 return {gapMil:at.length?+closest.toFixed(6):null,nets:at}
}
