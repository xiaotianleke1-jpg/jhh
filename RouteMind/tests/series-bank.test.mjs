import {test} from 'node:test';
import assert from 'node:assert/strict';
import {seriesRow,translateSeries,seriesPage} from '../skills/routemind/scripts/series-bank.mjs';
import {openGroup} from '../skills/routemind/scripts/wire-signals.mjs';

function fixture(horizontal=false,reverse=false){
 const transform=(x,y)=>horizontal?[reverse?1000-y:y,x]:[x,reverse?1000-y:y];
 const edge={kind:'OUTLINE',left:0,low:0,right:1000,high:1000,vertices:[[0,0],[1000,0],[1000,1000],[0,1000],[0,0]]};
 const b={features:[edge],shapes:[],lockedLayers:new Set()},jobs=[],components=[];
 const part=(id,x,y)=>{
  const [cx,cy]=transform(x,y);
  components.push({id,ref:id,x:cx,y:cy,layer:1,fp:'same',locked:false,angle:horizontal?0:90,
   pads:[{pad:['RECT']},{pad:['RECT']}]});
 };
 const pad=(componentId,x,y,layer=1)=>{
  const center=transform(x,y),[cx,cy]=center;
  const p={kind:'PAD',componentId,layer,mapped:true,label:componentId+'.'+x+'.'+y,center,vertices:[1,2,3,4],
   left:cx-10,right:cx+10,low:cy-10,high:cy+10};
  b.features.push(p);return p;
 };
 part('J1',400,100);
 for(const [i,x] of [600,200].entries()){
  const ref='R'+(i+1),tap='R'+(100+i),park=1150+i*90;
  part(ref,park,500);part(tap,x,220);part('U'+i,x,660);part('C'+i,x+70,660);
  const pin=pad('J1',x,100,null),input=pad(tap,x,190);pad(tap,x,250);
  jobs.push({net:'n'+i,pads:[pad(ref,park,470),input,pin]});
  jobs.push({net:'o'+i,pads:[pad('U'+i,x,660),pad('C'+i,x+70,660),pad(ref,park,530)]});
 }
 return {b,jobs,components,transform};
}
test('derive target positions from fixed branches on either axis and polarity, regardless of staging order',()=>{
 for(const h of [true,false])for(const r of [true,false]){
  const f=fixture(h,r),before=structuredClone(f.b);
  const moves=seriesRow(f,f.components,24);
  assert.deepEqual(moves.map(m=>m.ref),['R2','R1']);
  assert.deepEqual(moves.map(m=>m.to),[f.transform(200,324),f.transform(600,324)]);
  assert.deepEqual(seriesRow(f,f.components.toReversed(),24),moves);
  assert.deepEqual(f.b,before);
 }
});
test('do not infer moves for a locked, mismatched, skewed, shared or wrongly staged part',()=>{
 for(const edit of [
  f=>f.components[1].locked=true,f=>f.components[1].x=800,f=>f.components[1].pads[0].hole=['ROUND',4],
  f=>f.components[1].fp='alt',f=>f.b.lockedLayers.add(3),f=>f.jobs[2].pads[2].center[1]+=7,
  f=>f.jobs[0].pads[2].layer=1,f=>f.jobs[2].net=f.jobs[0].net,f=>f.jobs[0].pads[1].center[0]+=1,
  f=>f.b.features[0].vertices[0]=[5,0],f=>f.jobs[1].pads[0].center[1]=120
 ]){
  const f=fixture();edit(f);
  assert.throws(()=>seriesRow(f,f.components,18));
 }
});
test('enforce clearance around the whole resistor even between its two pads',()=>{
 for(const via of [true,false]){
  const f=fixture(),t={via,layer:via?null:1,a:[180,324],b:[220,324],r:4};
  f.b.shapes.push(t);assert.throws(()=>seriesRow(f,f.components,24),/铜线或孔/);
  t.layer=2;if(!via)assert.equal(seriesRow(f,f.components,24).length,2);
 }
 const f=fixture();f.b.features.push({kind:'KEEP_OUT',layer:null,left:197,right:205,low:318,high:330});
 assert.throws(()=>seriesRow(f,f.components,24),/限制区/);
});
test('move only the selected component and its positioned text, retaining original line endings',()=>{
 const m={ref:'R1',id:'id1',from:[1050,120],to:[100.75,320.5],angle:90};
 const row=(type,id,body)=>JSON.stringify({type,id})+'||'+JSON.stringify({locked:false,...body})+'|\r';
 const c={layerId:1,angle:90,x:1050,y:120},label={layerId:3,key:'Designator',value:'R1',parentId:'id1',x:1070,y:125};
 const hidden=row('ATTR','d',{key:'Device',layerId:3,parentId:'id1',x:null,y:null});
 const fixed=row('COMPONENT','id2',c);
 const attempt=(extra={},other={})=>translateSeries({rows:[fixed,row('COMPONENT','id1',{...c,...extra}),hidden,
  row('ATTR','a',{...label,...other}),'']},[m]);
 assert.equal(attempt(),[fixed,row('COMPONENT','id1',{...c,x:100.75,y:320.5}),hidden,
  row('ATTR','a',{...label,x:120.75,y:325.5}),''].join('\n'));
 for(const change of [{groupId:4},{locked:true},{pinSwap:true},{x:1051},{angle:0}])assert.throws(()=>attempt(change));
 for(const change of [{locked:true},{value:'R2'},{x:null},{layerId:4}])assert.throws(()=>attempt({},change));
});
test('through-pad exception is opt-in and tied to the correct disconnect and layer',()=>{
 const pads=[{id:'a/p',center:[0,0],layer:null},{id:'b/p',center:[0,10],layer:1}];
 const rows=['TH Pad','SMD Pad'].map((type,i)=>{
  const obj1=pads[i].id.replace('/','');
  return {net:'S',errorType:'Connection Error',errorObjType:type,objs:[obj1],explanation:{param:{type:'ConnectError'},
   errData:{obj1Type:type,obj1,net:'S',layerIds:[i?1:12]}}};
 });
 const rats=[{net:'S',startId:'ap',endId:'bp',start:{x:0,y:0},end:{x:0,y:10},length:10,locked:false}];
 assert.throws(()=>openGroup(pads,rows,rats,'S'));
 assert.equal(openGroup(pads,rows,rats,'S',true).span,10);
 rows[0].explanation.errData.layerIds=[1];
 assert.throws(()=>openGroup(pads,rows,rats,'S',true));
});
test('do not treat untrusted labels as executable HTML',()=>{
 const html=seriesPage({plans:[],note:'</script><img src=x onerror=alert(1)>'});
 assert.ok(!html.includes('<img'));assert.equal(html.match(/<\/script>/g).length,1);
});
