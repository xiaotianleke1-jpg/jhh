import {test} from 'node:test';
import assert from 'node:assert/strict';
import {coverage,validateSelection} from '../skills/routemind/scripts/header-plan.mjs';
import {localChanges} from '../skills/routemind/scripts/header-plots.mjs';
import {checkStale} from '../skills/routemind/scripts/header-verify.mjs';
const area=[[0,0],[120,0],[120,60],[0,60],[0,0]];
test('确认整个焊盘和脚间连接都在已有实心电源铜内',()=>{
 assert.equal(coverage(area,[30,30],[90,30],25),5);
 assert.throws(()=>coverage(area,[30,30],[95,30],25),/未覆盖/);
 const notch=[[0,0],[120,0],[120,60],[65,60],[65,20],[55,20],[55,60],[0,60],[0,0]];
 assert.throws(()=>coverage(notch,[30,30],[90,30],10),/未覆盖/);
 assert.throws(()=>coverage([[0,0],[10,10],[0,10],[10,0],[0,0]],[1,1],[1,3],.5),/自交/);
 assert.throws(()=>coverage(area.slice(1),[30,30],[90,30],25),/未闭合/);
});
test('共享封装逐个确认，拒绝改坐标、删实例和伪造确认',()=>{
 const preview={sha256:'s',schematicHash:'h',items:[{ref:'F1',to:[1,2]},{ref:'F2',to:[3,4]}]};
 const r={action:'rekey-headers',...preview,acceptFootprintChange:true,trialOnly:true};
 validateSelection(r,preview);
 for(const change of [{items:r.items.slice(0,1)},{items:r.items.slice().reverse()},
   {items:[r.items[0],{ref:'F2',to:[2,4]}]},{sha256:'old'},{schematicHash:'x'},
   {acceptFootprintChange:false},{trialOnly:false},{unknown:true}]){
  assert.throws(()=>validateSelection({...r,...change},preview),/确认/);
 }
});
test('重铺可拆分已有直边，禁止孔位以外的铜面变化',()=>{
 const edges=[[[-120,0],[120,0]]],sites=[[0,0]];
 localChanges(edges,[[[-120,0],[-30,0]],[[30,0],[120,0]]],sites);
 assert.throws(()=>localChanges(edges,[[[-120,0],[-60,0]],[[30,0],[120,0]]],sites),/区域外/);
 assert.throws(()=>localChanges(edges,[...edges,[[0,0],[100,0]]],sites),/区域外/);
 assert.throws(()=>localChanges(edges,[[[120,0],[-120,0]]],sites),/区域外/);
});
test('仅容许已定位的旧内层填充与目标孔临时相交',()=>{
 const board=[{h:{type:'POUR',id:'x'},v:{netName:'GND',layerId:15}},
  {h:{type:'POURED',id:'["POURED","x"]'},v:{pourFill:[{id:'f'}]}}];
 const preview={local:'p',items:[{id:'J1',net:'VBUS'}]};
 const stale={errorType:'Clearance Error',errorObjType:'Copper Region(Filled) to Hole',
  explanation:{errData:{obj1:'f',obj1Type:'Copper Region(Filled)',obj2:'J1p',obj2Type:'Hole',layerIds:[15,12]}}};
 const one={errorType:'Netlist Error',ruleName:'Import Changes',globalIndex:'err1',objs:['err1']};
 const two={...one,globalIndex:'err3',objs:['err3']};
 assert.equal(checkStale([stale,two],[one],preview,board),1);
 for(const k of [{obj1:'z'},{obj2:'J2p'},{obj2Type:'Line'},{layerIds:[1]}]){
  const bad=structuredClone(stale);Object.assign(bad.explanation.errData,k);
  assert.throws(()=>checkStale([bad],[],preview,board),/其他原生/);
 }
 assert.throws(()=>checkStale([stale],[one],preview,board),/其他原生/);
 assert.throws(()=>checkStale([{...two,objs:['err4']}],[one],preview,board),/其他原生/);
});
