import test from 'node:test'
import assert from 'node:assert/strict'
import {jointGroups,sameJointControl,crossSpacing,requestTable} from '../skills/routemind/scripts/inner-pair.mjs'
import {innerClearance,innerPairTicket,checkPairTicket} from '../skills/routemind/scripts/inner-bank.mjs'
import {progressPanel} from '../skills/routemind/scripts/inner-progress.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {pairPrint} from '../skills/routemind/scripts/inner-pair-view.mjs'
import {spreadTracks} from '../skills/routemind/scripts/inner-margin.mjs'
import {total} from '../skills/routemind/scripts/bus-length.mjs'
import {pairTargets,main} from '../examples/ten-joint.mjs'
import {fixedDrawing} from '../examples/ten-open.mjs'
import {checkCorridors} from '../skills/routemind/scripts/inner-directions.mjs'
import {dualEvidence} from '../examples/ten-dual-metrics.mjs'

const source='a'.repeat(64),sheets='c'.repeat(64),hash='b'.repeat(64)
const all=['A','B'].flatMap(c=>Array.from({length:64},(_,i)=>'M_DATA_'+c+i))
const input=pairTargets(source)
const roster=jointGroups(input,source,all)
const rats=all.map((net,k)=>({net,startId:'via'+k,endId:'pad'+k,start:{x:k,y:0},end:{x:k,y:100},
 length:100,locked:false,primitiveId:'rat'+k}))
function pair(){
 const banks=input.channels.map((targets,i)=>({source,sheets,hash:(i?'d':'e').repeat(64),targets:structuredClone(targets),
  avoid:[],group:targets.entries.map(t=>t.group).join(' + ')}))
 return {type:'route-inner-pair',status:'HOLD',hash,source,sheets,banks,spacing:{gapMil:4.45,nets:[['A','B']]}}
}
test('要求两份板图绑定的全通道长度表及完整的 128 条缺线记录',()=>{
 assert.deepEqual(roster.flat(),all)
 assert.deepEqual(jointGroups(input,source,all.toReversed()),roster)
 for(const edit of [v=>v.source=hash,v=>v.channels[0].source=hash,
  v=>v.channels.pop(),v=>v.channels.push(v.channels[0]),v=>v.channels[1]=v.channels[0],
  v=>v.channels[0].entries[3].targetMil=-10,v=>v.path=[0,1]]){
  const t=structuredClone(input);edit(t)
  assert.throws(()=>jointGroups(t,source,all))
 }
 for(const list of [all.slice(1),all.with(78,'M_DATA_B70'),all.with(80,all[81])])
  assert.throws(()=>jointGroups(input,source,list))
})
test('一处断点、长度、锚点、锁定或网络异常会拦下整个双通道对照',()=>{
 assert.ok(sameJointControl(rats.toReversed(),rats,roster))
 for(const change of [v=>v.pop(),v=>v[3].startId=v[80].startId,v=>v[30].length+=.01,
  v=>v[127].net=all[3],v=>v[20].primitiveId=v[3].primitiveId,v=>v[4].locked=true,
  v=>v[11].end.y=101]){
  const t=structuredClone(rats)
  change(t)
  assert.equal(sameJointControl(t,t,roster),false)
  assert.equal(sameJointControl(t,rats,roster),false)
 }
 assert.equal(sameJointControl(rats,rats,[roster[0],roster[0]]),false)
})
test('全宽复核必须同时绑定两通道、同一参考层和实际平移请求',()=>{
 const v=pair()
 for(const b of v.banks){
  b.targets.referencePolicy='full-width'
  b.reference={layer:21,changed:8}
 }
 const order=innerPairTicket(v)
 assert.deepEqual(requestTable(order).channels,v.banks.map(b=>b.targets))
 for(const edit of [x=>x[1].reviewedPlane.layer=20,x=>delete x[0].reviewedPlane,
  x=>x[1].reviewedPlane.changed=0,x=>delete x[1].targets.referencePolicy,
  x=>x[1].targets.referencePolicy='skip',x=>x[1].reviewedPlane.candidate='']){
  const bad=structuredClone(order);edit(bad.plans)
  assert.throws(()=>requestTable(bad))
 }
})
test('联合请求独立保存，两张表、共同候选和分层确认缺一不可',()=>{
 const v=pair(),ticket=innerPairTicket(v)
 assert.deepEqual(requestTable(ticket),input)
 checkPairTicket(ticket,v)
 for(const [k,edit] of [
  t=>t.copyOnly=false,t=>t.plans[0].acknowledgeTiming=false,t=>t.plans.pop(),
  t=>t.plans[1].sha256=hash,t=>t.plans[0].sheets=hash,t=>t.plans[1].reviewedPlane={layer:21},
  t=>t.plans[0].avoid.push([0,0,2,2]),t=>t.plans[1].targets.corridors.minimumMil=3.99,
  t=>t.plans.reverse(),t=>t.candidate=source,t=>t.reviewedSpacing.gapMil=5,
  t=>t.plans[1].reviewedCorridors.candidate=source,t=>t.plans[1].targets.entries[2].targetMil=3000
 ].entries()){
  const c=structuredClone(ticket)
  edit(c)
  if(k<8)assert.throws(()=>requestTable(c))
  assert.throws(()=>checkPairTicket(c,v))
 }
 assert.throws(()=>runAgent('unused',{request:ticket}),/repour/)
 for(const key of ['draft','solver','constraints','routeBlank','spaceStitches','trial','connectOnly'])
  assert.throws(()=>runAgent('unused',{request:ticket,repour:true,[key]:true}),/repour/)
 const panel=progressPanel({status:'HOLD',trial:v,resume:{verified:true,reused:5,remainingAtStart:0}})
 assert.match(panel,/五步已复核/)
})
test('可复核同一备用内层上的多个独立分组，不可额外启用第二个备用层',()=>{
 const c=pairTargets(source,true).channels[1].corridors
 assert.deepEqual([...checkCorridors(c)],[['M_DATA_B37',22],['M_DATA_B14',22]])
 for(const edit of [g=>g.steps[0].layer=19,g=>g.steps[0].layer=20,g=>g.minimumMil=4.5,
  g=>g.minimumMil=4.0001,g=>g.minimumMil=4.05001,g=>g.minimumMil='4.05']){
  const bad=structuredClone(c);edit(bad)
  assert.throws(()=>checkCorridors(bad))
 }
 const a={layer:22,widthMil:4.2,jobs:[{net:'A',path:[[50,0],[80,0]]}]}
 const b={layer:20,widthMil:4.9,jobs:[{net:'B',layer:22,path:[[60,10],[60,-30]]}]}
 assert.throws(()=>crossSpacing(a,b),/间距/)
})
const makeWire=(net,path)=>({net,path,link:{path:[path[0]],at:path[0],pad:{center:path.at(-1)}}})
const zone={db:{shapes:[{net:'GND',a:[40,10],b:[40,10],r:4,via:true}],guards:[]},
 box:[-80,-80,150,150],contacts:[],holes:[]}
const boardRules=tracks=>({widthMil:4,layer:20,edgeMil:12,padGapMil:4.15,
 toleranceMil:5,targets:new Map(tracks.map(t=>[t.net,total(t)]))})
test('最小间距提升保持首尾和折角方向，优化后必须重新通过原本的全板检查',()=>{
 const wires=[makeWire('A',[[0,-10],[10,0],[70,0],[80,-10]])]
 const base=structuredClone(wires),rules=boardRules(wires)
 const check=t=>innerClearance(t,20,rules,zone)
 assert.equal(check(wires).toExistingMil,4)
 const out=spreadTracks(wires,rules,zone,4.05,innerClearance)
 assert.ok(check(out).toExistingMil>=4.05)
 assert.deepEqual(wires,base)
 assert.deepEqual(out[0].path[0],wires[0].path[0])
 assert.deepEqual(out[0].path.at(-1),wires[0].path.at(-1))
 assert.deepEqual(spreadTracks(out,rules,zone,4.05,innerClearance),out)
 for(const n of [NaN,3.98,4,4.4])assert.throws(()=>spreadTracks(wires,rules,zone,n,innerClearance))
 const rejected=(list,...rest)=>{
  if(list!==wires)throw Error('不可接受的长度')
  return innerClearance(list,...rest)
 }
 assert.throws(()=>spreadTracks(wires,rules,zone,4.05,rejected),/不可接受/)
 const frozen=[makeWire('A',[[0,0],[80,0]])]
 assert.throws(()=>spreadTracks(frozen,boardRules(frozen),zone,4.05,innerClearance))
})
test('联合视图保留离线资料，网名不能注入脚本或请求',()=>{
 const html=pairPrint({mode:'sequential',...dualEvidence(),name:'</script><img src=x>'})
 assert.ok(!html.includes('<img src=x>'))
 assert.doesNotThrow(()=>new Function(html.split('<script>').at(-1).split('</script>')[0]))
 for(const cmd of [[],['--apply','a','b'],['--replay','a','b'],['--run','src','out','--inject']])
  assert.throws(()=>main(cmd),/用法/)
 assert.throws(()=>fixedDrawing('{"type":"POURED","id":"wrong"}||{"pourFill":[]}'))
})
