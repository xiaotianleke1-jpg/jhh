// Two synthetic stress fixtures. Only exact public inputs are accepted.
// Local practice copies only. Physical thicknesses are test values.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdirSync} from 'node:fs'
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs'
import {laneMap} from '../skills/routemind/scripts/lanes.mjs'
import {routingStack} from '../skills/routemind/scripts/layer-stack.mjs'
import {markerSource} from '../skills/routemind/scripts/marker-source.mjs'
import {copySchematic} from '../skills/routemind/scripts/schematic-source.mjs'
import {write,project,inspectCopy,repourCopy} from '../skills/routemind/scripts/agent-host.mjs'

export const badgeSource='0536f385f9fd4093fc865629a34dd69347afbb7f13863bf1e8d77bb8db64d7e0'
export const badgeSheets='a845039d285dd7b5785dc3efa81b92e4665e0215ad9ffab705e5705ce4cab4ca'
export const badgeInput='0c71ccb6961f3aed0584989ee6d80d759e3209abd8f76cfcae092f3e2bd2b74c'
export const badgeLinked='78b4baec70f0c193b5801d621efec82d12cc29bd66322524a235d89b6625c048'
export const memorySource='176aa4d6f7b84aac623b2735dcd61404f0028f4986656bde767536b030eb47c8'
export const memorySheets='203685381395e14619bb64dd5ca4a1a333e93108ba4e71ac9b0a56a636d4fd13'
export const memoryRaw='115c8793999f122416284137a6389950663bb89e1975418c70e78038acef720d'

const obj=t=>JSON.parse(t.slice(t.indexOf('||')+2).trim().replace(/\|$/,''))
const count=(a,fn)=>Object.fromEntries(Object.entries(Object.groupBy(a,fn)).map(([n,x])=>[n,x.length]))
function pcbRows(b,types){
 let on=false
 return b.rows.filter(t=>{
  if(t.startsWith('{"type":"DOCHEAD"'))on=obj(t).docType==='PCB'
  return on&&!t.trim().endsWith('|||')&&types.some(k=>t.startsWith('{"type":"'+k+'"'))
 })
}
const phys=b=>pcbRows(b,['LAYER_PHYS']).map(t=>[JSON.parse(JSON.parse(t.split('||')[0]).id)[1],obj(t)])
const dielectric=[4.283,8,4.283,8,5.5,8,4.283,8,4.283]
function stackCopy(b,extra,plane,add,names){
 const cr=b.rows[b.routeIndex].endsWith('\r')?'\r':''
 const rows=b.rows.slice(),extras=[],ruler=new Map(phys(b))
 const recode=(i,value)=>rows[i]=rows[i].split('||')[0]+'||'+JSON.stringify(value)+'|'+cr
 const put=(type,id,t)=>extras.push(JSON.stringify({type,ticket:1,id})+'||'+JSON.stringify(t)+'|'+cr)
 const stock=l=>l<361?{...ruler.get(17)??ruler.get(1),thickness:.689,zIndex:1002+2*(l-15)}:
  {...ruler.get(363)??ruler.get(361),material:'FR4 TEST',thickness:dielectric[l-361],zIndex:1001+2*(l-361)}
 for(const l of extra){
  assert.ok(!ruler.has(l))
  put('LAYER_PHYS',JSON.stringify(['LAYER_PHYS',l]),stock(l))
 }
 for(const [i,l] of add.entries())put('POUR',sha('TEST GND '+l).slice(0,16),{
  ...plane,layerId:l,name:'JHH-TEST-REF-'+l,...(plane.layerId===18?{order:109+i}:{}),zIndex:200001+i})
 let active=false
 for(const [i,t] of b.rows.entries()){
  if(t.startsWith('{"type":"DOCHEAD"'))active=obj(t).docType==='PCB'
  if(!active||!(t.startsWith('{"type":"LAYER"')||t.startsWith('{"type":"LAYER_PHYS"')))continue
  const head=JSON.parse(t.split('||')[0]),l=JSON.parse(head.id)[1],v=obj(t)
  if(head.type==='LAYER'&&l>=23-names.length&&l<=22){
   assert.ok(v.use===false&&v.layerType==='SIGNAL'&&v.locked===false)
   recode(i,{...v,use:true,show:true,layerName:names[l-23+names.length]})
  }
  if(head.type==='LAYER_PHYS'&&(l>=15&&l<=22||l>=361&&l<=369))recode(i,stock(l))
 }
 return {rows,extras,recode}
}

export function emptyBadge(o,data){
 assert.equal(o.b.digest,badgeSource)
 assert.equal(o.schematic?.digest,badgeSheets)
 const {b,schematic}=o
 const {next,board}=markerSource(b,schematic,data,{uid:'UNIQUEU6',id:'760420f8efa05827',ref:'U6'},[1900,200])
 const linked=parseBoard(board('$1I1023'))
 const dropped=new Set(pcbRows(linked,['LINE','VIA','POURED']))
 const text=linked.rows.filter(t=>!dropped.has(t)).join('\n').trimEnd().replace(/\|$/,'')
 return {src:text,b:parseBoard(text),schematic:next,meta:o.meta}
}

export function expandBadge({b}){
 assert.equal(b.digest,'d7c9e5069655e2eed2d667d7c47adca3a67e895592d38d0e57d95e16354ee95a')
 const ground=pcbRows(b,['POUR']).map(obj).find(t=>t.netName==='GND'&&t.layerId===15)
 const {rows,extras}=stackCopy(b,[15,16,17,18,19,20,21,22,362,363,364,365,366,367,368,369],
  ground,[18,21],['Bus 1','GND L5','Bus 2','Bus 3','GND L8','Bus 4'])
 rows.splice(b.routeIndex,0,...extras)
 const empty=t=>t.trim().endsWith('|||')
 const live=new Set(rows.filter(t=>!empty(t)&&t.trim()).map(t=>JSON.parse(t.split('||')[0]).id))
 const discarded=rows.filter(empty)
 assert.equal(discarded.length,20697)
 assert.ok(discarded.every(t=>!live.has(JSON.parse(t.split('||')[0]).id)))
 const src=rows.filter(t=>!empty(t)).join('\n'),after=parseBoard(src)
 assert.equal(phys(after).length,25);assert.equal(after.inventory.POUR,6)
 assert.equal(after.digest,badgeInput)
 assert.equal(routingStack(after).order.length,10)
 return {src,b:after}
}

export function expandH610(o){
 const {b}=o
 assert.equal(b.digest,memorySource)
 assert.equal(o.schematic?.digest,memorySheets)
 const map=laneMap(o.src)
 const targets=new Map(map.lanes.flatMap(g=>[...g.data,...g.strobe].map(n=>[n,g.channel==='A'?[15,22]:[17,20]])))
 const plane=pcbRows(b,['POUR']).map(obj).find(t=>t.netName==='GND'&&t.layerId===18)
 const {rows,extras,recode}=stackCopy(b,[19,20,21,22,366,367,368,369],plane,[19,21],['GND L6','DDR B','GND L8','DDR A'])
 const moved=[]
 for(const t of b.shapes){
   const pair=targets.get(t.net)
   if(t.type!=='LINE'||!pair||t.layer!==pair[0])continue
   recode(t.index,{...t.value,layerId:pair[1]});moved.push(t)
 }
 rows.splice(b.routeIndex,0,...extras)
 const src=rows.join('\n'),after=parseBoard(src)
 assert.equal(b.inventory.LINE,after.inventory.LINE)
 assert.equal(b.inventory.VIA,after.inventory.VIA)
 assert.equal(phys(after).length,25)
 assert.equal(after.inventory.POUR,b.inventory.POUR+2)
 for(const s of b.shapes){
   const q=after.items.get(s.id)
   const pair=targets.get(s.net)
   if(!s.via&&pair&&s.layer===pair[0])assert.deepEqual({...q.value,layerId:s.layer},s.value)
   else assert.equal(b.rows[s.index],after.rows[q.index])
 }
 assert.equal(after.digest,memoryRaw)
 assert.equal(routingStack(after).order.length,10)
 return {src,b:after,moved:count(moved,t=>t.layer),nets:new Set(moved.map(t=>t.net)).size}
}


export function interruptByteBank(ref,channel='A',start=0,size=32){
 assert.ok(['A','B'].includes(channel)&&[0,8,16,24,32,40,48,56].includes(start)&&
  [8,16,24,32,40,48,56,64].includes(size)&&start+size<=64)
 assert.equal(ref.schematic.digest,memorySheets)
 assert.equal(ref.b.inventory.POURED,111)
 const names=Array.from({length:size},(_,i)=>'M_DATA_'+channel+(i+start))
 const skip=ref.b.shapes.filter(t=>t.layer===(channel==='A'?22:20)&&names.includes(t.net))
 assert.ok(skip.every(s=>s.type==='LINE'&&s.value.locked)&&new Set(skip.map(t=>t.net)).size===size)
 const del=new Set(skip.map(s=>s.index))
 const src=ref.b.rows.filter((_,i)=>!del.has(i)).join('\n')
 return {src,removed:skip.length}
}

export function buildFixture(type,input,out,log=console.log){
 const o=project(input)
 let src,sch=o.schematic,meta=o.meta
 if(type==='matrix'){
  assert.equal(o.b.digest,badgeSource)
  assert.equal(sch?.digest,badgeSheets)
  assert.equal(sha(o.meta),'eba66527fe7da35f4ed1c98c41ff2b30c3366ef10e3890b9925cd1e041615cb3')
  log('在副本核对公开样板 U6、图纸及库图形')
  const {data}=inspectCopy(join(out,'association'),o.meta,o.src,[...o.b.nets.keys()].filter(Boolean),
   undefined,false,{...sch,auditPage:sch.pages[0].uuid,compareNets:true})
  const base=emptyBadge(o,data)
  sch=base.schematic
  assert.equal(sch.digest,badgeLinked)
  src=expandBadge(base).src
 }else{
  assert.ok(['memory','channel','median','guided'].includes(type))
  assert.equal(sha(o.meta),'3a9b4656676836c4ec5ef8c8b9aa3341c7e787007ba8150b0db7fc0ede490ccf')
  const raw=expandH610(o),p=join(out,'reference')
  log('生成 H610 十层对照副本，重新填充铺铜')
  const {saved,raw:check}=repourCopy(p,o.meta,raw.src,undefined,sch)
  write(join(out,'repour.json'),check)
  assert.equal(check.value.pours.rebuilt,111)
  const ref=project(p)
  assert.equal(saved,ref.src)
  meta=ref.meta
  const gap=interruptByteBank(ref,'A',0,type==='memory'?32:64)
  assert.equal(gap.removed,type==='memory'?2718:4094)
  src=gap.src
 }
 o.unchanged()
 const dir=join(out,'input')
 mkdirSync(dir)
 mkdirSync(join(dir,'pcb'))
 write(join(dir,'Review.eprj3'),meta)
 write(join(dir,'pcb','PCB.epcb2'),src)
 copySchematic(dir,sch)
 const verify=project(dir)
 assert.equal(verify.src,src)
 assert.equal(verify.schematic.digest,sch.digest)
 return dir
}
