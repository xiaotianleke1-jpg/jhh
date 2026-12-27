import test from 'node:test';
import assert from 'node:assert/strict';
import {widthLimits,fitSignal,returnGuards} from '../skills/routemind/scripts/wire-signals.mjs';
import {channelGrid} from '../skills/routemind/scripts/bus-grid.mjs';

const order=['B','A'],choices=[10,8,6,5];
test('protect only nearby bottom ground vias at an exposed edge of a multi-via pour',()=>{
 const via=x=>({a:[x,50],r:10}),path=[[0,0],[500,0],[500,100],[0,100],[0,0]];
 const region={net:'SENSE_PGND',path,vias:[via(490),via(30),via(10)]};
 const regions=new Map([[1,[region]],[2,[region,{...region,net:'PWM'},{...region,vias:[via(9)]}]]]);
 const guards=returnGuards(regions,[{center:[100,50]}]);
 assert.deepEqual(guards,[{net:'SENSE_PGND',at:[10,50],radius:42,edgeMil:10}]);
 assert.equal(region.vias[2].r,10);
 assert.deepEqual(returnGuards(new Map([[1,[region]]]),[{center:[1,1]}]),[]);
});
test('all selected networks have one ordered, board-supported minimum',()=>{
 const floor=widthLimits(order,choices,[]);
 assert.deepEqual(floor,[['B',5],['A',5]]);
 assert.deepEqual(widthLimits(order,choices,[['B',10],['A',8]]),[['B',10],['A',8]]);
 for(const bad of [null,{},floor.slice(0,1),floor.toReversed(),[floor[0],floor[0]],
  [['B',4],floor[1]],[['B',10,'extra'],floor[1]],[floor[0],['A','8']],[floor[0],['A',NaN]]])
  assert.throws(()=>widthLimits(order,choices,bad),/线宽/);
});
test('prefer the widest feasible grid per net, never reuse a narrower choice on a sibling',()=>{
 const tried=[],job={net:'B',spec:{width:10,diameter:20,layers:[1,2]}};
 const run=s=>{tried.push([s.width,s.step]);if(s.width>8)throw Error('blocked');return s};
 const r=fitSignal(job,run,[6,8,10],8);
 assert.deepEqual(tried,[[10,1.6],[10,1.5],[8,1.6]]);
 assert.equal(r.width,8);assert.equal(r.viaGap,6);
 assert.equal(fitSignal(job,s=>s,choices,6).width,10);
 assert.equal(job.spec.width,10);assert.equal(job.spec.step,undefined);
 tried.length=0;
 assert.throws(()=>fitSignal(job,run,choices,10),/B.*10 mil/);
 assert.deepEqual(tried,[[10,1.6],[10,1.5]]);
});
test('track-to-via spacing is distinct from track spacing without changing legacy grids',()=>{
 const at=[0,0],params={layer:1,stepMil:1,widthMil:10,marginMil:50,clearanceMil:8,padGapMil:6};
 function mask(via,override){
  const b={features:[],arcs:[],guards:[],shapes:[{a:at,b:at,r:10,layer:1,via}]};
  const {index,mask}=channelGrid(b,[],{...params,viaGapMil:override},[at],true);
  return [21,22,23,24].map(x=>mask[index([x,0])]);
 }
 assert.deepEqual(mask(true,6),[1,0,0,0]);
 assert.deepEqual(mask(false,6),[1,1,1,0]);
 assert.deepEqual(mask(true,undefined),[1,1,1,0]);
});
