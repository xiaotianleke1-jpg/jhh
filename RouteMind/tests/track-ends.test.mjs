import test from 'node:test'
import assert from 'node:assert/strict'
import {endChoices,endTicket,trackEndPage,chooseEnd,copperDifference} from '../skills/routemind/scripts/track-ends.mjs'
import {boardEvidencePage,netEvidence,plotDrills,drillIntersections,verifiedPad} from '../skills/routemind/scripts/board-evidence.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {board,line} from '../examples/fixtures.mjs'
import {sha,parseBoard} from '../skills/routemind/scripts/copper.mjs'
const rect=x=>({kind:'RECT',w:22.27,h:21.26,xy:[x,0]})
const geom={end:[0,0],other:[-56,0],own:rect(-10),pad:rect(24.08),via:{a:[0,0],r:8},half:10,rule:3.5,difference:.414031}
test('any residual CAM change still blocks, including arc offsets with unchanged endpoints',()=>{
 const src=['G04 Copper Start*','G01X12Y16D01*','G03X140Y136I0J22D01*','G04 Copper End*','M02*']
 assert.equal(copperDifference(src,src.slice(),[0,0]),null)
 const shifted=src.with(1,'G01X15Y20D01*').with(2,'G03X140Y136I9J22D01*')
 const diff=copperDifference(src,shifted,[0,0])
 assert.equal(diff.kind,'pour')
 assert.equal(diff.count,2)
 assert.equal(diff.arcs,1)
 assert.equal(diff.maxEndpointMicrons,.05)
 assert.equal(diff.changes[1].shiftMicrons,0)
 for(const mismatch of [src.slice(0,-1),src.with(4,'G01X10Y11D01*'),src.with(1,'G01X15Y20D02*'),
   src.with(2,'G02X140Y136I0J22D01*'),src.with(2,'G03X140Y136D01*')]){
  assert.equal(copperDifference(src,mismatch,[0,0]).kind,'other')
 }
})
test('straight cap choices jointly preserve annulus, spacing and paired length, after rounding',()=>{
 const expected=endChoices(geom)
 assert.equal(expected.before,2.945)
 assert.deepEqual(expected.trials.map(t=>t.trim),[.76,.77,.78,.79,.8,.81,.82])
 assert.deepEqual(expected.trials[4],{trim:.8,to:[-.8,0],after:3.745,cover:1.2,skew:.385969})
 const swap=p=>({...p,xy:p.xy.toReversed(),w:p.h,h:p.w})
 const vertical=endChoices({...geom,other:[0,-56],own:swap(geom.own),pad:swap(geom.pad)})
 assert.deepEqual(vertical.trials[4].to,[0,-.8])
 const mirror=endChoices({...geom,other:[56,0],own:rect(10),pad:rect(-24.08)})
 assert.deepEqual(mirror.trials[4].to,[.8,0])
 for(const patch of [{via:{a:[0,0],r:9.3}},{via:{a:[.1,0],r:8}},{other:[-56,1]},{other:[-19,0]},
  {difference:-1},{difference:.3},{pad:rect(28)},{pad:rect(21)},{pad:rect(-24.08)},{own:rect(-11.2)},
  {pad:{...geom.pad,kind:'OVAL'}},{pad:{...geom.pad,xy:[24,12]}}])
  assert.throws(()=>endChoices({...geom,...patch}))
})
test('only the selected locked endpoint may change and approval stays bound to sheet and geometry',()=>{
 const src=board([line('e8','GND',0,0,-56,0,{width:20,locked:true})])
 const plan={sha256:sha(src),sheets:'s',sites:[{id:'e8',net:'GND',start:true,end:[0,0],trials:endChoices(geom).trials,digest:'hash'}]}
 const request=endTicket(plan,'e8',.8)
 const b=parseBoard(chooseEnd(src,plan,request).candidate)
 const t=b.items.get('e8')
 assert.deepEqual(t.a,[-.8,0])
 assert.deepEqual(t.b,[-56,0])
 assert.equal(t.r,10)
 assert.equal(t.value.locked,true)
 for(const patch of [{confirmLockedEnd:false},{acceptPairReview:false},{digest:'old'},{sheets:'x'},{id:'e9'},{trim:.75},{trim:1},{to:[4,0]}])
  assert.throws(()=>chooseEnd(src,plan,{...request,...patch}))
 for(const opts of [{repour:false},{trial:true},{spaceStitches:true},{constraints:{}},{draft:true},{routeBlank:true}])
  assert.throws(()=>runAgent('unused',{request,repour:true,...opts}),/锁定走线/)
})
test('a native net-only entry needs exact endpoint sets, two matching exports and identical component references',()=>{
 const row=(label,schematic,pcb=schematic)=>({label,schematic,pcb})
 const scan={rows:[row('U1.1','CLK'),row('R1.2','CLK'),{label:'H.3',pcb:''},row('C1.1','V'),row('C2.1','V','W')],channels:[]}
 const diff=[{type:'NET',object:"'CLK'",net1:['R1.2','U1.1'],net2:[]},{type:'NET',object:'V',net1:['C1.1'],net2:[]},
  {type:'COMPONENT',object:'r0402',net1:['R1'],net2:[]},{type:'COMPONENT',object:'R0402',net1:[],net2:['R1']}]
 const check=(patch={})=>netEvidence(scan,{pcbUuid:'p',pages:[{parent:'s'}],comparison:{self:[],pcbUuid:'p',parent:'s',diff,...patch}})
 const got=check()
 assert.equal(got.summary.oneSidedRowsMatched,1)
 assert.equal(got.summary.unresolved,1)
 assert.equal(got.summary.caseGroups,1)
 assert.equal(got.summary.terminals,2)
 assert.equal(got.summary.oneSide,1)
 assert.equal(got.summary.unequal,1)
 assert.equal(check({parent:'x'}).summary.nativeRows,null)
 assert.equal(check({self:['error']}).summary.nativeRows,null)
 diff[0].net1.push('G1.3')
 diff[3].net2[0]='R2'
 assert.equal(check().summary.oneSidedRowsMatched,0)
 assert.equal(check().summary.caseRefs,0)
})
const cut=(x,y,d=2,n=d,angle=0)=>({xy:[x,y],diameter:d,length:n,angle,slot:n!==d})
test('full drill sweep detects slot crossings, tangencies and mixed plated/NPTH overlaps',()=>{
 assert.deepEqual(drillIntersections([cut(0,0,2,20),cut(5,4,1,12,90),cut(0,2),cut(99,0)]).map(t=>t.gap),[-1.5])
 assert.equal(drillIntersections([cut(0,0),cut(2,0)]).length,0)
 assert.equal(drillIntersections([cut(0,0),cut(1.99,0)]).length,1)
 assert.throws(()=>drillIntersections([cut(0,0,3,2)]))
 const pad=(num,d)=>({id:'p'+num,num,net:'',layer:12,x:5,y:10,hole:['ROUND',d],plated:false,dx:0,dy:0})
 const v={id:'v',net:'GND',value:{holeDiameter:8},a:[45,10]}
 const s={origin:[5,10],holes:[cut(40,0,8)],np:[cut(0,0,43),cut(0,0,63),cut(44,0,2)],
  vias:[v],rows:[]}
 const t=plotDrills(s,{pads:{value:{components:[{ref:'J1',pads:[pad('76',43),pad('77',63)]}]}}})
 assert.equal(t.summary.overlapPairs,2)
 assert.equal(t.summary.withOwner,3)
 assert.equal(t.summary.viaPairs,0)
 assert.equal(t.summary.noNativePair,1)
 assert.ok(t.pairs.some(g=>g.coincident&&!g.reported))
 assert.equal(t.match('p76').diameter,43)
 assert.equal(t.match('p77').diameter,63)
 assert.equal(t.match('v').diameter,8)
})
test('a slotted pad needs a known axis to claim a matching drill, even at identical centers',()=>{
 const pin={id:'slot',num:'s',net:'',layer:12,x:0,y:0,hole:['SLOT',2,10],plated:false,angle:90}
 const s={origin:[0,0],holes:[],np:[cut(0,0,2,10,90),cut(0,2)],vias:[],rows:[]}
 const run=holeAngle=>plotDrills(s,{pads:{value:{components:[{ref:'J1',pads:[{...pin,holeAngle}]}]}}}).summary
 assert.equal(run().withOwner,0)
 assert.equal(run().overlapPairs,1)
 assert.equal(run(90).withOwner,0)
 assert.equal(run(0).withOwner,1)
 assert.equal(run(180).withOwner,1)
})
test('device fallback requires native, local footprint, physical, dual net and Gerber agreement',()=>{
 const c={id:'U',uid:'u',fp:'f',ref:'R2',layer:1,x:100,y:0,angle:90,locked:false,map:[{primitiveId:'a',padNumber:'2',net:'GND'}]}
 const t={id:'Ua',parent:'U',layer:1,num:'2',net:'GND',x:100,y:4,pad:['RECT',20,10],angle:90}
 const pad={layerId:1,num:'2',padType:'NORMAL',padAngle:0,centerX:4,centerY:0,defaultPad:{padType:'RECT',width:20,height:10}}
 const chip={...c,attrs:{'Unique ID':'u'},layerId:1}
 const index={components:new Map([['U',chip]]),devices:new Map([['dev','f']]),
  attrs:new Map([['U/Device','dev'],['U/Designator','R2']]),maps:new Map([[JSON.stringify(['U','2','a']),'GND']]),
  footprints:new Map([['f',{origin:{originX:0,originY:0},pads:new Map([['a',pad]])}]])}
 const net={components:{u:{props:{Designator:'R2','Unique ID':'u',Device:'dev',Footprint:'f'},pinInfoMap:{2:{number:'2',net:'GND'}}}}}
 const flash={xy:[98,3],w:10,h:20,kind:'RECT'}
 const read=(pin=t,flashes=[flash])=>verifiedPad(index,c,pin,{schematic:net,pcb:structuredClone(net)},flashes,[2,1])
 assert.equal(read().source,'device')
 for(const bad of [{net:'VDD'},{x:100.06},{pad:['RECT',10,20]},{layer:2},{hole:['ROUND',3]}])assert.throws(()=>read({...t,...bad}))
 assert.throws(()=>read(t,[flash,flash]))
 assert.throws(()=>read(t,[{...flash,xy:[98.01,3]}]))
 index.attrs.set('U/Footprint','wrong')
 assert.throws(()=>read())
})
test('HTML payload cannot close a script block and enables no immediate write',()=>{
 for(const html of [trackEndPage({name:'</script><script>'}),boardEvidencePage({name:'</script><script>'})]){
  assert.ok(!html.includes('</script><script>'))
  new Function(html.split('<script>')[1].split('</script>')[0])
 }
})
