import test from 'node:test'
import assert from 'node:assert/strict'
import {minimumReview,lockedGroups} from '../skills/routemind/scripts/locked-groups.mjs'
test('endpoint lower bound agrees with exhaustive review of every graph on five holes',()=>{
 const ids=['e1','e2','e3','e4','e5']
 const edges=ids.flatMap((a,i)=>ids.slice(i+1).map(b=>[a,b]))
 const sets=Array.from({length:32},(_,i)=>ids.filter((_,k)=>i&(1<<k))).sort((a,b)=>a.length-b.length)
 for(let mask=0;mask<1024;mask++){
  const pairs=edges.filter((_,i)=>mask&(1<<i))
  const best=sets.find(s=>pairs.every(p=>p.some(i=>s.includes(i))))
  const result=minimumReview(pairs)
  assert.equal(result.length,best.length)
  assert.ok(pairs.every(p=>p.some(i=>result.includes(i))))
 }
 assert.equal(minimumReview(edges,0),null)
 assert.equal(minimumReview(Array.from({length:41},(_,i)=>['one','e'+i])),null)
 assert.throws(()=>minimumReview([['e1','e1']]))
})
test('locked drill groups verify edge values, retain negative overlaps and exclude suspect reports',()=>{
 const rows=[],items=new Map(),rule={gap:11.8,name:'via'}
 function add(id,x,locked=true){
  items.set(id,{via:true,net:'GND',id,a:[x,0],value:{holeDiameter:8,locked}})
 }
 function pair(a,b,gap){
  rows.push({errorObjType:'Hole to Hole',errorType:'Clearance Error',objs:[a,b],ruleName:rule.name,
   explanation:{errData:{obj1:a,obj2:b,obj1Type:'Hole',obj2Type:'Hole',name:rule.name,clearance:1.18,minDistance:gap/10}}})
 }
 add('a',0);add('b',0);add('c',18);add('d',36);add('e',54,false)
 pair('a','b',0);pair('b','c',10);pair('a','c',10);pair('c','d',9);pair('d','e',10)
 const r=lockedGroups({items},rows,rule)
 assert.deepEqual([r.verified,r.unverified,r.objects,r.total],[3,1,3,2])
 assert.equal(r.groups.length,1)
 assert.equal(r.groups[0].overlaps,1)
 assert.equal(r.groups[0].margin,-8)
 assert.ok(items.get('a').value.locked)
 assert.deepEqual(items.get('c').a,[18,0])
})
