import {test} from 'node:test';
import assert from 'node:assert/strict';
import {heal} from '../skills/routemind/scripts/heal.mjs';
import {lengths} from '../skills/routemind/scripts/length.mjs';
import {parseBoard,sha,topology} from '../skills/routemind/scripts/copper.mjs';
import {board,line,via} from '../examples/fixtures.mjs';
import * as mixed from '../examples/mixed.mjs';
const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|';
const fp=[row('DOCHEAD','fp',{docType:'FOOTPRINT',uuid:'fp'}),...['1','2'].map((num,i)=>row('PAD','p'+num,
  {layerId:1,num,centerX:10+i*100,centerY:40,defaultPad:{padType:'RECT',width:10,height:8}}))].join('\n')+'\n';
const fields={Device:'IC',Designator:'U1',Footprint:'fp'};
const attrs={'Unique ID':'uid','Channel ID':'$1'};
const data=parts=>fp+board([row('COMPONENT','chip',{layerId:1,x:0,y:0,attrs}),
  ...Object.entries(fields).map(([key,value])=>row('ATTR',key,{key,value,parentId:'chip'})),
  ...['1','2'].map(n=>row('PAD_NET',JSON.stringify(['PAD_NET','chip',n,'p'+n]),{padNet:'SIG'})),...parts]);
const netlist={projectId:'p',version:'2.0.0',components:{uid:{props:{...fields,...attrs},
  pinInfoMap:{1:{number:'1',net:'SIG'},2:{number:'2',net:'SIG'}}}}};
const pair={ok:true,value:{project:'p',pageCount:1,pageUuid:'page',pcbUuid:'fixture',schematic:netlist,pcb:netlist}};
const job={net:'SIG',widthMil:4,via:{layers:[1,2],diameterMil:10,holeMil:4,minRingMil:2,maxVias:2,penaltyMil:30}};
const run=(src,opt={},rules={})=>heal(src,{clearanceMil:3,...rules},
  {sha256:sha(src),reviewedWindow:true,bounds:[0,0,130,90],stepsMil:[4,2],jobs:[job],...opt},pair);
const left=line('a','SIG',10,40,30,40),right=line('b','SIG',110,40,90,40);
test('partial consent reports the other open net and never rewrites an unselected trace',()=>{
  const {source,rules,request,pair}=mixed;
  const partial=heal(source,rules,{...request,monitorNets:['SIG','CTRL'],jobs:request.jobs.slice(0,1)},pair);
  assert.deepEqual(partial.report.outstanding.map(i=>i.net),['CTRL']);
  assert.ok(partial.candidate.includes(line('c','CTRL',20,100,40,100)));
  assert.equal(heal(source,rules,request,pair).candidate,null);
  const full=heal(source,rules,{...request,allowRebuild:['CTRL']},pair);
  assert.deepEqual(full.report.removed,['c']);
  assert.deepEqual(full.report.after,{});
  const wrong=structuredClone(pair);wrong.value.schematic.components.demo.pinInfoMap['1'].net='GND';
  assert.throws(()=>heal(source,rules,request,wrong),/不一致/);
});
test('preserve stubs, bridge between previously stranded via centres only on their unused layer',()=>{
  for(const holes of [[],[via('v','SIG',30,40),via('w','SIG',90,40)]]){
    const src=data([left,right,...holes]);
    const {candidate,report}=run(src);
    assert.equal(report.status,'NEEDS_NATIVE_REVIEW',report.reason);
    assert.equal(report.bridges[0].layer,holes.length?2:1);
    assert.equal(report.removed.length,0);
    assert.equal(report.added.length,1);
    for(const item of [left,right,...holes])assert.ok(candidate.includes(item));
    assert.equal(topology(parseBoard(candidate),'SIG').parts,1);
    assert.equal(run(candidate).candidate,null);
  }
});
test('a single broken stub requires explicit whole-net consent and cannot affect a locked adjacent line',()=>{
  const other=line('unrelated','GND',10,10,110,10,{locked:true});
  const src=data([left,other]),plan=run(src);
  assert.equal(plan.candidate,null);
  assert.deepEqual(plan.report.needed,['SIG']);
  const approved={allowRebuild:['SIG']},result=run(src,approved);
  assert.equal(result.report.status,'NEEDS_NATIVE_REVIEW',result.report.reason);
  assert.deepEqual(result.report.removed,['a']);
  assert.ok(result.candidate.includes(other));
  assert.throws(()=>run(src,{allowRebuild:['GND']}),/范围/);
  assert.throws(()=>run(src,{sha256:'stale'}),/指纹/);
  for(const change of [{locked:true},{groupId:'group'},{width:6}]){
    assert.equal(run(data([line('a','SIG',10,40,30,40,change)]),approved).candidate,null);
  }
  assert.equal(run(src,approved,{protectNets:['SIG']}).candidate,null);
  assert.equal(run(src,{...approved,bounds:[10,0,125,80]}).candidate,null);
});
test('automatically retain an embedded through via and derive the layer only for a unique departure',()=>{
  const hole=via('escape','SIG',10,40),trace=line('inner','SIG',10,40,30,40,{layerId:2});
  const req={allowRebuild:['SIG']};
  const result=run(data([hole,trace]),req);
  assert.equal(result.report.status,'NEEDS_NATIVE_REVIEW',result.report.reason);
  assert.deepEqual(result.report.plans[0].escape,{id:'escape',pin:'U1.1',layer:2});
  assert.ok(result.candidate.includes(hole));
  assert.equal(run(data([hole]),req).candidate,null);
});
test('measure union of overlapping round, rectangular and oval pads without counting foreign layers or nets',()=>{
  const pad=(id,x,type,width,height,layerId=1,netName='SIG',padAngle=0)=>row('PAD',id,{num:id,centerX:x,centerY:0,layerId,netName,
    padAngle,defaultPad:{padType:type,width,height}});
  const b=parseBoard(board([line('s','SIG',0,0,100,0),pad('p',10,'ELLIPSE',20,20),pad('r',20,'RECT',20,10),
    pad('o',50,'OVAL',20,8),pad('x',72,'RECT',18,8,1,'SIG',90),pad('a',90,'RECT',10,10,2),pad('b',90,'OVAL',10,6,1,'GND')]));
  const stats=lengths(b).get('s');
  assert.equal(stats.length,100);
  assert.ok(Math.abs(stats.outside-42)<1e-6);
});
