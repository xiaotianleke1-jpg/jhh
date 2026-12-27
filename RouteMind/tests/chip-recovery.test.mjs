import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitChip,relocateChip,chipLengths,chipPage,quarterAngle} from '../skills/routemind/scripts/chip-recovery.mjs';

test('accept only floating point noise when normalizing equivalent rotations',()=>{
 for(const [v,r] of [[-90.00000000000001,270],[270,270],[360,0],[-180,180],[-270,90]])assert.equal(quarterAngle(v),r);
 for(const v of [null,undefined,NaN,45,90.0001,-89.99])assert.throws(()=>quarterAngle(v));
});

const at=[[0,40],[20,40],[40,40],[40,20],[40,-20],[20,-40],[0,-40],[-40,-20],[-40,20]];
const f=[107.4312,458.8211],to=[123.4125,378.1219];
function hits(turn,points=at){
 return points.map(([x,y],i)=>{
  const [u,v]=[[x,y],[-y,x],[-x,-y],[y,-x]][turn/90];
  return {label:'U12.'+(1+i),net:'pin'+i,at:[f[0]+x,f[1]+y],end:[to[0]+u,to[1]+v]};
 });
}
test('recover a free translation and each quarter turn even with rounded line ends',()=>{
 for(const deg of [0,90,180,270]){
  const list=hits(deg);
  list[1].end[0]+=.042;list[4].end[1]-=.03;
  list[8].end=[568,245];
  const r=fitChip(f,270,list);
  assert.equal(r.turn,deg);assert.equal(r.target,(270+deg)%360);
  assert.deepEqual(r.to,to);assert.equal(r.attempts[deg/90].count,8);
  assert.equal(r.attempts[deg/90].precise,6);
  assert.deepEqual(fitChip(f,270,list.toReversed()),r);
 }
});
test('reject a plausible one-row fit and a split vote from conflicting locations',()=>{
 const row=hits(90,at.map((p,i)=>[i*20,40]));
 assert.throws(()=>fitChip(f,0,row),/共线/);
 const split=hits(90);for(const p of split.slice(4))p.end[1]+=1;
 assert.throws(()=>fitChip(f,0,split),/集中/);
});
test('short, repeated, ungrounded and imprecise correspondence lists cannot cause a move',()=>{
 assert.throws(()=>fitChip(f,0,hits(180).slice(0,5)),/至少/);
 for(const field of ['label','net']){
  const list=hits(180);list[1][field]=list[0][field];assert.throws(()=>fitChip(f,0,list));
 }
 const list=hits(0);
 list.forEach((p,i)=>{p.end[1]+=i*.008});
 assert.throws(()=>fitChip(f,0,list),/精确/);
 const fixed=hits(0).map(t=>({...t,end:t.at}));assert.throws(()=>fitChip(f,0,fixed),/未发现/);
});
const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify({locked:false,...v})+'|\r';
const m={id:'top',ref:'U5',from:[250,300],to:[500,500],angle:90,turn:270};
const part={x:250,y:300,angle:90,layerId:1},label={key:'Designator',value:'U5',layerId:4,parentId:m.id,x:270,y:310,angle:0};
const hidden=row('ATTR','hidden',{parentId:m.id,layerId:3,x:null,y:null,valueVisible:false,keyVisible:false});
const fixed=row('LINE','trace',{x:1234,y:582});
const rewrite=(delta={},attr={},locked=[])=>relocateChip({lockedLayers:new Set(locked),
 rows:[row('COMPONENT','top',{...part,...delta}),hidden,row('ATTR','tag',{...label,...attr}),fixed,'']},m);
test('turn around the chip origin without swapping silk layers or altering hidden attributes and tracks',()=>{
 const {candidate,edited}=rewrite();
 assert.deepEqual(edited.map(t=>[t.angle,t.to]),[[0,[500,500]],[270,[510,480]]]);
 assert.equal(candidate,[row('COMPONENT','top',{...part,x:500,y:500,angle:0}),hidden,
  row('ATTR','tag',{...label,x:510,y:480,angle:270}),fixed,''].join('\n'));
});
test('reject locked text, group membership, pin swaps, layer changes and duplicate identities',()=>{
 for(const d of [{locked:true},{pinSwap:true},{layerId:2},{x:250.1},{angle:0},{groupId:9},{attrs:{'Reuse Block':'abc'}}])
  assert.throws(()=>rewrite(d));
 for(const d of [{locked:true},{parentId:'unknown'},{layerId:6},{value:'U2'},{x:null},{angle:45}])assert.throws(()=>rewrite({},d));
 for(const l of [1,3,4])assert.throws(()=>rewrite({},{},[l]));
});
test('account for every short record and reject a large, unknown or missing unreported line',()=>{
 const tiny={id:'a',net:'S',a:[0,0],b:[.0354,0]},trace={id:'b'},via={id:'v',via:true};
 const b={shapes:[tiny,trace,via]},geo={lines:[['b']],diskOnly:['a']};
 const {board,omitted}=chipLengths(b,geo);
 assert.deepEqual(omitted,[{id:'a',net:'S',mil:.0354}]);
 assert.deepEqual(board.shapes,[trace,via]);assert.equal(b.shapes.length,3);
 for(const diskOnly of [[],['other'],['a','a'],['a','b']])assert.throws(()=>chipLengths(b,{...geo,diskOnly}));
 assert.throws(()=>chipLengths(b,{lines:[['b'],['x']],diskOnly:['a']}));
 tiny.b[0]=.1;assert.throws(()=>chipLengths(b,geo));
});
test('embed untrusted labels as escaped data in the offline report',()=>{
 const html=chipPage({request:{label:'</script><img src=x onerror=alert(1)>'},view:{}});
 assert.equal(html.match(/<\/script>/g).length,1);assert.ok(!html.includes('<img'));
});
