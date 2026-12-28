import test from 'node:test'
import assert from 'node:assert/strict'
import {bankLength,innerTicket,checkInnerTicket,innerClearance,innerFindings,innerGroups,innerPartition,innerOrders,innerPage,innerBoundaries,zoneReview,blockedAnchors} from '../skills/routemind/scripts/inner-bank.mjs'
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
test('joint controls must preserve all complete data groups including exact pad endpoints',()=>{
 const lanes=Array.from({length:5},(_,index)=>({channel:'B',index,data:Array.from({length:8},(_,i)=>'M_DATA_B'+(8*index+i))}))
 const select=names=>innerGroups({lanes},names)
 const names=lanes.flatMap(l=>l.data)
 const rats=names.map((net,i)=>({net,startId:'cpu'+i,endId:'pad'+i,start:{x:i,y:2},end:{x:i+40,y:8},locked:false}))
 for(const n of [8,16,24,32]){
  const group=rats.slice(0,n)
  assert.deepEqual(select(names.slice(0,n).reverse()),lanes.slice(0,n/8))
  assert.ok(sameOpenByte(group.toReversed(),group))
  for(const t of [{startId:'via'},{locked:true},{end:{x:3,y:2}}])assert.equal(sameOpenByte(group.with(-1,{...group.at(-1),...t}),group),false)
 }
 for(const v of [[],rats,rats.slice(0,15),rats.slice(1,17),rats.slice(0,16).with(2,rats[0]),rats.slice(0,16).with(5,{...rats[5],net:'M_DATA_B05'})]){
  assert.throws(()=>select(v.map(t=>t.net)),/完整/)
  assert.equal(sameOpenByte(v,v),false)
 }
})
test('staggered passage guides follow shifted via and connector geometry, never net numbers',()=>{
 const partition=(dx,dy,swap=false)=>{
  const links=offset=>Array.from({length:8},(_,i)=>({at:[dx+20*i,dy+offset-i*15],pad:{center:[dx+1000+i%2*50,dy+offset-i*30]}}))
  const lower={links:links(0).reverse(),connector:{pads:[]}},upper={links:links(300)}
  if(swap)upper.links[1].at[1]=dy-5
  return innerPartition(lower,upper,{layer:14,pitchMil:12},[dx-150,dy-300,dx+1300,dy+500])
 }
 const a=partition(0,0),b=partition(77,-32)
 assert.equal(a.gates.size,3)
 assert.equal(a.reserve.length,3)
 for(const [i,s] of a.reserve.entries())for(const k of ['a','b'])assert.deepEqual(b.reserve[i][k],[s[k][0]+77,s[k][1]-32])
 assert.equal(partition(0,0,true),undefined)
})
test('manual zones retain room for the fixed copper ends including the half width',()=>{
 const anchors=[{net:'D0',ends:[[10,40],[100,40]]},{net:'D1',ends:[[12,30],[100,30]]}]
 assert.deepEqual(blockedAnchors(anchors,[[24,40,26,50]],4),[])
 assert.deepEqual(blockedAnchors(anchors,[[24,40,26,50]],4.2),['D0'])
 assert.deepEqual(blockedAnchors(anchors,[[96,15,105,17]],4),['D1'])
 assert.deepEqual(blockedAnchors(anchors,[[20,30,120,40]],4),['D0','D1'])
 assert.deepEqual(blockedAnchors(anchors,[[24,40,26,50],[30,10,35,25]],4),[])
})
test('artificial keep-out comparison reports indirect edits and measures the nearest copper edge',()=>{
 const old=[route('a',0),route('b',16),route('c',80)]
 const current=[route('b',26),route('c',80),route('a',-16)]
 const zones=[[45,-2,55,2],[43,60,50,64]]
 const diff=zoneReview(current,old,zones,4)
 assert.deepEqual(diff.zones,[{net:'a',part:0,gapMil:12},{net:'c',part:0,gapMil:14}])
 assert.deepEqual(diff.previous.map(t=>t.net),['b','a'])
 assert.deepEqual(diff.previous[0].path,old[1].path)
 assert.throws(()=>zoneReview(current,old.slice(1),zones,4),/缺少/)
 assert.throws(()=>zoneReview(current,old,zones,4.1),/净距/)
 assert.throws(()=>zoneReview(old,current,zones,4),/净距/)
 assert.throws(()=>zoneReview(current,old,[[0,76,112,90]],4),/区内/)
})
test('joint clearance checks each target separately and checks the boundary between groups',()=>{
 const a=route('A',0),b=route('B',10)
 b.link.path[1][1]=100
 const check=(targets,t=b)=>innerClearance([a,t],15,{...rule,targets:new Map(targets)},scope)
 const lengths=[['A',120],['B',200]]
 assert.deepEqual(check(lengths),{toExistingMil:16,betweenMil:6})
 assert.throws(()=>check(lengths.slice(1)),/长度/)
 assert.throws(()=>check([['A',200],['B',120]]),/长度/)
 const near=route('B',7.9);near.link.path[1][1]=100
 assert.throws(()=>check(lengths,near),/新线间距/)
})
test('review highlights an interior projection and measures edge-to-edge across groups',()=>{
 const groups=[{group:'A/1',nets:['d','e']},{group:'A/2',nets:['f']}]
 const jobs=[route('d',0),route('e',-10),{net:'f',path:[[70,40],[55,25],[55,9]]}]
 assert.deepEqual(innerBoundaries(groups,jobs,4),[{groups:['A/1','A/2'],nets:['d','f'],parts:[0,1],points:[[55,0],[55,9]],gapMil:5}])
 assert.throws(()=>innerBoundaries(groups,jobs,5.1),/间距/)
 jobs.at(-1).path[2][1]=-4
 assert.throws(()=>innerBoundaries(groups,jobs,4),/间距/)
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
