import assert from 'node:assert/strict'
import {parseBoard,lineDistance} from './copper.mjs'
import {routingStack,verifyNativeStack} from './layer-stack.mjs'
import {readArchive,drillFile} from './cam-files.mjs'
import {inspected} from './legacy.mjs'
import {stack} from './kelvin-ten.mjs'
import {readPlot} from './kelvin-check.mjs'
import {pinout,pairs} from './ddr-ten.mjs'

const sort=a=>a.map(x=>JSON.stringify(x)).sort()
const match=(a,b)=>assert.deepEqual(sort(a),sort(b))
const round=n=>+n.toFixed(6)
const key=p=>p.map(round).join('/')
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
const near=(a,b,eps)=>assert.ok(Math.abs(a-b)<=eps,'读数偏差 '+a+' / '+b)
const kind=t=>t.via?'via':t.kind==='PAD'?'pad':'line'

// Build a chain from each actual pad through both plated holes, without
// using the router's ordered waypoints. Reject branches, stubs and islands.
export function audit(src,placed=false){
 const b=parseBoard(src)
 assert.deepEqual(routingStack(b).order,stack)
 assert.ok(!b.deleted&&!b.ignored.length&&!b.arcs.length&&!b.unsupported.length)
 const pads=b.features.filter(t=>t.kind==='PAD'),vias=b.shapes.filter(t=>t.via),lines=b.shapes.filter(t=>!t.via)
 assert.equal(b.inventory.COMPONENT,2)
 assert.equal(pads.length,420)
 assert.equal(vias.length,placed?0:98)
 assert.ok(pads.every(p=>p.r===8&&p.layer===1))
 assert.ok(vias.every(v=>v.r===8&&v.value.holeDiameter===8))
 assert.ok(lines.every(t=>t.r===2.5&&distance(t.a,t.b)>0))
 match(pads.filter(p=>p.net).map(p=>[p.label,p.net]),pinout.flatMap(([n,a,b])=>[['U1.'+a,'DDR_'+n],['U2.'+b,'DDR_'+n]]))
 const all=[...pads,...b.shapes],gaps={}
 for(const [i,p] of all.entries()){
  for(let j=0;j<i;j++){
   const q=all[j]
   if(!p.via&&!q.via&&p.layer!==q.layer)continue
   const gap=lineDistance(p.a,p.b,q.a,q.b)-p.r-q.r
   if(p.net&&p.net===q.net){
    if(gap<=0)assert.ok([p.a,p.b].some(a=>[q.a,q.b].some(b=>distance(a,b)<.000002)),'同网意外接触 '+p.net)
    continue
   }
   const group=[kind(p),kind(q)].sort().join('-')
   gaps[group]=Math.min(gaps[group]??Infinity,round(gap))
   assert.ok(gap>=(group==='line-via'?5:6),'净距不足 '+p.net+'/'+q.net)
  }
 }
 const measures=[]
 if(!placed)for(const [name,u,m] of pinout){
  const net='DDR_'+name,tracks=lines.filter(t=>t.net===net),holes=vias.filter(t=>t.net===net)
  assert.equal(holes.length,2)
  const inner=[...new Set(tracks.map(t=>t.layer).filter(l=>l!==1))]
  assert.equal(inner.length,1)
  const physical=stack.indexOf(inner[0])+1
  assert.ok([3,5,6,8,10].includes(physical))
  const graph=new Map()
  function edge(x,y){
   for(const [a,b] of [[x,y],[y,x]]){
    if(!graph.has(a))graph.set(a,[])
    graph.get(a).push(b)
   }
  }
  for(const t of tracks)edge(t.layer+'/'+key(t.a),t.layer+'/'+key(t.b))
  for(const t of holes)edge('1/'+key(t.a),inner[0]+'/'+key(t.a))
  const at=s=>{
   const p=pads.find(t=>t.label===s)
   const contacts=tracks.filter(t=>t.layer===1).flatMap(t=>[t.a,t.b]).filter(a=>distance(a,p.a)<.000002)
   assert.equal(contacts.length,1)
   return '1/'+key(contacts[0])
  }
  const end=at('U2.'+m),seen=new Set()
  let here=at('U1.'+u),last
  while(here!==end){
   assert.ok(!seen.has(here),'布线成环')
   seen.add(here)
   const next=graph.get(here)?.filter(x=>x!==last)
   assert.equal(next?.length,1,'路径断开或分叉 '+net)
   last=here;here=next[0]
  }
  assert.equal(graph.get(end)?.length,1)
  assert.equal(seen.size,tracks.length+2)
  const mil=tracks.reduce((a,t)=>a+distance(t.a,t.b),0)
  measures.push({net,physical,mil:round(mil),mm:round(mil*.0254)})
 }
 assert.equal(new Set(lines.map(t=>t.net)).size,placed?0:49)
 const matched=placed?[]:pairs.map(names=>{
  const [a,b]=names.map(n=>measures.find(t=>t.net==='DDR_'+n))
  assert.equal(a.physical,b.physical)
  const skewMil=round(Math.abs(a.mil-b.mil))
  assert.ok(skewMil<.001,'差分对平面长度偏差过大')
  return {names,physical:a.physical,skewMil}
 })
 return {b,lines,pads,vias,gaps,measures,matched}
}


// Compare CAM at the exported 10 nm resolution, independent of route order.
const xy=p=>p.map(n=>Math.round(n*2540))
function artwork(data,target,{lines,pads,vias}){
 const files=readArchive(data.cam,target)
 const lands=pads.map(t=>[...xy(t.a),16])
 const holes=vias.map(t=>[...xy(t.a),16])
 const layers=stack.map((layer,i)=>{
  const suffix=i===0?'TopLayer.GTL':i===9?'BottomLayer.GBL':'InnerLayer'+i+'.G'+i
  const plot=readPlot(files.get('Gerber_'+suffix))
  match(plot.flashes.map(([x,y,w])=>[...xy([x,y]),w]),i?[...holes]:[...holes,...lands])
  const wire=(a,b,w)=>[w,...sort([xy(a),xy(b)])]
  match(plot.lines.map(([w,a,b])=>wire(a,b,w)),lines.filter(t=>t.layer===layer).map(t=>wire(t.a,t.b,5)))
  return plot.lines.length
 })
 for(const name of ['PTH_Through','PTH_Through_Via']){
  const drill=drillFile(files.get('Drill_'+name+'.DRL'),name)
  match(drill.map(t=>{assert.ok(!t.slot&&t.diameter===8);return xy(t.xy)}),vias.map(t=>xy(t.a)))
 }
 const flying=JSON.parse(files.get('FlyingProbeTesting.json'))
 assert.equal(flying.lengthUnit,'mil')
 const pins=flying.pins.rows
 assert.equal(pins.length,420)
 const map=new Map(pins.map(t=>[t[1],t]))
 for(const p of pads){
  const t=map.get(p.label.replace('.','_'))
  near(t[2],p.a[0],.00006);near(t[3],p.a[1],.00006)
  if(p.net)assert.equal(t[6],p.net)
  else assert.ok(!t[6].startsWith('DDR_'))
 }
 return {layers,drills:vias.length,pins:pins.length}
}
export function capture(src,data,stage){
 const target=data.net.value.target
 const b=parseBoard(src)
 assert.equal(target.uuid,b.uuid)
 for(const [k,v] of Object.entries(data)){
  assert.ok(v.ok)
  if(k!=='fmt')assert.deepEqual(v.value.target,target)
 }
 const format=data.fmt.value.summary
 assert.ok(data.fmt.value.ok&&format.error===0&&format.warning===0)
 assert.equal(data.lines.value.source,b.digest)
 verifyNativeStack(b,data.lines.value)
 const {rows,rats}=inspected(data.drc,target)
 const result={board:b.digest,format,errors:rows.length,ratlines:rats.length}
 if(stage==='fault'){
  match(rats.map(t=>t.net),['DDR_D0'])
  const small=rows.filter(t=>t.ruleName==='D10Via')
  const narrow=rows.filter(t=>t.ruleName==='D10Space'&&t.errorObjType==='Track to Via')
  assert.equal(small.length,1)
  assert.ok(narrow.length>0&&narrow.every(t=>t.explanation.errData.clearance===.5))
  assert.ok(narrow.every(t=>t.objs.some(id=>b.shapes.some(v=>v.id===id&&v.net==='DDR_CKn'&&v.r===5))))
  assert.ok(small[0].objs.some(id=>b.shapes.some(v=>v.id===id&&v.net==='DDR_CK'&&v.r===7)))
  assert.equal(rows.filter(t=>t.errorType==='Connection Error'&&t.net==='DDR_D0').length,2)
  return {...result,spacing:narrow.length,viaSize:small.length}
 }
 const placed=stage==='placed'
 const a=audit(src,placed),{lines,pads,vias,measures,gaps,matched}=a
 const nets=data.net.value.netlist
 assert.equal(nets.projectId,target.parentProjectUuid)
 match(Object.values(nets.components).flatMap(c=>Object.values(c.pinInfoMap).map(p=>[c.props.Designator+'.'+p.number,p.net])),pads.map(p=>[p.label,p.net]))
 const actual=data.pads.value.components.flatMap(c=>c.pads.map(p=>[c.ref+'.'+p.num,p]))
 assert.equal(actual.length,420)
 const lookup=new Map(actual)
 for(const p of pads){
  const t=lookup.get(p.label)
  assert.deepEqual([t.net,t.layer,t.pad],[p.net,1,['ELLIPSE',16,16]])
  near(t.x,p.a[0],.051);near(t.y,p.a[1],.051)
 }
 match(data.lines.value.shapes.map(t=>t.map(x=>typeof x==='number'?round(x):x)),lines.map(t=>[t.id,t.net,t.layer,...t.a,...t.b,5,false]))
 match(data.bus.value.vias.map(t=>t.map(x=>typeof x==='number'?round(x):x)),vias.map(t=>[t.id,t.net,...t.a,16,8,false,0]))
 if(placed){
  // The native ratsnest reports names in uppercase, unlike both pin tables.
  match(rats.map(t=>t.net),pinout.map(t=>'DDR_'+t[0].toUpperCase()))
  assert.ok(rows.length===98&&rows.every(t=>t.errorType==='Connection Error'))
  return result
 }
 assert.equal(rats.length,0)
 match(data.bus.value.lengths.map(t=>[t.net,round(t.length)]),measures.map(t=>[t.net,t.mil]))
 if(stage==='default'){
  const spacing=rows.filter(t=>t.errorObjType==='Track to Via'&&t.ruleName==='safeClearance').length
  const viaSize=rows.filter(t=>t.ruleName==='viaSize').length
  assert.deepEqual([spacing,viaSize,rows.length],[326,98,424])
  return {...result,spacing,viaSize}
 }
 assert.equal(stage,'routed')
 assert.ok(data.drc.value.before.passed&&rows.length===0)
 return {...result,gaps,matched,measures,lines:lines.length,cam:artwork(data,target,a)}
}

// Three independent faults in a throwaway board. No change to the design.
export function fault(src){
 let cut=false,via=false,wide=false
 const rows=src.split('\n').map(line=>{
  if(!/^\{"type":"(LINE|VIA)"/.test(line))return line
  const [hdr,json]=line.split('||'),p=JSON.parse(json.slice(0,-1))
  if(p.netName==='DDR_D0'&&p.layerId===1&&!cut){cut=true;return null}
  if(p.netName==='DDR_CK'&&p.viaDiameter&&!via){via=true;p.viaDiameter=14;p.holeDiameter=6}
  if(p.netName==='DDR_CKn'&&p.layerId===16&&p.startY===p.endY&&!wide){wide=true;p.width=10}
  return hdr+'||'+JSON.stringify(p)+'|'
 })
 if(!cut||!via||!wide)throw Error('故障对照缺少目标')
 return rows.filter(t=>t!==null).join('\n')
}
