import test from 'node:test'
import assert from 'node:assert/strict'
import {partition,readBridge,linkedLengths,linkedChoice} from '../skills/routemind/scripts/linked.mjs'
import {jointOptions,moveSpan} from '../skills/routemind/scripts/linked-options.mjs'
import {linkedPage} from '../skills/routemind/scripts/linked-page.mjs'

function example(){
 const nets=['P','N','B','A']
 const rats=nets.map(net=>({net}))
 const errors=nets.map(net=>({net,errorType:'Connection Error'}))
 errors.push({errorType:'Differential Pair Error',objs:['B','A']})
 const pairs=[{legs:nets.slice(0,2).map(net=>({net,lines:0,vias:0,arcs:0}))},
  {legs:nets.slice(2).map(net=>({net,lines:3,parts:2,looseEnds:[[],[]]}))}]
 return {rats,errors,scan:{pairs}}
}
test('Each open net and finding has one owner',()=>{
 const p=example(),{head,tail}=partition(p)
 assert.deepEqual(head.rats,p.rats.slice(0,2));assert.deepEqual(tail.rats,p.rats.slice(2))
 assert.deepEqual(head.errors,p.errors.slice(0,2));assert.deepEqual(tail.errors,p.errors.slice(2))
 for(const change of [
  p=>p.rats.push({net:'other'}),p=>p.rats.shift(),p=>p.scan.pairs.push(p.scan.pairs[0]),
  p=>p.scan.pairs[0].legs[0].vias++,p=>p.scan.pairs[1].legs[0].parts++,
  p=>p.scan.pairs[0].legs[0].net='N',p=>p.errors[4].objs[1]='P',
  p=>p.errors.push({net:'A',errorType:'Clearance Error'})
 ]){
  const x=example();change(x);assert.throws(()=>partition(x))
 }
})

const pads=[{ref:'C8',num:'2',net:'P'},{ref:'C8',num:'1',net:'A'}]
const cap={props:{Designator:'C8',Device:'type1',Value:'100nF'},
 pinInfoMap:{b:{number:'1',net:'A'},a:{number:'2',net:'P'}}}
test('Physical pin mapping survives permutations of both tables',()=>{
 assert.deepEqual(readBridge(cap,cap,pads,'P'),{
  ref:'C8',value:'100nF',inPin:'2',outPin:'1',net:'P',tailNet:'A'
 })
 assert.equal(readBridge(cap,cap,pads.slice().reverse(),'A').outPin,'2')
 assert.throws(()=>readBridge(cap,cap,pads,'UNKNOWN'))
 assert.throws(()=>readBridge(cap,cap,[pads[0],pads[0]],'P'))
})
test('Reject swapped pins, wrong value, missing or additional terminals and dissimilar device IDs',()=>{
 for(const change of [
  c=>{c.pinInfoMap.a.net='A';c.pinInfoMap.b.net='P'},
  c=>{c.props.Value='10nF'},c=>{c.props.Device='other'},c=>{c.props.Designator='C9'},
  c=>{delete c.pinInfoMap.a},c=>{c.pinInfoMap.c={net:'GND',number:'3'}}
 ]){
  const sch=structuredClone(cap);change(sch)
  assert.throws(()=>readBridge(cap,sch,pads,'P'))
 }
 for(const Value of ['0pF','100','1k','-1nF','NaN']){
  const t={...cap,props:{...cap.props,Value}}
  assert.throws(()=>readBridge(t,t,pads,'P'))
 }
})
const links=[{name:'pair',tail:'other',reversed:true,legs:[{net:'P',tailNet:'A'},{net:'N',tailNet:'B'}]}]
const tails=[{net:'B',length:100},{net:'A',length:101}]
test('Combined skew is based on matched conductors, independent of declared pair order',()=>{
 const entries=[{net:'P',length:30},{net:'N',length:31},...tails]
 assert.deepEqual(linkedLengths(links,entries),[{name:'pair',tail:'other',reversed:true,
  sums:[131,131],local:[1,1],skew:0}])
 for(const wrong of [entries.slice(1),entries.concat(tails),entries.concat({net:'A',length:1})]){
  assert.throws(()=>linkedLengths(links,wrong))
 }
})
const len=p=>p.slice(1).reduce((n,[x,y],i)=>n+Math.hypot(x-p[i][0],y-p[i][1]),0)
const path=[[0,0],[10,10],[40,10],[50,0]]
test('Both signs of compensation leave endpoints fixed and retain segment directions',()=>{
 for(const f of [(x,y)=>[x,y],(x,y)=>[y,-x],(x,y)=>[10-x,20-y]]){
  const points=path.map(([x,y])=>f(x,y))
  for(const d of [-1.5,1.5]){
   const next=moveSpan(points,1,d,4)
   assert.ok(Math.abs(len(next)-len(path)-d)<.000003)
   assert.deepEqual([next[0],next[3]],[points[0],points[3]])
   const angles=p=>p.slice(1).map(([x,y],i)=>Math.atan2(y-p[i][1],x-p[i][0]))
   assert.ok(angles(next).every((angle,i)=>Math.abs(angle-angles(points)[i])<1e-12))
  }
 }
 assert.deepEqual(path,[[0,0],[10,10],[40,10],[50,0]])
})
test('No compensation by segment reversal, degenerate, parallel or too short arms',()=>{
 for(const d of [0,-80,200,Infinity,NaN])assert.equal(moveSpan(path,1,d,4),undefined)
 assert.equal(moveSpan([[0,0],[1,1],[10,1],[11,0]],1,.5,4),undefined)
 assert.equal(moveSpan([[0,0],[10,10],[40,10],[50,20]],1,1,4),undefined)
 assert.equal(moveSpan(path,0,1,4),undefined)
 assert.equal(moveSpan(path,2,1,4),undefined)
})
function sample(clear=()=>true){
 const routes=['P','N'].map((net,i)=>({net,path:path.map(([x,y])=>[x,y+i*40]),length:+len(path).toFixed(6)}))
 const legs=routes.map(t=>({net:t.net,pads:[{id:t.net+'a',center:t.path[0]},{id:t.net+'b',center:t.path[3]}]}))
 const rule={width:4,gap:4,track:3,limit:5,layer:1}
 const head={bank:[{legs}],options:[[{routes}]],defaultSet:[0],rule,env:{rule,clear,copper:[],obstacles:[]}}
 const solver=jointOptions(head,links,tails)
 const tail={bank:[{layer:2,width:5}],plans:[{offsets:[2],routes:tails}],env:{tracks:[],obstacles:[]}}
 return {evidence:{b:{digest:'file'},sch:{digest:'sheet'}},solver,head,tail,links}
}
test('Compensation is optional and rechecks obstacles and pair separation',()=>{
 const {solver}=sample()
 assert.deepEqual(solver.localSet,[0])
 assert.equal(solver.options[0][0].matched.skew,1)
 const choice=solver.options[0][solver.defaultSet[0]]
 assert.ok(choice.matched.skew<.000003)
 assert.ok(Math.abs(choice.skew-1)<.000003)
 const blocked=sample(()=>false)
 assert.deepEqual(blocked.solver.defaultSet,[0]);assert.equal(blocked.solver.options[0].length,1)
 const {head}=sample()
 head.rule.limit=.4
 assert.equal(jointOptions(head,links,tails).options[0].length,1)
 head.rule.limit=5;head.rule.gap=50
 assert.throws(()=>jointOptions(head,links,tails))
})
test('Retain intermediate pad centers and reject a missing or reordered one',()=>{
 const {head}=sample()
 for(const [i,l] of head.bank[0].legs.entries()){
  const r=head.options[0][0].routes[i]
  r.path.push([70,40*i]);r.length+=20
  l.pads.push({id:'end',center:r.path.at(-1)})
 }
 const {options}=jointOptions(head,links,tails)
 assert.ok(options[0].length>1)
 for(const q of options[0])for(const [i,r] of q.routes.entries())assert.deepEqual(r.path[3],[50,i*40])
 head.bank[0].legs[0].pads.reverse()
 assert.throws(()=>jointOptions(head,links,tails))
})
test('Manual import binds candidate, both digests, layer widths, pins and all routes',()=>{
 const plan=sample(),{choice}=linkedChoice(plan)
 assert.deepEqual(choice.routes.map(r=>[r.layer,r.width]),[[1,4],[1,4],[2,5],[2,5]])
 assert.deepEqual(linkedChoice(plan,structuredClone(choice)).choice,choice)
 for(const change of [
  q=>q.routes.pop(),q=>{q.routes[1].path[0][0]+=1},q=>{q.routes[3].width=4},q=>{q.routes[0].layer=2},
  q=>{q.links[0].legs[0].tailNet='B'},q=>{q.sha256='old'},q=>{q.schematic='old'},
  q=>{q.extra=1},q=>{q.corner=1},q=>{q.selection=[-1]},q=>{q.selection=[0.2]},q=>{q.selection=[]}
 ]){
  const other=structuredClone(choice);change(other)
  assert.throws(()=>linkedChoice(plan,other))
 }
})
test('Review HTML escapes payload and the result page carries only the chosen geometry',()=>{
 const plan=sample()
 plan.summary={token:'</script><script>alert(1)</script>'}
 plan.choice=linkedChoice(plan).choice
 for(const verified of [undefined,{status:'HOLD'}]){
  const html=linkedPage(plan,verified)
  assert.equal(html.split('</script>').length,2)
  const d=JSON.parse(html.match(/const d=(.*),s=d.summary/)[1])
  assert.deepEqual(d.summary,plan.summary)
  assert.equal(d.options[0].length,verified?1:plan.solver.options[0].length)
 }
})
