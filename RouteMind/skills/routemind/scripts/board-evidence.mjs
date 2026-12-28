// Confirm top copper from the embedded device/footprint, PCB pad mapping,
// native physical pins, both netlists, and the actual Gerber flash. Treat
// this as supplementary evidence, never as permission to reroute a board.
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {topPadFlashes} from './cam-files.mjs'
import {lineDistance} from './copper.mjs'
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const near=(a,b,d=.001)=>Number.isFinite(a)&&Math.abs(a-b)<d
const check=(v,m)=>{if(!v)throw Error(m)}
const read=row=>JSON.parse(row.slice(row.indexOf('||')+2).trim().replace(/\|$/,'')||'null')
const unique=(m,k,v)=>{check(!m.has(k),'图元键值重复 '+k);m.set(k,v)}
export function indexBoard(b){
 const devices=new Map(),footprints=new Map(),components=new Map(),attrs=new Map(),maps=new Map(),rules=[]
 let doc,fp
 for(const [i,row] of b.rows.entries()){
  if(!row.trim())continue
  if(row.startsWith('{"type":"DOCHEAD"')){
   doc=read(row);fp=null
   if(doc.docType==='FOOTPRINT'){
    fp={pads:new Map()};unique(footprints,doc.uuid,fp)
   }
   continue
  }
  if(doc?.docType==='DEVICE'&&row.startsWith('{"type":"META"'))unique(devices,doc.uuid,read(row)?.attributes?.Footprint)
  if(fp&&row.startsWith('{"type":"CANVAS"'))fp.origin=read(row)
  if(fp&&row.startsWith('{"type":"PAD"')){
   const v=read(row)
   if(v)unique(fp.pads,JSON.parse(row.split('||')[0]).id,v)
  }
  if(doc?.docType!=='PCB'||!/^\{"type":"(?:COMPONENT|PAD_NET|ATTR|RULE)"/.test(row))continue
  const {type,id}=JSON.parse(row.split('||')[0]),v=read(row)
  if(!v)continue
  if(type==='COMPONENT')unique(components,id,{...v,index:i})
  if(type==='ATTR'&&['Designator','Device','Footprint'].includes(v.key))unique(attrs,v.parentId+'/'+v.key,v.value)
  if(type==='PAD_NET'){
   const [kind,parent,num,local]=JSON.parse(id)
   check(kind==='PAD_NET','焊盘网名记录无效')
   unique(maps,JSON.stringify([parent,num,local]),v.padNet)
  }
  if(type==='RULE')rules.push({key:JSON.parse(id),...v})
 }
 return {devices,footprints,components,attrs,maps,rules}
}
function position(c,origin,p){
 const x=p.centerX-origin.originX,y=p.centerY-origin.originY
 const a=c.angle*Math.PI/180
 return [c.x+x*Math.cos(a)-y*Math.sin(a),c.y+x*Math.sin(a)+y*Math.cos(a)]
}
export function verifiedPad(index,physical,t,netlists,flashes,origin){
 const {uid,id,fp,ref}=physical
 const a=netlists.schematic.components[uid],b=netlists.pcb.components[uid]
 const c=index.components.get(id),def=index.footprints.get(fp)
 const attr=k=>index.attrs.get(id+'/'+k)
 check(c&&c.attrs?.['Unique ID']===uid&&attr('Designator')===ref&&c.layerId===1&&physical.layer===1&&
  near(c.x,physical.x,1e-6)&&near(c.y,physical.y,1e-6)&&near(c.angle,physical.angle,1e-7)&&c.locked===physical.locked&&c.angle%90===0&&
  !c.pinSwap&&!c.layerIdReplacements?.length,'器件位置或身份不一致')
 const source=attr('Footprint')??index.devices.get(attr('Device'))
 check(fp&&def?.origin&&source===fp&&attr('Device')&&t.id.startsWith(id)&&t.parent===id,'封装或焊盘归属不明')
 const local=t.id.slice(id.length),p=def.pads.get(local),net=t.net
 for(const item of [a,b]){
  const pin=item?.pinInfoMap?.[t.num]
  check(item?.props.Designator===ref&&item.props['Unique ID']===uid&&item.props.Device===attr('Device')&&
   item.props.Footprint===fp&&pin?.number===t.num&&typeof net==='string'&&pin.net===net,'原理图、板图或实体引脚不一致')
 }
 const matches=physical.map.filter(q=>q.primitiveId===local)
 check(matches.length===1&&matches[0].padNumber===t.num&&matches[0].net===net&&p?.num===t.num&&
  index.maps.get(JSON.stringify([id,t.num,local]))===net,'焊盘网络或编号不符')
 check(p.layerId===1&&t.layer===1&&p.padType==='NORMAL'&&!p.hole&&!t.hole&&!t.dx&&!t.dy&&
  Math.hypot(p.padOffsetX??0,p.padOffsetY??0)<.05&&
  !p.specialPad?.length&&p.padAngle%90===0,'需要顶层正交无孔焊盘')
 const pt=position(c,def.origin,p),{padType:kind,width,height,radius}=p.defaultPad
 const angle=c.angle+p.padAngle
 check(['RECT','OVAL','ELLIPSE'].includes(kind)&&!radius&&kind===t.pad[0]&&width>0&&height>0&&
  (kind!=='ELLIPSE'||width===height)&&near(t.pad[1],width,.051)&&near(t.pad[2],height,.051)&&
  near(t.angle-angle,180*Math.round((t.angle-angle)/180),1e-6)&&near(t.x,pt[0],.051)&&near(t.y,pt[1],.051),'焊盘坐标、尺寸或角度不符')
 const [w,h]=angle%180?[height,width]:[width,height]
 const localPos=pt.map((v,i)=>v-origin[i])
 const hits=flashes.filter(q=>dist(q.xy,localPos)<.001)
 check(hits.length===1&&hits[0].kind===kind&&near(hits[0].w,w)&&near(hits[0].h,h),'顶层光绘没有对应的唯一焊盘')
 return {id:t.id,ref,num:t.num,net,xy:pt,w,h,kind,flash:hits[0],source:attr('Footprint')?'component':'device'}
}
export function topEvidence(s,data){
 const index=indexBoard(s.b),flashes=topPadFlashes(s.layers.get(1),true)
 const pad=(part,t)=>verifiedPad(index,part,t,data.pair.value,flashes,s.origin)
 return {index,pad}
}

// Sweep the actual plated and nonplated drill outputs once. VIA-specific
// Excellon files are a subset, never concatenate those into this sweep.
const round=x=>+x.toFixed(5)
const compare=(a,b)=>a<b?-1:a>b?1:0
export function drillIntersections(holes){
 const sorted=holes.map((h,i)=>{
  const {xy,diameter,length,slot,angle}=h
  check(xy.length===2&&[...xy,diameter,length,angle].every(Number.isFinite)&&diameter>0&&length>=diameter&&
   (slot===true||slot===false&&diameter===length),'未识别的钻孔尺寸或方向')
  const half=(length-diameter)/2,rad=angle*Math.PI/180,q=[Math.cos(rad)*half,Math.sin(rad)*half]
  const a=xy.map((n,i)=>n-q[i]),b=xy.map((n,i)=>n+q[i]),r=diameter/2
  return {i,a,b,r,low:Math.min(a[1],b[1])-r,high:Math.max(a[1],b[1])+r,
   left:Math.min(a[0],b[0])-r,right:Math.max(a[0],b[0])+r}
 }).sort((a,b)=>a.left-b.left)
 const pairs=[]
 for(const [i,u] of sorted.entries()){
  for(let j=i+1;j<sorted.length&&sorted[j].left<u.right;j++){
   const v=sorted[j]
   if(u.low>=v.high||u.high<=v.low)continue
   const gap=lineDistance(u.a,u.b,v.a,v.b)-u.r-v.r
   if(gap<-.001)pairs.push({i:u.i,j:v.i,gap:round(gap),coincident:dist(holes[u.i].xy,holes[v.i].xy)<.0005})
  }
 }
 return pairs
}
const names=t=>t.owners.map(o=>o.id).sort()
const indexPair=ids=>JSON.stringify(ids.toSorted())
export function plotDrills(s,data){
 const cells=new Map(),cell=(xy,i=0,j=0)=>(Math.floor(xy[0])+i)+':'+(Math.floor(xy[1])+j)
 const add=t=>{
  const k=cell(t.xy)
  if(!cells.has(k))cells.set(k,[])
  cells.get(k).push(t)
 }
 for(const v of s.vias)add({xy:v.a,id:v.id,net:v.net,diameter:v.value.holeDiameter,kind:'via',plated:true,slot:false})
 for(const c of data.pads.value.components)for(const p of c.pads){
  if(!p.hole||p.layer!==12||!['ROUND','SLOT'].includes(p.hole[0]))continue
  const [kind,diameter,length]=p.hole
  // Only associate native drill positions with known small quantization
  // error. Large offsets remain unassigned and still enter the sweep.
  if(Math.hypot(p.dx??0,p.dy??0)>.05)continue
  add({xy:[p.x,p.y],id:p.id,ref:c.ref,pin:p.num,kind:'pad',net:p.net,plated:p.plated,
   diameter,slot:kind==='SLOT',length,angle:p.angle+p.holeAngle})
 }
 const map=(items,plated)=>items.map(h=>{
  const xy=h.xy.map((n,i)=>n+s.origin[i]),owners=[]
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(const t of cells.get(cell(xy,i,j))??[]){
   const eps=t.kind==='via' ? .001 : .075
   if(t.slot!==h.slot||plated!==t.plated||!near(h.diameter,t.diameter,eps)||
      !t.xy.every((x,k)=>near(x,xy[k],eps)))continue
   if(h.slot&&(!near(t.length,h.length,eps)||h.length-h.diameter>.001&&
     (!Number.isFinite(t.angle)||Math.abs(Math.sin((h.angle-t.angle)*Math.PI/180))>.0001)))continue
   owners.push({id:t.id,kind:t.kind,net:t.net,...(t.ref?{ref:t.ref,pin:t.pin}:{})})
  }
  return {...h,xy,plated,owners}
 })
 const all=[...map(s.holes,true),...map(s.np,false)]
 const rows=new Set(s.rows.filter(t=>t.errorObjType==='Hole to Hole').map(t=>indexPair(t.objs)))
 const tagged=new Map()
 for(const [i,h] of all.entries())if(h.owners.length===1){
  const id=h.owners[0].id
  if(!tagged.has(id))tagged.set(id,[])
  tagged.get(id).push(i)
 }
 const describe=h=>({xy:h.xy.map(round),diameter:round(h.diameter),length:round(h.length),angle:round(h.angle),
  slot:h.slot,plated:h.plated,owners:h.owners})
 const pairs=drillIntersections(all).map(({i,j,gap,coincident})=>{
  const a=all[i],b=all[j],ids=names(a).concat(names(b))
  const unique=a.owners.length===1&&b.owners.length===1&&ids[0]!==ids[1]&&ids.every(id=>tagged.get(id)?.length===1)
  return {a:describe(a),b:describe(b),gap,coincident,
   viaOnly:a.owners.length>0&&b.owners.length>0&&[...a.owners,...b.owners].every(t=>t.kind==='via'),
   reported:unique?rows.has(indexPair(ids)):null}
 })
 const match=id=>tagged.get(id)?.length===1?describe(all[tagged.get(id)[0]]):null
 return {match,summary:{plated:s.holes.length,nonplated:s.np.length,slots:all.filter(t=>t.slot).length,
  withOwner:all.filter(h=>h.owners.length===1&&tagged.get(h.owners[0].id)?.length===1).length,
  overlapPairs:pairs.length,viaPairs:pairs.filter(t=>t.viaOnly).length,
  noNativePair:pairs.filter(t=>t.reported===false).length},pairs}
}
const normalize=s=>s.match(/^'(.+)'$/)?.[1]??s
const sorted=x=>x.toSorted(compare)
export function netEvidence(scan,pair){
 const nets=new Map(),missing=[],disagreements=[],indeterminate=[],affected=new Set()
 for(const row of scan.rows){
  const a=row.schematic,b=row.pcb
  if(typeof a!=='string'||typeof b!=='string'){missing.push(row);affected.add(a);affected.add(b);continue}
  if(a!==b){disagreements.push(row);affected.add(a);affected.add(b);continue}
  if(!a)continue
  if(!nets.has(a))nets.set(a,[])
  nets.get(a).push(row.label)
 }
 for(const net of affected)nets.delete(net)
 const c=pair.comparison
 const valid=c&&!c.error&&c.pcbUuid===pair.pcbUuid&&pair.pages?.length&&pair.pages.every(t=>t.parent===c.parent)&&
  eq(c.self,[])&&Array.isArray(c.diff)
 const cases=[],seen=new Set()
 let absorbed=0,caseGroups=0,caseRefs=0
 if(valid){
  const aliases=new Map()
  for(const row of c.diff){
   const type=row.type?.toUpperCase(),a=row.net1??row.netlist1Name,b=row.net2??row.netlist2Name
   if(typeof row.object!=='string'||![a,b].every(items=>Array.isArray(items)&&items.every(v=>typeof v==='string'))){
    indeterminate.push('无法解析的网表比较项');continue
   }
   const key=nets.has(row.object)?row.object:normalize(row.object)
   if(type==='NET'&&a.length&&!b.length&&nets.has(key)&&eq(sorted(a),sorted(nets.get(key)))&&!seen.has(key)){
    seen.add(key);absorbed++;continue
   }
   if(type==='COMPONENT'&&!!a.length!==!!b.length){
    const id=row.object.toLowerCase()
    if(!aliases.has(id))aliases.set(id,[])
    aliases.get(id).push({name:row.object,a,b});continue
   }
   indeterminate.push(row.object)
  }
  for(const entries of aliases.values()){
   const first=entries.find(t=>t.a.length),second=entries.find(t=>t.b.length)
   if(entries.length===2&&first&&second&&first.name!==second.name&&eq(sorted(first.a),sorted(second.b))){
    cases.push({from:first.name,to:second.name,refs:sorted(first.a)});caseGroups++;caseRefs+=first.a.length
   }else indeterminate.push(...entries.map(t=>t.name))
  }
 }
 return {nets,missing,disagreements,cases,indeterminate,summary:{
  equalConnected:nets.size,terminals:[...nets.values()].reduce((s,t)=>s+t.length,0),
  unequal:disagreements.length,oneSide:missing.length,channelDifferences:scan.channels.length,
  nativeRows:valid?c.diff.length:null,oneSidedRowsMatched:absorbed,caseGroups,caseRefs,
  unresolved:valid?indeterminate.length:null}}
}
export function boardReport(s,data,scan){
 const review=netEvidence(scan,data.pair.value),holes=plotDrills(s,data),verified=topEvidence(s,data)
 const parts=data.pads.value.components
 const missing=review.missing.map(t=>{
  const ps=parts.filter(v=>v.ref===t.ref).flatMap(v=>v.pads.filter(p=>t.label===t.ref+'.'+p.num))
  const pad=ps.length===1?ps[0]:null
  return {label:t.label,pages:t.pages,schematic:t.schematic??null,pcb:t.pcb??null,
   drill:pad?holes.match(pad.id):null}
 })
 const external=new Set(scan.issues.filter(t=>t.kind==='PROPERTY'&&!t.source&&t.key==='Footprint').map(t=>t.uid))
 const extra=[],unverified=[]
 for(const part of parts)if(external.has(part.uid))for(const t of part.pads){
  try{
   const pad=verified.pad(part,t)
   if(pad.source==='device')extra.push({label:part.ref+'.'+t.num,net:t.net,xy:pad.xy.map(round),kind:pad.kind})
  }catch(e){unverified.push({label:part.ref+'.'+t.num,reason:e.message})}
 }
 const summary={...review.summary,...holes.summary,topFromDevice:extra.length,pendingDevicePads:unverified.length,
  footprintHints:scan.issues.filter(t=>t.kind==='PROPERTY'&&t.key==='Footprint').length}
 return {source:s.b.digest,summary,pairs:holes.pairs,missing,channels:scan.channels,cases:review.cases,other:review.indeterminate,
  disagreements:review.disagreements.map(t=>({label:t.label,schematic:t.schematic,pcb:t.pcb})),extra,unverified,
  nativeError:s.rows.some(t=>t.errorObjType==='Netlist Error')}
}
export function boardEvidencePage(report){
 const payload=JSON.stringify(report).replaceAll('<','\\u003c')
 return readFileSync(new URL('./board-evidence.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload)
}
