import {test} from 'node:test'
import assert from 'node:assert/strict'
import {board,line} from '../examples/fixtures.mjs'
import {checkCompatibility} from '../examples/ten-compat.mjs'

test('the released format-only experiment stays bound to the ten-layer fine candidate',()=>{
 const v=checkCompatibility()
 assert.deepEqual([v.before.error,v.after.error,v.detached,v.conflicts],[1384,0,71,46])
 assert.equal(v.cam.matching,25)
 assert.deepEqual(v.drc,[1063,1063])
 for(const mod of [r=>r.restored=r.candidate,r=>r.after.info=0,r=>r.cam.matching--,
    r=>r.flashes--,r=>r.matched++,r=>r.drc[1]=0]){
  const copy=structuredClone(v);mod(copy)
  assert.throws(()=>checkCompatibility(copy))
 }
})
import {compatibilityPlan,restoreCompatibility} from '../skills/routemind/scripts/compatibility.mjs'

const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|'
const attrs={parentId:'e2',key:'Device',value:'old',locked:false,layerId:3,keyVisible:false,valueVisible:false,groupId:0}
const make=(mod={},extra=[])=>[
 row('DOCHEAD','f',{docType:'FOOTPRINT',uuid:'fp_e2'}),
 row('CANVAS','p',{unit:'mil',gridXSize:5,gridYSize:7}),
 row('ATTR','e2-1',{...attrs,...mod}),...extra,
 board([line('line','SIG',0,0,30,0),
 row('COMPONENT','e2',{x:10,y:20,layerId:1,angle:0,attrs:{'Unique ID':'part'}}),
 ...Object.entries({Designator:'U2',Device:'active',Footprint:'fp_e2'}).map(([key,value])=>row('ATTR','e2-'+key,{parentId:'e2',key,value}))
 ]).replaceAll('\r','')].join('\n')
const pads={ok:true,value:{target:{uuid:'fixture'},components:[{id:'e2',fp:'fp_e2',ref:'U2'}]}}
function report(src){
 const rows=src.split('\n')
 const error=(docIndex,recordIndex,field,code='SCHEMA_REQUIRED')=>{
  const {type,id}=JSON.parse(rows[recordIndex].split('||')[0])
  return {docIndex,docType:docIndex?'PCB':'FOOTPRINT',docUuid:docIndex?'fixture':'fp_e2',type,id,code,
   severity:'error',field,value:'e2',fileLine:recordIndex+1,recordIndex}
 }
 const problems=[error(0,1,'snapXSize'),error(0,1,'snapYSize'),error(0,2,'parentId','REF_DANGLING'),
  error(1,rows.findIndex(r=>r.startsWith('{"type":"COMPONENT"')),'footprintPrimitives')]
 return {ok:true,value:{ok:false,input:{kind:'file',bytes:Buffer.byteLength(src),records:rows.filter(Boolean).length},
  docs:[{docType:'PCB',uuid:'fixture'}],problems,summary:{error:4,warning:0,info:0}}}
}
const run=(src=make(),fmt=report(src),data=pads)=>compatibilityPlan(src,fmt,data)
test('import only fills absent values and keeps the live binding when a stale instance differs',()=>{
 const {candidate,journal,report:r}=run()
 assert.equal(r.extended,2)
 assert.deepEqual([r.conflicts,r.matched,r.detached,r.parts],[1,0,1,1])
 assert.ok(candidate.includes('"snapXSize":5,"snapYSize":7')&&candidate.includes('"footprintPrimitives":true'))
 assert.ok(candidate.includes('"active"')&&candidate.includes('"old"')&&candidate.includes('"parentId":""'))
 assert.equal(restoreCompatibility(candidate,JSON.parse(JSON.stringify(journal))),make())
 assert.equal(run(make({value:'active'})).report.matched,1)
 assert.ok(!JSON.stringify(r).includes('active'))
})
test('unknown, visible, local, ambiguous and incorrectly bound attributes cannot be removed',()=>{
 for(const patch of [{locked:true},{valueVisible:true},{keyVisible:true},{groupId:4},{groupID:5},{layerId:1},{key:'Voltage'},
  {key:'Designator',value:'wrong'},{parentId:'other'}])assert.throws(()=>run(make(patch)))
 assert.throws(()=>run(make({},[row('PAD','e2',{num:'1'})])))
 assert.throws(()=>run(make({},[row('ATTR','other',{...attrs,parentId:''})])))
 assert.throws(()=>run(make()+row('ATTR','extra',{key:'Device',parentId:'e2',value:'active'})))
 const wrong=structuredClone(pads)
 wrong.value.components[0].fp='unrelated'
 assert.throws(()=>run(undefined,undefined,wrong))
 assert.throws(()=>run(undefined,undefined,{ok:false}))
})
test('mismatched format data, duplicate keys and overwriting existing preferences stop the migration',()=>{
 for(const mod of [{field:'unfamiliar'},{field:'gridXSize'},{recordIndex:2},{docUuid:'fixture'},{fileLine:1},{code:'OTHER'}]){
  const fmt=report(make());Object.assign(fmt.value.problems[0],mod)
  assert.throws(()=>run(make(),fmt))
 }
 assert.throws(()=>run(make().replace('"gridXSize":5','"gridXSize":4,"gridXSize":5')))
 assert.throws(()=>run(make().replace('"gridXSize":5','"gridXSize":0')))
 const fmt=report(make());fmt.value.problems.pop()
 assert.throws(()=>run(make(),fmt))
})
test('wrong file, edited or reordered journal, and injected rows are rejected on restore',()=>{
 const {candidate,journal}=run()
 assert.throws(()=>restoreCompatibility(candidate+' ',journal))
 for(const modify of [j=>j.changes.reverse(),j=>j.changes.pop(),j=>j.changes[0].line+=' ',
  j=>j.changes[1].line+='\n',j=>j.source=j.after,j=>j.size++,j=>j.changes[1].index=0]){
  const j=structuredClone(journal);modify(j)
  assert.throws(()=>restoreCompatibility(candidate,j))
 }
})
