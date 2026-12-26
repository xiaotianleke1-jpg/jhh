import {test} from 'node:test';
import assert from 'node:assert/strict';
import {identifyBus,inferTarget,busSelection} from '../skills/routemind/scripts/bus-agent.mjs';
import {nativeBus} from '../skills/routemind/scripts/bus.mjs';

const map={lanes:[{channel:'A',index:0,data:['D0','D1']},{channel:'A',index:1,data:['D2','D3']}]};
const rat=net=>({net});
test('automatic routing selects one coherent bank and rejects unrelated or duplicated airwires',()=>{
 assert.equal(identifyBus(map,[rat('USB')]),null);
 assert.deepEqual(identifyBus(map,[rat('D1'),rat('D0')]),{group:'A/0',nets:['D0','D1']});
 assert.deepEqual(identifyBus(map,[rat('D0')]).nets,['D0']);
 for(const n of ['D2','USB','D0'])assert.throws(()=>identifyBus(map,[rat('D0'),rat(n)]));
});
const groups=()=>[null,50,49,51,52,48].map((offsetMil,i)=>({channel:'A',index:i,id:'A/'+i,offsetMil,
 from:'U1',to:'J1',strobeMil:200,layer:15,assignment:'UNDECLARED'}));
test('strobe plus median excludes the target and filters unrelated peers',()=>{
 const a=groups();
 assert.equal(inferTarget(a,'A/0').targetMil,250);
 a[0].offsetMil=9000;
 assert.equal(inferTarget(a,'A/0').targetMil,250);
 for(const key of ['from','to','layer','channel']){
  const b=groups();b[1][key]=b[2][key]='other';
  assert.throws(()=>inferTarget(b,'A/0'),/不足/);
 }
});
test('conflicting strobe assignment and dispersed peer data prevent automatic planning',()=>{
 for(const i of [0,2]){
  const a=groups();a[i].assignment='CONFLICT';assert.throws(()=>inferTarget(a,'A/0'));
 }
 assert.throws(()=>inferTarget(groups().map((g,i)=>({...g,offsetMil:100*i})),'A/0'),/偏差/);
});
test('a zero native length is legal only on a confirmed missing net with no copper',()=>{
 const b={shapes:[],arcs:[]},target={uuid:'u',tabId:'t',parentProjectUuid:'p',documentType:3};
 const d={ok:true,value:{target,vias:[],lengths:[{net:'D0',length:0},{net:'D1',length:10}]}};
 const call=(allowed=new Set(['D0']))=>nativeBus(b,target,d,['D0','D1'],allowed);
 assert.equal(call().get('D0'),0);assert.throws(()=>call(new Set()));
 for(const k of ['arcs','shapes']){
  b[k]=[{net:'D0'}];assert.throws(()=>call());b[k]=[];
 }
 d.value.lengths[0].length=.01;assert.throws(()=>call());
 d.value.lengths[0].length=0;d.value.lengths[1].length=0;assert.throws(()=>call());
});
test('the review page may change only keep-outs and length targets',()=>{
 const base={sha256:'abc',layer:15,nets:['D0'],from:'U',region:{id:'zone'},targetMil:500,toleranceMil:6};
 const changed={...base,avoid:[[1,2,3,4]],targetMil:510,toleranceMil:2};
 assert.equal(busSelection(base,changed),changed);
 for(const v of [{layer:16},{sha256:'new'},{nets:['D1']},{region:null},{ignoreDRC:true},{toleranceMil:0},{targetMil:NaN}]){
  assert.throws(()=>busSelection(base,{...changed,...v}));
 }
});
