import test from 'node:test'
import assert from 'node:assert/strict'
import {capsuleBottom,crowdedCuts,chooseRelief} from '../skills/routemind/scripts/inner-capacity.mjs'
import {checkCorridors} from '../skills/routemind/scripts/inner-directions.mjs'
import {alignSlots} from '../skills/routemind/scripts/inner-neck.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {requestTable} from '../skills/routemind/scripts/inner-pair.mjs'
import {pairTargets} from '../examples/ten-joint.mjs'

const rules={layer:18,widthMil:4.9}
function fixture(dx=0,dy=0){
 const pt=(x,y)=>[x+dx,y+dy]
 const names=Array.from({length:64},(_,i)=>'test-'+(i*37%64))
 const tracks=names.map((net,i)=>{
  const y=14.55+9.01*i
  return {net,path:i<5?[pt(-49,y+24),pt(-25,y),pt(11+4*i,y),pt(45+4*i,y-34),pt(86,y-34)]:[pt(310,y),pt(360,y)]}
 })
 const steps=Array.from({length:8},(_,i)=>({kind:'bank',id:'bus-'+i,nets:names.slice(8*i,Math.min(63,8*i+8))}))
 steps.push({kind:'alternate',id:'right',layer:16,nets:[names[63]],search:{bend:1,bias:1.1},compact:.4})
 const guide={version:1,...rules,steps,slots:[],autoSlot:true,minimumMil:4.05}
 const scope={box:[dx-90,dy-90,dx+370,dy+800],contacts:[],holes:[],db:{shapes:[
  {via:true,a:pt(0,0),b:pt(0,0),net:'V',r:8},
  {layer:18,a:pt(-2,58.6),b:pt(80,58.6),net:'S',r:2},
  {layer:19,a:pt(-50,25),b:pt(52,25),net:'OTHER',r:7}
 ]}}
 return {tracks,guide,scope,names}
}
test('斜线、竖线、圆孔、端帽与相切位置按真实截面计算，不把中心线当净距',()=>{
 for(const [a,b] of [[[5,2],[19,13]],[[9,25],[10,-20]],[[0,0],[0,40]],[[2,4],[2,4]],[[-8,4],[28,4]]]){
  for(let x=-15;x<36;x+=.5){
   const y=capsuleBottom(x,{a,b,r:2},3),reverse=capsuleBottom(x,{a:b,b:a,r:2},3)
   if(x<Math.min(a[0],b[0])-5||x>Math.max(a[0],b[0])+5){assert.equal(y,Infinity);continue}
   assert.ok(Math.abs(y-reverse)<1e-7)
   const at=offset=>lineDistance([x,y+offset],[x,y+offset],a,b)
   assert.ok(Math.abs(at(0)-5)<1e-7)
   assert.ok(at(-.01)>5)
  }
 }
})
test('窄口由几何发现，分流线按实际排列选择，输入排列、网名与板图平移不会改变判定',()=>{
 for(const [dx,dy] of [[0,0],[-46.25,385.14],[1800,-2832]]){
  const {tracks,guide,scope,names}=fixture(dx,dy)
  const before=structuredClone({tracks,guide,scope})
  const {decision,guide:next}=chooseRelief(tracks.toReversed(),rules,scope,guide)
  assert.deepEqual(decision,{net:names[4],layer:16,from:18,minimumMil:4.05,cutX:dx,spanMil:35.6,pitchMil:8.95,capacity:4,demand:5})
  assert.equal(next.autoSlot,undefined)
  assert.deepEqual(next.slots[0].nets,names.slice(0,4))
  assert.deepEqual([...checkCorridors(next,tracks)],[[names[4],16],[names[63],16]])
  assert.deepEqual({tracks,guide,scope},before)
  assert.equal(alignSlots(tracks,next.slots[0],rules).length,64)
  const reordered=structuredClone(tracks)
  ;[reordered[3].net,reordered[4].net]=[names[4],names[3]]
  assert.equal(chooseRelief(reordered,rules,scope,guide).decision.net,names[3])
 }
})
test('没有唯一窄口、需分流多条、步骤存在依赖或没有指定备用层时拒绝自动改层',()=>{
 for(const edit of [
  z=>z.db.shapes.push({...z.db.shapes[0],a:[1,0],b:[1,0]}),
  z=>z.db.shapes[1].a[1]=z.db.shapes[1].b[1]=60,
  z=>z.db.shapes[0].via=false,
  (z,t)=>t[4].path=[[0,0],[20,0]],
  (z,t,g)=>g.steps[0]={kind:'route',id:'bus-0',nets:g.steps[0].nets,search:{bend:1,bias:1.1},compact:.4},
  (z,t,g)=>g.steps[1]={kind:'route',id:'bus-1',nets:g.steps[1].nets,search:{bend:1,bias:1.1},compact:0,using:['bus-0']},
  (z,t,g)=>g.steps.splice(-1,1,{kind:'bank',id:'last',nets:g.steps.at(-1).nets}),
  (z,t,g)=>g.steps[2].id='relief',
  (z,t,g)=>delete g.minimumMil,
  (z,t,g)=>g.autoSlot='true'
 ]){
  const {scope,tracks,guide}=fixture()
  edit(scope,tracks,guide)
  assert.throws(()=>chooseRelief(tracks,rules,scope,guide),String(edit))
 }
 const {scope,tracks,guide}=fixture()
 // A sixth wire cannot fit a four-track section even at the input edge.
 tracks[5].path=tracks[3].path.map(([x,y])=>[x,y+3])
 assert.equal(crowdedCuts(tracks,rules,scope,4.05)[0].rows.length,6)
 assert.throws(()=>chooseRelief(tracks,rules,scope,guide),/唯一/)
})
test('自动方案不传入人工截面，也不能被当作已复核的联合请求',()=>{
 const source='a'.repeat(64),sheets='b'.repeat(64),auto=pairTargets(source,'auto')
 const g=auto.channels[1].corridors
 assert.deepEqual(g.slots,[])
 assert.equal(g.autoSlot,true)
 assert.deepEqual([...checkCorridors(g)],[['M_DATA_B14',22]])
 const plans=auto.channels.map(t=>({action:'route-inner-bank',sha256:source,sheets,group:t.entries.map(q=>q.group).join(' + '),
   targets:t,avoid:[],confirmFixedEndpoints:true,acknowledgeTiming:true}))
 assert.throws(()=>requestTable({action:'route-inner-pair',sha256:source,sheets,candidate:'c'.repeat(64),copyOnly:true,plans}),/预览/)
})
