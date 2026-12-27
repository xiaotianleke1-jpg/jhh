import {test} from 'node:test';
import assert from 'node:assert/strict';
import {regionsFor,plotInset,jogs,protectPlanes,preservedTail,copperSection,corridorCuts} from '../skills/routemind/scripts/plane-relief.mjs';
import {checkPlanes,reliefPlots} from '../skills/routemind/scripts/fanout.mjs';
import {active} from '../skills/routemind/scripts/fanout-geometry.mjs';
const wire=(a,b,layer=16)=>({layer,a,b,r:4,net:'S',via:false});
const via=(id,x,y=0)=>({id,net:'P',a:[x,y],b:[x,y],r:5,via:true});
const board=shapes=>({shapes,guards:[],arcs:[]});
const ref={layer:16,net:'P',ids:new Set(['a','b','c'])};

test('estimate foreign-copper clearance from repetitive boundary samples, not single outliers',()=>{
 const b=board([wire([-80,0],[80,0]),wire([-80,17],[80,17],2),{...wire([-80,18],[80,18]),net:'P'}]);
 const region={net:'P',path:Array.from({length:120},(_,i)=>[i-60,18.1+(i%2===0?.0002:-.0002)])};
 region.path[12][1]=11;
 region.path.push([600,0],[650,1],[700,1]);
 assert.equal(plotInset(b,16,region),14.1);
 assert.equal(plotInset(b,16,{...region,path:region.path.slice(0,6)}),undefined);
 assert.equal(plotInset(board([]),16,region),undefined);
 assert.equal(plotInset(b,16,{net:'P',path:Array.from({length:50},(_,i)=>[0,10+i/2])}),undefined);
});
test('plane search distinguishes a singleton cut at the observed inset from an optimistic route',()=>{
 const b=board([via('a',-55),via('b',-35),via('c',55),wire([0,-150],[0,-17]),wire([0,17],[0,150])]);
 assert.equal(regionsFor(b,ref).length,1);
 const groups=regionsFor(b,{...ref,clearance:14.1});
 assert.deepEqual(groups.map(g=>g.map(t=>t.id).sort()),[['a','b'],['c']]);
 assert.equal(regionsFor(b,{...ref,layer:15,clearance:14.1}).length,1);
 assert.throws(()=>regionsFor(board([...b.shapes,via('a',115)]),ref),/不完整/);
 assert.throws(()=>regionsFor(board([via('a',-55),via('b',-55),via('c',55)]),ref),/重合/);
});
test('widen a bend in every orientation without moving exterior anchors or thinning traces',()=>{
 for(const flip of [true,false])for(const i of [-1,1])for(const j of [-1,1]){
  const transform=([x,y])=>flip?[i*y,j*x]:[i*x,j*y];
  const [a,u,v]=[[120,240],[120,100],[20,0]].map(transform);
  const paths=jogs(wire(u,a),wire(v,u),true);
  assert.ok(paths.length>0);
  for(const {copper,ports} of paths){
   assert.deepEqual(ports.map(p=>p.at),[a,v]);
   assert.deepEqual(copper[0].a,a);assert.deepEqual(copper.at(-1).b,v);
   for(const [n,t] of copper.entries()){
    if(n)assert.deepEqual(t.a,copper[n-1].b);
    const [x,y]=t.a.map((q,k)=>Math.abs(q-t.b[k]));
    assert.ok(Math.max(x,y)>=6&&(x===0||y===0||x===y));
    assert.ok(t.r===4&&t.net==='S'&&t.layer===16);
   }
  }
 }
});
test('reject nonadjacent, wrong-angle, different layer, different net or different width bends',()=>{
 const a=wire([10,150],[10,50]),d=wire([10,50],[-40,0]);
 for(const t of [{...d,layer:1},{...d,net:'Q'},{...d,r:3},{...d,a:[0,10]},{...d,b:[-15,0]},{...d,via:true}])
  assert.deepEqual(jogs(a,t,true),[]);
 assert.throws(()=>protectPlanes({},{jobs:Array(7)},[]),/联动范围/);
 assert.equal(active({}, {...d,value:{locked:true}}),false);
});
test('assisted review binds each highlight to the correct supply, layer, via and actual plot',()=>{
 const copy=(x=0)=>({regions:new Map([[16,[{net:'P',vias:[via('a',x),via('b',55)],path:[[0,0],[1,1],[2,1],[0,0]]}] ]])});
 const detour={relief:{via:'a',land:'U1.1',net:'P',layer:16,count:2}};
 const after=copy(14);
 const [e]=reliefPlots(copy(),after,[detour,detour]);
 assert.deepEqual(e.before.xy,[0,0]);assert.deepEqual(e.after.xy,[14,0]);
 assert.equal(checkPlanes(copy().regions,after.regions),1);
 after.regions.get(16)[0].vias.pop();
 assert.throws(()=>reliefPlots(copy(),after,[detour]),/缺孔/);
 assert.throws(()=>checkPlanes(copy().regions,after.regions),/分隔/);
 after.regions.get(16)[0].net='other';
 assert.throws(()=>reliefPlots(copy(),after,[detour]),/唯一/);
});

test('retained tap must be upstream of the changed tail',()=>{
 const t=wire([0,0],[100,100]),start=t.a,end=t.b;
 const tap=wire([30,30],[70,-10]);
 const keep=preservedTail(t,start,end,[t,tap],[]);
 assert.deepEqual(keep.a,start);
 assert.deepEqual(keep.b,[62,62]);
 assert.equal(preservedTail(t,start,end,[t,wire([80,80],[80,0])],[]),undefined);
 assert.equal(preservedTail(t,start,end,[t,wire([61,61],[75,61])],[]),undefined);
 assert.equal(preservedTail(t,start,[100,90],[t],[]),undefined);
 assert.equal(preservedTail(t,start,end,[t],[{a:[30,30],b:[30,30],r:4,layer:16}]),undefined);
});
test('section measurement respects angle, finite endpoints and disjoint strips',()=>{
 const box={path:[[1,1],[6,1],[6,6],[1,6],[1,1]]};
 assert.deepEqual(copperSection(box,[0,4],[7,4]),{start:[1,4],end:[6,4],mil:5});
 assert.deepEqual(copperSection(box,[8,8],[0,0]),{start:[6,6],end:[1,1],mil:7.0711});
 assert.equal(copperSection(box,[0,3],[4,3]),undefined);
 assert.equal(copperSection(box,[0,6],[9,6]),undefined);
 assert.equal(copperSection(box,[0,0],[0,0]),undefined);
 assert.equal(copperSection({path:box.path.slice(1)},[0,3],[9,3]),undefined);
 const slot={path:[[1,0],[8,0],[8,6],[6,6],[6,2],[3,2],[3,6],[1,6],[1,0]]};
 assert.equal(copperSection(slot,[0,4],[9,4]),undefined);
 assert.equal(copperSection(slot,[0,1],[9,1]).mil,7);
});
test('measure at actual before and after via centres, ignoring spoofed request coordinates',()=>{
 const sample=y=>({b:{items:new Map([['one',via('one',0,y)],['two',{...via('two',10,y),net:'B'}]])},
  regions:new Map([[16,[{net:'SUPPLY',vias:[via('ref',1)],path:[[1,0],[9,0],[5,4],[1,4],[1,0]]}]]])});
 const request={moves:[{id:'one',land:'X',net:'P',from:[3,3]}],detours:[
  {id:'two',net:'B',relief:{net:'SUPPLY',via:'ref',layer:16,land:'X'},to:[3,3]}]};
 const [s]=corridorCuts(sample(1),sample(3),request);
 assert.equal(s.before.mil,7);assert.equal(s.after.mil,5);
 request.detours[0].relief.via='bad';
 assert.throws(()=>corridorCuts(sample(1),sample(3),request),/实测孔位/);
});
