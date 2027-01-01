import test from 'node:test'
import assert from 'node:assert/strict'
import {compareFilledBoards,compareExports,requiredOutputs} from '../skills/routemind/scripts/inner-compare.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {aggregate} from '../overview.mjs'

const header='{"type":"POURED","ticket":99,"id":"original"}||'
const item=(id,x)=>({strokeWidth:0,fill:true,path:[[x,2,'L',3,4]],id:id.repeat(16)})
const row=(a='1',b='2')=>header+JSON.stringify({pourFill:[item(a,1),item(b,2)]})+'|'
const line='{"type":"LINE"}||{"locked":true,"id":"wire","x":3}|'
const old=line+'\n'+row()+'\n'
const repeat=line+'\n'+row('a','b')+'\n'

test('report both raw fingerprints for regenerated fill IDs, retain the exact match for unchanged data',()=>{
 assert.deepEqual(compareFilledBoards(old,repeat),{before:sha(old),after:sha(repeat),identical:false,changedRows:1,changedFillIds:2})
 assert.deepEqual(compareFilledBoards(old,old),{before:sha(old),after:sha(old),identical:true,changedRows:0,changedFillIds:0})
 const mixed=repeat.replace('b'.repeat(16),'2'.repeat(16))
 assert.equal(compareFilledBoards(old,mixed).changedFillIds,1)
})
test('only the final complete JSON record may use EOF, with matching termination on both sides',()=>{
 const a=old.slice(0,-2),b=repeat.slice(0,-2)
 assert.equal(compareFilledBoards(a,a).identical,true)
 assert.equal(compareFilledBoards(a,b).changedFillIds,2)
 for(const x of [b+'|',b+'\n',b.slice(0,-1),b+' ',b.replace('"fill":true','"fill":false')])assert.throws(()=>compareFilledBoards(a,x))
 assert.throws(()=>compareFilledBoards(a+'\n'+line,b+'\n'+line))
})
test('never hide a trace edit, fill geometry/field/order change, ambiguous JSON, duplicate id or changed line ending',()=>{
 const edits=[
  repeat.replace('wire','changed'),repeat.replace('true','false'),repeat.replace('original','modified'),
  repeat.replace('99','98'),repeat.replace('"L",3','"L",3.00001'),
  repeat.replace('"strokeWidth":0','"strokeWidth":1'),repeat.replace('"fill":true','"fill":false'),
  repeat.replace('"path":','"extra":{"id":"a"},"path":'),repeat.replace('[[1,2','[[1.00000000000000001,2'),
  repeat.replace('"fill":true','"fill":false,"fill":true'),repeat.replace(row('a','b'),row('a','a')),
  repeat.replace('a'.repeat(16),'x'.repeat(16)),repeat.replace(row('a','b'),header+JSON.stringify({pourFill:[item('a',2),item('b',1)]})+'|'),
  repeat.replace(']}\u007c\n',']}\u007c\r\n'),repeat.trimEnd(),repeat.replace('POURED','POLYGON')
 ]
 for(const value of edits)assert.throws(()=>compareFilledBoards(old,value),value)
 const nested=s=>old.replace('"path":','"a":{"id":"'+s+'"},"path":')
 assert.throws(()=>compareFilledBoards(nested('x'),nested('y')))
})
const plot='Gerber_TopLayer.GTL',drill='Drill_PTH_Through.DRL',probe='FlyingProbeTesting.json'
const archive=(tool='11',day='01',unused='1')=>new Map([
 [plot,['G04 EasyEDA Pro v2.2, 2026-12-'+day+' 12:01:02*','%FSLAX45Y45*%','%MOMM*%',
  '%ADD'+tool+'C,0.1*%','%ADD77C,'+unused+'*%','%LPD*%','G04 Track Start*','G54D'+tool+'*',
  'G01X10Y40D02*','G01X30Y40D01*','G04 Track End*','M02*'].join('\n')],
 [drill,';EasyEDA Pro Client v3.1, 2026-12-'+day+' 12:01:02\nX1.00Y2.00\n'],
 [probe,'{"test":true}']
])
test('actual tool use and ordered artwork must match across exports with different numbers, dates and unused definitions',()=>{
 const a=archive(),b=archive('225','09','0.75')
 const result=compareExports(a,b)
 const {effectiveSha256,...counts}=result
 assert.deepEqual(counts,{files:3,gerbers:1,rawChanges:2,afterTimestamp:1,unused:[1,1],matching:3})
 assert.equal(effectiveSha256,compareExports(new Map([...a].reverse()),a).effectiveSha256)
 assert.throws(()=>compareExports(a,new Map()))
 assert.throws(()=>compareExports(a,new Map([...b,['extra.txt','oops']])))
 for(const [name,from,to] of [
  [plot,'C,0.1','C,0.2'],[plot,'LPD','LPC'],[plot,'G54D225','G54D77'],[plot,'G54D225','G54D95'],
  [plot,'X10','X11'],[plot,'G04 Track End*','G01X30Y40D02*\nG04 Track End*'],
  [plot,'v2.2','v2.1'],[drill,'1.00','1.02'],[probe,'true','false']
 ]){
  const changed=new Map(b)
  changed.set(name,changed.get(name).replace(from,to))
  assert.throws(()=>compareExports(a,changed),from)
 }
})
test('only a freshly executed repour can yield a different board and both fresh outputs require a full comparison',()=>{
 const a={isolatedSha256:'trial',controlSha256:'control',drc:[1078,1087,1064,1064],jobs:[{net:'A',path:[[1,2],[2,3]]}]}
 const b={...a,isolatedSha256:'new trial'},c={...b,controlSha256:'new control'}
 for(const i of [0,-1,1.5,6,'3'])assert.throws(()=>requiredOutputs(a,a,i))
 for(const n of [1,2,3,4,5]){
  const expected=n<3?['poured','reference']:['poured']
  assert.deepEqual(requiredOutputs(a,a,n),expected)
  for(const altered of [{...a,drc:[1078,1087,1064,1063]},{...b,jobs:[]},{...c,modified:true}])
   assert.throws(()=>requiredOutputs(a,altered,n))
  if(n===1)assert.deepEqual(requiredOutputs(a,c,n),expected)
  else assert.throws(()=>requiredOutputs(a,c,n))
  if(n<4)assert.deepEqual(requiredOutputs(a,b,n),expected)
  else assert.throws(()=>requiredOutputs(a,b,n))
 }
})
test('repeat experiments are bound to the existing public cases, including the failed byte-for-byte comparison',()=>{
 const runs=aggregate('h610-recovery')
 for(const [key,name,reused,changed,ids] of [
  ['sevenEarly','h610-inner-a0123456',1,109,9270],
  ['seven','h610-inner-a0123456',4,0,0],['manual32','h610-inner-a0123-manual',3,109,9272]
 ]){
  const r=runs[key],base=aggregate(name).metrics
  assert.equal(r.status,'HOLD')
  assert.deepEqual([r.source,r.proposal,r.board.before],[base.source,base.hash,base.isolatedSha256])
  assert.deepEqual([r.lines,r.vias,r.drc,r.ratlines],[base.lines,base.vias,base.drc,base.ratlines])
  assert.deepEqual([r.reused,r.fresh],[reused,5-reused])
  assert.deepEqual([r.board.changedRows,r.board.changedFillIds],[changed,ids])
  for(const v of [r.board,r.recheck]){
   assert.equal(v.identical,ids===0)
   assert.equal(v.before===v.after,v.identical)
   for(const s of [v.before,v.after])assert.match(s,/^[0-9a-f]{64}$/)
  }
  assert.deepEqual([r.exports.files,r.exports.matching,r.exports.gerbers,r.exports.rawChanges,r.exports.afterTimestamp],[21,21,16,19,15])
  assert.match(r.exports.effectiveSha256,/^[0-9a-f]{64}$/)
  if(key==='sevenEarly'){
   const {board,exports}=r.control
   assert.equal(board.before,base.controlSha256)
   assert.notEqual(board.after,board.before)
   assert.deepEqual([board.identical,board.changedRows,board.changedFillIds],[false,109,9268])
   assert.deepEqual([exports.files,exports.matching,exports.rawChanges,exports.afterTimestamp],[21,21,19,14])
   assert.equal(r.exports.effectiveSha256,runs.seven.exports.effectiveSha256)
  }else assert.equal(r.control,undefined)
 }
 assert.doesNotMatch(JSON.stringify(runs),/\.eprj3|\.epcb2|[a-z]:[\\/]|"archive"|"target"/i)
})
