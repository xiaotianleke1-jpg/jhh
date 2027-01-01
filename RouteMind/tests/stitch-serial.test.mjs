import test from 'node:test'
import assert from 'node:assert/strict'
import {beforeRepour,originalViaLabels} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {board,via} from '../examples/fixtures.mjs'
import {parseBoard} from '../skills/routemind/scripts/copper.mjs'
import {readFileSync} from 'node:fs'
import {checkRecord} from '../examples/ten-spacing.mjs'

test('verified spacing links two independent native trials to one exact ten-layer input',()=>{
 const sample=JSON.parse(readFileSync(new URL('../evidence/ten-spacing.json',import.meta.url),'utf8'))
 assert.deepEqual(checkRecord(sample),{status:'HOLD',drc:[1063,1056],holes:[997,990],matching:25})
 for(const fn of [t=>t.compat=t.first,t=>t.proof.fullMil++,t=>t.proof.unchangedLengths=false,
  t=>t.cam.matching=24,t=>t.repeat.verifiedAliases--,t=>t.repeat.drc[1]--,t=>t.repeat.ratlines[0]=1]){
  const v=structuredClone(sample);fn(v)
  assert.throws(()=>checkRecord(v))
 }
})

const b=parseBoard(board([via('e8','GND',0,0),via('e9','GND',5,5)]))
const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|'
b.rows.push(row('POUR','v',{netName:'SIG',layerId:2}),row('POURED','["POURED","v"]',{pourFill:[{id:'f'}]}))
const prior={errorObjType:'Hole to Hole',objs:['e8','e9'],obj1:{suffix:'(GND): e7'},obj2:{suffix:'(GND): e8'},
 explanation:{errData:{obj1:'e8',obj1Type:'Hole',obj1Suffix:'(GND): e7',obj2:'e9',obj2Type:'Hole',obj2Suffix:'(GND): e8'}}}
const changes=[{id:'e8'}]
const labels=originalViaLabels(b,[prior],changes)
const copper='Copper Region(Filled)'
const conflict={objs:['f','e8'],obj1:{suffix:'(SIG): p1',typeName:copper},obj2:{suffix:'(GND): e7',typeName:'Via'},
 errorType:'Clearance Error',errorObjType:copper+' to Via',ruleName:'region',ruleTypeName:'Safe Spacing',
 explanation:{errData:{obj1:'f',obj1Type:copper,obj1Suffix:'(SIG): p1',obj2:'e8',obj2Type:'Via',obj2Suffix:'(GND): e7',
  errorType:'Safe Spacing',minDistance:.4,clearance:.6,layerIds:[2],name:'region',isInSameComponent:false}}}
const run=(rows,layers=new Set([1,2]))=>beforeRepour(b,{rows,rats:[]},[],changes,layers,labels,true)
test('only the old hole report may attest a serial label, with distinct owners and matching network',()=>{
 assert.equal(labels.get('e8'),'(GND): e7')
 assert.equal(labels.get('e9'),'(GND): e8')
 for(const edit of [
  r=>r.obj1.suffix='(GND): e3',r=>r.explanation.errData.obj1='e9',
  r=>r.explanation.errData.obj1Type='Via',r=>r.obj1.suffix=r.explanation.errData.obj1Suffix=r.obj2.suffix,
  r=>r.obj1.suffix=r.explanation.errData.obj1Suffix='(SIG): e7'
 ]){
  const p=structuredClone(prior);edit(p)
  assert.throws(()=>originalViaLabels(b,[p],changes))
 }
 const locked=parseBoard(board([via('e8','GND',0,0,{locked:true}),via('e9','GND',5,5)]))
 assert.throws(()=>originalViaLabels(locked,[prior],changes))
 assert.equal(originalViaLabels(b,[],changes),null)
})
test('temporary via errors must name the original fill ID and its exact layer and network',()=>{
 assert.equal(run([conflict]),1)
 assert.throws(()=>run([conflict,conflict]))
 assert.throws(()=>run([conflict],new Set([1])))
 for(const edit of [
  (r,d)=>d.layerIds=[1],(r,d)=>d.obj2Suffix=r.obj2.suffix='(GND): e8',
  (r,d)=>d.obj1Suffix=r.obj1.suffix='(OTHER): p1',(r,d)=>d.obj1=r.objs[0]='other',
  (r,d)=>d.obj2=r.objs[1]='e9',(r,d)=>d.obj1Suffix='(SIG): p2',(r,d)=>d.name='different rule',
  (r,d)=>d.isInSameComponent=true,(r,d)=>d.minDistance=.6,
  (r,d)=>{d.layerIds=[2,12];d.obj2Type=r.obj2.typeName='Hole';r.errorObjType=copper+' to Hole'}
 ]){
  const r=structuredClone(conflict);edit(r,r.explanation.errData)
  assert.throws(()=>run([r]))
 }
})
