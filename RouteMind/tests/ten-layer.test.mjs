import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseBoard} from '../skills/routemind/scripts/copper.mjs'
import {deepStack,routingStack,verifyNativeStack} from '../skills/routemind/scripts/layer-stack.mjs'
import {problem} from '../solver/bridge.mjs'
import {sample} from '../solver/sample.mjs'

const line=(type,id,data)=>JSON.stringify({type,id})+'||'+JSON.stringify(data)+'|\n'
const header=kind=>line('DOCHEAD',undefined,{docType:kind,uuid:kind+'-A'})
const phys=(id,zIndex,thickness=1)=>line('LAYER_PHYS',JSON.stringify(['LAYER_PHYS',id]),{zIndex,thickness})
function fixture(n=10){
 const order=[1,...Array.from({length:n-2},(_,i)=>15+i),2]
 const layers=order.flatMap((id,i)=>i===n-1?[phys(id,100+2*i)]:
   [phys(id,100+2*i),phys(361+i,101+2*i,5)])
 const src=header('FOOTPRINT')+phys(1,100)+phys(21,101)+header('PCB')+
  [1,2,...order.slice(1,-1),23].map(id=>line('LAYER',JSON.stringify(['LAYER',id]),
   {layerId:id,layerType:id===1?'TOP':id===2?'BOTTOM':'SIGNAL',use:id!==23,show:id===1})).join('')+
  layers.reverse().join('')+line('POUR','P',{netName:'VDDIO',layerId:15})+
  line('LINE','s',{layerId:order.at(-2),netName:'N',startX:30,startY:60,endX:60,endY:60,width:5})+
  line('VIA','v',{netName:'N',centerX:60,centerY:60,viaType:'NORMAL',holeDiameter:8,viaDiameter:16})
 const b=parseBoard(src)
 const raw={source:b.digest,target:{uuid:b.uuid},stack:{unit:'mil',active:order.toSorted((a,b)=>a-b),
  layers:b.physical.toReversed().map(({id:layerId,zIndex,thickness})=>({layerId,zIndex,thickness,kind:layerId>=361?'dielectric':'copper'}))}}
 return {b,order,raw}
}

test('8/10 layers use physical positions, ignore footprints and inactive layers, keep hidden copper',()=>{
 for(const n of [8,10]){
  const {b,order,raw}=fixture(n)
  assert.equal(deepStack(b),true)
  assert.deepEqual(routingStack(b).order,order)
  assert.deepEqual(verifyNativeStack(b,raw),{order,dielectrics:n-1})
  assert.equal(b.physical.length,2*n-1)
  assert.equal(b.items.get('s').layer,order.at(-2))
 }
})

test('reject missing and ambiguous stack entries, buried vias and copper on inactive layers',()=>{
 for(const change of [
  b=>b.physical.splice(2,1),b=>b.physical[3].zIndex=b.physical[4].zIndex,
  b=>b.physical[6].id=22,b=>b.physical[3].thickness=0,b=>b.physical[3].id=14,
  b=>b.physical[6].zIndex+=4,b=>b.physical[0].zIndex=NaN,
  b=>b.layers.delete(22),b=>b.layers.set(22,'PLANE'),b=>b.layers.set(21,'INTERNAL'),
  b=>b.layers.set(2,'SIGNAL'),b=>b.layerUse.delete(22),b=>b.lockedLayers.add(22),
  b=>b.items.get('v').value.viaType='BLIND',b=>b.items.get('v').value.unusedInnerLayers=[22],
  b=>b.items.get('s').value.layerId=23,b=>{for(const id of [19,20,21,22])b.layers.delete(id)}
 ]){
  const {b}=fixture()
  change(b)
  assert.throws(()=>routingStack(b),undefined,String(change))
 }
})

test('reject stale host evidence even when the active layer count is correct',()=>{
 for(const change of [
  r=>r.source='other',r=>r.target.uuid='other',r=>r.stack.active.pop(),
  r=>r.stack.active[5]=22,r=>r.stack.layers.pop(),r=>r.stack.layers.reverse(),
  r=>r.stack.layers[15].kind='copper',r=>r.stack.layers[2].thickness+=.05,
  r=>r.stack.layers[2].zIndex+=1,r=>r.stack.unit='mm',r=>delete r.stack
 ]){
  const {b,raw}=fixture()
  change(raw)
  assert.throws(()=>verifyNativeStack(b,raw),/叠层|铜层/,String(change))
 }
})

test('bridge reserves poured power on deep stacks and exports high-layer obstacles',()=>{
 const {b,order}=fixture()
 const pads=[[30,70],[270,70]].map(center=>({net:'X',center,kind:'PAD',layer:1,left:center[0]-6,
   right:center[0]+6,low:64,high:76}))
 b.features.push(...pads,{kind:'OUTLINE',left:0,right:300,low:0,high:220,
  vertices:[[0,0],[300,0],[300,220],[0,220],[0,0]]})
 const c={b,rule:{stroMin:4},diameter:16,hole:8,jobs:[{net:'X',pads}],widthList:[6],guards:[]}
 const config={width:6,step:4,detour:40,maxVias:2,layers:[1,2,20,22]}
 const {board,request}=problem(c,config)
 assert.deepEqual(board.stackup.copper.map(l=>l.id),order)
 assert.equal(board.tracks[0].layer,22)
 assert.deepEqual(request.routing.demands[0].layers,config.layers)
 assert.throws(()=>problem(c,{...config,layers:[1,2,15]}),/保留的铺铜层/)
})

test('all inner passages are required without supplying a predetermined route',()=>{
 for(const n of [8,10]){
  const {board,request}=sample(n)
  const order=board.stackup.copper.map(l=>l.id)
  const used=new Set()
  for(const [i,d] of request.routing.demands.entries()){
   assert.deepEqual(d.layers,order)
   const y=70+80*i
   for(const x of [100,200]){
    const free=order.filter(id=>!board.tracks.some(t=>t.layer===id&&t.points[0][0]===x&&t.points[0][1]<=y&&t.points[1][1]>=y))
    assert.equal(free.length,1)
    used.add(free[0])
   }
  }
  assert.deepEqual(used,new Set(order.slice(1,-1)))
 }
 for(const n of [0,5,9,11,12,'10'])assert.throws(()=>sample(n))
})
