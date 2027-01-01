import test from 'node:test'
import assert from 'node:assert/strict'
import {witnessedTerminals} from '../skills/routemind/scripts/reference-control.mjs'
import {sweepCandidates} from '../skills/routemind/scripts/reference-guide.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {combinedWidth} from '../skills/routemind/scripts/reference-layer.mjs'

test('the sweep prefilter conservatively retains every capsule within reach of every admissible translation',()=>{
 const path=[[10,15],[105,110],[140,110],[235,205]]
 let seed=2027
 const n=()=>((seed=(seed*16807)%2147483647)%530)-140
 const items=Array.from({length:600},()=>{const a=[n(),n()]
  return {a,b:[a[0]+n()*.14,a[1]+n()*.14],r:Math.abs(n())/19}
 })
 const chosen=new Set(sweepCandidates(path,1,items,2.45,4.05))
 assert.ok(chosen.size<items.length&&chosen.size>0)
 for(let t=-48;t<=48;t++){
  const moved=path.map(([x,y],i)=>i===0||i===3?[x,y]:[x+t,y+t])
  for(let i=1;i<moved.length;i++)for(const f of items){
   if(lineDistance(moved[i-1],moved[i],f.a,f.b)<=f.r+6.5)assert.ok(chosen.has(f))
  }
 }
 for(const args of [[path,0,items,2,4],[path,1,items,2,NaN]])assert.throws(()=>sweepCandidates(...args))
})
function trace(left,right=0,across=0){
 const span=(a,b,terminal)=>({terminal,whole:false,startMil:a,endMil:b,spanMil:b-a,at:[(a+b)/2,0]})
 return {lengthMil:120,confirmedMil:120-left-right-across,terminalMil:left+right,
  interiorMil:across,longestInteriorMil:across,ranges:[
   ...(left?[span(0,left,true)]:[]),...(across?[span(45,45+across,false)]:[]),...(right?[span(120-right,120,true)]:[])
  ]}
}
test('attribute only identical shorter endpoint spans to the repour of an independent control',()=>{
 const a=trace(5,12,7),b=trace(5,12,3),x=trace(4,11,7),y=trace(4,11,3)
 assert.deepEqual(witnessedTerminals(a,b,x,y,x,y),[{end:'start',from:5,to:4},{end:'end',from:12,to:11}])
 assert.deepEqual(witnessedTerminals(a,b,a,b,a,b),[])
 const mismatch=structuredClone(x)
 mismatch.ranges[1].at[1]=.01
 for(const [c,d,e=c,f=d] of [[x,y,a,b],[mismatch,y],[trace(3,11,7),y],[trace(6,11,7),y],
  [trace(0,11,7),trace(0,11,3)],[trace(4,11,6),y],[x,trace(4,11,4)],[x,y,x,b]]){
  assert.throws(()=>witnessedTerminals(a,b,c,d,e,f))
 }
})
test('joint projection is tied to both measured layers and takes its maximum from either channel',()=>{
 const bank=(name,n,t)=>{const item={lengthMil:100,confirmedMil:90,terminalMil:4,interiorMil:6,
  interiorCount:2,affected:1,largest:{net:name,mil:n}}
  const p={center:item,full:item}
  return {reference:{layer:21,strategy:'full-width',steps:[1,2],changed:t,before:p,after:p}}
 }
 const pair=[bank('A',4,2),bank('B',5,1)],v=combinedWidth(pair)
 assert.equal(v.after.full.interiorMil,12)
 assert.equal(v.after.center.largest.net,'B')
 assert.equal(v.changed,3);assert.equal(v.slides,4)
 assert.equal(combinedWidth([{},{}]),undefined)
 for(const mod of [b=>b.pop(),b=>b[0].reference.layer=20,b=>b[1].reference.strategy='other',
  b=>b[1].reference.after.full.affected=-100]){
  const q=structuredClone(pair);mod(q)
  assert.throws(()=>combinedWidth(q))
 }
})
