import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseTaps,clearanceIndex,matrixTicket,matrixProfile} from '../skills/routemind/scripts/pad-matrix.mjs'
import {arrayPage} from '../skills/routemind/scripts/pad-array.mjs'
import {drillTextChange} from '../skills/routemind/scripts/locked-options.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
const tap=(x,y,cost=0)=>({x:0,y,target:[x,y],cost})
const link=(u,v)=>[[2,u.target,v.target]]
test('look ahead when the lowest-cost via has no exit',()=>{
 const rows=[[tap(0,2),tap(0,8,5)],[tap(100,2),tap(100,8,5)],[tap(200,8)]]
 const connect=(u,v)=>u.y===v.y?link(u,v):undefined
 const result=chooseTaps(rows,connect)
 assert.deepEqual(result.taps.map(t=>t.y),[8,8,8])
 assert.equal(result.edges.length,2)
 assert.deepEqual(chooseTaps([rows[0],[],rows[2]],connect),{failed:1})
 assert.deepEqual(chooseTaps([[rows[0][0]],...rows.slice(1)],connect),{failed:2})
})
test('side preference can change a route but cannot cross a blocked passage',()=>{
 const rows=[0,100,200].map(x=>[tap(x,22),tap(x,-22,2)])
 for(const sign of [-1,1]){
  assert.ok(chooseTaps(rows,link,sign).taps.every(t=>t.y*sign>0))
  assert.ok(chooseTaps(rows,(a,b)=>a.y>0&&b.y>0?link(a,b):undefined,sign).taps.every(t=>t.y>0))
 }
})
test('vias span all layers and must avoid their own pads and existing bores',()=>{
 const p={gap:6,holeGap:15},outline={x:-300,y:300,width:600,height:600,inset:5}
 const strip=(layer,net,y=0)=>({a:[-120,y],b:[120,y],layer,net,r:4})
 const via=(x,y)=>({a:[x,y],b:[x,y],layer:0,r:8,hole:12,net:'A'})
 const idx=clearanceIndex([strip(1,'A')],p,outline)
 assert.ok(idx.free(strip(2,'B')))
 assert.ok(!idx.free(strip(1,'B'))&&!idx.free(via(-64,8)))
 assert.ok(!idx.free(via(-299,100)))
 idx.add(via(70,80))
 assert.ok(!idx.free(strip(2,'C',80))&&!idx.free(via(96,80))&&idx.free(via(98,80)))
 idx.add(strip(15,'plane',-200))
 assert.ok(!idx.free(via(0,-200))&&idx.free(strip(2,'C',-200)))
})
test('matrix requires paired references on different axes',()=>{
 const group=(axis,label)=>({layer:1,widthMil:8,feed:{},axis,pads:[{label}]})
 const rules=[1,2].map(layer=>({layer,min:6,max:10,gap:6}))
 for(const g of [group(0,'D1.2'),group(1,'D2.2')])
  assert.throws(()=>matrixProfile({},[group(0,'D1.1'),g],rules),/器件/)
})
const report={matrix:true,source:'src',sheets:'sheets',fingerprint:'options',groups:['D1','D9','</script>'].map(net=>({
 net,options:[{mode:'auto'},{mode:'negative'}]
}))}
const choice={net:'D1',mode:'negative'}
test('only a known, ordered subset of manual preferences is accepted',()=>{
 const req=matrixTicket(report,[choice])
 assert.ok(req.acceptExisting&&req.acceptVias&&req.copyOnly&&req.matrix)
 for(const bad of [[choice,choice],[{...choice,net:'unknown'}],[{...choice,net:'D9'},choice],
  [{...choice,mode:'auto'}],[{...choice,xy:[1,1]}],[{...choice,mode:'positive'}],null]){
  assert.throws(()=>matrixTicket(report,bad))
 }
 for(const key of ['acceptVias','acceptExisting','copyOnly'])
  assert.throws(()=>runAgent('missing',{repour:true,request:{...req,[key]:false}}),/阵列/)
 assert.throws(()=>runAgent('missing',{request:req}),/阵列/)
})
test('matrix page safely embeds net labels and has its own via approval',()=>{
 const html=arrayPage(report,matrixTicket(report))
 assert.equal(html.split('</script>').length,2)
 assert.match(html,/id="vias"/)
 assert.match(html,/jhh-matrix.json/)
 assert.doesNotThrow(()=>new Function(html.split('<script>')[1].split('</script>')[0]))
})
test('drill legend comparison rejects changed marks, exposure commands or large text extents',()=>{
 const legend=change=>['G04 Text Start*','SELECT C,0.2','G01X100Y100D02*',change,'G04 Image Start*','M02*'].join('\n')
 const original=legend('G01X400Y100D01*')
 assert.deepEqual(drillTextChange(original,legend('G01X200Y100D01*')).strokes,[1,1])
 for(const t of ['G01X200Y100D03*','G01X1000000Y100D01*','SELECT C,0.8'])
  assert.throws(()=>drillTextChange(original,legend(t)))
 assert.throws(()=>drillTextChange(original,original.replace('M02','M00')))
})
