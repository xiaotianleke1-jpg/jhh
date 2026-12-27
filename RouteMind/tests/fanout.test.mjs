import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projection,conflict,checkPlanes,reachable,blockingRun,partition,escapePage} from '../skills/routemind/scripts/fanout.mjs';
import {treeGrid} from '../skills/routemind/scripts/tree-grid.mjs';

const wire=(id,a,b,layer=16,net='A')=>({id,type:'LINE',a,b,r:3,layer,net,via:false,value:{locked:false}});
const via=(id,a,net='A')=>({id,type:'VIA',a,b:a,r:8,layer:null,net,via:true,value:{locked:false,viaType:'NORMAL',
 topSolderExpansion:null,bottomSolderExpansion:null,holeDiameter:8}});
const pad=(label,a)=>({label,kind:'PAD',a,b:a,r:6,net:'A',layer:1});
function fixture(){
 const shapes=[wire('in',[-50,0],[0,0],1),via('v1',[0,0]),wire('left',[0,0],[45,0]),
  wire('right',[45,0],[90,0]),via('v2',[90,0]),wire('out',[90,0],[140,0],1)];
 const b={shapes,arcs:[],features:[pad('P1',[-50,0]),pad('P2',[140,0])],guards:[],
  items:new Map(shapes.map(t=>[t.id,t])),nets:new Map([['A',{}]]),specialNets:new Set(),lockedLayers:new Set()};
 return {b,selectors:new Map(),design:{netRule:{A:{ruleMap:{TrackPhysics:''}}}},planes:new Set(),
  lineIds:new Set(shapes.map(t=>t.id)),review:{audit:{details:{onPad:[]}}}};
}
test('project a new tap onto a true segment, with bounded endpoints',()=>{
 assert.deepEqual(projection([3,3],[0,0],[10,0]),[3,0]);
 assert.deepEqual(projection([4,2],[0,10],[10,0]),[6,4]);
 assert.deepEqual(projection([-5,-7],[0,0],[5,5]),[0,0]);
 assert.throws(()=>projection([1,1],[0,0],[4,7]));
 assert.throws(()=>projection([1,1],[2,2],[2,2]));
});
test('clearance considers layer, same-net drill pairs and track gaps',()=>{
 const v=via('v',[0,0]),t=wire('l',[0,0],[100,0]);
 assert.equal(conflict(v,via('x',[20,0])),true);
 assert.equal(conflict(v,via('x',[22,0])),false);
 assert.equal(conflict(t,wire('b',[0,10],[100,10],16,'B')),true);
 assert.equal(conflict(t,wire('b',[0,10],[100,10],1,'B')),false);
 assert.equal(conflict(t,wire('b',[0,14],[100,14],16,'B')),false);
 assert.equal(conflict(v,wire('b',[0,10],[100,10],1,'B')),true);
});
test('a detour stops at existing via anchors without consuming their pad leads',()=>{
 const c=fixture(),g=blockingRun(c,'A',new Set(['right']));
 assert.deepEqual(g.layers,[16]);
 assert.deepEqual(g.old.map(t=>t.id).sort(),['left','right']);
 assert.equal(g.ports.length,2);
 assert.deepEqual(partition(c.b,'A'),{parts:1,groups:[['P1','P2','v1','v2']]});
 c.b.shapes=c.b.shapes.filter(t=>t.id!=='left');
 assert.throws(()=>partition(c.b,'A'),/悬空/);
});
test('do not consume a locked chain, a matched net, a hidden branch or a pad',()=>{
 for(const change of [
  c=>c.b.items.get('right').value.locked=true,
  c=>c.b.nets.get('A').equalLengthGroupName='pair',
  c=>c.planes.add('A'),
  c=>c.b.features.push({...pad('X',[50,0]),layer:16}),
  c=>{c.b.shapes.push(wire('tee',[20,0],[20,50]));c.b.features.push({...pad('X',[20,50]),layer:16})},
  c=>c.b.items.get('right').r=5,
  c=>c.lineIds.delete('right')
 ]){
  const c=fixture();change(c);
  assert.throws(()=>blockingRun(c,'A',new Set(['left'])));
 }
});
test('inner plane prefilter rejects a cut even when the signal path is connected',()=>{
 const b=fixture().b,ids=new Set(['v1','v2']);
 const wall=wire('wall',[45,-120],[45,120],16,'B');
 b.shapes.push(wall);
 assert.equal(reachable(b,16,'A',ids),false);
 assert.equal(reachable(b,15,'A',ids),true);
 wall.b=[45,5];assert.equal(reachable(b,16,'A',ids),true);
 assert.throws(()=>reachable(b,16,'A',new Set(['v1','ghost'])),/不完整/);
});
test('actual CAM grouping must keep each set together on the same layer and net',()=>{
 const map=(layer,net,...groups)=>new Map([[layer,groups.map(ids=>({net,vias:ids.map(id=>({id}))}))]]);
 const a=map(16,'P',[1,2,3],[5]);
 assert.equal(checkPlanes(a,map(16,'P',[3,1,2])),1);
 assert.throws(()=>checkPlanes(a,map(16,'P',[1,2],[3,5])),/分隔/);
 assert.throws(()=>checkPlanes(a,map(15,'P',[1,2,3])),/分隔/);
 assert.throws(()=>checkPlanes(a,map(16,'Q',[1,2,3])),/分隔/);
});
test('an off-grid tee remains exact through cross-layer search',()=>{
 const zone={shapes:[],features:[],guards:[],arcs:[]};
 const gridOrigin=[.1234,.5678],pads=[gridOrigin,[100,50]].map(([x,y])=>({center:[x,y],left:x,right:x,low:y,high:y}));
 const ports=pads.map((p,i)=>({kind:i?'via':'pad',radius:i?8:4,at:p.center}));
 const grid=treeGrid(zone,pads,{layers:[1,16],width:6,diameter:16,step:1.5,margin:30,viaGap:6,gridOrigin,costLayer:16,bottomCost:1},undefined,ports);
 const route=grid.solve(0);
 assert.equal(route.vias.length,1);
 assert.ok(route.lines.some(t=>t.layer===1&&[t.a,t.b].some(p=>p[0]===gridOrigin[0]&&p[1]===gridOrigin[1])));
});
test('preview safely serializes arbitrary board names into offline HTML',()=>{
 const ctx=fixture(),t=ctx.b.shapes[0],group={old:[t],jobs:[{old:[t],copper:[t]}],detours:[]};
 const src=escapePage({ctx,group,request:{moves:[{net:'</script><script>BAD'}],detours:[]},blocked:[]});
 assert.equal(src.includes('<script>BAD'),false);
 assert.equal(src.includes('/*DATA*/'),false);
 assert.ok(src.includes('id="save" disabled'));
});
