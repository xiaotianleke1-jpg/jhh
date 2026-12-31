import {test} from 'node:test'
import assert from 'node:assert/strict'
import {hostWires,crossSpacing,main} from '../examples/ten-dual-run.mjs'

import {dualEvidence,validateDual} from '../examples/ten-dual-metrics.mjs'

test('两批实测摘要的分组、最小余量、分层及 128 条线的光绘统计一致',()=>{
 const sample=dualEvidence()
 assert.equal(sample.vias,6645)
 assert.equal(sample.channels[1].groups[1].items[6].tracks,42)
 for(const f of [
  v=>v.sequential=false,v=>v.status='PASS',v=>v.spacing.gapMil=4.6,v=>v.channels.reverse(),
  v=>v.channels[1].groups[1].items[6].layer=20,v=>v.channels[0].groups[2].items[1].deltaMil=5.1,
  v=>v.channels[1].groups[3].items[1].id++,v=>v.channels[1].groups[0].items[3].tracks++,
  v=>v.channels[1].gaps.betweenMil=3.9999,v=>v.channels[0].drc[0]--,
  v=>v.plane.routes[0].nets--,v=>v.plane.center.interiorMil+=.001,
  v=>v.plots[8].b++,v=>v.tracks--,v=>v.formatErrors=0,v=>v.channels[0].groups[2].path=[]
 ]){
  const bad=structuredClone(sample)
  f(bad)
  assert.throws(()=>validateDual(bad))
 }
})

const wire=(net,y,layer,widthMil)=>({layer,widthMil,jobs:[{net,added:['id'+net],path:[[0,y],[100,y]],lengthMil:100}]})
test('同层跨通道净距使用各自的真实线宽，两条 A 线与 B 线等距时都要报告',()=>{
 const a=wire('A28',100,22,4.2),b=wire('B14',109,20,4.9)
 a.jobs.push(...wire('A29',118,22,4.2).jobs)
 assert.deepEqual(crossSpacing(a,b),{gapMil:null,nets:[]})
 b.jobs[0].layer=22
 assert.deepEqual(crossSpacing(a,b),{gapMil:4.45,nets:[['A28','B14'],['A29','B14']]})
 b.jobs[0].path[1][1]=108.54
 assert.throws(()=>crossSpacing(a,b),/间距/)
})
test('同一份宿主清单核对两批线段、坐标、网络、锁定、线宽和长度',()=>{
 const a=wire('A0',100,22,4.2),b=wire('B0',90,20,4.9)
 const rows=[['idA0','A0',22,0,100,100,100,4.2,false],['idB0','B0',20,0,90,100,90,4.9,false]]
 const lengths=[{net:'B0',length:100},{net:'A0',length:100}]
 const run=(lines=rows,lens=lengths,groups=[a,b])=>hostWires(groups,lines,lens)
 assert.deepEqual(run(),{nets:2,tracks:2})
 const fine=structuredClone(rows)
 fine[0][4]+=1.42e-14
 run(fine)
 for(const [i,value] of ['wrong','B0',20,1e-6,100.00000001,101,'100',4.8,true].entries()){
  const changed=structuredClone(rows)
  changed[0][i]=value
  assert.throws(()=>run(changed))
 }
 assert.throws(()=>run(rows.slice(1)))
 assert.throws(()=>run([...rows,rows[0]]))
 assert.throws(()=>run(rows,[...lengths,lengths[0]]))
 assert.throws(()=>run(rows,[{net:'B0',length:100.000001},lengths[1]]))
 assert.throws(()=>run(rows,lengths,[a,a]))
})
test('样板运行和只读回放有独立入口，预览不能夹带写入参数',()=>{
 for(const q of [[],['--run','x','y'],['--preview','a','b','c','d'],['--write','a','b','c'],
  ['--run','a','b','--repour'],['--replay','a','b','c','d','e']])assert.throws(()=>main(q),/用法/)
})
