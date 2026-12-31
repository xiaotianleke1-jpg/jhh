import test from 'node:test'
import assert from 'node:assert/strict'
import {retainedFork,throughTails} from '../skills/routemind/scripts/inner-fork.mjs'
import {leadLength,total} from '../skills/routemind/scripts/bus-length.mjs'
import {innerTicket,checkInnerTicket} from '../skills/routemind/scripts/inner-bank.mjs'

const via={id:'v',via:true,net:'A',a:[0,0],r:8,value:{viaType:'NORMAL',locked:true,holeDiameter:8}}
const line=(id,a,b,layer=1)=>({id,type:'LINE',net:'A',a,b,r:2,layer,value:{locked:true}})
const at=[3,5],fork=[line('a',at,[3,3]),line('b',[3,3],via.a),line('c',at,[0,2]),line('d',via.a,[0,2]),line('e',at,[3,5.5])]
const strobe=[via,line('s',[0,0],[.55,0],15),line('t',[.55,0],[.95,.4],15),line('u',[10,10],[0,0],20)]
test('retain every branch in a small locked loop around a single via and measure every segment once',()=>{
 const data=retainedFork(fork,at,via)
 assert.deepEqual(data,retainedFork(fork.toReversed(),at,via))
 assert.deepEqual(data.evidence.primary,['a','b'])
 assert.equal(data.evidence.tip,'e')
 assert.deepEqual(data.evidence.extra.map(t=>t.id),['c','d','e'])
 const link={path:[at,...data.points],fork:data.evidence}
 const measured=fork.reduce((n,t)=>n+Math.hypot(t.a[0]-t.b[0],t.a[1]-t.b[1]),0)
 assert.ok(Math.abs(leadLength(link)-measured)<1e-8)
 assert.ok(Math.abs(total({path:[[0,0],[6,8]],link})-10-measured)<1e-8)
 assert.equal(retainedFork(fork.slice(0,4),at,via).evidence.tip,null)
})
test('reject a detached branch, another via, oversized tail, changed layer, width, network or a DRC issue',()=>{
 for(const change of [
  a=>a[1].b=[.1,0],a=>a[4].b=[6,5],a=>a[1].layer=15,a=>a[2].r=.1,a=>a[3].net='B',
  a=>a[0].value.locked=false,a=>a[2].id='a',a=>a[2].a=[3.01,5],a=>a[3].a=[0,-9],a=>a.push(via)
 ]){
  const a=structuredClone(fork)
  change(a)
  assert.equal(retainedFork(a,at,via),undefined)
 }
 assert.equal(retainedFork(fork,at,via,[{objs:['other','c']}]),undefined)
 assert.equal(retainedFork(fork,at,{...via,value:{...via.value,viaType:'BLIND'}}),undefined)
})
test('exclude a locked start only from layer inference when it fits completely inside one existing bore',()=>{
 const items=throughTails(strobe)
 assert.deepEqual(items.map(t=>t.id),['s','t'])
 assert.deepEqual(items,throughTails(strobe.toReversed()))
 for(const change of [
  a=>a[2].b=[2,.4],a=>a[2].a=[.56,0],a=>a[2].r=3,a=>a[2].value.locked=false,
  a=>a[1].net='B',a=>a[0].value.holeDiameter=5,a=>a[0].value.unusedInnerLayers=[15],
  a=>a[3].layer=15,a=>a.push(via),a=>a.push(line('x',[.95,.4],[1,.4],15))
 ]){
  const a=structuredClone(strobe)
  change(a)
  assert.deepEqual(throughTails(a),[])
 }
 assert.deepEqual(throughTails(strobe,[{objs:['s']}]),[])
})
test('review tickets bind retained branches and drill-contained trace IDs independently',()=>{
 const report={source:'x',sheets:'y',group:'B/0',avoid:[],tails:throughTails(strobe),forks:[retainedFork(fork,at,via).evidence]}
 const ticket=innerTicket(report)
 checkInnerTicket(ticket,report)
 const edit=structuredClone(ticket)
 edit.reviewedForks[0].extra.pop()
 assert.throws(()=>checkInnerTicket(edit,report))
 delete ticket.reviewedTails
 assert.throws(()=>checkInnerTicket(ticket,report))
})
