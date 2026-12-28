import test from 'node:test'
import assert from 'node:assert/strict'
import {bankLength,innerTicket,checkInnerTicket,innerClearance,innerFindings,innerOrders,innerPage} from '../skills/routemind/scripts/inner-bank.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {sameOpenByte,isolatePours,isolateOpenByte} from '../skills/routemind/scripts/pair-pours.mjs'
import {drawnTracks} from '../skills/routemind/scripts/terminal-plots.mjs'
import {stableFindings} from '../skills/routemind/scripts/legacy.mjs'
import {channelGrid} from '../skills/routemind/scripts/bus-grid.mjs'

test('selects only other eligible byte groups on the same channel and resists an outlier',()=>{
 const lens=new Map()
 const lanes=[0,1,2,3,4,5,6,7].map(index=>{
  const data=Array.from({length:8},(_,i)=>'d'+index+'_'+i),strobe=['p'+index,'n'+index]
  for(const n of data)lens.set(n,index===0||index>=5?500:100+index)
  lens.set(strobe[0],98);lens.set(strobe[1],102)
  return {index,channel:index===7?'B':'A',data,strobe}
 })
 const calculate=fn=>bankLength({lanes},lanes[0],lens,fn)
 const v=calculate(t=>t.index<=5)
 assert.equal(v.peers.length,5)
 assert.equal(v.targetMil,103)
 assert.equal(v.offsetMil,3)
 assert.equal(calculate(()=>true).peers.length,6)
 assert.throws(()=>calculate(t=>t.index<4))
 lens.delete('p0')
 assert.throws(()=>calculate(()=>true))
})
test('orders are geometric and preserve the eight distinct links',()=>{
 const links=[4,6,1,2,7,0,3,5].map(y=>({pad:{center:[0,y]}}))
 const orders=innerOrders(links)
 assert.deepEqual(orders[0].map(t=>t.pad.center[1]),[7,6,5,4,0,1,2,3])
 assert.deepEqual(orders[1].map(t=>t.pad.center[1]),[7,6,4,5,0,1,2,3])
 for(const row of orders)assert.deepEqual(new Set(row),new Set(links))
})
test('manual request cannot edit the model, routing parameters, paths, or group binding',()=>{
 const plan={source:'b',sheets:'s',group:'X/8',avoid:[[4,8,20,50]]}
 const req=innerTicket(plan)
 checkInnerTicket(req,plan)
 for(const patch of [{confirmFixedEndpoints:false},{acknowledgeTiming:false},{avoid:[]},{group:'A/0'},{sheets:'other'},
  {sha256:'changed'},{widthMil:2},{jobs:[]},{lock:false}])assert.throws(()=>checkInnerTicket({...req,...patch},plan))
 for(const patch of [{trial:true},{draft:true},{repour:false},{constraints:{}},{spaceStitches:true},{connectOnly:true},{routeBlank:true}])
  assert.throws(()=>runAgent('unused',{request:req,repour:true,...patch}),/内层整组/)
})
const route=(net,y)=>({net,path:[[0,y],[100,y]],link:{path:[[0,0],[0,20]],at:[0,y],pad:{center:[100,y]}}})
const scope={db:{shapes:[{layer:15,a:[40,30],b:[80,30],r:2}],guards:[]},box:[-10,-50,130,100],contacts:[],holes:[]}
const rule={targetMil:120,toleranceMil:5,widthMil:4,edgeMil:12,padGapMil:4.15}
const trial=(s=scope,t=[route('D0',0),route('D1',10)])=>innerClearance(t,15,rule,s)
test('continuous geometry checks close off the grid, terminal and tuning loopholes',()=>{
 assert.deepEqual(trial(),{toExistingMil:16,betweenMil:6})
 assert.throws(()=>trial(scope,[route('D0',0),route('D1',7.99)]),/新线/)
 assert.throws(()=>trial({...scope,holes:[{a:[50,5],b:[50,5],r:1}]}),/间距/)
 assert.throws(()=>trial({...scope,contacts:[{a:[50,5],b:[50,5],r:3}]}),/间距/)
 assert.throws(()=>trial({...scope,box:[1,-20,102,30]}),/范围/)
 const t=route('D1',10)
 t.path[0]=[1,10]
 assert.throws(()=>trial(scope,[route('D0',0),t]),/线端/)
 t.path[0]=[0,10];t.path.splice(1,0,[36,12])
 assert.throws(()=>trial(scope,[route('D0',0),t]),/角度/)
 t.path=[[0,10],[0,35],[100,35],[100,10]]
 assert.throws(()=>trial(scope,[route('D0',0),t]),/长度/)
})
test('round keepouts use the physical hole radius and manual boxes require 12 mil',()=>{
 const check=guard=>trial({...scope,db:{...scope.db,guards:[{layer:15,kind:'KEEP_OUT',track:true,...guard}]}})
 const hole={a:[50,30],b:[50,30],r:6,guard:true}
 check(hole)
 assert.throws(()=>check({...hole,r:6.01}),/槽孔/)
 const rect={left:1,right:2,low:24,high:25,vertices:true,manual:true}
 check(rect)
 assert.throws(()=>check({...rect,low:23.99}),/避让/)
})
test('an eight-net open control cannot stand in for a successful candidate',()=>{
 const rats=Array.from({length:8},(_,i)=>({net:'D'+i,startId:'via'+i,endId:'pad'+i,start:{x:i,y:1},end:{x:5,y:4},locked:false}))
 assert.ok(sameOpenByte(rats.toReversed(),rats))
 for(const v of [[],rats.slice(1),rats.with(0,rats[1]),rats.with(0,{...rats[0],endId:'changed'}),
  rats.with(0,{...rats[0],locked:true})])assert.equal(sameOpenByte(v,rats),false)
 assert.throws(()=>isolateOpenByte('','',{value:{before:{ratlines:rats},after:{ratlines:[]}}},rats),/飞线/)
 assert.throws(()=>isolatePours('','',{value:{before:{ratlines:rats},after:{ratlines:rats}}},true,true,true,true))
})
test('changed native track captions require the exact insertion offset, same objects, net and clearance',()=>{
 const row=(n,net='ACT',min=3)=>({errorObjType:'SMD Pad to Track',objs:['a','b'],
  obj1:{suffix:'('+net+'): e'+n},explanation:{errData:{obj1:'a',obj1Type:'Track',obj1Suffix:'('+net+'): e'+n,min}}})
 const original=[row(90)],changes=new Map([['a',14]])
 assert.deepEqual(innerFindings([row(104)],original,changes),stableFindings(original))
 assert.notDeepEqual(innerFindings([row(104,'ACT',2)],original,changes),stableFindings(original))
 for(const bad of [row(102),row(104,'B'),{...row(104),objs:['a','c']}])
  assert.throws(()=>innerFindings([bad],original,changes))
})
test('a circular Gerber aperture persists across section comments but draw position never carries over',()=>{
 const plot=(tool,move='G01X1Y2D02*')=>['G04 Scale: 100 percent, Rotated: No, Reflected: No*','%MOMM*%','%FSLAX45Y45*%',
  '%ADD10'+tool+'*%','G54D10*','G01X5Y9D03*','G04 Via End*','G04 Track Start*',move,'G01X3Y4D01*','G04 Track End*','M02*'].join('\n')
 assert.deepEqual(drawnTracks(plot('C,0.12')),[{tool:.12,at:[1,2],to:[3,4],arc:null}])
 assert.throws(()=>drawnTracks(plot('R,0.1X0.1')))
 assert.throws(()=>drawnTracks(plot('C,0.12','')))
})
test('soft separation never overrides the fixed obstacles or creates stale grid costs',()=>{
 const link={net:'test',at:[0,0],drill:{r:3},pad:{center:[60,0],a:[60,0],b:[60,0],r:4}}
 const db={shapes:[{via:true,a:[30,0],b:[30,0],r:3}],features:[],guards:[],arcs:[]}
 const grid=channelGrid(db,[link],{stepMil:1,widthMil:4,layer:15,clearanceMil:4,marginMil:30})
 const path=()=>grid.solve(link,[]).path,first=path()
 const alt=grid.solve(link,[{path:[[0,17],[60,17]]}],{roomMil:26})
 assert.ok(alt.path.some(p=>p[1]<=-9))
 assert.deepEqual(path(),first)
})
test('the interactive review page escapes both metadata and canvas context',()=>{
 const text='</script><script>alert(1)</script>'
 const html=innerPage({group:text},[text])
 assert.ok(!html.includes(text))
 new Function(html.split('<script>')[1].split('</script>')[0])
})
