import test from 'node:test'
import assert from 'node:assert/strict'
import {distributedLanes,groupRoster,validDistribution,checkRoster} from '../skills/routemind/scripts/inner-scattered.mjs'
import {innerTicket,checkInnerTicket,innerBoundaries,innerClearance} from '../skills/routemind/scripts/inner-bank.mjs'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'
import {sameInnerControl,sameOpenByte,isolateOpenByte} from '../skills/routemind/scripts/pair-pours.mjs'
import {repourOpenByte} from '../skills/routemind/scripts/agent-host.mjs'

const lane=(index,channel='A')=>({index,channel,data:Array.from({length:8},(_,i)=>'M_DATA_'+channel+(8*index+i))})
const lanes=[0,1,2,3,4,5,6,7].map(i=>lane(i)),map={lanes:[...lanes,lane(1,'B')]}
const rat=(net,i)=>({net,primitiveId:'r'+i,startId:'v'+i,endId:'p'+i,start:{x:i,y:2},end:{x:i+4,y:5},length:5,locked:false})
function scenario(sizes=[1,2,3,6],index=sizes.map((_,i)=>i)){
 const jobs=[],groups=[],plans=[]
 for(const [i,n] of sizes.entries()){
  const l=lanes[index[i]],nets=l.data
  const group='A/'+l.index,targetMil=200+10*i
  const routed=nets.slice(0,n),retained=nets.slice(n).map((net,k)=>({net,lengthMil:targetMil+100+k}))
  plans.push({lane:l,links:routed.map(net=>({net})),partial:n<8?{routed,retained}:undefined})
  jobs.push(...routed.map((net,j)=>({net,lengthMil:targetMil+3-j})))
  const timing={targetMil,offsetMil:10,strobeMil:targetMil-10,
   peers:[8,9,10,11].map(j=>({group:'A/'+j,offsetMil:10}))}
  groups.push({group,nets,timing,spreadMil:n===8?7:103})
 }
 return {type:'route-inner-bank',source:'a'.repeat(64),sheets:'b'.repeat(64),avoid:[],
  status:'HOLD',group:groups.map(t=>t.group).join(' + '),toleranceMil:5,spreadMil:103,
  jobs,groups,partial:groupRoster(plans)}
}

test('partial rosters track two to four physical bytes even when the open count is a multiple of eight',()=>{
 for(const sizes of [[1,1],[1,7],[4,4],[7,7],[5,6,5],[1,2,3,6],[6,6,6,6],[7,7,7,7]]){
  const v=scenario(sizes),p=v.partial
  const names=p.routed.toReversed(),rats=names.map(rat)
  assert.deepEqual(distributedLanes(map,names),lanes.slice(0,sizes.length))
  assert.ok(validDistribution(p.byGroup,names))
  assert.ok(sameInnerControl(rats.toReversed(),rats,p.byGroup))
  assert.equal(sameInnerControl(rats,rats),false)
  assert.equal(sameOpenByte(rats,rats),false)
  const summary=innerLengths(v)
  assert.equal(summary.maxDeviationMil,3)
  assert.equal(summary.spreadMil,103)
  assert.deepEqual(summary.groups.map(g=>g.items.filter(t=>!t.retained).length),sizes)
  assert.equal(summary.groups.flatMap(g=>g.items).filter(t=>t.retained).length,p.retained.length)
 }
 const away=scenario([1,1],[0,2])
 assert.deepEqual(distributedLanes(map,away.partial.routed),[lanes[0],lanes[2]])
 assert.equal(distributedLanes(map,lanes[0].data),undefined)
 assert.equal(distributedLanes(map,[lanes[0].data[6]]),undefined)
 assert.equal(distributedLanes(map,lanes.slice(0,2).flatMap(t=>t.data)),undefined)
})

test('mixed repairs preserve every existing member even at the 31-line boundary',()=>{
 for(const sizes of [[1,8],[8,1],[8,7],[2,3,8,3],[8,8,1],[8,7,8,1],[7,7,7,8],[7,7,8,8],[8,8,8,7]]){
  const v=scenario(sizes),p=v.partial,names=p.routed.toReversed()
  const expected=lanes.slice(0,sizes.length)
  assert.deepEqual(distributedLanes(map,names),expected)
  assert.deepEqual(p.byGroup.map(t=>t.routed.length),sizes)
  assert.deepEqual(p.retained.map(t=>t.net),expected.flatMap((t,i)=>t.data.slice(sizes[i])))
  const rats=names.map(rat)
  assert.ok(sameInnerControl(rats.toReversed(),rats,p.byGroup))
  assert.equal(sameInnerControl(rats,rats),false)
  const view=innerLengths(v)
  assert.deepEqual(view.groups.map(g=>g.items.filter(t=>!t.retained).length),sizes)
  assert.deepEqual(view.groups.map(g=>g.spreadMil),sizes.map(n=>n===8?7:103))
  assert.equal(view.maxDeviationMil,4)
  const request=innerTicket(v)
  checkInnerTicket(request,v)
  const altered=structuredClone(v)
  altered.partial.byGroup[sizes.indexOf(8)].routed.pop()
  assert.throws(()=>innerLengths(altered))
  assert.throws(()=>checkInnerTicket(request,altered))
 }
})

test('whole-byte controls cannot impersonate a distributed partial roster, even with matching counts',()=>{
 const whole=lanes.slice(0,2).map(t=>({group:'A/'+t.index,routed:t.data}))
 const names=whole.flatMap(t=>t.routed)
 assert.equal(validDistribution(whole,names),false)
 assert.equal(sameInnerControl(names.map(rat),names.map(rat),whole),false)
 const v=scenario([2,3,8,3]),p=v.partial
 assert.equal(names.length,p.routed.length)
 assert.equal(sameInnerControl(names.map(rat),names.map(rat),p.byGroup),false)
 assert.equal(validDistribution(p.byGroup,names),false)
 const broken=structuredClone(p.byGroup)
 broken[2].routed[7]=p.retained[0].net
 assert.equal(validDistribution(broken,broken.flatMap(t=>t.routed)),false)
 const intact={lane:lanes[0],links:[{net:lanes[0].data[0]}],partial:{routed:lanes[0].data.slice(0,1),retained:lanes[0].data.slice(1).map(net=>({net}))}}
 for(const links of [undefined,[],lanes[1].data.slice(1).map(net=>({net})),lanes[2].data.map(net=>({net}))])
  assert.throws(()=>groupRoster([intact,{lane:lanes[1],links}]))
})

test('all 4669 nonempty count patterns with a retained net have one exact physical roster',()=>{
 let checked=0
 for(let n=2;n<=4;n++){
  const selected=lanes.slice(0,n)
  for(let code=0;code<8**n-1;code++){
   const sets=selected.map((t,i)=>{
    const count=1+(code>>>(3*i)&7)
    return {group:'A/'+i,routed:i%2?t.data.slice(-count):t.data.slice(0,count)}
   })
   const names=sets.flatMap(r=>r.routed).reverse()
   assert.equal(validDistribution(sets,names),true)
   assert.deepEqual(distributedLanes(map,names),selected)
   assert.equal(validDistribution(sets,names.slice(1)),false)
   checked++
  }
 }
 assert.equal(checked,4669)
})

test('reject mixed channels, incomplete physical lanes, duplicate or unrelated opens and excess groups',()=>{
 const a=lanes[0].data,b=lanes[1].data
 for(const names of [[a[1],b[2],a[1]],[a[1],b[2],'OTHER'],[a[1],b[2],'M_DATA_A09'],[a[1],'M_DATA_B8'],
  a.concat(b[0],'OTHER'),a.concat('M_DATA_B8'),lanes.slice(0,5).map(t=>t.data[3])])assert.throws(()=>distributedLanes(map,names))
 const wrong={...lanes[1],data:b.toReversed()}
 assert.throws(()=>distributedLanes({lanes:[lanes[0],wrong]},[a[0],b[0]]))
 assert.throws(()=>groupRoster([{lane:lanes[0]},{lane:lanes[1],partial:{routed:[b[1]],retained:[]}}]))
 assert.equal(groupRoster([{lane:lanes[0]},{lane:lanes[1]}]),undefined)
})

test('a changed point, lock, wire id or undeclared member cannot authorize a control or repour',()=>{
 const {partial:p}=scenario([4,4])
 const rats=p.routed.map(rat),sets=p.byGroup
 for(const change of [{net:'M_DATA_A9'},{net:'M_DATA_B0'},{primitiveId:rats[1].primitiveId},{locked:true},
  {startId:rats[2].endId},{start:{x:0,y:NaN}},{length:5.01},{length:Infinity}]){
  const v=rats.with(0,{...rats[0],...change})
  assert.equal(sameInnerControl(v,v,sets),false)
  assert.equal(sameInnerControl(v,rats,sets),false)
  assert.throws(()=>isolateOpenByte('','',{value:{before:{ratlines:rats},after:{ratlines:v}}},rats,sets),/飞线/)
  assert.throws(()=>repourOpenByte('unused','','',v,{},()=>assert.fail(),sets),/原始飞线/)
 }
 const altered=rats.with(0,{...rats[0],startId:'other'})
 assert.equal(sameInnerControl(altered,rats,sets),false)
 for(const invalid of [null,[],sets.slice(0,1),[sets[0],sets[0]],sets.with(0,null),[...sets,{group:'A/5',routed:[]}]]){
  assert.equal(validDistribution(invalid,p.routed),false)
  assert.equal(sameInnerControl(rats,rats,invalid),false)
 }
})

test('native complete controls enforce the same anchor and ID checks even without a partial roster',()=>{
 const data=lanes.flatMap(t=>t.data)
 for(const n of [8,16,24,32]){
  const records=data.slice(0,n).map(rat)
  assert.equal(sameInnerControl(records.toReversed(),records),true)
  for(const entry of [null,{net:1},{net:' '},{...records[0],length:0},{...records[0],locked:undefined},
   {...records[0],startId:records[1].endId},{...records[0],primitiveId:records[1].primitiveId}]){
   const bad=records.with(0,entry)
   assert.equal(sameInnerControl(bad,records),false)
   assert.equal(sameInnerControl(bad,bad),false)
  }
 }
 const mixed=lanes[0].data.concat(lane(1,'B').data).map(rat)
 assert.equal(sameOpenByte(mixed,mixed),false)
 assert.equal(sameInnerControl(mixed,mixed),false)
})

test('the approval and independent review bind every retained path and the per-group distribution',()=>{
 const v=scenario(),request=innerTicket(v)
 checkInnerTicket(request,v)
 assert.deepEqual(request.reviewedSubset,v.partial)
 checkRoster(v.groups,v.partial)
 for(const change of [
  p=>p.byGroup[1].routed.pop(),p=>p.byGroup[2].group='A/3',p=>p.byGroup.reverse(),
  p=>p.routed.push(p.retained[0].net),p=>p.retained.reverse(),p=>p.retained.shift(),p=>delete p.byGroup
 ]){
  const copy=structuredClone(v)
  change(copy.partial)
  assert.throws(()=>innerLengths(copy))
  assert.throws(()=>checkInnerTicket(request,copy))
 }
 request.reviewedSubset.retained[0].lengthMil+=.1
 assert.throws(()=>checkInnerTicket(request,v))
 const corrupted=structuredClone(v)
 corrupted.groups[1].nets[0]=corrupted.groups[0].nets[0]
 assert.throws(()=>innerLengths(corrupted))
 const long=structuredClone(v)
 long.jobs[0].lengthMil+=4
 assert.throws(()=>innerLengths(long))
 const wrong=structuredClone(v)
 wrong.groups.at(-1).timing.peers[0].group=wrong.groups[1].group
 assert.throws(()=>innerLengths(wrong))
})

test('recheck the shared window even when every new path separately passes',()=>{
 const groups=[{group:'A/0',nets:lanes[0].data},{group:'A/2',nets:lanes[2].data}]
 const scope={box:[0,-20,100,30],db:{shapes:[],guards:[]},contacts:[],holes:[]}
 const rules={targets:new Map([['M_DATA_A6',100],['M_DATA_A22',101]]),widthMil:4,toleranceMil:5}
 const wire=(net,y)=>({net,path:[[0,y],[100,y]],link:{at:[0,y],pad:{center:[100,y]},path:[[0,y]]}})
 const a=wire('M_DATA_A6',0),b=wire('M_DATA_A22',7.9),c=wire('M_DATA_A22',8.5)
 for(const single of [a,b])assert.doesNotThrow(()=>innerClearance([single],15,rules,scope))
 assert.throws(()=>innerClearance([a,b],15,rules,scope),/新线间距不足/)
 assert.throws(()=>innerBoundaries(groups,[a,b],4),/组间/)
 assert.equal(innerClearance([a,c],15,rules,scope).betweenMil,4.5)
 assert.equal(innerBoundaries(groups,[a,c],4)[0].gapMil,4.5)
})
