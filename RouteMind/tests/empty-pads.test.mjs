import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyPad,authorizePads,compareProbeNames,emptyPage} from '../skills/routemind/scripts/empty-pads.mjs';
import {mirrorDefinitions,checkMirrorDisk,compareFormats,compareElectrical,headerMirror} from '../skills/routemind/scripts/footprint-pages.mjs';
import {sha} from '../skills/routemind/scripts/copper.mjs';

const base={layerId:12,locked:false,netName:'',padType:'NORMAL',padOffsetX:0,padOffsetY:0,centerX:1,centerY:2,
 hole:{holeType:'ROUND',width:30,height:30},defaultPad:{padType:'ROUND',width:30,height:30},plated:false,num:'1'};
test('empty pads distinguish unplated holes, four plated slots and two independent NC positions',()=>{
 assert.equal(classifyPad([base],[],['1']),'npth');
 const slot={...base,plated:true,num:'G7',hole:{holeType:'SLOT',width:30,height:60},
  defaultPad:{padType:'OVAL',width:40,height:70}};
 const slots=Array.from({length:4},(_,centerX)=>({...slot,centerX}));
 assert.equal(classifyPad(slots,[],['G7']),'slots');
 assert.throws(()=>classifyPad(slots.slice(1),[],['G7']));
 assert.throws(()=>classifyPad(slots,[],['G1']));
 const a={...base,plated:true,num:'NC2'},b={...a,centerX:5};
 assert.equal(classifyPad([a,b],['NC1'],[]),'split');
 assert.throws(()=>classifyPad([a,a],['NC1'],[]));
 for(const patch of [{locked:true},{groupId:'c'},{padOffsetX:1},{partitionId:1},{netName:'VCC'},{plated:true},
  {netName:undefined},{plated:undefined},{defaultPad:{width:30,height:30,padType:'RECT'}},
  {layerId:1},{hole:null},{specialPad:[1]},{defaultPad:{width:40,height:30}}])
  assert.throws(()=>classifyPad([{...base,...patch}],[],['1']));
});
const split={fp:'x',kind:'split',refs:['J1'],items:[{lands:[{id:'left'},{id:'right'}]}]};
const slots={fp:'y',kind:'slots',refs:['A','B'],items:[]};
const view={sha256:'board',schematic:'sheet',groups:[split,slots]};
const change={fp:'x',kind:'split',refs:['J1'],nc1:'right'};
const pair={fp:'y',kind:'slots',refs:['A','B'],nc1:null};
const req={action:'repair-empty-pads',sha256:'board',schematic:'sheet',confirmPhysical:true,mirrorLocal:true,edits:[change,pair]};
test('selection binds every instance, source and hole to a specific opt-in',()=>{
 assert.deepEqual(authorizePads(view,req),req.edits);
 assert.deepEqual(authorizePads(view,{...req,edits:[pair]}),[pair]);
 for(const edits of [[],[pair,pair],[{...pair,refs:['A']}],[{...pair,fp:'z'}],
  ...['',undefined,'center',null].map(nc1=>[{...change,nc1}])])
  assert.throws(()=>authorizePads(view,{...req,edits}));
 for(const patch of [{confirmPhysical:false},{mirrorLocal:false},{sha256:'other'},{schematic:'new'},{bypass:true}])
  assert.throws(()=>authorizePads(view,{...req,...patch}));
 assert.ok(!emptyPage({...view,warning:'</script><img src=x>'}).includes('</script><img'));
});
test('probe changes allow only the two matching DIP rows per physical land',()=>{
 const row=(name,x,net='NET_55')=>[0,name,x,2,5,'DIP',net];
 const manifest=(...rows)=>({pins:{fields:['id','pin'],rows},components:['U1']});
 const a=row('U1_G7',1),b=row('U1_G7',4),c=row('U1_999',1);
 const src=manifest(a,[...a],b,[...b]),next=manifest(b,[...c],c,[...b]);
 const edits=[{ref:'U1',from:'G7',to:'',xy:[1,2]}];
 assert.equal(compareProbeNames(src,next,edits),2);
 for(const bad of [row('U1_999',3),row('U1_999',1,'NET_2'),row('U1_NC1',1)])
  assert.throws(()=>compareProbeNames(src,manifest(b,b,c,bad),edits));
 assert.throws(()=>compareProbeNames(src,next,[...edits,...edits]));
});
const pinError={type:'error',rule:'PIN2PAD',primitives:[]};
const floating=(...primitives)=>({type:'warn',rule:'CHECKFLOATPIN',primitives});
const other={type:'warn',rule:'OTHER',primitives:[]};
test('floating warnings may move between chunks but cannot be lost, added or reassigned',()=>{
 const a={sheet:'p',primitiveId:'a'},b={sheet:'q',primitiveId:'a'};
 const marks=[...Array(30).fill(a),b];
 const before=[pinError,floating(...marks.slice(0,30)),floating(b),other];
 const after=[other,floating(b,...marks.slice(0,29)),floating(a)];
 assert.deepEqual(compareElectrical(before,after,1),{errors:[1,0],warnings:3,floating:31});
 assert.throws(()=>compareElectrical(before,after,0));
 for(const bad of [[...after.slice(0,-1),floating(b)],[{...other,rule:'B'},...after.slice(1)],
  [other,floating(...marks)],after.slice(1),[...after,{...pinError,rule:'SHORT'}],
  [other,{...after[1],level:1},after[2]]])assert.throws(()=>compareElectrical(before,bad,1));
});
const old={h:{type:'PAD',id:'p'},v:{num:'9',locked:false}},next={num:'2',locked:false};
const mark={h:{type:'FILL',id:'m'},v:{layerId:50,x:1}};
const record=(h,v)=>JSON.stringify(h)+'||'+JSON.stringify(v)+'|';
const lines=(v,x=1)=>[record({type:'DOCHEAD'},{uuid:'f0',docType:'FOOTPRINT'}),
 record(old.h,v),record(mark.h,{...mark.v,x}),record({type:'NOTE'},{caption:'unchanged'})];
const sch={folder:'f',uuid:'u',pages:['A','B'].map(ref=>({name:ref,uuid:ref,parts:[{ref}]})),
 files:['A','B'].map(name=>({name,text:lines(old.v).join('\n')}))};
const edits=[{fp:'f0',refs:['A','B'],changes:[{old,next}]}];
test('only agreed fields in every referenced local footprint are rewritten',()=>{
 const r=mirrorDefinitions(sch,edits);
 assert.deepEqual(r.pages,['A','B']);
 for(const f of r.next.files)assert.equal(f.text,lines(next).join('\n'));
 assert.equal(sch.files[0].text,lines(old.v).join('\n'));
 checkMirrorDisk(r.next,structuredClone(r.next));
 assert.throws(()=>checkMirrorDisk(r.next,{...r.next,files:sch.files}));
 for(const text of ['',lines({...old.v,locked:true}).join('\n'),lines({num:'3'}).join('\n'),
  lines(old.v).concat(lines(old.v)).join('\n')])
  assert.throws(()=>mirrorDefinitions({...sch,files:[sch.files[0],{name:'B',text}]},edits));
 assert.throws(()=>mirrorDefinitions(sch,[{...edits[0],refs:['A']}]));
});
test('header mirror binds the two local primitives and rejects an incomplete move',()=>{
 const plan={preview:{fp:'f0',items:[{ref:'A'},{ref:'B'}],local:'p'},inspection:{proof:{state:{b:{rows:lines(old.v)}}}}};
 const r=headerMirror(sch,{...plan,candidate:lines(next,4).join('\n')});
 assert.deepEqual(r.approval,{digest:r.next.digest,pages:['A','B']});
 assert.equal(r.next.files[1].text,lines(next,4).join('\n'));
 assert.throws(()=>headerMirror(sch,{...plan,candidate:lines(next).join('\n')}));
});
test('format comparison tracks every finding across byte offsets and binds files by content',()=>{
 const r=mirrorDefinitions(sch,edits);
 const report=(doc,offset)=>Object.fromEntries(doc.files.map(f=>[f.name,{hash:sha(f.text),bytes:Buffer.byteLength(f.text),
  problems:[{severity:'error',code:'PRE',offset,id:f.name},{severity:'info',code:'I'}],
  summary:{error:1,warning:0,info:1}}]));
 const a=report(sch,2),z=report(r.next,3);
 const verify=t=>compareFormats(a,t,sch,r.next,r.pages);
 assert.deepEqual(verify(z),{pages:2,existing:2});
 assert.throws(()=>verify(a));
 for(const f of [t=>t.A.problems.pop(),t=>t.B.problems[0].id='A',t=>t.B.bytes++,t=>t.A.summary.warning++,t=>delete t.B]){
  const t=structuredClone(z);f(t);assert.throws(()=>verify(t));
 }
});
