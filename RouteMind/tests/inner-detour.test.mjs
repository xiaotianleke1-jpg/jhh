import test from 'node:test'
import assert from 'node:assert/strict'
import {LengthMiss,detourReview,detourPage,detourSummary,conflictPoint} from '../skills/routemind/scripts/inner-detour.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'

function scene(){
 const at=[0,0],center=[230,0],layer=15
 const item=(net,a,b,id)=>({type:'LINE',id,layer,net,a,b,r:2,value:{locked:true}})
 const db={shapes:[item('D2',[100,-55],[100,56],'abc'),item('D1',[50,63],[90,63],'kept'),item('D2',[100,-55],[100,56],'other')],features:[],guards:[],arcs:[]}
 db.shapes.at(-1).layer=1
 const link={net:'D4',at,drill:{r:3},pad:{a:center,b:center,center,r:3},path:[[-10,0],at],source:'A.1',dest:'B.2'}
 const retained=[0,1,2,3,5,6,7].map(i=>({net:'D'+i,lengthMil:190}))
 const plan={partial:{routed:[link.net],retained},s:{b:{digest:'1'.repeat(64)}},links:[link],lane:{channel:'Q',index:1},layer}
 const r={layer,stepMil:1,widthMil:4,clearanceMil:4.05,padGapMil:4.15,marginMil:90,targetMil:250,toleranceMil:5}
 const miss=new LengthMiss('D4',295,r,r.targetMil)
 return {plan,r,miss,scope:{db}}
}
const review=({plan,scope,r,miss})=>detourReview(plan,scope,r,miss)

test('a refused overlength route can have read-only evidence but no route or write request',()=>{
 const input=scene(),before=JSON.stringify(input)
 const v=review(input)
 assert.equal(JSON.stringify(input),before)
 assert.deepEqual(v,review(input))
 assert.equal(v.status,'HOLD')
 assert.deepEqual([v.net,v.group,v.layer,v.lastMil,v.overMil],['D4','Q/1',15,295,40])
 assert.equal(v.obstacles.length,2)
 assert.deepEqual(v.probes[0].hits,[])
 assert.deepEqual(v.probes[1].hits,[{id:'abc',xy:[100,0],locked:true}])
 assert.equal(v.probes[1].rawMil,240)
 const small=detourSummary(v)
 assert.equal(small.probes[1].shorterMil,+(v.baseMil-240).toFixed(6))
 assert.deepEqual([small.probes[1].segments,small.probes[1].locked],[1,1])
 assert.doesNotMatch(JSON.stringify(v),/"(request|path|candidate|action|ticket|jobs|routes|added)"/)
 assert.doesNotMatch(JSON.stringify(small),/"(id|xy|obstacles|anchors|hits|source)"|abc/)
})
test('keep vias, non-data copper and manual zones in every comparison, omit unjustified advice',()=>{
 for(const change of [
  t=>t.scope.db.shapes[0].via=true,
  t=>t.scope.db.shapes[0].net='DQS',
  t=>t.scope.db.shapes[0].type='ARC',
  t=>t.scope.db.shapes[0].layer=2,
  t=>t.scope.db.shapes.push({...t.scope.db.shapes[0],net:'S',id:'Z'}),
  t=>t.scope.db.guards.push({layer:15,vertices:true,kind:'KEEP_OUT',track:true,manual:true,left:95,right:105,low:-56,high:56}),
  t=>t.plan.partial=undefined,
  t=>t.miss=new Error('length'),
  t=>t.miss=new LengthMiss('D4',255,t.r,250),
  t=>t.miss=new LengthMiss('D4',219,t.r,250),
  t=>t.miss=new LengthMiss('Q1',289,t.r,250),
  t=>t.r.targetMil=293
 ]){
  const data=scene()
  change(data)
  assert.equal(review(data),undefined)
 }
})
test('a pinpoint lies on the retained segment for crossings, endpoints and parallel near misses',()=>{
 for(const [a,b,c,d] of [
  [[0,0],[5,5],[0,5],[5,0]],[[0,5],[10,5],[3,1],[3,4]],[[10,5],[0,5],[3,1],[9,1]],
  [[-4,1],[1,1],[3,4],[4,4]],[[10,-4],[10,20],[10,12],[10,11]],[[6,2],[6,2],[8,4],[8,4]]
 ]){
  const p=conflictPoint(a,b,c,d)
  assert.ok(lineDistance(a,b,p,p)<1e-6)
  assert.ok(Math.abs(lineDistance(c,d,p,p)-lineDistance(a,b,c,d))<1e-6)
 }
})
test('local point page uses text fields and cannot emit an edit request or leak a script tag',()=>{
 const v=review(scene()),bad='</script><script>alert(2)</script>'
 v.probes[1].hits[0].id=bad
 const html=detourPage(v)
 assert.equal((html.match(/<script>/g)||[]).length,1)
 assert.ok(!html.includes(bad))
 assert.match(html,/\\u003c\/script>/)
 assert.doesNotMatch(html,/fetch\(|\.innerHTML\s*=|(?:file|https?):\/\/|createObjectURL|\.download|\.requestSubmit|innerTicket/)
 new Function(html.split('<script>')[1].split('</script>')[0])
})
