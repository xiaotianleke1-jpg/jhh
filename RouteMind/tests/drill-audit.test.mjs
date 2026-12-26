import {test} from 'node:test';
import assert from 'node:assert/strict';
import {holeMargin,viaLand,probeNets,verifyFlashes} from '../skills/routemind/scripts/drill-audit.mjs';
const pad={component:'A',label:'U1.1',layer:1,kind:'RECT',angle:0,width:20,height:10,xy:[10,20],net:'GND'};
const oval={...pad,kind:'OVAL'};
const via={component:'A',local:'e1',ref:'U1',net:'GND',width:6,diameter:4,xy:[10,20]};
test('signed edge distances handle rotations, rounded ends and corners',()=>{
 assert.equal(holeMargin(pad,[10,20],4),3);
 assert.equal(holeMargin(pad,[19,20],4),-1);
 assert.equal(holeMargin({...pad,angle:-90},[19,20],4),-6);
 assert.equal(holeMargin(pad,[23,29],4),-7);
 assert.equal(holeMargin(oval,[18,24],4),-2);
 assert.equal(holeMargin({...oval,angle:90},[14,28],4),-2);
 assert.equal(holeMargin(oval,[15,20],10),0);
});
for(const p of [{radius:1},{angle:35},{width:0},{height:NaN},{kind:'POLYGON'}])
 test('reject unsupported geometry '+Object.keys(p)[0],()=>assert.throws(()=>holeMargin({...pad,...p},via.xy,4)));
test('footprint via must fit completely in a unique same-net land',()=>{
 assert.equal(viaLand(via,[pad]),'U1.1');
 for(const v of [{component:'B'},{net:'5V'},{width:10},{xy:[10,24]}])assert.throws(()=>viaLand({...via,...v},[pad]));
 assert.throws(()=>viaLand(via,[pad,pad]));
 assert.throws(()=>viaLand(via,[oval]));
});
const pins=(a,b,n='A',m='A')=>probeNets([{hostId:1,net:n},{hostId:2,net:m}],
 new Map([[1,{6:a}],[2,{6:b}]]));
test('probe aliases are one-to-one and retain independent unconnected pins',()=>{
 assert.deepEqual(pins('NET_1','NET_1'),[{alias:'NET_1',net:'A'}]);
 assert.equal(pins('NET_1','NET_2','','').length,2);
 assert.deepEqual(pins('A','A'),[]);
 for(const args of [['NET_1','NET_2'],['NET_1','NET_1','A','B'],['NET_1','NET_1','',''],['B','B'],['','']])
  assert.throws(()=>pins(...args));
});
const flash={xy:[10,20],kind:'RECT',w:20,h:10},overlap={land:'U1.1',xy:[10,20],diameter:4,marginMil:3};
test('reconstruct intersections from flashes and drill positions',()=>{
 assert.deepEqual(verifyFlashes([pad],[flash],[via],[],[overlap],[]),{flashes:1,intersections:1});
 assert.deepEqual(verifyFlashes([{...pad,angle:90}],[{...flash,w:10,h:20}],[via],[],[],[via].map(v=>({...v,land:'U1.1'}))),
  {flashes:1,intersections:1});
});
for(const [name,flashes,metal,np,contacts] of [
 ['duplicate flash',[flash,flash],[via],[],[overlap]],
 ['missing flash',[],[via],[],[overlap]],
 ['wrong tool',[{...flash,kind:'OVAL'}],[via],[],[overlap]],
 ['altered pad size',[{...flash,w:21}],[via],[],[overlap]],
 ['missing drill',[flash],[],[],[overlap]],
 ['unexpected NPTH',[flash],[via],[via],[overlap]],
 ['incorrect edge margin',[flash],[via],[],[{...overlap,marginMil:-1}]],
 ['extra plated hole',[flash],[via],[],[]]
])test('reject '+name,()=>assert.throws(()=>verifyFlashes([pad],flashes,metal,np,contacts,[])));
