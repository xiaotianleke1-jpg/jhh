import {test} from 'node:test'
import assert from 'node:assert/strict'
import {problem,terminals,validateConfig} from '../solver/bridge.mjs'
import {profiles,searchProfiles} from '../solver/agent-solver.mjs'
import {retainedViaRule} from '../skills/routemind/scripts/wire-signals.mjs'
import {sample} from '../solver/sample.mjs'
import {reviewPage,snapshot} from '../solver/review.mjs'

const config={width:8,step:4,detour:30,maxVias:2,layers:[1,16,2]}
const rect=(x,y)=>({left:x-5,right:x+5,low:y-5,high:y+5})
function context(){
 const pads=[[30,70],[270,70]].map(center=>({...rect(...center),layer:1,kind:'PAD',net:'X',center}))
 const b={digest:'local-copy',layers:new Map([[1,'TOP'],[2,'BOTTOM'],[15,'SIGNAL'],[16,'SIGNAL']]),
  rows:['{"type":"POUR"}||{"netName":"GND","layerId":15}|'],lockedLayers:new Set(),
  features:[...pads,{kind:'OUTLINE',left:0,right:300,low:0,high:220,vertices:[[0,0],[300,0],[300,220],[0,220],[0,0]]},
   {kind:'PAD',layer:null,...rect(120,80)}],shapes:[]}
 return {b,rule:{stroMin:5},diameter:18,hole:10,jobs:[{net:'X',pads}],widthList:[8,6,5],guards:[]}
}

test('preserve physical order, mask through pads and reserve the inner ground pour',()=>{
 const c=context(),job=problem(c,config)
 assert.deepEqual(job.board.stackup.copper.map(l=>l.id),[1,15,16,2])
 assert.deepEqual(job.request.routing.demands[0].layers,[1,16,2])
 assert.equal(job.board.regions[0].layer,12)
 assert.throws(()=>problem(c,{...config,layers:[1,15,2]}),/内层地铜/)
 c.b.lockedLayers.add(15)
 assert.throws(()=>problem(c,config),/叠层/)
})
test('reject unsupported dimensions, stack and blind vias',()=>{
 for(const entry of [{width:1},{step:0},{detour:201},{maxVias:5},{layers:[2]},{layers:[1,1]}])
   assert.throws(()=>problem(context(),{...config,...entry}))
 const c=context()
 c.b.shapes.push({...rect(60,90),via:true,value:{viaType:'BLIND'}})
 assert.throws(()=>problem(c,config),/盲埋/)
 c.b.layers.set(17,'SIGNAL')
 assert.throws(()=>problem(c,config),/叠层/)
})
test('inflate manual reservations by 6 mil in addition to the 6 mil job clearance',()=>{
 const c=context()
 const job=problem(c,{...config,zones:[[1,60,40,70,50]]})
 assert.deepEqual(job.board.regions[1].points,[[54,34],[76,34],[76,56],[54,56]])
 assert.equal(job.board.rules.clearance,6)
 assert.equal(c.b.features.length,4)
 assert.throws(()=>problem(c,{...config,zones:[[1,60,40,62,42]]}),/避让框/)
})
test('local view escapes embedded scripts and refuses to compare unrelated boards',()=>{
 const board=sample().board
 board.tracks[0].net='</script><script>alert(1)</script>'
 const s=snapshot({report:{candidates:[{board,routes:[],metrics:{}}]}})
 const html=reviewPage([s])
 assert.equal(html.match(/<script>/g).length,1)
 assert.ok(!html.includes('</script><script>'))
 assert.throws(()=>reviewPage([s,{...s,source:'other'}]),/同一输入板/)
})
test('the two generated examples require different inner passages',()=>{
 for(const count of [4,6]){
   const {board}=sample(count),layers=board.stackup.copper.map(l=>l.id)
   assert.equal(layers.length,count)
   const walls=[...new Set(board.tracks.map(t=>t.points[0][0]))]
   assert.deepEqual(walls.map(x=>layers.filter(l=>!board.tracks.some(t=>t.layer===l&&t.points[0][0]===x))),
     count===4?[[16]]:[[15],[18]])
 }
})

function seeded(){
 const c=context(),j=c.jobs[0]
 j.pads.forEach((p,i)=>p.label='U.'+i)
 j.seed=c.b.shapes=[60,240].map((x,i)=>({
   id:'V'+i,net:'X',via:true,a:[x,70],b:[x,70],r:8,...rect(x,70),
   value:{viaType:'NORMAL',holeDiameter:8,locked:true}
 }))
 j.ports=j.seed.map((t,i)=>({kind:'via',at:t.a,id:t.id,radius:t.r,labels:[j.pads[i].label]}))
 return c
}
test('through exits are actual solver terminals and the original pads remain obstacles',()=>{
 const c=seeded(),j=c.jobs[0]
 const before=structuredClone(c)
 const {board,request}=problem(c,{...config,netLayers:[['X',[16]]]})
 assert.deepEqual(request.routing.demands[0].layers,[16])
 assert.deepEqual(board.components.map(t=>t.pads[0].center),[[60,70],[240,70]])
 assert.deepEqual(board.components.map(t=>t.pads[0].layer),[12,12])
 assert.equal(board.regions.filter(g=>g.kind==='copper').length,2)
 assert.deepEqual(c,before)
 assert.throws(()=>problem(c,{...config,netLayers:[['X',[1]]]}),/指定铜层/)
 j.ports[0].at=[61,70]
 assert.throws(()=>terminals(j),/保留孔/)
})
test('net-specific via rules allow only a matching pair of existing holes',()=>{
 const c=seeded(),j=c.jobs[0]
 const rules=new Map([['["RULE","RADIUS","Z"]',{ruleState:'NORMAL',ruleContext:{
   minInner:3,maxInner:5,minRadius:7,maxRadius:9,unit:'mm'
 }}]])
 const use=()=>retainedViaRule({ruleKeyValue:{RADIUS:'Z'}},rules,j.seed,j.net)
 j.viaRule=use()
 assert.equal(j.viaRule,'Z')
 assert.equal(problem(c,config).request.routing.demands[0].maxVias,0)
 j.seed[1].value.holeDiameter=11
 assert.throws(use,/孔径/)
 j.seed.pop()
 assert.throws(use,/孔径/)
})
test('reject stale boards, unknown keys and repeated user layer restrictions',()=>{
 assert.throws(()=>validateConfig({...config,source:'old'},'new'),/另一个/)
 assert.throws(()=>validateConfig({...config,solver:'untrusted'}),/未支持/)
 for(const netLayers of [[['x',[2]],['x',[1]]],[['x',[2,2]]],[['x',[]]],['x']])
   assert.throws(()=>validateConfig({...config,netLayers}),/设置/)
 assert.throws(()=>problem(context(),{...config,netLayers:[['X',[16]]]}),/端点/)
})
test('automatic profiles keep the widest existing fanout and do not mutate it',()=>{
 const c=seeded()
 c.layers=[1,2,16]
 c.jobs[0].seed.push({via:false,r:4.5})
 assert.throws(()=>profiles(c),/线宽/)
 c.widthList=[8,10,6]
 const list=profiles(c)
 assert.equal(list.length,2)
 assert.ok(list.every(t=>t.width===10))
 assert.deepEqual(list.map(t=>t.layers),[[1,2,16],[1,16,2]])
})
test('keep distinct solutions, prefer fewer vias, report rejected profiles',()=>{
 const list=[{id:'bad'},{id:'short',v:2,mil:30},{id:'safe',v:0,mil:40},{id:'safe',v:0,mil:40}]
 const {plans,failures}=searchProfiles(list,t=>{
   if(t.id==='bad')throw Error('blocked')
   return {candidate:t.id,request:{config:{width:8}},report:{candidates:[{metrics:{newVias:t.v,routeLength:t.mil}}]}}
 })
 assert.equal(failures[0].reason,'blocked')
 assert.deepEqual(plans.map(p=>p.candidate),['safe','short'])
})
