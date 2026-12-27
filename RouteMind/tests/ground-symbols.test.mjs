import assert from 'node:assert/strict';
import test from 'node:test';
import {padOrder,treeEdits,groundConsent} from '../skills/routemind/scripts/ground-source.mjs';
import {checkSheetChanges,groundReview} from '../skills/routemind/scripts/ground-symbols.mjs';

function geometry(order){
 const names=[...order];
 const pads=[[0,130],[130,0],[0,-130],[-130,0]].map(([centerX,centerY],i)=>({
  num:names[3-i],centerX,centerY,layerId:1,defaultPad:{padType:'POLYGON'}
 }));
 const actual=pads.map(p=>({num:p.num,net:'GND',kind:'POLYGON',layer:1,xy:[p.centerX+300,p.centerY-10]}));
 return [pads,names,actual,[300,-10]];
}
test('ground pins are assigned from pad axes and host coordinates, not list order',()=>{
 for(const order of ['3124','5467'])assert.equal(padOrder(...geometry(order)),order);
 for(const change of [a=>a[0][0].centerX++,a=>a[0][0].hole={},a=>a[0].pop(),a=>a[2][1].net='VCC',
  a=>a[2][1].xy[0]++,a=>a[2][1].num='4',a=>a[2][2].layer=2]){
  const a=geometry('3124');change(a);
  assert.throws(()=>padOrder(...a));
 }
 assert.throws(()=>padOrder(...geometry('1234')));
});

function layout(){
 const page=[];
 const add=(type,v)=>{const t={h:{id:'k'+page.length,type},v:{locked:false,...v}};page.push(t);return t};
 const comp=add('COMPONENT',{x:0,y:0});
 for(const [x,y] of [[-30,-110],[70,-110],[10,-110],[20,-110],[30,-110],[20,40]]){
  const w=add('WIRE',{}).h.id;
  add('ATTR',{parentId:w,key:'NET',value:'GND'});
  const g=add('COMPONENT',{x,y}).h.id;
  for(let i=0;i<4;i++)add('ATTR',{parentId:g});
  const edge=(startX,startY,endX,endY)=>add('LINE',{startX,startY,endX,endY,lineGroup:w});
  if(x===-30||x===70){
   edge(x,-60,x,y);
   for(let j=-60;j<=-10;j+=10){
    edge(x,j,x===-30?-10:50,j);
    if(j>-60)edge(x,j-10,x,j);
   }
  }else edge(x,y,x,y<0?-80:10);
 }
 return [page,comp,()=>{}];
}
test('ground pruning retains four independent paths and their ground marks',()=>{
 const [page,comp,check]=layout(),removed=treeEdits(page,comp,check);
 assert.equal(new Set(removed).size,36);
 const kind=k=>page.filter(t=>!removed.includes(t)&&t.h.type===k);
 assert.equal(kind('LINE').length,6);
 assert.equal(kind('WIRE').length,4);
 assert.equal(kind('COMPONENT').length,5);
 assert.equal(kind('LINE').filter(t=>t.v.startY===-60).length,4);
});
test('ground pruning rejects extra crossings, outside branches, changed ground or locked wires',()=>{
 const line=page=>page.find(t=>t.h.type==='LINE');
 for(const change of [page=>line(page).v.startX++,page=>page.find(t=>t.h.type==='WIRE').v.locked=true,
  page=>page.find(t=>t.h.type==='ATTR').v.value='GND_A',
  page=>page.push({h:{type:'LINE'},v:{lineGroup:'outside',startX:-100,endX:90,startY:0,endY:0}}),
  page=>page.push({h:{type:'LINE'},v:{...line(page).v,startX:300,endX:310}})]){
  const a=layout();change(a[0]);assert.throws(()=>treeEdits(...a));
 }
});
test('approval binds selected mounts, page and independent ground reference scope',()=>{
 const t={action:'repair-ground-symbols',page:'p',sha256:'a',schematic:'b',confirm:true,groundMarks:['a','b'],
  mounts:[{uid:'x',order:'3124'},{uid:'y',order:'5467'}]};
 const partial={...t,mounts:[t.mounts[0]],groundMarks:[]};
 assert.deepEqual(groundConsent(t,partial),partial.mounts);
 assert.deepEqual(groundConsent(t,{...t,mounts:[]}),[]);
 for(const v of [{page:'q'},{sha256:'b'},{schematic:'c'},{confirm:false},{groundMarks:['b']},
  {mounts:[]},{mounts:[t.mounts[0],t.mounts[0]]},{mounts:[{uid:'x',order:'5467'}]},{force:true}]){
  assert.throws(()=>groundConsent(t,{...partial,...v}));
 }
 const page=groundReview({template:t,page:'</script><script>bad()'});
 assert.ok(!page.includes('<script>bad()')&&page.includes('id="save" disabled'));
});
test('sheet format comparison matches exact referenced objects and counts every repeated error',()=>{
 const pin={rule:'PIN2PAD',type:'error',primitives:[]};
 const warn={rule:'CHECKFLOATPIN',type:'warn',primitives:[{name:'a'}]};
 const marker={docUuid:'doc',code:'REF_DANGLING',type:'COMPONENT',id:'g',value:'GND_POWER.1',severity:'error',field:'partId'};
 const other={id:'x',code:'SCHEMA_REQUIRED',fileLine:1};
 const a={page:'doc',problems:[marker,other],errors:[pin,pin,warn]};
 const b={page:'doc',problems:[{...other,fileLine:3}],errors:[pin,warn]};
 checkSheetChanges(a,b,['g'],1);
 for(const delta of [{problems:[]},{problems:[{...other,id:'q'}]},{errors:[pin]},
  {errors:[warn]},{errors:[warn,warn,pin]},{errors:[warn,pin,pin,pin]},
  {errors:[pin,{...warn,primitives:[{name:'b'}]}]}]){
  assert.throws(()=>checkSheetChanges(a,{...b,...delta},['g'],1));
 }
 assert.throws(()=>checkSheetChanges(a,b,['x'],1));
 assert.throws(()=>checkSheetChanges(a,b,['g'],0));
});
