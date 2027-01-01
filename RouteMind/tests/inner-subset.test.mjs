import test from 'node:test'
import assert from 'node:assert/strict'
import {partialMembers,partialOrders,partialSeeds,partialSpread} from '../skills/routemind/scripts/inner-subset.mjs'
import {innerGroups,innerTicket,checkInnerTicket,innerClearance,innerPage} from '../skills/routemind/scripts/inner-bank.mjs'
import {sameInnerControl,sameOpenByte,isolateOpenByte} from '../skills/routemind/scripts/pair-pours.mjs'
import {repourOpenByte} from '../skills/routemind/scripts/agent-host.mjs'

const data=Array.from({length:8},(_,i)=>'M_DATA_A'+i)
const lane={channel:'A',index:0,data,strobe:['P','N']}
const lane2={channel:'A',index:1,data:data.map((_,i)=>'M_DATA_A'+(i+8))}
const lens=new Map(data.map((n,i)=>[n,100+i]))
const rat=(net,i)=>({net,primitiveId:'r'+i,startId:'v'+i,endId:'p'+i,locked:false,start:{x:i,y:3},end:{x:i+4,y:6},length:5})
const rule={stepMil:1,layer:15,widthMil:4,targetMil:100,toleranceMil:5,pitchMil:12,marginMil:40,
 clearanceMil:4.05,padGapMil:4.15,edgeMil:12}
const link=(net,i)=>{
 const y=i*20,a=[0,y],b=[100,y]
 return {net,at:a,drill:{r:4},pad:{a:b,b,center:b,r:4},path:[a]}
}
const db={shapes:[{layer:15,net:data[7],a:[0,142],b:[100,142],r:2}],features:[],guards:[],arcs:[]}

test('partial opens must lie in one physical byte with no unrelated open or duplicate',()=>{
 const select=names=>innerGroups({lanes:[lane,lane2]},names)
 for(let k=1;k<8;k++){
  const names=data.slice(0,k)
  assert.deepEqual(select(names.toReversed()),[lane])
  for(const v of [names.concat(names[0]),names.concat(lane2.data[0]),names.concat('N'),names.concat('M_DATA_A02')])
   assert.throws(()=>select(v))
 }
 assert.throws(()=>select(data.concat(lane2.data.slice(0,1))))
 assert.throws(()=>innerGroups({lanes:[{...lane,data:data.slice(0,7)}]},[data[1]]))
 assert.deepEqual(select(data.concat(lane2.data)),[lane,lane2])
})

test('native control is order independent but one changed rat, anchor, group or length prevents repour',()=>{
 for(let count=1;count<8;count++){
  const rats=data.slice(0,count).map(rat)
  assert.ok(sameInnerControl(rats.toReversed(),rats))
  assert.equal(sameOpenByte(rats,rats),false)
  for(const change of [{locked:true},{locked:undefined},{startId:rats[0].endId},{primitiveId:''},
   {net:'M_DATA_A01'},{net:'M_DQS_A_DP0'},{end:{x:1,y:NaN}},{length:Infinity},{length:1}]){
   const v=rats.with(0,{...rats[0],...change})
   assert.equal(sameInnerControl(v,v),false)
   assert.equal(sameInnerControl(v,rats),false)
  }
  assert.equal(sameInnerControl(rats.with(0,null),rats),false)
  assert.equal(sameInnerControl(rats.slice(1),rats),false)
  assert.throws(()=>isolateOpenByte('','',{value:{before:{ratlines:rats},after:{ratlines:rats.slice(1)}}},rats),/飞线/)
 }
 const a=rat(data[0],0),b=rat(data[1],1)
 for(const change of [{net:'M_DATA_A8'},{net:'M_DATA_B1'},{net:a.net},{startId:a.endId},{primitiveId:a.primitiveId}]){
  const v=[a,{...b,...change}]
  assert.equal(sameInnerControl(v,v),false)
  assert.throws(()=>repourOpenByte('unused','unused','unused',v,{},()=>assert.fail()),/原始飞线/)
 }
})

test('a single new conductor must include seven untouched members in its spread',()=>{
 const partial=partialMembers(lane,[data[4]],lens,()=>true)
 const jobs=[{net:data[4],lengthMil:102}]
 assert.equal(partialSpread(partial,jobs),7)
 assert.equal(partialSpread(partial,[{...jobs[0],lengthMil:118}]),18)
 assert.deepEqual(partial.retained.map(t=>t.net),data.filter(n=>n!==data[4]))
 for(const invalid of [[],[...jobs,...jobs],[{net:data[0],lengthMil:102}],[{...jobs[0],lengthMil:NaN}]]){
  assert.throws(()=>partialSpread(partial,invalid))
 }
 assert.throws(()=>partialSpread({...partial,retained:partial.retained.slice(1)},jobs))
 assert.throws(()=>partialMembers(lane,[data[4]],lens,n=>n!==data[1]),/保留走线/)
 assert.throws(()=>partialMembers(lane,[data[4]],new Map(lens).set(data[1],0),()=>true),/保留走线/)
 assert.throws(()=>partialMembers(lane,[data[2],data[2]],lens,()=>true))
})

test('a subset request binds exactly the missing and retained lines, even with a width exception',()=>{
 const partial=partialMembers(lane,[data[4],data[5]],lens,()=>true)
 const v={source:'s',sheets:'h',group:'A/0',avoid:[],partial,transitions:[{net:data[4],topMil:4.9,innerMil:4.2,segments:2}]}
 const approved=innerTicket(v)
 checkInnerTicket(approved,v)
 for(const change of [r=>delete r.reviewedSubset,r=>delete r.reviewedWidths,r=>r.reviewedSubset.routed.pop(),
  r=>r.reviewedSubset.retained[1].lengthMil++,r=>r.reviewedSubset.retained.reverse(),r=>r.reviewedSubset.extra=true]){
  const request=innerTicket(v)
  change(request)
  assert.throws(()=>checkInnerTicket(request,v))
 }
 assert.throws(()=>checkInnerTicket(approved,{...v,partial:undefined}))
 assert.deepEqual(innerTicket(v),approved)
 const html=innerPage(v,[])
 assert.ok(html.includes(innerTicket.toString()))
 assert.match(html,/innerTicket\(\{\.\.\.d,avoid:zones\}\)/)
 assert.match(html,/仅补一条，无新线间距比较/)
 assert.match(html,/subsetConfirm/)
 new Function(html.split('<script>')[1].split('</script>')[0])
})

test('download and text export use the same request and revoke stale confirmation together',async()=>{
 const partial=partialMembers(lane,[data[0]],lens,()=>true)
 const d={source:'s',sheets:'h',group:'A/0',partial,avoid:[]}
 const html=innerPage(d,[])
 const fields=new Map()
 const $=name=>{
  if(!fields.has(name))fields.set(name,{checked:false,hidden:true,value:'',disabled:false,focus(){},select(){this.selected=true},setAttribute(){}})
  return fields.get(name)
 }
 const put=(id,t)=>$(id).textContent=t
 const zones=[[12,-40,22,-30]]
 let payload,clicked=false,copied
 const document={body:{append(){}},createElement(){return {click(){clicked=true},remove(){}}}}
 const url={createObjectURL(blob){payload=blob.text();return 'blob:test'}}
 const navigator={clipboard:{writeText:async text=>{copied=text}}}
 const code=html.slice(html.indexOf('const ready='),html.indexOf("window.addEventListener('pageshow'"))
 const init=new Function('$','put','d','zones','innerTicket','navigator','document','URL','setTimeout',
  'const verified=false,readOnly=verified||!!d.joint,start=null,coords={value:""},blocked=()=>[],widths=new Map();'+code)
 init($,put,d,zones,innerTicket,navigator,document,url,()=>{})
 $('fixed').checked=$('timing').checked=true
 $('timing').onchange()
 $('inspectRequest').onclick()
 assert.equal($('requestText').value,'')
 $('subsetConfirm').checked=true
 $('subsetConfirm').onchange()
 $('save').onclick()
 assert.equal(clicked,true)
 $('inspectRequest').onclick()
 const text=$('requestText').value
 assert.equal(text,await payload)
 assert.deepEqual(JSON.parse(text),innerTicket({...d,avoid:zones}))
 await $('copyRequest').onclick()
 assert.equal(copied,text)
 navigator.clipboard=undefined
 await $('copyRequest').onclick()
 assert.equal($('requestText').selected,true)
 assert.match($('copyState').textContent,/Ctrl\+C/)
 $('fixed').checked=false
 $('fixed').onchange()
 assert.ok($('save').disabled&&$('inspectRequest').disabled&&$('requestPanel').hidden)
 assert.equal($('requestText').value,'')
 init($,put,{...d,joint:true},zones,innerTicket,navigator,document,url,()=>{})
 $('fixed').checked=true
 $('fixed').onchange()
 $('inspectRequest').onclick()
 assert.ok($('save').disabled&&$('inspectRequest').disabled&&$('requestPanel').hidden)
 assert.equal($('requestText').value,'')
})

test('all one to seven wire subsets have geometry-based orders without changing obstacles',()=>{
 for(let k=1;k<8;k++){
  const links=data.slice(0,k).map(link)
  const orders=partialOrders(links)
  assert.deepEqual(orders,partialOrders(links.toReversed()))
  assert.equal(new Set(orders.map(o=>o.map(t=>t.net).join())).size,orders.length)
  for(const order of orders)assert.deepEqual(new Set(order),new Set(links))
  const before=structuredClone(db)
  const direct=[...partialSeeds({links,lane},db,rule)].find(t=>t.paths.length===k&&t.paths.every(q=>q.path.length===2))
  assert.ok(direct,'no straight solution for '+k)
  const {paths}=direct
  const gaps=innerClearance(paths,15,rule,{box:[-5,-5,110,155],db,contacts:[],holes:[]})
  assert.equal(gaps.betweenMil,k===1?null:16)
  assert.deepEqual(db,before)
 }
 assert.throws(()=>partialOrders([]))
 assert.throws(()=>partialOrders(data.map(link)))
})

test('a retained line that closes the corridor cannot be removed or opened by a guide',()=>{
 const links=[link(data[0],0)]
 const closed={...db,shapes:[{layer:15,net:data[7],a:[50,-60],b:[50,60],r:2}]}
 const results=[...partialSeeds({links,lane},closed,rule)]
 assert.ok(results.every(t=>!t.paths.length))
 const moved=[{net:links[0].net,link:links[0],path:[[0,0],[100,0]]}]
 assert.throws(()=>innerClearance(moved,15,rule,{box:[-5,-5,110,155],db:closed,contacts:[],holes:[]}),/间距不足/)
})
