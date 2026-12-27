import test from 'node:test';
import assert from 'node:assert/strict';
import {restoreKey,proveFloating} from '../skills/routemind/scripts/floating-vias.mjs';
const key=(...v)=>JSON.stringify(v);
const header={type:'FOOTPRINT_NET',ticket:81,id:key('FOOTPRINT_NET','chip','via1')};
test('convert a simple instance key without altering the local via or the ticket',()=>{
 const {component,local,net,row}=restoreKey(header,{net:'AGND'});
 assert.deepEqual([component,local,net],['chip','via1','AGND']);
 const [h,p]=row.slice(0,-1).split('||').map(JSON.parse);
 assert.deepEqual(h,{type:'PAD_NET',ticket:81,id:key('PAD_NET','chip','via1','via1')});
 assert.deepEqual(p,{partitionId:'',padNet:'AGND',padLen:null,propagationDelay:null,attrsMap:null});
});
test('reject custom payloads, malformed IDs and additional header fields',()=>{
 for(const value of [{net:' '},{net:'GND',delay:0},{net:2},{}])assert.throws(()=>restoreKey(header,value));
 for(const edit of [{extra:1},{ticket:0.5},{id:key('FOOTPRINT_NET','a')},{id:key('PAD_NET','a','b')},
  {id:key('FOOTPRINT_NET','a','b','c')},{type:'VIA'},{id:'not JSON'}])
  assert.throws(()=>restoreKey({...header,...edit},{net:'GND'}));
});
function setup(){
 const t={component:'U',local:'7',padId:'U4',to:'GND',label:'A.7'};
 const rec={fills:new Map([['F','P']]),index:new Map([[key('POUR','P'),{v:{netName:'GND',layerId:15}}]])};
 const rows=['Via','Via','Hole'].map((kind,i)=>{
  const obj1=i?'F':'U4',obj1Type=i?'Copper Region(Filled)':'SMD Pad';
  const q={obj1,obj1Type,obj2:'U7',obj2Type:kind,isInSameComponent:!i,layerIds:[[1],[15],[15,12]][i],
   minDistance:0,obj1Suffix:'(GND): pad',obj2Suffix:': U7'};
  return {errorType:i?'Clearance Error':'Clearance Error in the same footprint',objs:[obj1,'U7'],
   errorObjType:obj1Type+' to '+kind,explanation:{param:{type:'ClearanceError'},errData:q}};
 });
 return {t,rows,rec,run:()=>proveFloating(t,rows,rec)};
}
test('require contacts at a single land and both barrel and annulus against the intended pour',()=>{
 const s=setup();assert.deepEqual(s.run(),new Set(s.rows));
 for(const change of [v=>v.rows.pop(),v=>v.rows.shift(),v=>v.rows.splice(1),v=>v.rows.push(v.rows[1]),
  v=>v.rec.fills.clear(),v=>v.t.padId='U5',v=>v.t.to='SENSE_GND',v=>v.rec.index.get(key('POUR','P')).v.netName='SW',
  v=>v.rows[1].explanation.errData.obj2Suffix='(VCC): U7',v=>v.rows[0].explanation.errData.minDistance=.1,
  v=>v.rows[2].explanation.errData.layerIds=[16,12],v=>v.rows[0].objs[1]='U6']){
  const v=setup();change(v);assert.throws(v.run,undefined,String(change));
 }
});
