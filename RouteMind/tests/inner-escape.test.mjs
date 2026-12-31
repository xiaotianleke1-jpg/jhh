import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkPorts,escapeBundle,strokes} from '../skills/routemind/scripts/inner-escape.mjs'
import {innerClearance} from '../skills/routemind/scripts/inner-bank.mjs'
import {alignSlots,packSlots} from '../skills/routemind/scripts/inner-neck.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {total} from '../skills/routemind/scripts/bus-length.mjs'

const style={stepMil:.5,marginMil:16,order:[0,1],bias:1.03,bend:.2,ports:[[12,0],[12,12]]}
const drill=(net,a)=>({net,via:true,a,b:a,r:2})
const links=['D0','D1'].map((net,i)=>{
 const at=[0,12*i]
 return {net,at,drill:drill(net,at)}
})
const r={layer:20,widthMil:4.9,clearanceMil:4.05,padGapMil:4.15,stepMil:1,edgeMil:12}
const box=[-100,-100,100,100]
const blank=()=>({box,db:{shapes:[],guards:[],features:[],arcs:[]},contacts:[],holes:[],anchors:links.map(t=>t.drill)})
const exit={...style,stepMil:1,ports:[[40,0],[40,12]]}

test('局部网格逐段衔接，保留孔心和网络顺序，不生成孔或焊盘',()=>{
 for(const simplify of [true,false]){
  const scope=blank(),prior=structuredClone(scope)
  let inspected=false
  const v=escapeBundle(links,[{...style,simplify},{...exit,simplify}],scope,r,{
   inspect:jobs=>{if(jobs.length===2)inspected=true},snap:()=>{}
  })
  assert.equal(inspected,true)
  assert.deepEqual(scope,prior)
  assert.deepEqual(v.map(t=>t.path),[[[0,0],[40,0]],[[0,12],[40,12]]])
  assert.ok(v.every((t,i)=>t.link===links[i]))
  const copper=strokes(v,r)
  assert.deepEqual(copper.map(t=>[t.net,t.layer,t.r,t.via]),[['D0',20,2.45,undefined],['D1',20,2.45,undefined]])
 }
})
test('拒绝重复次序、超界、非有限数、过大网格及失配的交接点',()=>{
 checkPorts(links,style,box,1)
 for(const bad of [{order:[0,0]},{order:[0,2]},{order:[.5,0]},{ports:[[1,5],[1,5]]},
  {ports:[[0,NaN],[0,12]]},{ports:[[0,12],[0,100]]},{ports:[[.5,10],[9,0]]},
  {stepMil:.00001},{marginMil:NaN},{stepMil:.1,marginMil:150}])
  assert.throws(()=>checkPorts(links,{...style,...bad},box,1))
 const split={...style,ports:[[12.5,0],[12,12]]}
 assert.throws(()=>escapeBundle(links,[split,exit],blank(),r,{snap:()=>{}}),/不能衔接/)
})
test('保留非目标过孔、手工避让框和整束连续几何复核的否决权',()=>{
 const one=blank()
 one.anchors.push(drill('FIXED',style.ports[0]))
 assert.throws(()=>escapeBundle(links,[style],one,r,{}),/局部过孔/)
 const two=blank()
 two.db.guards.push({kind:'KEEP_OUT',vertices:true,manual:true,layer:20,track:true,left:10,right:13,low:-5,high:5})
 assert.throws(()=>escapeBundle(links,[style],two,r,{}),/局部过孔/)
 const inspect=()=>{throw Error('连续几何检查未通过')}
 assert.throws(()=>escapeBundle(links,[style],blank(),r,{inspect}),/连续几何/)
})

test('先分批过孔，再合并到同一网格，未加入的孔不可穿越',()=>{
 const part={...style,members:[0],stepMil:.1,ports:[[12,0]],order:[0],clearanceMil:4.02}
 const opts={snap:()=>{},inspect:()=>{}}
 const expected=[[[0,0],[40,0]],[[0,12],[40,12]]]
 assert.deepEqual(escapeBundle(links,[part,exit],blank(),r,opts).map(t=>t.path),expected)
 const bad={...part,ports:[[0,12]]}
 assert.throws(()=>escapeBundle(links,[bad,exit],blank(),r,opts),/过孔区/)
 for(const members of [[1,0],[2],[0,0],[-1],[1.1]])assert.throws(()=>
  escapeBundle(links,[{...part,members},exit],blank(),r,opts),/分批/)
 assert.throws(()=>escapeBundle(links,[part],blank(),r,opts),/分批/)
 assert.throws(()=>escapeBundle(links,[part,{...part,members:[1]},exit],blank(),r,opts),/漏接/)
 assert.throws(()=>escapeBundle(links,[{...part,clearanceMil:3.99999},exit],blank(),r,opts),/净距/)
})

const trace=(net,path)=>({net,path,link:{path:[path[0]],at:path[0],pad:{center:path.at(-1)}}})
const target=routes=>({...r,toleranceMil:5,targets:new Map(routes.map(t=>[t.net,total(t)]))})
const cut={nets:['A','B'],cutX:24,firstY:12,pitchMil:12,startX:31,riseMil:5}
const lanes=[trace('A',[[0,0],[12,12],[31,12],[61,-18],[94,-18]]),
 trace('B',[[0,14],[11,25],[36,25],[66,-5],[96,-5]])]
test('穿过窄口时调整两侧折角，重新核实整束长度、端点和净距',()=>{
 const board=blank(),old=structuredClone(lanes)
 board.anchors=[drill('FIXED',[32,-40])]
 const changed=packSlots(lanes,cut,target(lanes),board,innerClearance)
 assert.deepEqual(changed[1].path,[[0,14],[10,24],[36,24],[65,-5],[96,-5]])
 assert.deepEqual(lanes,old)
 assert.equal(changed[1].link,lanes[1].link)
 for(const patch of [{pitchMil:8.89},{nets:['A','A']},{nets:['B','A']},{cutX:10},
  {pitchMil:9,riseMil:2},{startX:80},{nets:['A','missing']}])
  assert.throws(()=>alignSlots(lanes,{...cut,...patch},r))
 const blocked={...board,anchors:[drill('FIXED',[30,23])]}
 assert.throws(()=>packSlots(lanes,cut,target(lanes),blocked,innerClearance),/间距/)
 assert.deepEqual(lanes,old)
})

test('包围盒剪枝与逐段全扫描一致，保留圆孔、斜线和等于最小净距的边界',()=>{
 let seed=476327
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32)
 for(let k=0;k<60;k++){
  const v=blank()
  v.anchors=[]
  const ts=Array.from({length:6},(_,i)=>{
   const y=-55+i*10
   return trace('T'+i,[[-80,y],[-45,y],[-31,y+14],[66,y+14]])
  })
  // More than a full trace width after projection on the diagonal.
  for(const [i,t] of ts.entries())for(const point of t.path)point[1]+=i*3
  const fs=v.db.shapes=Array.from({length:70},()=>{
   const a=[random()*160-80,43+random()*32]
   const b=random()>.5?a:[a[0]+random()*15,a[1]+random()*13]
   return {a,b,r:random()*4,layer:r.layer}
  })
  const added=strokes(ts,r)
  let to=Infinity,gap=Infinity
  for(const p of added){
   for(const q of fs)to=Math.min(to,lineDistance(p.a,p.b,q.a,q.b)-p.r-q.r)
   for(const q of added)if(p.net!==q.net)gap=Math.min(gap,lineDistance(p.a,p.b,q.a,q.b)-p.r-q.r)
  }
  assert.deepEqual(innerClearance(ts,r.layer,target(ts),v),{toExistingMil:+to.toFixed(6),betweenMil:+gap.toFixed(6)})
  fs.push(drill('EDGE',[0,24+8.45]))
  assert.equal(innerClearance(ts,r.layer,target(ts),v).toExistingMil,4)
  fs.at(-1).a[1]-=.00001
  assert.throws(()=>innerClearance(ts,r.layer,target(ts),v),/间距/)
 }
})
