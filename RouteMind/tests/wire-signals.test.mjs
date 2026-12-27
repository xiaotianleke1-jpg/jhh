import test from 'node:test';
import assert from 'node:assert/strict';
import {openGroup,pinOrder} from '../skills/routemind/scripts/wire-signals.mjs';
const net='EN_A';
function make(){
 const pads=[0,1,2,3].map(i=>({id:'U'+i+'/P',center:[i*50,100]}));
 const rows=pads.map(p=>{
  const key=p.id.replace('/','');
  return {net,errorType:'Connection Error',errorObjType:'SMD Pad',objs:[key],
   explanation:{param:{type:'ConnectError'},errData:{net,obj1:key,obj1Type:'SMD Pad',layerIds:[1]}}};
 });
 const rats=[0,1,2].map(i=>({net,locked:false,startId:'U'+i+'P',endId:'U'+(i+1)+'P',
  start:{x:i*50,y:100},end:{x:i*50+50,y:100},length:50}));
 return {pads,rows,rats};
}
const run=({pads,rows,rats})=>openGroup(pads,rows,rats,net);
test('native airwires cover the full pad set in either direction',()=>{
 const q=make(),r=q.rats[1];[r.start,r.end]=[r.end,r.start];[r.startId,r.endId]=[r.endId,r.startId];
 q.rats.reverse();
 assert.equal(run(q).span,150);
 assert.equal(run(q).air.length,3);
});
test('disconnect with the correct error count but a cyclic airwire subset',()=>{
 const q=make();
 Object.assign(q.rats[2],{endId:'U0P',end:{x:0,y:100},length:100});
 assert.throws(()=>run(q),/飞线/);
});
test('reject moved or locked endpoints, mismatched layers and duplicate DRC objects',()=>{
 for(const edit of [q=>q.rats[0].start.x++,q=>q.rats[0].locked=true,q=>q.rats[1].length++,
  q=>q.rows[1]=q.rows[0],q=>q.rows[2].explanation.errData.layerIds=[2],q=>q.rats[0].net='X',
  q=>q.pads[2].id=q.pads[1].id,q=>q.rows[2].errorType='Clearance Error']){
  const q=make();edit(q);assert.throws(()=>run(q));
 }
});
const jobs=n=>Array.from({length:n},(_,i)=>({net:'line'+i,pads:[
 {componentId:'part',label:'U1.'+i,center:[10,30*i]},
 {componentId:'load'+i,label:'R'+i+'.1',center:[20*i,20]}]}));
test('order is derived from geometry even when input nets are reversed',()=>{
 for(let i=2;i<=6;i++){
  const j=jobs(i),actual=pinOrder(j.toReversed());
  assert.deepEqual(actual, pinOrder(j));
  assert.deepEqual(actual.order.toSorted(),j.map(t=>t.net));
  assert.deepEqual(actual.parts,['U1']);
 }
 const j=jobs(6);j[0].pads[0].center[0]=50;
 assert.throws(()=>pinOrder(j),/出线/);
});
