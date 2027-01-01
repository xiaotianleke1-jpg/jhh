// Independent readback for the jhh four-terminal coupon only.
// Do not use this restricted positive-polarity Gerber reader on other boards.
import assert from 'node:assert/strict'
import {parseBoard,lineDistance,sha} from './copper.mjs'
import {routingStack,verifyNativeStack} from './layer-stack.mjs'
import {readArchive,drillFile} from './cam-files.mjs'
import {inspected} from './legacy.mjs'
import {stack} from './kelvin-ten.mjs'
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<.0000011,'读数有差异 '+a+' / '+b)
const sorted=a=>a.map(t=>JSON.stringify(t)).sort()
const match=(a,b)=>assert.deepEqual(sorted(a),sorted(b))
const distance=({a,b})=>Math.hypot(b[0]-a[0],b[1]-a[1])
const sides=(a,b)=>[a,b].sort((p,q)=>p[0]-q[0]||p[1]-q[1])
const trace=(layer,w,a,b)=>[layer,w,...sides(a,b)]
const round=n=>+n.toFixed(6)
export function auditCopper(b,plan,placed=false){
 assert.deepEqual(routingStack(b).order,stack)
 assert.ok(!b.deleted&&!b.ignored.length&&!b.arcs.length&&!b.unsupported.length)
 const {width,height,length,widths}=plan
 const pads=b.features.filter(t=>t.kind==='PAD')
 assert.equal(pads.length,80)
 assert.equal(b.features.length,81)
 assert.equal(b.inventory.COMPONENT,40)
 const edge=b.features.find(t=>t.kind==='OUTLINE')
 assert.deepEqual([edge.left,edge.high,edge.right,edge.low],[0,0,width,-height])
 const all=[...pads,...b.shapes]
 assert.deepEqual([...new Set(all.map(t=>t.net))].sort(),plan.lanes.map(t=>t.net).sort())
 let clearance=Infinity
 for(const [i,a] of all.entries()){
  for(const [x,y] of [a.a,a.b])assert.ok(Math.min(x,-y,width-x,height+y)-a.r>=25,'板边余量不足')
  for(let j=0;j<i;j++){
   const z=all[j]
   if(!a.via&&!z.via&&z.layer!==a.layer)continue
   const gap=lineDistance(a.a,a.b,z.a,z.b)-a.r-z.r
   if(z.net===a.net){
    // No accidental contact along a force/sense branch before the junction.
    if([a.a,a.b].some(p=>[z.a,z.b].some(q=>p[0]===q[0]&&p[1]===q[1])))continue
    assert.ok(gap>=8,'同网提前汇合 '+a.net)
   }else clearance=Math.min(clearance,gap)
  }
 }
 assert.ok(clearance>=8,'不同网络净距不满足要求')
 const lines=b.shapes.filter(t=>!t.via),vias=b.shapes.filter(t=>t.via)
 const measures=[]
 for(let i=0;i<20;i++){
  const lane=plan.lanes[i],{net,y}=lane,layer=stack[Math.floor(i/2)]
  assert.equal(lane.layer,layer)
  const contacts=pads.filter(t=>t.net===net)
  match(contacts.map(t=>[t.label,t.layer,...t.a,t.r]),[420,width-420].flatMap((x,k)=>
    [45,-45].map((dy,p)=>['TP'+(i*2+k+1)+'.'+(p+1),1,x,y+dy,28])))
  const wires=lines.filter(t=>t.net===net),holes=vias.filter(t=>t.net===net)
  assert.equal(wires.length,placed?0:layer===1?9:13)
  assert.equal(holes.length,placed||layer===1?0:4)
  if(placed)continue
  const strip=wires.filter(t=>distance(t)>=length)
  assert.equal(strip.length,1)
  const bar=strip[0]
  assert.deepEqual(trace(bar.layer,bar.r*2,bar.a,bar.b),trace(layer,widths[i%2],[720,y],[width-720,y]))
  // Follow the actual graph from each probe to its own junction.
  const used=new Set([bar.id]),key=(l,p)=>[l,...p].join('/'),edges=new Map()
  function connect(a,b,t){
   for(const [x,z] of [[a,b],[b,a]]){
    if(!edges.has(x))edges.set(x,[])
    edges.get(x).push({to:z,id:t.id})
   }
  }
  for(const r of wires)if(r!==bar){
   assert.ok((r.layer===1||r.layer===layer)&&r.r===6)
   connect(key(r.layer,r.a),key(r.layer,r.b),r)
  }
  for(const v of holes){
   assert.equal(v.value.holeDiameter,12);assert.equal(v.r,13)
   connect(key(1,v.a),key(layer,v.a),v)
  }
  for(const p of contacts){
   let at=key(1,p.a),last
   const stop=key(layer,[p.a[0]<width/2?720:width-720,y])
   while(at!==stop){
    const next=(edges.get(at)??[]).filter(t=>t.id!==last)
    assert.equal(next.length,1,'测量支路断开或提前汇合 '+net)
    const t=next[0]
    assert.ok(!used.has(t.id),'探针共用支路 '+net)
    used.add(t.id);at=t.to;last=t.id
   }
  }
  assert.equal(used.size,wires.length+holes.length)
  measures.push({net,layer,width:2*bar.r,length:distance(bar),total:round(wires.reduce((n,t)=>n+distance(t),0))})
 }
 return {clearance:round(clearance),measures,lines,vias,pads}
}

// Accept only the absolute metric circular D01/D02/D03 subset emitted
// by this fixture. Reject unknown operations instead of skipping copper.
export function readPlot(text){
 assert.ok(text.includes('%FSLAX45Y45*%')&&text.includes('%MOMM*%'))
 const shapes=new Map(),flashes=[],lines=[]
 let tool,last,done=false
 for(const s of text.trim().split(/\r?\n/)){
  if(!s||/^G04 [^*]*\*$/.test(s))continue
  assert.ok(!done)
  if(['%FSLAX45Y45*%','%MOMM*%','G75*'].includes(s))continue
  if(s==='M02*'){done=true;continue}
  let m=/^%ADD(\d+)C,([\d.]+)\*%$/.exec(s)
  if(m){
   assert.ok(!shapes.has(m[1]))
   shapes.set(m[1],round(+m[2]/.0254))
   continue
  }
  m=/^G54D(\d+)\*$/.exec(s)
  if(m){tool=shapes.get(m[1]);assert.ok(tool>0);continue}
  m=/^G01X(-?\d+)Y(-?\d+)D0([123])\*$/.exec(s)
  assert.ok(m&&tool,'无法复核的光绘语句 '+s)
  const p=[+m[1]/2540,+m[2]/2540]
  if(m[3]==='3')flashes.push([...p,tool])
  if(m[3]==='1'){assert.ok(last);lines.push([tool,...sides(last,p)])}
  last=p
 }
 assert.ok(done)
 return {flashes,lines}
}
export function checkPlots(data,board,plan){
 const target=data.net.value.target
 const files=readArchive(data.cam,target)
 const {lines,vias,pads,measures,clearance}=auditCopper(board,plan)
 const drill=vias.map(v=>[...v.a,v.value.holeDiameter])
 const metal=vias.map(v=>[...v.a,v.r*2]),lands=pads.map(p=>[...p.a,p.r*2])
 const layers=stack.map((layer,i)=>{
  const suffix=i===0?'TopLayer.GTL':i===9?'BottomLayer.GBL':'InnerLayer'+i+'.G'+i
  const plot=readPlot(files.get('Gerber_'+suffix))
  match(plot.flashes,i===0?[...metal,...lands]:metal)
  match(plot.lines,lines.filter(t=>t.layer===layer).map(t=>[2*t.r,...sides(t.a,t.b)]))
  return {physical:i+1,layer,tracks:plot.lines.length,flashes:plot.flashes.length}
 })
 assert.equal([...files.keys()].filter(f=>/\.(?:GTL|GBL|G\d+)$/.test(f)).length,10)
 assert.equal([...files.keys()].filter(f=>f.endsWith('.DRL')).length,2)
 for(const name of ['PTH_Through','PTH_Through_Via']){
  const holes=drillFile(files.get('Drill_'+name+'.DRL'),name)
  match(holes.map(t=>{assert.ok(!t.slot);return [...t.xy.map(round),round(t.diameter)]}),drill)
 }
 const mask=readPlot(files.get('Gerber_TopSolderMaskLayer.GTS'))
 match(mask.flashes,lands.map(([x,y,w])=>[x,y,w+4]))
 assert.equal(mask.lines.length,0)
 const paste=files.get('Gerber_TopPasteMaskLayer.GTP')
 const {width:w,height:h}=plan,outline=readPlot(files.get('Gerber_BoardOutlineLayer.GKO'))
 const corners=[[0,0],[w,0],[w,-h],[0,-h]]
 match(outline.lines,corners.map((p,i)=>[8,...sides(p,corners[(i+1)%4])]))
 assert.equal(outline.flashes.length,0)
 const flying=JSON.parse(files.get('FlyingProbeTesting.json'))
 assert.equal(flying.lengthUnit,'mil')
 match(flying.pins.rows.map(t=>[t[1],t[2],t[3],t[4],t[6],t[9],t[10],t[11]]),
  pads.map(p=>[p.label.replace('.','_'),...p.a,'T',p.net,56,56,0]))
 match(data.bus.value.lengths.map(t=>[t.net,round(t.length)]),measures.map(t=>[t.net,t.total]))
 return {layers,files:files.size,drills:drill.length,pins:lands.length,clearance,
  pasteOpenings:paste?readPlot(paste).flashes.length:0}
}
export function checkCapture(src,data,plan,placed=false){
 const b=parseBoard(src)
 verifyNativeStack(b,data.lines.value)
 const target=data.net.value.target
 assert.equal(target.uuid,b.uuid)
 for(const name of ['net','pads','lines','drc','bus','cam']){
  const r=data[name]
  assert.ok(r.ok)
  for(const k of ['uuid','tabId','parentProjectUuid','documentType'])assert.equal(r.value.target[k],target[k])
 }
 assert.equal(data.lines.value.source,b.digest)
 assert.ok(data.fmt.ok&&data.fmt.value.ok&&data.fmt.value.summary.error===0&&data.fmt.value.summary.warning===0)
 const {lines,vias,pads}=auditCopper(b,plan,placed)
 const {rows,rats}=inspected(data.drc,target)
 const parts=data.pads.value.components
 const nets=data.net.value.netlist
 assert.equal(nets.projectId,target.parentProjectUuid)
 assert.equal(parts.length,40)
 match(parts.flatMap(c=>c.pads.map(p=>[c.ref+'.'+p.num,p.net,p.x,p.y,p.layer,p.pad])),
  pads.map(t=>[t.label,t.net,...t.a,1,['ELLIPSE',56,56]]))
 match(Object.values(nets.components).flatMap(c=>Object.values(c.pinInfoMap).map(p=>[c.props.Designator+'.'+p.number,p.net])),
  pads.map(t=>[t.label,t.net]))
 match(data.lines.value.shapes,lines.map(t=>[t.id,t.net,t.layer,...t.a,...t.b,2*t.r,false]))
 match(data.bus.value.vias,vias.map(t=>[t.id,t.net,...t.a,26,12,false,0]))
 if(placed){
  match(rats.map(t=>t.net),plan.lanes.flatMap(l=>[l.net,l.net,l.net]))
 }else{
  assert.equal(rats.length,0)
  assert.ok(data.drc.value.before.passed)
  assert.equal(rows.length,0)
 }
 return {board:b.digest,parts:parts.length,lines:lines.length,vias:vias.length,ratlines:rats.length,
  errors:rows.length,format:data.fmt.value.summary,...(placed?{}:{artwork:checkPlots(data,b,plan)})}
}
