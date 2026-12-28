import test from 'node:test'
import assert from 'node:assert/strict'
import {checkBarrel} from '../skills/routemind/scripts/blank-connectors.mjs'
import {nearestDrill,guardedInput} from '../skills/routemind/scripts/blank-obstacles.mjs'
import {board,line} from '../examples/fixtures.mjs'
import {parseBoard} from '../skills/routemind/scripts/copper.mjs'
import {pathsForNet} from '../skills/routemind/scripts/blank-paths.mjs'

const part={layerId:12,plated:true,relativeAngle:90,defaultPad:{width:47.244,height:78.74,padType:'OVAL'},
 hole:{holeType:'SLOT',width:59.055,height:23.622}}
const pad={id:'u1e5',plated:true,holeAngle:90,hole:['SLOT',23.622,59.055]}
const xy=[30,10],drill={xy,diameter:23.622,length:59.055,slot:true,angle:180}
test('rotated oblong shell has a unique G85 stroke in the plated drill file',()=>{
 const out=checkBarrel(part,pad,xy,270,[drill])
 assert.deepEqual(out,{slot:true,diameter:23.622,length:59.055,axis:0})
 assert.throws(()=>checkBarrel(part,pad,xy,270,[drill,drill]))
 for(const bad of [{angle:90},{slot:false},{length:59.04},{diameter:24},{xy:[31,10]}])
  assert.throws(()=>checkBarrel(part,pad,xy,270,[{...drill,...bad}]))
 for(const bad of [{plated:false},{padOffsetX:.2},{relativeAngle:0},{layerId:1},
  {defaultPad:{...part.defaultPad,width:20}},{hole:{...part.hole,width:80}}])
  assert.throws(()=>checkBarrel({...part,...bad},pad,xy,270,[drill]))
 for(const bad of [{plated:false},{dx:1},{hole:['SLOT',23.622,58]},{holeAngle:0}])
  assert.throws(()=>checkBarrel(part,{...pad,...bad},xy,270,[drill]))
})
test('round headers require exact agreement of part, host and drill',()=>{
 const round={...part,relativeAngle:0,hole:{holeType:'ROUND',width:30,height:30}}
 const p={...pad,holeAngle:0,hole:['ROUND',30]},d={...drill,slot:false,diameter:30,length:30}
 assert.equal(checkBarrel(round,p,xy,0,[d]).slot,false)
 assert.throws(()=>checkBarrel(round,p,xy,0,[{...d,slot:true}]))
 assert.throws(()=>checkBarrel(round,p,xy,0,[{...d,diameter:29}]))
})
test('machine hole envelopes are private to the engine and cover both copper layers',()=>{
 const src=board(['{"type":"CANVAS","id":"CANVAS","ticket":1}||{"originX":0,"originY":0}|',line('x','SIG',0,0,50,0)])
 const one={center:[33,45],half:[14,12]}
 assert.equal(guardedInput(src,[]),src)
 const planned=parseBoard(guardedInput(src,[one]))
 assert.equal(planned.inventory.REGION,2)
 assert.deepEqual(planned.features.filter(t=>t.kind==='KEEP_OUT').map(t=>[t.layer,t.track,t.via,t.left,t.right]),[[1,true,true,19,47],[2,true,true,19,47]])
 assert.throws(()=>guardedInput(src,[{...one,half:[0,20]}]))
})
test('NPTH clearance uses finite slot axis and trace radius',()=>{
 const raw=parseBoard(board([line('x','SIG',0,0,50,0)]))
 const p={center:[10,40],angle:90,diameter:20,length:40}
 assert.equal(nearestDrill(raw,[p]),18)
 assert.equal(nearestDrill(raw,[{...p,angle:0}]),28)
 assert.equal(nearestDrill(raw,[]),null)
})
const wire=(a,b,layer=1)=>({a,b,layer,r:2})
const contact=(label,x,y,layer=1)=>({label,x,y,layer})
test('path metrology splits a shared trunk and omits the unused branch',()=>{
 const traces=[wire([0,0],[100,0]),wire([40,0],[40,30])]
 const pads=[contact('USB.1',0,0),contact('USB.2',100,0),contact('MCU.1',40,30)]
 const r=pathsForNet(traces,pads)
 assert.deepEqual(r.paths.map(p=>p.mil),[100,70,90])
 assert.equal(r.paths[1].edges.length,2)
 assert.equal(r.paths[1].vias,0)
})
test('overlapping projections never join across layers without a real conductor',()=>{
 const traces=[wire([0,0],[100,0]),wire([45,0],[45,25],2)]
 const pads=[contact('U.1',0,0),contact('C.2',45,25,2)]
 assert.equal(pathsForNet(traces,pads).paths.length,0)
 const v={a:[45,0],b:[45,0],r:5,via:true}
 const g=pathsForNet([...traces,v],pads)
 assert.equal(g.paths[0].mil,70)
 assert.equal(g.paths[0].vias,1)
 const shifted={...v,a:[45,.01]}
 assert.equal(pathsForNet([...traces,shifted],pads).paths.length,0)
})
test('coincident pin numbers preserve the identity of each physical slot',()=>{
 const pads=['e1','e2'].map((local,i)=>({...contact('J.13',i*60,0,12),contact:{local,center:[i*60,0],barrel:{slot:true}}}))
 const r=pathsForNet([wire([0,0],[60,0])],pads)
 assert.deepEqual(r.labels,['J.13 [e1]','J.13 [e2]'])
 assert.equal(r.paths[0].mil,60)
 const open=[wire([0,0],[10,0]),wire([11,0],[60,0])]
 assert.equal(pathsForNet(open,pads).paths.length,0)
})
