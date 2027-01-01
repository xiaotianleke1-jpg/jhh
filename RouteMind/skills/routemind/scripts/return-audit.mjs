// Same-session, positive artwork only. Never infer that a net is safe.
import assert from 'node:assert/strict'
import {routingStack,verifyNativeStack} from './layer-stack.mjs'
import {readArchive,drillFile,plotStream} from './cam-files.mjs'
import {copperArtwork,regionLookup} from './pour-region.mjs'
import {referenceIndex} from './reference-projection.mjs'
import {inspected} from './legacy.mjs'

const key=p=>p.map(x=>Math.round(x*2540)).join(',')
const sorted=a=>a.map(t=>JSON.stringify(t)).sort()
const match=(a,b,why)=>assert.deepEqual(sorted(a),sorted(b),why)
const segment=(a,b,w)=>[...([key(a),key(b)].sort()),Math.round(w*2540)]
export function checkTracks(raw,lines){
 const s=plotStream(raw).commands
 assert.ok(!s.includes('%LP')&&s.includes('G04 Scale: 100 percent, Rotated: No, Reflected: No*'))
 const parts=s.split('G04 Track Start*'),tail=parts[1]?.split('G04 Track End*')
 assert.ok(parts.length===2&&tail?.length===2,'没有独立走线光绘段')
 let at,width
 const seen=[]
 for(const row of tail[0].split('\n').filter(Boolean)){
  const a=/^SELECT C,(\d+(?:\.\d+)?)$/.exec(row)
  if(a){width=+a[1]/.0254;at=null;continue}
  const m=/^G01X(-?\d+)Y(-?\d+)D0([12])\*$/.exec(row)
  assert.ok(m&&width>0,'仅支持直线圆光圈')
  const next=[+m[1]/2540,+m[2]/2540]
  if(m[3]==='1'){
   assert.ok(at,'缺少光绘起点')
   seen.push(segment(at,next,width))
  }
  at=next
 }
 match(seen,lines.map(t=>segment(t.a,t.b,t.r*2)),'走线与光绘不符，请检查坐标原点、分段和线宽')
}
export function chain(lines){
 const links=new Map(),coord=new Map()
 for(const {a,b,r} of lines){
  assert.ok(r>0&&r===lines[0].r&&String(a)!==String(b))
  for(const [p,q] of [[a,b],[b,a]]){
   const k=String(p)
   if(!links.has(k))links.set(k,[])
   links.get(k).push(String(q))
   coord.set(k,p)
  }
 }
 const ends=[...links.keys()].filter(k=>links.get(k).length===1).map(k=>coord.get(k)).sort((a,b)=>a[0]-b[0]||b[1]-a[1])
 assert.ok(ends.length===2&&[...links.values()].every(l=>l.length<=2))
 const path=[ends[0]]
 let prev,now=String(path[0])
 while(now){
  const next=links.get(now).find(k=>k!==prev)
  if(next)path.push(coord.get(next))
  prev=now;now=next
 }
 assert.equal(path.length,lines.length+1)
 return path
}
export function inspectLayer(b,data,layer,ref){
 const {order}=routingStack(b)
 assert.ok(Number.isInteger(layer)&&Number.isInteger(ref)&&layer>=1&&layer<=order.length&&
  ref>1&&ref<order.length&&Math.abs(layer-ref)===1,'请选择相邻的信号层和内层参考铜')
 const id=order[layer-1],plane=order[ref-1]
 const target=data.net.value.target
 for(const k of ['net','lines','cam','drc']){
  assert.ok(data[k].ok)
  assert.deepEqual(data[k].value.target,target)
 }
 assert.equal(target.uuid,b.uuid)
 assert.equal(data.lines.value.source,b.digest)
 verifyNativeStack(b,data.lines.value)
 const {rows,rats}=inspected(data.drc,target)
 assert.ok(!b.deleted&&!b.arcs.length&&!b.unsupported.length&&!b.unsupportedArcNets.size,'有未支持的板图对象')
 const pours=b.rows.filter(t=>t.startsWith('{"type":"POUR"')).map(t=>JSON.parse(t.split('||')[1].replace(/\|$/,''))).filter(v=>v.layerId===plane)
 assert.ok(pours.length===1&&pours[0].pourType.pourType==='SOLID'&&pours[0].netName&&b.inventory.POUR===b.inventory.POURED,'参考层须为单个已铺实心铜区')
 const net=pours[0].netName
 const vias=b.shapes.filter(t=>t.via)
 assert.ok(vias.length>0&&!b.shapes.some(t=>t.layer===plane)&&vias.every(t=>t.value.viaType==='NORMAL'&&!t.value.unusedInnerLayers?.length),'需要完整通孔与独立参考面')
 const lines=b.shapes.filter(t=>t.layer===id)
 assert.ok(lines.length&&lines.length<=20000,'目标层没有直线或超出预算')
 const snap=t=>t.map(x=>typeof x==='number'?+x.toFixed(6):x)
 match(data.lines.value.shapes.filter(a=>a[2]===id).map(snap),lines.map(t=>snap([t.id,t.net,id,...t.a,...t.b,t.r*2,!!t.value.locked])),'宿主与工程线段不同')
 const files=readArchive(data.cam,target)
 const inner=n=>'Gerber_InnerLayer'+(n-1)+'.G'+(n-1)
 checkTracks(files.get(layer===1?'Gerber_TopLayer.GTL':layer===order.length?'Gerber_BottomLayer.GBL':inner(layer)),lines)
 const drill=[...files.keys()].filter(k=>/\.DRL$/i.test(k))
 assert.ok(drill.every(k=>/^Drill_PTH_Through(_Via)?\.DRL$/.test(k))&&drill.includes('Drill_PTH_Through.DRL'),'仅核对普通通孔，存在其他钻孔或缺少主钻孔文件')
 for(const name of drill){
  const holes=drillFile(files.get(name),name.slice(6,-4))
  match(holes.map(t=>[key(t.xy),Math.round(t.diameter*2540),t.slot]),vias.map(t=>[key(t.a),Math.round(t.value.holeDiameter*2540),false]),'钻孔与源文件不一致')
 }
 const {regions,strokes}=copperArtwork(files.get(inner(ref)))
 assert.equal(regions.length,1,'存在多个铜区，不能确认参考网')
 const inside=regionLookup(.15,16),hits=vias.filter(v=>inside(regions[0],v.a))
 assert.ok(hits.length&&hits.every(v=>v.net===net),'缺少同网过孔证据或存在异网过孔')
 const area=referenceIndex(regions,vias.map(v=>({xy:v.a,r:v.value.holeDiameter/2})),strokes)
 // Display only. Measurements above always use the unrounded contours,
 // holes and strokes. The inset deliberately draws just the region.
 const contour=regions[0].path.map(p=>p.map(x=>Math.round(x*100)))
 const drills=vias.map(v=>[...v.a,v.r,v.value.holeDiameter/2,v.net])
 const traces=[],skipped=[]
 for(const group of Object.values(Object.groupBy(lines,t=>t.net))){
  const {net,r}=group[0]
  let path
  try{assert.ok(net);path=chain(group)}
  catch(e){
   if(e.code!=='ERR_ASSERTION')throw e
   skipped.push({net,segments:group.length});continue
  }
  traces.push({net,layer,ref,width:r*2,path,...area.trace(path,2*r)})
 }
 assert.ok(traces.length,'没有能独立复核的等宽单链')
 return {status:'HOLD',source:b.digest,layer,ref,net,witnesses:hits.length,segments:lines.length,
  contour,drills,errors:rows.length,ratlines:rats.length,skipped,traces}
}
