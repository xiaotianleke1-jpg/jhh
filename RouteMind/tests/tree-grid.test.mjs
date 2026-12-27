import test from 'node:test';
import assert from 'node:assert/strict';
import {treeGrid} from '../skills/routemind/scripts/tree-grid.mjs';
import {permutations,treePage,escapeOrders} from '../skills/routemind/scripts/tree-route.mjs';

const spec={step:1.5,width:8,diameter:20,margin:65,layers:[1,16]};
const make=([x,y])=>({center:[x,y],left:x-9,right:x+9,low:y-9,high:y+9,layer:1,kind:'PAD',
 a:[x,y],b:[x,y],r:9});
const pads=[[0,0],[240,0],[240,80],[240,-80]].map(make);
const wall={layer:1,a:[120,-300],b:[120,300],r:4};
const board={features:pads,guards:[],arcs:[],shapes:[wall]};
test('a four-terminal tree crosses an obstruction with a pair of through vias',()=>{
 const g=treeGrid(board,pads,spec),r=g.solve(0);
 assert.deepEqual(g.solve(0),r);
 assert.equal(r.vias.length,2);
 assert.ok(r.lines.some(t=>t.layer===16&&Math.min(t.a[0],t.b[0])<120&&Math.max(t.a[0],t.b[0])>120));
 for(const t of r.lines.filter(t=>t.layer===1))assert.ok((t.a[0]-120)*(t.b[0]-120)>0);
 for(const p of pads)assert.ok(r.lines.some(t=>t.layer===1&&[t.a,t.b].some(([x,y])=>Math.hypot(x-p.center[0],y-p.center[1])<1)));
 for(const q of r.vias)for(const layer of spec.layers)assert.ok(r.lines.some(t=>t.layer===layer&&[t.a,t.b].some(p=>p.every((x,i)=>x===q[i]))));
});
test('closed layers, oversized grids and ambiguous terminals stop search',()=>{
 assert.equal(treeGrid({...board,shapes:[wall,{...wall,layer:16}]},pads,spec).solve(0),undefined);
 assert.throws(()=>treeGrid(board,[pads[0],make([90000,90000])],spec),/上限/);
 assert.throws(()=>treeGrid(board,[pads[0],pads[0]],spec),/焊盘/);
});
test('shifted grid reaches the exact retained via from either end without duplicating its hole',()=>{
 const pin={land:pads[0],a:[-0.5379,0.1234]};
 const g=treeGrid(board,pads,{...spec,layers:[1,2]},pin);
 for(const first of [0,1]){
  const r=g.solve(first);
  assert.equal(r.vias.length,1);
  assert.ok(r.lines.some(t=>t.layer===2&&[t.a,t.b].some(p=>p.every((v,i)=>v===pin.a[i]))));
  for(const {a,b} of r.lines){
   const x=Math.abs(a[0]-b[0]),y=Math.abs(a[1]-b[1]);
   assert.ok(x+y>0&&(!x||!y||Math.abs(x-y)<1e-7));
  }
 }
});
test('pin order uses package geometry, never preserves a hole that extends past the pad',()=>{
 const jobs=['a','b','c','d','e','f'].map((net,i)=>({net,pads:[{label:'Q.'+(i+1)}]}));
 const onPad=[1,2,3].map(i=>({net:jobs[i].net,land:jobs[i].pads[0].label,marginMil:i===2?-.1:.4}));
 const group={parts:['Q','X'],jobs};
 assert.deepEqual(escapeOrders(group,{onPad:[]}),[]);
 const choices=escapeOrders(group,{onPad});
 assert.deepEqual(choices[0],{order:['d','c','e','b','f','a'],anchors:['Q.2','Q.4']});
 assert.ok(choices.every(p=>new Set(p.order).size===6&&!p.anchors.includes('Q.3')));
 assert.deepEqual(escapeOrders({...group,jobs:jobs.slice(0,5)},{onPad})[0].order,['c','b','d','a','e']);
});
test('distinct full and partial orders, safe literal in review page',()=>{
 const orders=permutations(['a','b','c','d','e','f']);
 assert.equal(new Set(orders.map(x=>x.join())).size,orders.length);
 assert.ok(orders.some(x=>x.length===6)&&orders.some(x=>x.length===4));
 assert.ok(orders.every(t=>new Set(t).size===t.length));
 const page=treePage({attempts:[{reason:'</script><svg onload=1>'}]});
 assert.ok(!page.includes('<svg onload=1>'));
});
