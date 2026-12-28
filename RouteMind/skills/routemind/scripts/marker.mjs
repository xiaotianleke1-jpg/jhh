import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {parseBoard,sha} from './copper.mjs'
import {pinlessCheck} from './schematic.mjs'
import {formatData,stableFindings} from './legacy.mjs'
import {verifiedCopperSnapshot} from './stitch-spacing.mjs'
import {netEvidence,plotDrills} from './board-evidence.mjs'
import {retainedContacts} from './pad-array.mjs'
import {markerSource,sheetEvidence} from './marker-source.mjs'
import {slotEvidence} from './slot-evidence.mjs'
import {fileDigests} from './cam-files.mjs'
const check=(ok,m)=>{if(!ok)throw Error(m)}
const strip=({projectId,...rest})=>rest
const markerIssue=t=>t.kind==='PCB_ONLY_PINLESS'
export const markerCandidate=(b,sch)=>sch?.pages.length===1&&b.inventory.LINE&&b.rows.some(l=>
 l.startsWith('{"type":"COMPONENT"')&&l.includes('"Unique ID":""'))
export function markerTicket(r,site=r.site){
 check(r.sites.some(p=>eq(p,site)),'选择的位置不在图页候选中')
 return {action:'link-marker',sha256:r.source,schematicHash:r.sheets,proof:r.proof,site,ref:r.ref,
  confirmMarker:true,confirmBOM:true,confirmFormat:true,copyOnly:true}
}
function evidence(src,data,sch){
 const scan=pinlessCheck(src,data,sch),s=verifiedCopperSnapshot(parseBoard(src),data),b=s.b
 const {pair,net,drc}=data,t=net.value.target
 const {f}=sheetEvidence(sch,data)
 check(drc.value.before.active==='active'&&drc.value.before.passed===!s.rows.length&&
  s.rows.every(e=>e.errorType==='Netlist Error'&&e.ruleName==='Import Changes'),'存在未处理的 PCB 电气报错')
 for(const k of ['lines','bus','lengths','pads','cam','pair','drc']){
  const a=data[k]
  check(a?.ok&&['tabId','parentProjectUuid','uuid','documentType'].every(i=>t[i]&&a.value.target[i]===t[i]),'采集图页不一致 '+k)
 }
 const {schDrc,comparison}=pair.value
 check(Array.isArray(schDrc)&&schDrc.every(t=>t.type==='warn'&&Array.isArray(t.primitives)),'缺失原理图检查或存在原理图错误')
 const lines=data.lines.value
 check(lines.source===b.digest&&!lines.absent.length&&lines.shapes.length===b.inventory.LINE&&
  new Set(lines.shapes.map(t=>t[0])).size===lines.shapes.length,'原生走线不完整')
 for(const [id,n,l,x,y,u,v,w,locked] of lines.shapes){
  const q=b.items.get(id)
  check(q?.type==='LINE'&&eq([n,l,w,locked],[q.net,q.layer,2*q.r,q.value.locked])&&
   Math.hypot(x-q.a[0],y-q.a[1],u-q.b[0],v-q.b[1])<1e-7,'原生线段不匹配')
 }
 const logical=netEvidence(scan,pair.value)
 check(!logical.summary.unequal&&!logical.summary.oneSide&&comparison?.parent===sch.uuid&&
  logical.summary.unresolved!==null&&comparison?.self?.length===0&&logical.nets.size&&
  logical.summary.oneSidedRowsMatched===logical.nets.size,'逐脚网表或单侧比较项未完全核实')
 const labels=scan.rows.map(t=>t.label)
 check(labels.length===scan.summary.pins&&new Set(labels).size===labels.length,'存在重复逻辑引脚')
 const lengths=data.bus.value.lengths
 check(lengths.length===logical.nets.size&&eq(lengths.map(t=>t.net).sort(),[...logical.nets.keys()].sort()),
  '缺少全板原生网络长度')
 const contacts=retainedContacts(s,data,scan,[])
 check(!plotDrills(s,data).pairs.length,'存在重叠钻孔')
 const format=formatData(src,b,data.fmt)
 const fixed={slots:slotEvidence(s,data,scan),lines:lines.shapes,vias:data.bus.value.vias,lengths,pairs:data.lengths.value.pairs,
  plots:fileDigests(s.files,true),issues:scan.issues.filter(t=>!markerIssue(t)),pins:scan.rows,contacts,schDrc,
  single:comparison.diff.filter(t=>t.type==='NET')}
 return {s,scan,fixed,logical:logical.summary,format,f,project:t.parentProjectUuid,pair:pair.value,
  pads:data.pads.value.components}
}
export function markerPlan(src,data,sch,request){
 const initial=evidence(src,data,sch),{s,scan,fixed,pair,logical,f}=initial
 const signs=scan.issues.filter(markerIssue),m=signs[0]
 check(signs.length===1&&s.rows.length===1&&!scan.channels.length&&logical.unresolved===1&&
  eq(pair.comparison.diff.filter(t=>t.type!=='NET'),[{type:'COMPONENT',object:m.name,net1:[],net2:[m.ref]}]),
  '需要唯一的纯丝印标记和对应的网表差异')
 const {details,next,board}=markerSource(s.b,sch,data,m,request?.site)
 const review={...details,source:s.b.digest,sheets:sch.digest,nets:logical.equalConnected,connected:logical.terminals,
  pins:scan.summary.pins,nc:scan.summary.nc,retained:fixed.contacts.map(t=>t.label),
  sheetWarnings:fixed.schDrc.map(t=>({rule:t.rule,count:t.primitives.length})),formatErrors:[initial.format.counts.error,f.summary.error]}
 const {site,sheetHash,...stable}=review
 const report={...review,slots:fixed.slots,proof:sha(JSON.stringify([stable,fixed.schDrc]))}
 const ticket=markerTicket(report)
 check(!request||eq(ticket,request),'标记、原理图或确认信息已变化，请重新检查')
 return {initial,report,ticket,next,board}
}
function unchangedPartMaps(a,z,r,channel){
 const pcb=structuredClone(strip(a.pcb)),sch=structuredClone(strip(a.schematic))
 const key=r.uid,props=pcb.components[key].props
 props['Unique ID']=key;props['Channel ID']=channel
 check(eq(pcb,strip(z.pcb)),'除批准的标识外 PCB 网表有变化')
 const linked=z.schematic.components[key]
 check(linked&&eq(linked.pinInfoMap,{})&&eq(linked.props,{...props,'Channel ID':channel||linked.props['Channel ID'],Symbol:r.symbol})&&
  eq(linked.altLibs,{devices:[],footprints:[]})&&!Object.hasOwn(sch.components,key),'图页标记意外包含引脚、替代库或属性差异')
 sch.components[key]=linked
 check(eq(sch,strip(z.schematic)),'原理图其他器件或网络发生变化')
}
function validate(plan,data,channel){
 const {initial:a,next,report:r}=plan
 const z=evidence(plan.board(channel),data,next)
 check(a.project!==z.project&&eq(a.fixed,z.fixed),'复检会话、引脚、钻孔、走线、制版输出或原理图警告发生变化')
 const expected=a.pads.map(t=>t.id===r.id?{...t,uid:r.uid}:t)
 check(eq(z.pads,expected),'器件位置、方向、标识或焊盘发生变化')
 check(!z.format.counts.error&&!z.format.counts.warning&&!z.f.summary.error&&!z.f.summary.warning&&
  [z.format.problems,z.f.problems].every(list=>list.every(t=>t.severity==='info'&&t.code==='REF_UNVERIFIABLE'&&t.type==='META')),
  '存在未解决的格式问题')
 check(!z.logical.unresolved&&z.logical.nativeRows===r.nets&&z.scan.summary.components===a.scan.summary.components+1,
  '网表差异未解释或新增器件数不符')
 unchangedPartMaps(a.pair,z.pair,r,channel)
 return z
}
// Discover the actual channel in an independent native session. The order
// of deleted and live sheet instances makes guessing this identifier unsafe.
export function markerProbe(plan,data){
 const mid=validate(plan,data,''),{initial,report:r}=plan
 const channel=mid.pair.schematic.components[r.uid].props['Channel ID']
 check(/^\$\d+I\d+$/.test(channel)&&!Object.values(initial.pair.schematic.components).some(c=>c.props['Channel ID']===channel)&&
  eq(mid.scan.channels,[{uid:r.uid,ref:r.ref,id:r.id,from:'',to:channel}])&&
  eq(stableFindings(mid.s.rows),stableFindings(initial.s.rows)),'未能从独立读回确认唯一通道')
 return {channel,project:mid.project,candidate:plan.board(channel)}
}
export function verifyMarker(plan,probe,last){
 const result=markerProbe(plan,probe),z=validate(plan,last,result.channel)
 const {report:r,initial:a}=plan
 check(z.project!==result.project&&!z.s.rows.length&&!z.scan.channels.length,'重开后仍有网表错误、通道差异或会话重复')
 return {type:'link-marker',status:'HOLD',source:r.source,hash:z.s.b.digest,schematicHash:plan.next.digest,site:r.site,
  ref:r.ref,channel:result.channel,nets:r.nets,pins:r.pins,connected:r.connected,nc:r.nc,files:z.s.files.size,
  lines:z.s.b.inventory.LINE,vias:z.s.vias.length,pads:z.s.pads.length,schematicComponents:z.scan.summary.components,
  beforeComponents:a.scan.summary.components,formatBefore:r.formatErrors,formatAfter:[z.format.counts.error,z.f.summary.error],
  caches:r.dropped.length,drc:[a.s.rows.length,z.s.rows.length],ratlines:[a.s.rats.length,z.s.rats.length],
  matched:z.logical.oneSidedRowsMatched,retained:r.retained,sheetWarnings:r.sheetWarnings,
  warning:'两边逐脚核对通过，仍须核实标记位置、BOM、原理图警告及实物。仅供复核。'}
}
export function markerPage(plan,verified){
 const payload=JSON.stringify({report:plan.report,ticket:plan.ticket,verified}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./marker.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload)
}
