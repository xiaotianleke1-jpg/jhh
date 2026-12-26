import test from 'node:test';
import assert from 'node:assert/strict';
import {escapes,gap} from '../skills/routemind/scripts/escape.mjs';
import {channelGrid} from '../skills/routemind/scripts/bus-grid.mjs';
import {matchLengths,total} from '../skills/routemind/scripts/bus-length.mjs';
import {nativeBus} from '../skills/routemind/scripts/bus.mjs';

const r={stepMil:1,marginMil:110,widthMil:3.5,pitchMil:31.5,diameterMil:18,
 clearanceMil:4,holeGapMil:5,padGapMil:5,edgeMil:12,layer:15,targetMil:390,toleranceMil:4};
const board={shapes:[],features:[],arcs:[],guards:[]};
const link={net:'D0',at:[0,0],path:[[-15,-15],[0,0]],drill:{r:9},pad:{center:[300,0],a:[300,0],b:[300,0],r:12}};
const wall={vertices:[[120,-40],[120,40],[155,40],[155,-40]],left:120,right:155,low:-40,high:40,layer:null,kind:'KEEP_OUT',track:true,via:true,r:0};

test('joint escape avoids sharing a drill and rejects all-blocked banks',()=>{
 const pads=[{net:'A',center:[0,0]},{net:'B',center:[31.5,0]}];
 const opts=escapes(pads,board,r);
 assert.ok(opts.sets.length);
 for(const {escapes:[a,b]} of opts.sets)assert.ok(gap(a.drill,b.drill)>=5);
 const box={...wall,vertices:[[-100,-100],[-100,100],[100,100],[100,-100]],left:-100,right:100,low:-100,high:100};
 assert.deepEqual(escapes(pads,{...board,features:[box]},r).sets,[]);
});
test('detour respects all-layer avoid, direction and search bounds',()=>{
 const grid=channelGrid({...board,features:[wall]},[link],r);
 const {path}=grid.solve(link,[]);
 assert.deepEqual(path[0],link.at);assert.deepEqual(path.at(-1),link.pad.center);
 assert.ok(path.some(p=>Math.abs(p[1])>46));
 assert.deepEqual(grid.solve(link,[]).path,path);
 assert.ok(!channelGrid({...board,features:[{...wall,low:-140,high:140}]},[link],r).solve(link,[]).path);
 assert.throws(()=>channelGrid(board,[link],{...r,marginMil:5000}),/网格/);
});
test('meanders bring a short route to its planar target without moving endpoints',()=>{
 const grid=channelGrid(board,[link],r);
 const t={link,...grid.solve(link,[])};
 matchLengths([t],grid,r);
 assert.ok(t.jogs>0&&Math.abs(total(t)-r.targetMil)<=r.toleranceMil);
 assert.deepEqual(t.path[0],link.at);assert.deepEqual(t.path.at(-1),link.pad.center);
});
test('native via checks reject a changed drill, lock, type, coordinate or wrong tab',()=>{
 const v={id:'v',via:true,net:'D0',r:9,a:[11,20],value:{holeDiameter:10,viaType:'NORMAL',locked:false}};
 const target={tabId:'t',parentProjectUuid:'p',uuid:'d',documentType:3};
 const data={ok:true,value:{target,vias:[['v','D0',11,20,18,10,false,0]],lengths:[{net:'D0',length:390}]}};
 const verify=d=>nativeBus({shapes:[v]},target,d,['D0']);
 assert.equal(verify(data).get('D0'),390);
 for(const [i,x] of ['bad','D1',11.1,null,19,11,true,1].entries()){
  const bad=structuredClone(data);bad.value.vias[0][i]=x;assert.throws(()=>verify(bad),/过孔/);
 }
 const dupe=structuredClone(data);dupe.value.vias.push(dupe.value.vias[0]);assert.throws(()=>verify(dupe),/数量/);
 const wrong=structuredClone(data);wrong.value.target.tabId='t2';assert.throws(()=>verify(wrong),/图页/);
 const stale=structuredClone(data);stale.value.lengths[0].net='D1';assert.throws(()=>verify(stale),/长度/);
});
