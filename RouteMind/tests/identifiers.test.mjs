import {test} from 'node:test'
import assert from 'node:assert/strict'
import {devicePair,pinReview,identityRequest,identityPage} from '../skills/routemind/scripts/identifiers.mjs'
import {comparePins} from '../skills/routemind/scripts/sense-link.mjs'

const device={parentId:'p',key:'Device',value:'dev',layerId:3,locked:false,keyVisible:false,valueVisible:false}
const legacy={h:{type:'ATTR',id:'e20-e21'},v:device}
const full={h:{type:'ATTR',id:'pe20-e21'},v:{...device,layerId:4,x:30,angle:90}}
const raw='old e20-e21 full pe20-e21'
const check=(items,s=raw)=>devicePair(items,'p','dev',s)
test('keep only a unique matching compound Device key, independent of display style and order',()=>{
 const result={remove:'e20-e21',retain:'pe20-e21',value:'dev'}
 assert.deepEqual(check([legacy,full]),result)
 assert.deepEqual(check([full,legacy]),result)
 for(const list of [[legacy],[full,full],[legacy,legacy,full],
  [legacy,{...full,h:{type:'ATTR',id:'xe20-e21'}}],[{...legacy,h:{...legacy.h,type:'META'}},full]])
  assert.throws(()=>check(list))
 assert.throws(()=>check([legacy,full],raw+' from another record e20-e21'))
 assert.throws(()=>check([legacy,full],raw.slice(0,13)))
})
test('reject references, mismatches, locks, visible labels and group-local overrides on either copy',()=>{
 for(const change of [{parentId:'other'},{key:'Footprint'},{keyVisible:true},{valueVisible:true},{value:'other'},
   {locked:true},{layerId:1},{partitionId:'U1'},{groupID:1},{groupId:1},{pinSwap:true},{locked:undefined}]){
  for(const i of [0,1]){
   const items=structuredClone([legacy,full])
   Object.assign(items[i].v,change)
   assert.throws(()=>check(items))
  }
 }
})
test('bind the board, sheets, entire device set, channels and order to reviewed input',()=>{
 const template={action:'repair-identifiers',sha256:'a',schematicHash:'b',devices:[{ref:'P',value:'x'}],
  channels:[{uid:'a',from:'$1',to:'$2'},{uid:'b',from:'$3',to:'$4'}]}
 const read=s=>identityRequest(template,s)
 assert.deepEqual(read({...template,channels:[template.channels[1]]}),[template.channels[1]])
 assert.deepEqual(read({...template,channels:[]}),[])
 for(const edit of [{sha256:'c'},{schematicHash:'c'},{action:'channels'},{devices:[]},{devices:[{ref:'P',value:'y'}]},
  {force:true},{channels:template.channels.toReversed()},{channels:[{uid:'a',from:'$1',to:'$9'}]},
  {channels:[template.channels[1],template.channels[1]]},{channels:[{uid:'blocked'}]},{channels:[null]}])
  assert.throws(()=>read({...template,...edit}))
 assert.throws(()=>identityRequest({...template,devices:[]},{...template,devices:[],channels:[]}))
})
const doc=(nets)=>Object.fromEntries(nets.map(([uid,num,net])=>[uid,{
 props:{Designator:uid,'Unique ID':uid},pinInfoMap:{[num]:{net,number:num}}}]))
test('only auto names with identical endpoint sets can be triaged as aliases',()=>{
 const a=doc([['a','1','$sch'],['b','2','$sch'],['c','3','GND'],['d','','']])
 const z=doc([['a','1','$pcb'],['b','2','$pcb'],['c','3','GND'],['d','','']])
 const pages=[{name:'test',parts:[{ref:'a',uid:'a'},{ref:'ghost',uid:'g',excluded:true},{ref:'b',uid:'u'}]},
  {name:'deleted',deleted:true,parts:[{ref:'gone',uid:'v'}]}]
 const actual=[{ref:'c',num:'3',kind:'POLYGON',xy:[4,20],net:'GND'}]
 const read=()=>pinReview(a,z,comparePins(z,a),actual,[],pages)
 const r=read()
 assert.deepEqual(r.stats,{alias:2,model:1,anonymous:1,sheet:1,excluded:1})
 assert.deepEqual(r.rows.find(t=>t.kind==='model').points[0].xy,[4,20])
 assert.deepEqual(r.rows.find(t=>t.ref==='a').pages,['test'])
 z.b.pinInfoMap['2'].net='other'
 assert.equal(read().stats.mismatch,2)
 assert.equal(read().stats.alias,undefined)
})
test('absent numbered pins are distinct from explicit empty connections',()=>{
 const a=doc([['x','1','']]),z=doc([['x','2','']])
 const {rows}=pinReview(a,z,comparePins(z,a),[],[],[])
 assert.deepEqual(rows.map(t=>[t.kind,t.sch,t.pcb]),[['mismatch','',null],['mismatch',null,'']])
})
test('untrusted board labels cannot end the review script, verified pages have no request payload',()=>{
 const plan={view:{name:'</script><script>bad()'},template:{action:'repair-identifiers',sha256:'test-only'}}
 assert.ok(!identityPage(plan).includes('</script><script>bad()'))
 assert.match(identityPage(plan),/test-only/)
 assert.doesNotMatch(identityPage(plan,{status:'HOLD'}),/test-only/)
})
