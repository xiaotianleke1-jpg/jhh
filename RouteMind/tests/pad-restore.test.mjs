import {test} from 'node:test';
import assert from 'node:assert/strict';
import {corroborate} from '../skills/routemind/scripts/pad-restore.mjs';

function fixture(fill=false){
 const pad={kind:'PAD',a:[0,0],b:[0,0],r:2,net:'OLD',layer:1};
 const job={id:'pad',from:'OLD',to:'NEW',label:'U1.1',xy:[0,0],pad};
 const t={id:'wire',a:[0,0],b:[10,0],r:1,net:'NEW',layer:1,via:false};
 const b={shapes:fill?[]:[t],arcs:[],items:new Map(fill?[]:[[t.id,t]])};
 const geom={lines:fill?[]:[[t.id]]};
 const index={fills:new Map([['fill',{owner:'pour',f:{fill:true,path:[1]}}]]),
  outlines:new Map([['pour',{layerId:1,netName:'NEW'}]])};
 const open=obj1=>({errorType:'Connection Error',net:'OLD',objs:[obj1],errorObjType:'SMD Pad',
  explanation:{param:{type:'ConnectError'},errData:{net:'OLD',obj1,obj1Type:'SMD Pad',layerIds:[1]}}});
 const copper={obj1:fill?'fill':'wire',obj1Type:fill?'Copper Region(Filled)':'Track',obj2:'pad',obj2Type:'SMD Pad',
  layerIds:[1],minDistance:0,clearance:5,obj1Suffix:'(NEW):1',obj2Suffix:'(OLD):2'};
 const rows=[{errorType:'Netlist Error',errorObjType:'Netlist Error',ruleName:'Import Changes'},open('pad'),open('far'),
  {errorType:'Clearance Error',objs:[copper.obj1,'pad'],explanation:{errData:copper}}];
 const rat={net:'OLD',startId:'pad',endId:'far',locked:false,start:{x:0,y:0},end:{x:0,y:10},length:10};
 const rats=[rat];
 return {job,t,b,geom,index,rows,copper,rat,rats,run:()=>corroborate([job],index,b,geom,rows,rats)};
}

test('uses the native line and its actual endpoint, with a rat in either direction',()=>{
 const f=fixture();
 f.run();
 assert.deepEqual(f.job.contacts,[{kind:'track',id:'wire'}]);
 const r=f.rat;
 [r.start,r.end]=[r.end,r.start];
 [r.startId,r.endId]=[r.endId,r.startId];
 f.run();
});
test('attributes the filled region to the intended top layer outline',()=>{
 const f=fixture(true);
 f.run();
 assert.deepEqual(f.job.contacts,[{kind:'fill',id:'fill',outline:'pour'}]);
});
for(const [name,change,fill] of [
 ['missing import warning',f=>f.rows.shift()],
 ['missing disconnection',f=>f.rows.splice(1,1)],
 ['extra DRC',f=>f.rows.push({errorType:'Other',explanation:{}})],
 ['duplicate clearance',f=>f.rows.push(structuredClone(f.rows.at(-1)))],
 ['locked rat',f=>f.rat.locked=true],
 ['extra rat',f=>f.rats.push({...f.rat})],
 ['wrong endpoint',f=>f.rat.start.x=.1],
 ['unknown line',f=>f.geom.lines=[]],
 ['wrong network',f=>f.t.net='OLD'],
 ['nearby trace',f=>f.t.a=[.2,0]],
 ['nonzero clearance gap',f=>f.copper.minDistance=.01],
 ['unreported old copper',f=>f.b.shapes.push({...f.t,id:'hidden',net:'OLD'})],
 ['unreported via',f=>f.b.shapes.push({...f.t,id:'via',via:true,b:[0,0]})],
 ['absent fill',f=>f.index.fills.clear(),true],
 ['wrong fill layer',f=>f.index.outlines.get('pour').layerId=2,true],
 ['wrong fill network',f=>f.index.outlines.get('pour').netName='OLD',true],
 ['negative fill',f=>f.index.fills.get('fill').f.fill=false,true],
 ['nearby fill',f=>f.copper.minDistance=.001,true]
])test('rejects '+name,()=>{
 const f=fixture(fill);
 change(f);
 assert.throws(f.run,/飞线|断路|目标铜线|铺铜|接触|网表|DRC/);
});
