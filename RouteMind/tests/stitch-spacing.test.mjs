import test from 'node:test'
import assert from 'node:assert/strict'
import {board,via} from '../examples/fixtures.mjs'
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs'
import {spread,chooseSpacing,matchViaCopies,drillOverlaps,spacingPage,beforeRepour,outsidePad} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {mirroredSymbol} from '../skills/routemind/scripts/pair-pours.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'

const v=(id,x,y=0,locked=false)=>({id,net:'GND',a:[x,y],value:{holeDiameter:8,locked}})
test('axial pad edge can permit a safe offset where its enclosing circle would veto it',()=>{
 const pad={pos:[6431.5,-9748.1],r:Math.hypot(31.1,21.3)/2,box:[31.1,21.3]}
 const moved=[6438.2486,-9724.8029]
 assert.ok(outsidePad(moved,pad,12))
 assert.ok(!outsidePad(moved,{...pad,box:null},12))
 assert.ok(!outsidePad(moved,{...pad,box:[21.3,31.1]},12))
 assert.ok(!outsidePad([6438,-9725.6],pad,12))
 assert.ok(outsidePad([6456.05,-9728.45],pad,12))
})
test('spread solves a chain with an adjacent fixed hole, rounds and preserves fixed centers',()=>{
 const chain=[v('a',0),v('b',17.6),v('c',36.4,-1)],fixed=v('keep',-20.8,-.3)
 const points=spread(chain,[fixed],11.8)
 const all=[fixed.a,...points]
 for(const [i,p] of all.entries())for(const q of all.slice(i+1))
  assert.ok(Math.hypot(p[0]-q[0],p[1]-q[1])>=19.999)
 assert.deepEqual(chain[0].a,[0,0])
 assert.deepEqual(fixed.a,[-20.8,-.3])
 assert.deepEqual(spread([v('a',0,0,true),v('b',17)],[],11.8),[[0,0],[20,0]])
 assert.throws(()=>spread([v('a',0),v('b',.1)],[],11.8),/超过/)
 assert.throws(()=>spread([v('a',0),v('b',0)],[],11.8),/重叠/)
 assert.throws(()=>spread([v('a',0),v('b',17)],[v('x',-20),v('y',37)],11.8),/相邻孔距/)
})
test('overlapping drill inspection counts distinct object pairs including duplicates',()=>{
 const list=[v('v1',2),v('v2',2),v('v3',2),v('v4',2.07),v('v5',10.071)]
 const result=drillOverlaps(list)
 assert.equal(result.length,6)
 assert.equal(result.filter(t=>t.exact).length,3)
})
test('CAM comparison must match coincident via aperture and drill multiplicities at each center',()=>{
 const p=x=>({xy:[x,0],diameter:8,length:8,slot:false})
 const entries=[p(1),p(1),p(4)]
 matchViaCopies([p(4.0001),p(1),p(1)],entries,'via')
 for(const a of [[p(1),p(4),p(4)],[p(1),p(1)], [p(1),{...p(1),diameter:6},p(4)]])
  assert.throws(()=>matchViaCopies(a,entries,'via'))
})
test('manual request selects complete groups and cannot inject a coordinate or locked via',()=>{
 const src=board([via('v','GND',0,0),via('w','GND',18,0),via('lk','GND',-20,0,{locked:true})])
 const job=(key,x,y)=>({key,net:'GND',changes:[{id:key,from:[x,0],to:[y,0]}]})
 const p={sha256:sha(src),sheets:'sch',jobs:[job('v',0,-1),job('w',18,19)]}
 const {request}=chooseSpacing(src,p)
 const {candidate}=chooseSpacing(src,p,{...request,selected:['w']})
 assert.equal(candidate,board([via('v','GND',0,0),via('w','GND',19,0),via('lk','GND',-20,0,{locked:true})]))
 for(const diff of [{selected:[]},{selected:['v','v']},{selected:['w','v']},{selected:['lk']},{to:[1,0]},{sheets:'wrong'},{sha256:'wrong'}])
  assert.throws(()=>chooseSpacing(src,p,{...request,...diff}))
 assert.throws(()=>chooseSpacing(src,{...p,jobs:[job('lk',-20,-19)]}),/锁定/)
 const page=spacingPage({...p,name:'</script><script>'})
 assert.ok(!page.includes('</script><script>'))
 new Function(page.split('<script>')[1].split('</script>')[0])
})
test('rebuild accepts only exact legacy symbol Y reflection',()=>{
 assert.ok(mirroredSymbol('ATTR',{x:null,y:null},{x:null,y:null,yAxisDirection:'up'}))
 const a={x:2,y:3,name:'CLK'},z={x:2,y:-3,name:'CLK',yAxisDirection:'up'}
 assert.ok(mirroredSymbol('PIN',a,z))
 for(const diff of [{x:1},{y:3},{name:'other'},{yAxisDirection:'down'}])assert.ok(!mirroredSymbol('PIN',a,{...z,...diff}))
 assert.ok(!mirroredSymbol('VIA',a,z))
 assert.ok(mirroredSymbol('POLY',{points:[{x:1,y:3}]},{points:[{x:1,y:-3}],yAxisDirection:'up'}))
})
test('only stale pour conflicts naming selected vias may precede rebuild',()=>{
 const b=parseBoard(board([via('a','GND',1,1)]))
 b.rows.push('{"type":"POURED"}||{"pourFill":[{"id":"p"}]}|')
 const err={obj1Type:'Copper Region(Filled)',obj2Type:'Via',obj1:'p',obj2:'a',obj2Suffix:'(GND): a',
  minDistance:.5,clearance:.6,errorType:'Safe Spacing',layerIds:[1]}
 const row={errorType:'Clearance Error',errorObjType:'Copper Region(Filled) to Via',objs:['p','a'],explanation:{errData:err}}
 const run=(r,changes=[{id:'a'}])=>beforeRepour(b,{rows:[r],rats:[]},[],changes)
 assert.equal(run(row),1)
 assert.throws(()=>run(row,[{id:'b'}]))
 assert.throws(()=>run({...row,errorType:'Hole to Hole'}))
 assert.throws(()=>run({...row,explanation:{errData:{...err,obj1:'fake'}}}))
})
test('batch spacing cannot be silently combined with a different operation',()=>{
 for(const opts of [{repour:false},{trial:true},{draft:true},{request:{}},{routeBlank:true},{constraints:{}}])
  assert.throws(()=>runAgent('unused',{spaceStitches:true,repour:true,...opts}),/space-stitches/)
})
