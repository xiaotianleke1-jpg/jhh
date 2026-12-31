import test from 'node:test'
import assert from 'node:assert/strict'
import {excessBound,relaxedLength,fixedCopper,fixedWindowCheck,retainedBound} from '../skills/routemind/scripts/inner-bound.mjs'
import {innerClearance} from '../skills/routemind/scripts/inner-bank.mjs'
import {length} from '../skills/routemind/scripts/bus-length.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {detourSummary} from '../skills/routemind/scripts/inner-detour.mjs'
import {referenceLength} from './inner-bound-reference.mjs'

const layer=15,net='DATA_2'
const copper=(a,b=a,r=2,signal='KEEP')=>({a,b,r,layer,net:signal})
const scopeFor=(shapes=[],box=[-5,-18,42,18])=>({db:{shapes,guards:[]},box,contacts:[],holes:[]})
const link=(at,pad)=>({net,at,pad:{center:pad},path:[[at[0]-10,at[1]],at]})
const rules={layer,widthMil:4,toleranceMil:5,targetMil:46}
const random=()=>{
 let value=218219
 return ()=>((value=(Math.imul(value,1664525)+1013904223)>>>0)/2**32)
}

test('only exact clearance obstacles can strengthen the lower bound',()=>{
 const via={...copper([14,5]),via:true,layer:1}
 const other={...copper([14,10]),layer:1}
 const fixed=copper([24,-5],[24,6])
 const self=copper([12,-6],[12,7],2,net)
 const scope=scopeFor([via,other,fixed,self,copper([200,-1])])
 scope.contacts=[copper([33,9])]
 scope.holes=[copper([28,6])]
 scope.anchors=[copper([28,3])]
 scope.db.guards=[{left:0,right:42,low:-18,high:18,manual:true,layer}]
 assert.deepEqual(fixedCopper(scope,layer),[via,fixed,self,...scope.contacts,...scope.holes,...scope.anchors])
 const t=link([0,0],[38,0])
 const simple=scopeFor([self,other])
 simple.db.guards=scope.db.guards
 assert.equal(excessBound(t,rules,simple),undefined)
 const hot=scopeFor([copper([20,-8],[20,8])])
 const old=structuredClone(hot)
 const b=excessBound(t,rules,hot)
 assert.deepEqual(hot,old)
 assert.equal(b.net,net)
 assert.ok(b.lowerMil>51&&b.lowerMil<90)
 assert.equal(b.limitMil,51)
 assert.equal(excessBound(t,{...rules,targetMil:b.lowerMil-5},hot),undefined)
 assert.equal(excessBound(t,{...rules,targetMil:90},hot),undefined)
 assert.equal(excessBound(t,{...rules,targetMil:NaN},hot),undefined)
 assert.equal(excessBound(undefined,rules,hot),undefined)
 const summary=detourSummary({net,baseMil:0,stepMil:1,probes:[],bound:{...b,geometry:[fixed],id:'private'}})
 assert.deepEqual(summary.bound,b)
})

test('a second lower bound omits all unflagged tracks together, not just the highlighted segments',()=>{
 const line=(name,x,lo,hi)=>({...copper([x,lo],[x,hi],2,name),type:'LINE'})
 const items=[line('watch',20,-8,8),line('watch',20,10,11),line('other',10,12,15),line('more',8,-13,-11)]
 const scope=scopeFor(items)
 const t=link([0,0],[38,0])
 const retained=['watch','other','more'].map(net=>({net}))
 const probes=retained.map(({net},i)=>({net,hits:i?[]:[{id:'private'}]}))
 const copy=structuredClone({scope,retained,probes})
 const b=retainedBound(t,rules,scope,retained,probes)
 const full=excessBound(t,rules,scopeFor(items.slice(0,2)))
 assert.deepEqual(b,{fixed:[{net:'watch',segments:2}],ignored:[{net:'other',segments:1},{net:'more',segments:1}],
  lowerMil:full.lowerMil,excessMil:full.excessMil})
 assert.deepEqual(retainedBound(t,rules,scope,retained,probes.toReversed()),b)
 assert.deepEqual({scope,retained,probes},copy)
 const clean=detourSummary({net,probes:[],bound:full,reduced:{...b,path:[0],fixed:[{...b.fixed[0],id:'private'}]}})
 assert.deepEqual(clean.reduced,b)
 assert.ok(!JSON.stringify(clean).includes('private'))
 // The unflagged via remains binding, even though its trace was relaxed.
 const noWall=scopeFor([line('watch',2,12,14),...items.slice(2)])
 assert.equal(retainedBound(t,rules,noWall,retained,probes),undefined)
 const via={...copper([20,0],[20,0],5,'other'),via:true,layer:1}
 noWall.db.shapes.push(via)
 const kept=retainedBound(t,rules,noWall,retained,probes)
 assert.equal(kept.lowerMil,excessBound(t,rules,scopeFor([via])).lowerMil)
})

test('no retained-line explanation if a network is missing, unnamed or the relaxed check is inconclusive',()=>{
 const retained=[{net:'watch'},{net:'another'}]
 const scope=scopeFor(retained.map(({net},i)=>({...copper([18+i,-8],[18+i,8],2,net),type:'LINE'})))
 const hot={net:'watch',hits:[{}]},cold={net:'another',hits:[]}
 const check=(p,r=rules,s=scope)=>retainedBound(link([0,0],[38,0]),r,s,retained,p)
 assert.ok(check([hot,cold]))
 for(const p of [[],[hot],[hot,hot],[hot,{net:'unknown',hits:[]}],[hot,{...cold,hits:[{}]}],[{...hot,hits:[]},cold]]){
  assert.equal(check(p),undefined)
 }
 assert.equal(check([hot,cold],{...rules,targetMil:100}),undefined)
 assert.equal(check([hot,cold],rules,scopeFor(scope.db.shapes.slice(0,1))),undefined)
 assert.equal(retainedBound(link([0,0],[38,0]),rules,scope,[{net:''},retained[1]],[{...hot,net:''},cold]),undefined)
 assert.equal(check([hot,cold],rules,{...scope,box:[-5000,-5000,5000,5000]}),undefined)
})

test('shared checks ignore provisional neighbours, local windows and unrelated targets',()=>{
 const a=link([0,0],[38,0]),b={...a,net:'DATA_21'}
 const shared=scopeFor()
 const provisional=scopeFor([copper([20,-8],[20,8])])
 const regions=[{plan:{partial:true,links:[a]},scope:provisional,local:rules},
  {plan:{partial:true,links:[b]},scope:provisional,local:{...rules,targetMil:35}}]
 assert.ok(excessBound(a,rules,provisional))
 // The longer provisional path must not veto a second group order.
 for(const order of [regions,regions.toReversed()]){
  const check=fixedWindowCheck(shared,order)
  assert.equal(check(a.net),undefined)
  assert.equal(check('not-in-this-bundle'),undefined)
  const result=check(b.net)
  assert.equal(result.limitMil,40)
  assert.equal(result.net,b.net)
  assert.equal(check(b.net),result)
  assert.equal(check(a.net),undefined)
 }
 // A real, fixed obstacle under the common clearance check still counts.
 const fixed=fixedWindowCheck(provisional,regions)
 assert.deepEqual(fixed(a.net),excessBound(a,rules,provisional))
 assert.equal(fixedWindowCheck(provisional,[...regions,regions[0]])(a.net),undefined)
 assert.equal(fixedWindowCheck(provisional,[{plan:{links:[a]},local:rules}])(a.net),undefined)
})

test('a failed or oversized shared search leaves all routing orders available',()=>{
 const a=link([0,0],[38,0]),regions=[{plan:{partial:true,links:[a]},local:rules}]
 for(const shared of [scopeFor([copper([20,-18],[20,18])]),scopeFor([],[-5000,-5000,5000,5000])]){
  assert.equal(fixedWindowCheck(shared,regions)(a.net),undefined)
 }
})

test('small random windows match independent Dijkstra and full-box distance checks',()=>{
 const rand=random(),box=[-15,-9,31,14]
 const q=()=>[rand()*46-15,rand()*23-9]
 let solved=0,detours=0
 for(let i=0;i<96;i++){
  const obstacles=Array.from({length:i%6},(_,j)=>{
   const a=q(),b=j%3===0?a:j%3===1?q():[a[0],q()[1]]
   return copper(a,b,rand()*3)
  })
  const step=[.25,.5,.625,1][i%4]
  const start=i%5?[box[0]+.125,q()[1]]:[box[0],box[1]]
  const end=i%7?[box[2]-.375,q()[1]]:[box[2],box[3]]
  const width=i%2?4.2:1.5,args=[box,start,end,obstacles,width,step]
  const v=relaxedLength(...args),d=referenceLength(...args)
  if(d===undefined)assert.equal(v,undefined)
  else{
   solved++
   assert.ok(Math.abs(v.gridMil-d)<1e-8)
   const empty=relaxedLength(box,start,end,[],width,step)
   if(d>empty.gridMil+.01)detours++
   assert.ok(v.endpointMil<=step*Math.SQRT2+1e-8)
   assert.ok(v.innerMil<=d-v.endpointMil)
  }
 }
 assert.ok(solved>=32&&solved<96&&detours>4)
})

test('an actual checked off-grid route always beats or equals the relaxed lower bound',()=>{
 const rand=random()
 let count=0
 for(let i=0;i<80;i++){
  const x=rand(),y=rand(),rise=6+rand()*5
  const path=[[x,y],[x+rise,y+rise],[x+35-rise,y+rise],[x+35,y]]
  const t=link(path[0],path.at(-1))
  const blocker=copper([x+17,y-5],[x+17,y+rise-8])
  const scope=scopeFor([blocker])
  const actual=length(path)+length(t.path)
  const r={...rules,targetMil:actual-4.999999}
  const g=innerClearance([{link:t,net,path}],layer,r,scope)
  assert.ok(g.toExistingMil>=4)
  assert.equal(excessBound(t,r,scope),undefined)
  const relaxed=relaxedLength(scope.box,t.at,t.pad.center,[blocker],4)
  assert.ok(relaxed.innerMil<=length(path))
  if(relaxed.innerMil>35)count++
 }
 assert.ok(count>12)
})

test('a near-45 degree step, exact edge and touching clearance are not rounded into a refusal',()=>{
 const a=[0,0],m=[.081000999,.081],b=[35,m[1]],path=[a,m,b]
 const t=link(a,b),item=copper([21,b[1]+8-5e-7])
 const scope=scopeFor([item],[0,-9,35,18])
 const r={...rules,targetMil:length(path)+length(t.path)-5}
 assert.ok(lineDistance(m,b,item.a,item.b)>8-1e-6)
 assert.doesNotThrow(()=>innerClearance([{link:t,net,path}],layer,r,scope))
 const steep=[a,[.081,.081000999],[35,.081000999]]
 assert.throws(()=>innerClearance([{link:link(a,steep[2]),net,path:steep}],layer,rules,scope),/急弯/)
 assert.equal(excessBound(t,r,scope),undefined)
 assert.equal(relaxedLength(scope.box,a,a,[],4).innerMil,0)
})

test('unknown, blocked and oversized cases cannot yield clearance, a route or an early refusal',()=>{
 const box=[0,0,100,40],a=[1,10],b=[99,10]
 for(const args of [
  [box,a,b,[copper(a)],4],[box,a,b,[copper(b)],4],
  [box,a,b,[copper([50,-1],[50,41])],4],
  [box,a,b,[copper([50,0],[Infinity,41])],4],
  [box,a,b,[copper(a,b,-1)],4],[box,a,b,[],4,0],
  [box,a,b,[],4,.6],[box,a,b,[],NaN],[box,a,b,[],0],
  [box,a,[100.1,40],[],4],[box,a,[NaN,1],[],4],
  [[1,2,1,3],a,b,[],4],[[.5,0,100,41],a,b,[],4],
  [[0,0,10000,10000],a,b,[],4],[[0,0,90000,40],a,b,[],4]
 ])assert.equal(relaxedLength(...args),undefined)
})
