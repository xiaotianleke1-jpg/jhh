import test from 'node:test'
import assert from 'node:assert/strict'
import {orderedPads,alternatives,arrayTicket,arrayPage} from '../skills/routemind/scripts/pad-array.mjs'
import {sameOpenArray,isolateOpenArray,isolatePours} from '../skills/routemind/scripts/pair-pours.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'
const row=(axis=0)=>{
 const pads=[9,132,235,300].map((coord,i)=>({id:'p'+i,net:'sensor/B',xy:axis?[42,coord]:[coord,42]}))
 const point=([x,y])=>({x,y})
 const rats=pads.slice(1).map((p,i)=>({primitiveId:'edge'+i,startId:p.id,endId:pads[i].id,
  start:point(p.xy),end:point(pads[i].xy),length:p.xy[axis]-pads[i].xy[axis],net:p.net,locked:false}))
 return {pads,rats}
}
test('horizontal and vertical pad chains follow real pins regardless of order, name or pitch',()=>{
 for(const axis of [0,1]){
  const {pads,rats}=row(axis)
  assert.deepEqual(orderedPads(pads.toReversed(),rats.toReversed()),{pads,axis})
  for(const patch of [{locked:true},{endId:pads[2].id},{length:0},{net:'other'},{start:{x:3,y:5}}]){
   assert.throws(()=>orderedPads(pads,[{...rats[0],...patch},...rats.slice(1)]))
  }
  assert.throws(()=>orderedPads(pads,[rats[1],...rats.slice(1)]))
  pads[2].xy[1-axis]+=1
  assert.throws(()=>orderedPads(pads,rats))
 }
})
test('a blocked straight route chooses actual 45 degree bends inside its available corridor',()=>{
 for(const axis of [0,1]){
  const along=(x,y)=>axis?[y,x]:[x,y]
  const obstacle=along(60,1)
  const clear=segments=>{
   const gap=Math.min(...segments.map(t=>lineDistance(t.a,t.b,obstacle,obstacle)))
   if(gap>=13)return gap
  }
  const route=limit=>alternatives([0,0],along(120,0),axis,9,limit,clear)
  assert.deepEqual(route(10),[])
  const choices=route(16)
  assert.equal(choices[0].shift,-12)
  for(const t of choices){
   assert.equal(t.path.length,6)
   assert.ok(t.mil>120&&t.gap>=13&&Math.abs(t.shift)<=16)
   for(let i=1;i<t.path.length;i++){
    const [x,y]=t.path[i].map((n,k)=>Math.abs(n-t.path[i-1][k]))
    assert.ok(x===y||!x||!y)
   }
  }
 }
})
test('manual routing binds a single existing option, rejects duplicates, changed order and new coordinates',()=>{
 const s={choices:[{shift:0},{shift:12}]},r={groups:[{net:'signal',spans:[s,s]}]}
 const first={net:'signal',i:0,shift:12},second={...first,i:1}
 assert.deepEqual(arrayTicket(r,[first,second]).overrides,[first,second])
 for(const o of [[first,first],[second,first],[{...first,shift:10}],[{...first,path:[]}],[{...first,net:'bad'}]]){
  assert.throws(()=>arrayTicket(r,o))
 }
 const request=arrayTicket(r)
 assert.throws(()=>runAgent('missing',{request}),/repour/)
 assert.throws(()=>runAgent('missing',{request:{...request,acceptExisting:false},repour:true}),/repour/)
 const bad='</script><script>throw 1</script>'
 const html=arrayPage({...r,note:bad},request)
 assert.ok(!html.includes(bad))
 new Function(html.split('<script>')[1].split('</script>')[0])
})
const board=(n,end='')=>[
 ['DOCHEAD','pcb',{docType:'PCB',uuid:'pcb'}],
 ['POUR','zone',{layerId:16,netName:'5V'}],
 ['POURED',JSON.stringify(['POURED','zone']),{pourFill:[{id:'fill'+n}]}]
].map(([type,id,p])=>JSON.stringify({type,id})+'||'+JSON.stringify(p)).join('|\r\n')+end
const capture=rats=>({ok:true,value:{action:'repour-copy',target:{documentType:3,uuid:'pcb'},
 pours:{outlines:1,rebuilt:1},before:{active:'active',ratlines:structuredClone(rats)},after:{active:'active',ratlines:structuredClone(rats)}}})
test('keep exact EOF framing of a last-layer fill irrespective of intermediate save style',()=>{
 for(const end of ['','|','|\n','|\r\n','\n','  |\r\n']){
  const old=board(1,end),next=board(2,'|\n')
  assert.equal(isolatePours(old,next,capture([])).candidate,board(2,end))
 }
})
test('open array control binds every native edge and may not authorize a candidate with rats',()=>{
 const {rats}=row()
 const raw=capture(rats)
 raw.value.after.ratlines.reverse()
 assert.ok(sameOpenArray(rats,raw.value.after.ratlines))
 assert.equal(isolateOpenArray(board(1),board(2),raw,rats).candidate,board(2))
 assert.throws(()=>isolatePours(board(1),board(2),raw,true,true,true,rats))
 raw.value.after.ratlines[1].start.x+=1
 assert.throws(()=>isolateOpenArray(board(1),board(2),raw,rats))
 assert.ok(!sameOpenArray([...rats,rats[0]],[...rats,rats[0]]))
})
