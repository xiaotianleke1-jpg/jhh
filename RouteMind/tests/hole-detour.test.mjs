import test from 'node:test'
import assert from 'node:assert/strict'
import {stitchConflict,alternatives,holeTicket,slotSpoke,holePage} from '../skills/routemind/scripts/hole-detour.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {nearestDrill} from '../skills/routemind/scripts/blank-obstacles.mjs'

const track=(a,b,id,extra={})=>({a,b,id,r:5,net:'SIGNAL',layer:15,value:{locked:false},...extra})
const x=track([0,0],[30,0],'x'),y=track([60,30],[30,0],'y')
test('a conflict chain keeps its two fixed contacts and rejects mixed or branching copper',()=>{
 const chain=stitchConflict([x,y])
 assert.deepEqual(chain.points,[[0,0],[30,0],[60,30]])
 for(const change of [{r:4},{net:'other'},{layer:16},{via:true},{value:{locked:true}},{value:{locked:false,groupId:1}}]){
  assert.throws(()=>stitchConflict([x,{...y,...change}]),/异宽/)
 }
 assert.throws(()=>stitchConflict([x,y,track([30,0],[30,12],'third')]),/分支/)
 assert.throws(()=>stitchConflict([x,track([30,0],[0,0],'loop')]),/闭环/)
})
test('oblique approach to the target hole keeps endpoints and clears the full trace width',()=>{
 const hole={center:[100,100],diameter:28,length:28,clearance:12,angle:0}
 const a=[96,132],b=[163,34],points=[a,[96,100],b]
 const group={net:'S',layer:15,r:5,points,hole}
 const options=alternatives(group,()=>true)
 assert.ok(options.length>=2)
 for(const q of options){
  assert.deepEqual(q.path[0],a);assert.deepEqual(q.path.at(-1),b)
  assert.ok(q.gap>=hole.clearance)
  const shapes=q.path.slice(1).map((p,i)=>track(q.path[i],p,i))
  assert.equal(nearestDrill({shapes},[hole]),q.gap)
  for(const t of shapes){
   const [dx,dy]=t.a.map((v,i)=>Math.abs(v-t.b[i]))
   assert.ok(Math.min(dx,dy)<1e-5||Math.abs(dx-dy)<1e-5)
  }
 }
 assert.throws(()=>alternatives(group,()=>false),/局部路径/)
 assert.throws(()=>alternatives({...group,hole:{...hole,diameter:72,length:72}},()=>true),/局部路径/)
})
test('a via-free contour needs a continuous straight stroke from a verified pad on the correct net',()=>{
 const region={bounds:[35,-1,36,1],path:[[35,-1],[35,1],[36,0],[35,-1]]}
 const slots=[{net:'GND',label:'J4.2',slots:[{center:[0,0],width:40,height:74,angle:0}]}]
 const stroke={kind:1,type:'SELECT C,0.254',a:[0,0],b:[31,0]}
 const hit=slotSpoke(region,[stroke],slots,'GND')
 assert.equal(hit.pad,'J4.2');assert.equal(hit.overlapMil,1)
 for(const patch of [{a:[1,0]},{b:[30,0]},{kind:2},{type:'region'}]){
  assert.throws(()=>slotSpoke(region,[{...stroke,...patch}],slots,'GND'),/铜区/)
 }
 assert.throws(()=>slotSpoke(region,[stroke],slots,'other'),/铜区/)
})
test('each group requires an exact option index and explicit copy, endpoint and repour approvals',()=>{
 const report={groups:[{choices:[{},{}]},{choices:[{}]}],source:'a',sheets:'b',proof:'c'}
 const request=holeTicket(report)
 assert.deepEqual(request.choices,[0,0])
 for(const picks of [[],[0],[0,1],[-1,0],['1',0],[0,0,0],[.1,0],null])assert.throws(()=>holeTicket(report,picks),/路径/)
 for(const key of ['copyOnly','confirmEndpoints','reviewPours']){
  assert.throws(()=>runAgent('',{request:{...request,[key]:false},repour:true}),/定位孔/)
 }
 for(const q of [{trial:true},{draft:true},{repour:false},{routeBlank:true},{spaceStitches:true}]){
  assert.throws(()=>runAgent('',{request,repour:true,...q}),/定位孔/)
 }
 const html=holePage({report:{...report,example:'</script>$&'},ticket:request})
 assert.equal(html.split('</script>').length,2)
 assert.ok(!html.includes('/*DATA*/')&&html.includes('$&'))
 assert.throws(()=>holePage({report,ticket:request},{proof:'c',choices:[1,0]}),/条件/)
})
