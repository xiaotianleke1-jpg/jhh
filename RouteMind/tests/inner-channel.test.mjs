import test from 'node:test'
import assert from 'node:assert/strict'
import {channelTable,specifiedTiming} from '../skills/routemind/scripts/inner-targets.mjs'
import {innerGroups,padVia,innerTicket,checkInnerTicket,innerPage} from '../skills/routemind/scripts/inner-bank.mjs'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'
import {launchBand,byteBarrier,downTurn,descendingByte,joinEscape} from '../skills/routemind/scripts/inner-channel.mjs'
import {sameInnerControl} from '../skills/routemind/scripts/pair-pours.mjs'
import {throughObstacle} from '../skills/routemind/scripts/inner-mounts.mjs'
import {nativeBus} from '../skills/routemind/scripts/bus.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
const range=n=>Array.from({length:n},(_,i)=>i)
const source='a'.repeat(64),sheets='b'.repeat(64)
const lanes=range(8).map(i=>({channel:'C',index:i,data:range(8).map(j=>'M_DATA_C'+(i*8+j)),strobe:['P'+i,'N'+i]}))
const labels=lanes.map(t=>t.channel+'/'+t.index),names=lanes.flatMap(t=>t.data)
const table={source,unit:'mil',basis:'specified-planar',entries:labels.map((group,i)=>({group,targetMil:2000+i*10}))}
const select=(list,t=table)=>innerGroups({lanes:lanes.toReversed()},list,t,source)

test('a complete channel cannot invent peer lengths or borrow a different source or unit',()=>{
 assert.deepEqual(select(names.toReversed()),lanes)
 assert.deepEqual(channelTable(table,source,labels),table)
 assert.throws(()=>innerGroups({lanes},names),/length-targets/)
 assert.throws(()=>select(names.slice(0,32)),/完整/)
 assert.throws(()=>select(names.with(10,names[9])),/完整/)
 assert.throws(()=>channelTable(table,source,labels.with(3,'B/3')),/同一通道/)
 for(const v of [null,{}, {...table,source:sheets},{...table,unit:'mm'},{...table,extra:true},
  {...table,entries:table.entries.slice(1)},{...table,entries:table.entries.toReversed()},
  ...[0,-1,NaN,Infinity,2001.0000001,'2333'].map(targetMil=>({...table,entries:table.entries.with(0,{group:'C/0',targetMil})}))])
   assert.throws(()=>select(names,v))
 for(const flags of [{trial:true},{repour:true},{draft:true},{routeBlank:true},{request:{}}])
  assert.throws(()=>runAgent('unused',{...flags,lengthTargets:table}),/length-targets/)
})
function report(){
 const jobs=names.map((net,i)=>({net,lengthMil:table.entries[i>>3].targetMil+(i%8)-3}))
 const groups=lanes.map((l,i)=>{
  const timing=specifiedTiming(l,new Map([[l.strobe[0],2001.111111],[l.strobe[1],2000.111112]]),table)
  return {group:labels[i],nets:l.data,spreadMil:7,timing}
 })
 return structuredClone({type:'route-inner-bank',status:'HOLD',source,sheets,targets:table,groups,group:labels.join(' + '),
  jobs,viaPads:[{net:names[17],pin:'U1.A1',via:'v17'}],toleranceMil:5,spreadMil:7,avoid:[]})
}
test('check all 64 lengths against their own eight targets, including both extrema',()=>{
 const v=report()
 assert.equal(innerLengths(v).maxDeviationMil,4)
 assert.equal(innerLengths(v).groups.length,8)
 for(const mutate of [t=>delete t.targets,t=>t.targets.entries[4].targetMil++,
  t=>t.groups[7].timing.peers.push({group:'D/0',offsetMil:1}),t=>t.jobs[0].lengthMil-=3,
  t=>t.groups[0].timing.strobeMil++,t=>t.jobs.pop(),t=>t.groups.reverse(),t=>t.groups[3].nets.pop()]){
  const r=report();mutate(r);assert.throws(()=>innerLengths(r))
 }
 assert.throws(()=>specifiedTiming(lanes[0],new Map([['P0',1]]),table),/选通/)
})
test('the confirmation is tied to the table, sheet, original via pads and exact group order',()=>{
 const v=report()
 checkInnerTicket(innerTicket(v),v)
 for(const mutate of [t=>delete t.targets,t=>t.targets.entries[0].targetMil++,
   t=>t.reviewedViaPads[0].pin='U2',t=>delete t.reviewedViaPads,t=>t.sheets=source,t=>t.group+=' + D/0']){
  const q=innerTicket(v)
  mutate(q);assert.throws(()=>checkInnerTicket(q,v))
 }
 const page=innerPage(v,[])
 assert.match(page,/padViaConfirm/)
 assert.match(page,/指定平面目标/)
 assert.doesNotThrow(()=>new Function(page.split('<script>').at(-1).split('</script>')[0]))
})
test('64 opens have 128 unique anchors, one channel and exact preserved fly lines',()=>{
 const rats=names.map((net,i)=>({net,startId:'v'+i,endId:'p'+i,primitiveId:'r'+i,locked:false,
  start:{x:i,y:2},end:{x:i+3,y:6},length:5}))
 assert.ok(sameInnerControl(rats.toReversed(),rats))
 for(const change of [{net:'M_DATA_C64'},{net:'M_DATA_D0'},{startId:'v1'},{primitiveId:'r3'},{locked:true},{length:5.001}]){
  const bad=rats.with(0,{...rats[0],...change})
  assert.equal(sameInnerControl(bad,bad),false)
 }
 assert.equal(sameInnerControl(rats.with(63,{...rats[63],endId:'new'}),rats),false)
})
test('only a locked, centred, mapped through via with a verified drill is a zero-length escape',()=>{
 const n=names[0],id='viaC0',v={id,net:n,via:true,r:8,a:[10,10],value:{locked:true,viaType:'NORMAL',holeDiameter:8}}
 const cp={net:n,layer:1,x:10,y:10,pad:['OVAL',12,18],id:'ab',ref:'U1',num:'A1'}
 const p={kind:'PAD',net:n,layer:1,center:[10,10],r:6,label:'U1.A1',id:'a/b',mapped:true}
 const b={shapes:[v],arcs:[],features:[p]}
 assert.equal(padVia(b,[cp],n,[v]),id)
 assert.equal(padVia(b,[cp],n,[v,{}]),undefined)
 for(const change of [{holeDiameter:12},{holeDiameter:0},{viaType:'BLIND'},{locked:false},{unusedInnerLayers:[22]},{ruleName:'X'}])
  assert.throws(()=>padVia(b,[cp],n,[{...v,value:{...v.value,...change}}]),/盘中孔/)
 for(const change of [{x:10.001},{pad:['RECT',12,18]},{ref:'X'},{id:'p'},{hole:['ROUND',8]}])
  assert.throws(()=>padVia(b,[{...cp,...change}],n,[v]),/盘中孔/)
 const target={uuid:'u',tabId:'t',parentProjectUuid:'p',documentType:3}
 const data={ok:true,value:{target,lengths:[{net:n,length:0}],vias:[[id,n,10,10,16,8,true,0]]}}
 const run=(a=b,key=id)=>nativeBus(a,target,data,[n],new Set(),new Map([[n,key]]))
 assert.equal(run().get(n),0)
 assert.throws(()=>nativeBus(b,target,data,[n]))
 assert.throws(()=>run(b,'other'))
 assert.throws(()=>run({...b,shapes:[v,{net:n}]}))
 assert.throws(()=>run({...b,arcs:[{net:n}]}))
 data.value.lengths[0].length=.1
 assert.throws(()=>run())
})
test('a circular pad flash still keeps the full plated slot clear',()=>{
 const p={id:'p',x:20,y:30,dx:0,dy:0,layer:12,plated:true,pad:['OVAL',24,24],hole:['SLOT',8,40],angle:0,holeAngle:90}
 const a={kind:'ELLIPSE',xy:[20,30],w:24,h:24},h={xy:[20,30],diameter:8,slot:true,length:40,angle:90}
 const normal=throughObstacle(p,[{...a}],[],[h])
 assert.ok(normal.slot&&normal.r>=20)
 for(const item of [{angle:0},{slot:false},{diameter:5},{length:37}])
  assert.throws(()=>throughObstacle(p,[{...a}],[],[{...h,...item}]))
 assert.throws(()=>throughObstacle(p,[{...a,w:20}],[],[h]))
 assert.throws(()=>throughObstacle({...p,pad:['OVAL',22,24]},[{...a}],[],[h]))
})

test('only join the same port and reject a reverse turn at the fine-grid handoff',()=>{
 const head=[[0,0],[1.10000000001,-1.1],[2.3,-1.1],[3,-1.8],[4.000000001,-2.8]]
 const end=[[4,-2.8],[6,-4.8],[8,-4.8]]
 assert.deepEqual(joinEscape(head,end),[[0,0],[1.1,-1.1],[2.3,-1.1],[6,-4.8],[8,-4.8]])
 assert.equal(joinEscape(head,[[4,-2.8],[2,-.8]]),undefined)
 assert.equal(joinEscape(head,[[4.1,-2.8],[4.1,0]]),undefined)
 assert.equal(joinEscape(undefined,end),undefined)
})
const rule={widthMil:4,clearanceMil:4.05,padGapMil:4.15,edgeMil:12,pitchMil:12,layer:22,
 stepMil:1,toleranceMil:5,marginMil:40,targetMil:780}
function synthetic(){
 const pair=['clk+','clk-'],links=range(8).map(i=>{
  const dy=(i<4?-1:1)*(20+20*(i%4)),center=[520,-240+dy]
  return {net:'q'+i,at:[20,dy],path:[[20,dy]],pad:{center,a:center,b:center,r:3},drill:{r:3}}
 })
 const shapes=pair.flatMap((net,i)=>{
  const z=i*12-6,a=[[25,z],[160,z],[400,z-240],[520,z-240]]
  return a.slice(1).map((b,j)=>({net,a:a[j],b,r:2,layer:22}))
 })
 const plan={lane:{strobe:pair},links},db={shapes,guards:[],features:[],arcs:[]}
 return {plan,scope:{db,box:[-20,-360,560,120]}}
}
test('detect descending four-plus-four topology from physical terminals without net names or fixed coordinates',()=>{
 const {plan,scope:{db}}=synthetic(),t=downTurn(plan,db,rule)
 assert.equal(t.low.length,4)
 assert.equal(t.high.length,4)
 assert.equal(t.steep,false)
 assert.deepEqual(launchBand(plan,db,rule).elbow,[160,0])
 assert.equal(downTurn(plan,db,{...rule,layer:20}),undefined)
 assert.equal(downTurn({...plan,links:plan.links.slice(1)},db,rule),undefined)
 const a=structuredClone(plan)
 a.links[0].pad.center[1]=2
 assert.equal(downTurn(a,db,rule),undefined)
})
test('the temporary escape boundary moves with terminals and never changes the input',()=>{
 const {plan,scope}=synthetic()
 const a=launchBand(plan,scope.db,rule),b={...a,minX:80,maxX:105,first:-150,last:-50,elbow:[260,150]}
 const box=[-20,-700,700,400],c={...a,steep:true},saved=structuredClone([a,b])
 const wall=byteBarrier(c,b,rule,box)
 assert.equal(wall.length,1)
 assert.ok(wall.every(t=>t.r===0&&t.layer===22&&!t.net&&t.a[0]>a.maxX&&t.a[0]<b.minX))
 assert.deepEqual(byteBarrier(c,{...b,first:a.last},rule,box),[])
 assert.deepEqual(byteBarrier(c,undefined,rule,box),[])
 const delta=918,shift=t=>({...t,minX:t.minX+delta,maxX:t.maxX+delta})
 const moved=byteBarrier(shift(c),shift(b),rule,[box[0]+delta,box[1],box[2]+delta,box[3]])
 assert.equal(moved[0].a[0],wall[0].a[0]+delta)
 assert.deepEqual([a,b],saved)
})
test('an open synthetic inner channel is routable on both sides of an intact strobe',()=>{
 const {plan,scope}=synthetic(),initial=structuredClone({plan,scope})
 const tracks=descendingByte(plan,rule,scope,[],paths=>({tracks:paths}))
 assert.equal(tracks?.length,8)
 for(const t of tracks){
  assert.deepEqual(t.path[0],t.link.at)
  assert.deepEqual(t.path.at(-1),t.link.pad.center)
 }
 assert.equal(descendingByte(plan,rule,scope,[],()=>undefined),undefined)
 assert.deepEqual({plan,scope},initial)
})
