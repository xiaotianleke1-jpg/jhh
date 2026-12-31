import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dualCorridors} from '../examples/ten-dual-guides.mjs'
import {checkCorridors,checkLayerRecord} from '../skills/routemind/scripts/inner-directions.mjs'
import {gateRows,terminalEnds} from '../skills/routemind/scripts/inner-gates.mjs'
import {channelTable} from '../skills/routemind/scripts/inner-targets.mjs'
import {innerBoundaries,innerTicket,checkInnerTicket} from '../skills/routemind/scripts/inner-bank.mjs'

import {projectionLayers,projectionRoster,verifiedWires} from '../skills/routemind/scripts/reference-view.mjs'

const links=Array.from({length:64},(_,i)=>({net:'M_DATA_B'+i}))
const groups=Array.from({length:8},(_,i)=>'B/'+i)
const table=()=>({source:'1'.repeat(64),basis:'specified-planar',unit:'mil',corridors:dualCorridors(),
 entries:groups.map(group=>({group,targetMil:1800}))})
const bound=(t)=>channelTable(t,t.source,groups)
test('十层试验完整指定 64 根线，仅一根使用备用内层，没有走线记录输入',()=>{
 const t=table()
 assert.deepEqual(bound(t),t)
 assert.deepEqual([...checkCorridors(t.corridors,links)],[['M_DATA_B14',22]])
 const json=JSON.stringify(t.corridors)
 assert.ok(!/(?:path|segment|gerber|drill|viaId|startXMil)/i.test(json))
 const changed=structuredClone(links)
 changed[28].net='M_DATA_A28'
 assert.throws(()=>checkCorridors(t.corridors,changed),/覆盖/)
 const fixed=dualCorridors()
 t.corridors.steps[0].nets[0]='other'
 t.corridors.steps[1].search.gain=0
 assert.deepEqual(dualCorridors(),fixed)
})
test('对越权点列、循环依赖、出口坐标、分组遗漏、无效间距及层号停止试算',()=>{
 const changes=[
  g=>g.steps.push(g.steps[6]),
  g=>g.steps[1].path=[[1,2],[2,1]],
  g=>g.steps[1].using=['d7-north'],
  g=>g.steps[1].using=['second-layer'],
  g=>g.steps[1].start='dimm-1s',
  g=>g.steps[0].stages[0].ports[2]=[NaN,5],
  g=>g.steps[0].stages[0].clearanceMil=3.99999,
  g=>g.steps[0].stages[0].order[1]=0,
  g=>g.steps[1].compact=.4/0,
  g=>g.steps[1].search.gain=-1,
  g=>g.steps[1].search.widthMil=2,
  g=>g.steps[1].search.bias=999,
  g=>g.steps[1].reserve.push([7]),
  g=>g.steps.at(-1).layer=1,
  g=>g.steps.at(-1).layer=g.layer,
  g=>g.steps.at(-1).nets[0]='M_DATA_B1',
  g=>g.steps.pop(),
  g=>g.steps.find(t=>t.id==='dimm-2n').order.pop(),
  g=>g.steps.find(t=>t.id==='d2-north').end='dimm-1s',
  g=>g.slots[0].nets[0]='M_DATA_B14',
  g=>g.slots.push(g.slots[0]),
  g=>g.avoid=[[1,2,5,7],[1,2,5,7]],
  g=>g.avoid=[[1,2,1,7]]
 ]
 for(const change of changes){
  const t=table()
  change(t.corridors)
  assert.throws(()=>bound(t),undefined,String(change))
 }
})
function record(){
 const jobs=links.map((t,i)=>({...t,added:['id'+i],...(i===14?{layer:22}:{})}))
 return {jobs,layer:20,widthMil:4.9,avoid:[],lines:64,source:'1'.repeat(64),sheets:'e'.repeat(64),
  hash:'2'.repeat(64),targets:table(),group:groups.join(' + '),gaps:{toExistingMil:4,betweenMil:4.05},
  routingLayers:[
   {layer:20,nets:63,lines:63,gaps:{toExistingMil:4,betweenMil:4.05}},
   {layer:22,nets:1,lines:1,gaps:{toExistingMil:4.2,betweenMil:null}}
  ]}
}
test('同层净距、逐层计数、批准的候选与约束必须逐项一致',()=>{
 const v=record()
 checkLayerRecord(v)
 const ticket=innerTicket(v)
 assert.equal(ticket.reviewedCorridors.candidate,v.hash)
 checkInnerTicket(ticket,v)
 for(const change of [
  s=>s.jobs[14].layer=20,s=>s.jobs[1].layer=22,s=>s.jobs.pop(),s=>s.routingLayers.reverse(),
  s=>s.routingLayers[0].lines--,s=>s.routingLayers[1].gaps.betweenMil=4.1,
  s=>s.routingLayers[1].gaps.toExistingMil=3.9999,s=>s.gaps.betweenMil=4,s=>s.avoid.push([0,1,2,3]),
  s=>s.widthMil=4,s=>s.targets.corridors.layer=17,s=>s.lines++
 ]){
  const copy=record()
  change(copy)
  assert.throws(()=>checkLayerRecord(copy))
 }
 for(const change of [q=>q.reviewedCorridors.candidate='3'.repeat(64),q=>q.reviewedCorridors.layers[1].lines=42,
  q=>q.targets.corridors.steps[1].reserve[0][1]++,q=>q.targets.corridors.steps.at(-1).layer=21,
  q=>delete q.reviewedCorridors]){
  const copy=structuredClone(ticket)
  change(copy)
  assert.throws(()=>checkInnerTicket(copy,v))
 }
})
test('相邻层投影按实际分层核对整批线段，拒绝只紧邻主层的铜层',()=>{
 const order=[1,15,16,17,18,19,20,21,22,2],v=record()
 const b={items:new Map()}
 for(const [i,j] of v.jobs.entries()){
  const a=[0,i*10],end=[10,i*10]
  j.path=[a,end]
  b.items.set(j.added[0],{type:'LINE',net:j.net,layer:i===14?22:20,r:2.45,a,b:end})
 }
 verifiedWires(b,v)
 assert.deepEqual(projectionLayers(order,v,21),[
  {layer:20,physical:7,nets:63,tracks:63},{layer:22,physical:9,nets:1,tracks:1}
 ])
 assert.throws(()=>projectionLayers(order,v,19),/相邻/)
 b.items.get('id14').layer=20
 assert.throws(()=>verifiedWires(b,v),/投影输入/)
 delete v.jobs[14].layer
 assert.throws(()=>verifiedWires(b,v),/逐网分层/)
})

test('两次补线合看时，以同一块最终板核实旧线与新线的实际线宽、走线层和范围',()=>{
 const order=[1,15,16,17,18,19,20,21,22,2],b={items:new Map()}
 const wire=(net,layer,widthMil,y)=>{
  const a=[20,y],end=[100,y],id='line-'+net
  b.items.set(id,{type:'LINE',net,layer,r:widthMil/2,a,b:end})
  return {type:'route-inner-bank',status:'HOLD',ratlines:[1,0],sheets:'a'.repeat(64),
   jobs:[{net,added:[id],path:[a,end]}],widthMil,layer,lines:1,box:[10,y-10,110,y+10]}
 }
 const first=wire('A1',22,4.2,10),second=wire('B1',20,4.9,40),other=wire('B2',22,4.9,70)
 const call=list=>projectionRoster(b,list,order,21)
 const result=call([second,first,other])
 assert.deepEqual(result.routes.map(r=>[r.physical,r.nets,r.tracks]),[[7,1,1],[9,2,2]])
 assert.equal(result.tracks,3)
 assert.deepEqual(result.jobs.map(j=>j.widthMil),[4.9,4.2,4.9])
 assert.deepEqual(result.box,[10,0,110,80])
 assert.throws(()=>call([first,second,first]),/重复/)
 assert.throws(()=>call([second,{...first,sheets:'b'.repeat(64)}]),/重开/)
 assert.throws(()=>call([second,{...first,ratlines:[1]}]),/重开/)
 b.items.get('line-A1').r=2.45
 assert.throws(()=>call([second,first]),/投影输入/)
})

test('不同内层在投影中相交不算短接，定位只比较同一铜层',()=>{
 const a=[{group:'B/0',nets:['t1']},{group:'B/1',nets:['t2','t3']}]
 const jobs=[{net:'t1',path:[[0,0],[40,0]]},{net:'t2',path:[[0,10],[40,10]]},
  {net:'t3',layer:22,path:[[20,20],[20,-20]]}]
 const [v]=innerBoundaries(a,jobs,4.9)
 assert.deepEqual(v.nets,['t1','t2'])
 assert.equal(v.gapMil,5.1)
 delete jobs.at(-1).layer
 assert.throws(()=>innerBoundaries(a,jobs,4.9),/间距/)
})

test('插槽出口在现场障碍中搜索，穿过后仍须对齐真实焊盘',()=>{
 const box=[-100,-100,200,200]
 const rows=[[5,16,0],[36,16,0],[85,36,20]]
 gateRows(rows,2,box)
 for(const bad of [[[5,16,0],[5,16,0]],[[5,16,0],[30,0,0]],[[5,16,0],[30,100,10]],
  [[5,16,0],[30,16,201]],[[5,16,.1],[50,16,0]]])assert.throws(()=>gateRows(bad,2,box))
 const plan={links:['A','B'].map((net,i)=>{
  const end=[120,40-i*16],at=[-10,16-i*16]
  return {net,drill:{r:2},at,pad:{center:end,a:end,b:end,r:2}}
 })}
 const r={layer:20,widthMil:4.9,clearanceMil:4.05,padGapMil:4.15,edgeMil:12,stepMil:1}
 const scope={box,db:{shapes:[],arcs:[],features:[],guards:[]}}
 const g={nets:['A','B'],rows,order:[1,0]}
 let inspected=false
 const tools={snap:(p,a)=>assert.deepEqual(p[0],a),inspect:()=>{inspected=true}}
 const out=terminalEnds(g,plan,scope,r,tools)
 assert.ok(inspected)
 assert.deepEqual(out.map(t=>t.path.at(-1)),[[120,24],[120,40]])
 assert.throws(()=>terminalEnds(g,plan,scope,r,{...tools,inspect:()=>{throw Error('相邻过孔')}}),/相邻过孔/)
 scope.db.shapes.push({layer:20,net:'OTHER',a:[19,16],b:[24,16],r:1})
 assert.throws(()=>terminalEnds(g,plan,scope,r,tools),/孔隙/)
})
