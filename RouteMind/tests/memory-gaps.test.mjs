import {test} from 'node:test'
import assert from 'node:assert/strict'
import {memoryFindings,sameTrack,tuneMap} from '../solver/memory.mjs'
import {obstacleEnvelope} from '../solver/bridge.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'

test('memory repair only disregards an import error referencing its own ephemeral number',()=>{
 const row={globalIndex:'err78',errorType:'Netlist Error',errorObjType:'Netlist Error',
  ruleName:'Import Changes',objs:['err78'],explanation:{str:'mismatch',param:{}}}
 const after={...row,globalIndex:'err17',objs:['err17']}
 const clearance={errorType:'Clearance Error in the same footprint',objs:['a','b']}
 const baseline=memoryFindings([row,clearance])
 assert.deepEqual(baseline,memoryFindings([clearance,after]))
 for(const edit of [{objs:['err78']},{explanation:{str:'new issue'}},{ruleName:'different'},
  {objs:['err17','other']},{globalIndex:undefined,objs:[]}]){
   assert.notDeepEqual(baseline,memoryFindings([{...after,...edit},clearance]))
 }
 assert.notDeepEqual(baseline,memoryFindings([row,{...clearance,objs:['a','c']}]))
 assert.notDeepEqual(baseline,memoryFindings([row,clearance,clearance]))
})
test('manual length changes bind the board, schematic, net and numeric limits',()=>{
 const request={action:'memory-gaps',sha256:'src',schematicHash:'pages',extensions:[['A',1],['B',200]],zones:[]}
 const read=q=>tuneMap(q,'src','pages',['A','B'])
 assert.deepEqual([...read(request)],request.extensions)
 for(const ext of [[['A',0]],[['B',201]],[['A',NaN]],[['X',2]],[['A','4']],[['A',1],['A',4]],[['A',4,5]],{}])
  assert.throws(()=>read({...request,extensions:ext}))
 for(const extra of [{sha256:'old'},{schematicHash:'old'},{action:'other'},{solver:'other'},{zones:{}}])
  assert.throws(()=>read({...request,...extra}))
})
test('track reconciliation tolerates floating point output without ignoring geometry or locks',()=>{
 const t={id:'id',net:'A',layer:15,a:[1,2],b:[3.1,4],r:1.75,value:{locked:true}}
 const row=['id','A',15,1,2,3.10000000000001,4,3.5,true]
 assert.ok(sameTrack(row,t))
 for(const [i,x] of ['other','B',16,2,2.001,3.10001,4.1,3.6,false].entries()){
  const altered=row.slice()
  altered[i]=x
  assert.ok(!sameTrack(altered,t))
 }
 assert.ok(!sameTrack(undefined,t))
})
test('circular keepouts use tangent edges without cutting corners into the circle',()=>{
 const at=[100,20],r=114.1732
 const ring=obstacleEnvelope({a:at,b:at,r},1)
 assert.equal(ring.length,64)
 for(const [i,p] of ring.entries()){
  const d=lineDistance(at,at,p,ring[(i+1)%ring.length])
  assert.ok(d>=r+1-1e-9&&d<r+1.001)
 }
 const oval={a:at,b:[105,20],r:1,left:99,right:106,low:19,high:21}
 assert.deepEqual(obstacleEnvelope(oval,1),[[98,18],[107,18],[107,22],[98,22]])
})
