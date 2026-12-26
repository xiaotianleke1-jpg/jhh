import {test} from 'node:test';
import assert from 'node:assert/strict';
import {board,line,via} from '../examples/fixtures.mjs';
import {audit,parseBoard,sha,topology} from '../skills/routemind/scripts/copper.mjs';
import {routePads} from '../skills/routemind/scripts/pads.mjs';
const row=(type,id,v)=>JSON.stringify({type,id,ticket:1})+'||'+JSON.stringify(v)+'|';
const pin=(num,x,y,netName='SIG',layerId=1)=>row('PAD',num,{num,layerId,netName,centerX:x,centerY:y,
  defaultPad:{padType:'RECT',width:12,height:8,radius:0}});
const pins=[pin('U1.1',10,20),pin('U2.1',70,20),pin('U3.1',70,70)];
const src=board(pins),cfg={clearanceMil:3,checkNets:['SIG'],expectedPads:{'U1.1':'SIG','U2.1':'SIG','U3.1':'SIG'}};
const sig={net:'SIG',widthMil:4};
const req=(text,opts={})=>({sha256:sha(text),reviewedWindow:true,bounds:[0,0,110,100],stepsMil:[5,2],jobs:[sig],...opts});
const run=(text,opts={},rules=cfg)=>routePads(text,rules,req(text,opts));
test('three bare pads join in two links without old stubs',()=>{
  assert.deepEqual(audit(parseBoard(src),cfg).counts,{UNROUTED:1});
  const {candidate,report}=run(src);
  assert.equal(report.status,'NEEDS_NATIVE_REVIEW',JSON.stringify(report));
  assert.equal(report.traces.length,2);
  assert.equal(report.lengthMil,110);
  assert.equal(topology(parseBoard(candidate),'SIG').parts,1);
  assert.deepEqual(audit(parseBoard(candidate),cfg).issues,[]);
  assert.equal(run(candidate).candidate,null);
});
test('refuse changed input, missing or wrong pin evidence, protection and existing copper',()=>{
  assert.throws(()=>run(src,{sha256:'stale'}),/指纹/);
  assert.throws(()=>run(src,{reviewedWindow:false}),/确认/);
  for(const extra of [{expectedPads:{'U1.1':'SIG'}},{expectedPads:{'U1.1':'GND'}},{protectNets:['SIG']}])
    assert.equal(run(src,{}, {...cfg,...extra}).candidate,null);
  for(const item of [line('old','SIG',10,20,19,20),via('old','SIG',10,20)])
    assert.equal(run(board([...pins,item])).candidate,null);
  assert.equal(run(board(pins,{differentialName:'D'})).candidate,null);
});
test('blocked second net cannot produce a partially routed board',()=>{
  const text=board([...pins,pin('P1',10,88,'GND'),pin('P2',170,88,'GND')]);
  const r=run(text,{jobs:[sig,{net:'GND',widthMil:4}]},{...cfg,expectedPads:{...cfg.expectedPads,P1:'GND',P2:'GND'}});
  assert.equal(r.candidate,null);
  assert.equal(r.report.rounds[0].results.length,1);
  assert.equal(r.report.rounds[0].failed,'GND');
});
test('independent mm calibration and explicit via radius selector',()=>{
  const rule=(k,name,ctx)=>row('RULE',JSON.stringify(['RULE',k,name]),{ruleState:name==='special'?'CUSTOM':'DEFAULT',ruleContext:ctx});
  const text=board([...pins,rule('TRACK','T',{track:{isOpen:true,content:[{layerId:1,stroMin:4,stroDef:5,stroMax:10}]}}),
    rule('RADIUS','R',{minRadius:10,maxRadius:12,minInner:6,maxInner:7}),
    rule('RADIUS','special',{minRadius:7,maxRadius:8,minInner:3.5,maxInner:4}),
    row('RULE_SELECTOR',JSON.stringify(['RULE_SELECTOR',['NET','SIG']]),{ruleKeyValue:{RADIUS:'special'}})]);
  const trackPhysics={T:{name:'T',unit:'mm',isDefault:true,strokeValue:{1:{min:.1016,default:.127,max:.254}}}};
  const via={layers:[1,2],diameterMil:14,holeMil:8,maxVias:2,penaltyMil:40,minRingMil:3};
  const opts={trackPhysics,jobs:[{...sig,via}]};
  assert.match(run(text).report.reason,/毫米/);
  assert.equal(run(text,opts).report.sizing[0].viaRule,'special');
  assert.equal(run(text,opts).report.status,'NEEDS_NATIVE_REVIEW');
  assert.match(run(text,{...opts,jobs:[{...sig,widthMil:3}]}).report.reason,/线宽超出/);
  assert.match(run(text,{...opts,jobs:[{...sig,via:{...via,diameterMil:20}}]}).report.reason,/不满足 special/);
  trackPhysics.T.strokeValue[1].max=.28;
  assert.match(run(text,opts).report.reason,/单位/);
});
