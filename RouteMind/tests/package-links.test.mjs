import test from 'node:test';
import assert from 'node:assert/strict';
import {displayFields,proveShort} from '../skills/routemind/scripts/package-links.mjs';
const key=(...v)=>JSON.stringify(v);
function controls(){
 const index=new Map(),problems=[];
 for(const [name,display] of [['PARTITION',false],['PROHIBITEDREGION',true],['DRC',undefined]]){
  const type='PRIMITIVE',id=key(type,name,0),line=index.size+1;
  index.set(key(type,id),{line,v:{color:'#c0c0c0'}});
  if(display!==undefined)index.set(key(type,key(type,name)),{v:{display}});
  problems.push({type,id,fileLine:line,recordIndex:line-1,severity:'error',field:'display',docType:'PCB',docUuid:'pcb',code:'SCHEMA_REQUIRED'});
 }
 return {index,problems};
}
test('inherit both visible and hidden controls and keep DRC markers visible',()=>{
 const {index,problems}=controls();
 assert.deepEqual(displayFields('pcb',index,problems).fields.map(f=>f.value),[false,true,true]);
});
test('do not overwrite an existing property or infer a missing control from an unrelated row',()=>{
 for(const edit of [c=>c.problems.reverse().push(c.problems[0]),c=>c.problems[0].docUuid='stale',
  c=>c.problems[0].fileLine++,c=>c.problems[0].field='color',c=>c.index.delete(key('PRIMITIVE',key('PRIMITIVE','PARTITION'))),
  c=>c.index.get(key('PRIMITIVE',c.problems[0].id)).v.display=false]){
  const c=controls();edit(c);assert.throws(()=>displayFields('pcb',c.index,c.problems));
 }
});
function sample(){
 const t={component:'A',local:'B',from:'VCC',to:'GND',label:'U1.B',xy:[1,1],padId:'AP'};
 const rats=[{net:'VCC',startId:'AB',endId:'T',start:{x:1,y:1},end:{x:4,y:5},length:5,locked:false}];
 const rows=['AB','T'].map(obj1=>({errorType:'Connection Error',net:'VCC',objs:[obj1],
  explanation:{param:{type:'ConnectError'},errData:{obj1,obj1Type:obj1==='AB'?'Via':'Track',net:'VCC'}}}));
 const contact={obj1:'AP',obj2:'AB',obj1Type:'SMD Pad',obj2Type:'Via',minDistance:0,layerIds:[1],
  isInSameComponent:true,obj1Suffix:'(GND): U1_9',obj2Suffix:'(VCC): AB'};
 rows.push({errorType:'Clearance Error in the same footprint',objs:['AP','AB'],explanation:{param:{type:'ClearanceError'},errData:contact}});
 return {t,status:{rows,rats},contact};
}
test('wrong-net diagnosis requires both rat endpoints and one same-package contact',()=>{
 const {t,status}=sample();
 assert.equal(proveShort(t,status,{}).used.size,3);
});
test('reject a stale, unrelated, ambiguous or locked contact',()=>{
 for(const edit of [s=>s.status.rows.pop(),s=>s.status.rows.shift(),s=>s.status.rows.push(s.status.rows.at(-1)),
  s=>s.contact.obj1='foreign',s=>s.contact.obj2Type='Track',s=>s.contact.isInSameComponent=false,
  s=>s.contact.layerIds=[2],s=>s.contact.minDistance=.1,s=>s.contact.obj1Suffix='(SENSE_PGND): U1_9',
  s=>s.status.rats[0].length++,s=>s.status.rats[0].start.x++,s=>s.status.rats[0].locked=true]){
  const s=sample();edit(s);assert.throws(()=>proveShort(s.t,s.status,{}));
 }
});
