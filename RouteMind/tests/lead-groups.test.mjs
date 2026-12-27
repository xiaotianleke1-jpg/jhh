import test from 'node:test';
import assert from 'node:assert/strict';
import {leadGroup} from '../skills/routemind/scripts/lead-groups.mjs';
import {signalFences,zoneCheck} from '../skills/routemind/scripts/wire-signals.mjs';

function sample(){
 const net='DATA',pads=[0,1,2].map((part,i)=>({part,id:'P/'+i,label:'U.'+i,center:[i*10,0]}));
 const tracks=[{part:0,id:'A',net,type:'LINE',layer:1,value:{locked:true},a:[0,0],b:[0,10]},
  {part:1,id:'B',net,via:true,value:{viaType:'NORMAL',locked:true},a:[10,10],r:5},
  {part:1,id:'C',net,type:'LINE',layer:1,value:{},a:[10,0],b:[10,10]}];
 const g={tracks,pads,parts:3,connected:(a,b)=>a.part===b.part,ends:[['A','b']]};
 const rows=['A','B','P2'].map((id,i)=>{
  const type=['Track','Via','SMD Pad'][i];
  return {net,errorType:'Connection Error',errorObjType:type,objs:[id],explanation:{
   param:{type:'ConnectError'},errData:{obj1:id,obj1Type:type,net,layerIds:[i===1?12:1]}}};
 });
 const rats=[{net,startId:'A',endId:'B',start:{x:0,y:10},end:{x:10,y:10},length:10,locked:false},
  {net,startId:'B',endId:'P2',start:{x:10,y:10},end:{x:20,y:0},length:Math.hypot(10,10),locked:false}];
 return {g,rows,rats,run:()=>leadGroup(g,rows,rats,net)};
}
test('contract a top lead, existing through via and bare land without editing input',()=>{
 const {g,run}=sample(),original=structuredClone(g.tracks),q=run();
 assert.deepEqual(q.ports.map(p=>p.kind),['end','via','pad']);
 assert.deepEqual(q.ports.map(p=>p.at),[[0,10],[10,10],[20,0]]);
 assert.deepEqual(q.seed,original);
 assert.equal(q.air.length,2);
});
test('reject ambiguous exits, orphan copper, wrong drill, changed rat and DRC identities',()=>{
 for(const change of [
  v=>v.g.ends.push(['C','a']),v=>v.g.tracks[0].part=5,v=>v.g.tracks[1].value.viaType='BLIND',
  v=>v.g.tracks[2].layer=2,v=>v.rats[0].locked=true,v=>v.rats[1].length++,v=>v.rats[1].end.y++,
  v=>v.rows[1].explanation.errData.layerIds=[1],v=>v.rows[0].objs=['C'],v=>v.rows.pop(),
  v=>{v.rats[1]={...v.rats[0]};v.rows.pop()}
 ]){
  const v=sample();change(v);assert.throws(v.run,undefined,String(change));
 }
});
test('distinguish a native track-end witness from the connected via used to route',()=>{
 const {g,rows,rats,run}=sample()
 rows[1]={...structuredClone(rows[0]),objs:['C']}
 rows[1].explanation.errData.obj1='C'
 rats[0].endId='C'
 rats[1].startId='C'
 assert.throws(run,/断路对象/)
 const bridge=()=>leadGroup(g,rows,rats,'DATA',true)
 assert.equal(bridge().ports[1].id,'B')
 rats[0].end.y=5
 rats[0].length=Math.hypot(10,5)
 assert.throws(bridge,/飞线/)
})
const box=(l=16)=>[l,0,0,20,20],regions=z=>signalFences(z,[1,2,16],[[0,0],[10,20]]);
test('manual fence includes trace radius, filters layers and always checks plated holes',()=>{
 const trace={layer:16,a:[-10,5],b:[50,5],r:3},z=regions([box()]);
 assert.throws(()=>zoneCheck([trace],z),/侵入/);
 assert.deepEqual(zoneCheck([{...trace,layer:1}],z),[null]);
 assert.throws(()=>zoneCheck([{...trace,layer:1}],regions([box(0)])),/侵入/);
 const hole={via:true,a:[36,10],b:[36,10],r:4};
 assert.deepEqual(zoneCheck([hole],z),[12]);
 assert.throws(()=>zoneCheck([{...hole,r:4.001}],z),/侵入/);
 assert.throws(()=>zoneCheck([{via:true,a:[10,10],b:[10,10],r:1}],z),/侵入/);
});
test('reject malformed, out of range and excessive user fences',()=>{
 for(const z of [null,Array(9).fill(box()),[box(10)],[[0,0,10,12,11]],[[0,0,0,NaN,5]],[[0,0,0,500,500]],[[0,0,5,5]]])
  assert.throws(()=>regions(z),/避让框/);
});
