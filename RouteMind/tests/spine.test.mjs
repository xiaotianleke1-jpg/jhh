import test from 'node:test'
import assert from 'node:assert/strict'
import {offsetLine,atPitch,spineLinks} from '../skills/routemind/scripts/spine.mjs'
import {segment,corridor,apart} from '../skills/routemind/scripts/chain-search.mjs'
import {coverage,priorChoice} from '../skills/routemind/scripts/chain-joint.mjs'
import {guideBands} from '../skills/routemind/scripts/spine-page.mjs'

const rule={axis:0,sign:1,width:4,gap:5,track:4,pad:5,guard:9,via:5,layer:1,limit:4}
const len=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const side=path=>({links:path.slice(1).map((b,i)=>segment(path[i],b,rule.width)),
 length:path.slice(1).reduce((s,b,i)=>s+len(b,path[i]),0)})
const sum=lines=>lines.reduce((s,[a,b])=>s+len(a,b),0)
const near=(x,y)=>assert.ok(Math.abs(x-y)<.000005,x+' vs '+y)
test('Offsets preserve segment directions and nominal pitch through diagonal and vertical bends',()=>{
 const center=[[0,0],[30,0],[50,20],[50,50],[70,70],[120,70]]
 const a=offsetLine(center,4.500005),b=offsetLine(center,-4.500005)
 assert.equal(a.length,center.length)
 assert.ok(apart(side(a).links,side(b).links,9))
 for(let i=1;i<a.length;i++){
  const [x,y]=center[i-1],u=center[i][0]-x,v=center[i][1]-y
  for(const [sign,arr] of [[1,a],[-1,b]]){
   for(const q of arr.slice(i-1,i+1))near((u*(q[1]-y)-v*(q[0]-x))/Math.hypot(u,v),sign*4.500005)
  }
 }
})
test('Reject collapsed, backward and non-octilinear centerline bends',()=>{
 for(const path of [
  [[0,0],[10,0],[10,10],[40,10]],[[0,0],[10,2],[30,2]],[[0,0],[10,0],[5,0]],
  [[0,0],[10,0],[10,0]],[[0,0],[5,0],[6,1],[6,20],[20,34],[30,34]]
 ])assert.equal(offsetLine(path,5),undefined)
})

function example(axis=0,sign=1,block=false){
 const pt=(x,y)=>axis?[y,x*sign]:[x*sign,y]
 function pad(x,y,r,id){
  const center=pt(x,y),[u,v]=center
  return {id,kind:'PAD',layer:1,center,a:center,b:center,r,left:u-r,right:u+r,low:v-r,high:v+r}
 }
 const group={legs:[-1,1].map(i=>({pads:[pad(0,25*i,12,'J'+i),pad(160,15*i,7,'C'+i)]}))}
 const pads=group.legs.flatMap(l=>l.pads),obstacle=pad(80,0,block?65:9,'via')
 const env=corridor({features:[...pads,obstacle],guards:[],shapes:[],arcs:[]},pads,{...rule,axis,sign})
 return {group,env}
}
test('A staggered obstacle produces a separated pair in horizontal, vertical and mirrored layouts',()=>{
 for(const axis of [0,1])for(const sign of [-1,1]){
  const {group,env}=example(axis,sign)
  const rows=spineLinks(env,group,0)
  assert.ok(rows.length)
  assert.ok(rows.some(({a,b})=>atPitch([a,b],rule).share>50))
  for(const {a,b} of rows){
   assert.ok(apart(a.links,b.links,9))
   for(const [i,t] of [a,b].entries()){
    const [start,end]=group.legs[i].pads
    assert.deepEqual(t.path[0],start.center);assert.deepEqual(t.path.at(-1),end.center)
    for(const l of t.links){
     assert.ok(env.clear(l.a,l.b,start.id,end.id))
     assert.ok(len(l.a,l.b)>=rule.width-.000001)
     const x=Math.abs(l.a[0]-l.b[0]),y=Math.abs(l.a[1]-l.b[1])
     assert.ok(Math.min(x,y,Math.abs(x-y))<.000003)
    }
   }
  }
 }
})
test('A blocked corridor yields no half-pair',()=>{
 const {env,group}=example(0,1,true)
 assert.deepEqual(spineLinks(env,group,0),[])
})
test('A short link between wide pads stays straight',()=>{
 const {group}=example()
 for(const [i,l] of group.legs.entries())l.pads.forEach((p,j)=>{p.center=[20*j,25*(i?1:-1)]})
 const env={rule,project:t=>t,unproject:(x,y)=>[x,y],clear:()=>true,obstacles:[]}
 const rows=spineLinks(env,group,0)
 assert.equal(rows.length,1);assert.deepEqual(rows[0].a.path,[[0,-25],[20,-25]])
})

function analyze(paths){
 const sides=paths.map(side),metric=coverage(sides,rule)
 const bands=guideBands({routes:paths.map(path=>({path})),coverage:metric},rule)
 const total=sides[0].length+sides[1].length
 for(const [i,b] of bands.entries())near(sum(b.paired),metric.parallelMil[i])
 near(100*sum(bands.flatMap(t=>t.nominal))/total,atPitch(sides,rule).share)
 return bands
}
test('Drawing intervals merge overlapping projections and select a single contiguous unpaired span',()=>{
 const [a]=analyze([[[0,0],[25,0],[60,0],[75,15]],[[10,9],[35,9],[18,9],[40,9]]])
 near(sum(a.paired),30)
 near(a.gap.length,20+Math.sqrt(450))
 assert.deepEqual(a.gap.path,[[40,0],[60,0],[75,15]])
})
test('Viewer distinguishes nominal pitch from merely close and far lines',()=>{
 for(const [y,common,nominal] of [[9,50,50],[9.009,50,50],[9.011,50,0],[14,0,0]]){
  const [a,b]=analyze([[[0,0],[50,0]],[[50,y],[0,y]]])
  for(const t of [a,b]){
   near(sum(t.paired),common);near(sum(t.nominal),nominal)
   if(!common)near(t.gap.length,50)
   else assert.equal(t.gap,undefined)
  }
 }
})
test('Old preset can be unavailable when only the new joint routes fit',()=>{
 const candidates=[[{score:4},{score:0,spine:true}],[{score:2},{score:1,spine:true}]]
 const score=t=>t.score
 assert.deepEqual(priorChoice(candidates,[],score),[0,0])
 assert.equal(priorChoice(candidates,[[0,0,1,0]],score),undefined)
 assert.equal(priorChoice([[{spine:true}]],[],score),undefined)
})

test('An already matched footprint needs no artificial widening or fan-in',()=>{
 const env={rule,project:p=>p,unproject:(x,y)=>[x,y],clear:()=>true,obstacles:[]}
 for(const width of [4,4.5,5,5.5,6]){
  const pitch=width+rule.gap,local={...env,rule:{...rule,width}}
  const group={legs:[0,pitch].map(y=>({pads:[{center:[0,y]},{center:[80,y+20]}]}))}
  const rows=spineLinks(local,group,0)
  assert.ok(rows.length)
  for(const {a,b} of rows){
   assert.equal(a.path.length,4);assert.equal(b.path.length,4)
   assert.ok(apart(a.links,b.links,pitch))
  }
  group.legs[1].pads[1].center[1]-=.1
  assert.deepEqual(spineLinks(local,group,0),[])
 }
})
