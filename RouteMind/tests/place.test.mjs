import {test} from 'node:test';
import assert from 'node:assert/strict';
import {placeRoute,verifyLayout} from '../skills/routemind/scripts/place.mjs';
import {review} from '../skills/routemind/scripts/review.mjs';
import {sha,parseBoard,compare} from '../skills/routemind/scripts/copper.mjs';
import {line} from '../examples/fixtures.mjs';
import {source,request,rules,pair} from '../examples/layout.mjs';
const run=(s=source,extra={},cfg=rules)=>placeRoute(s,cfg,{...request,sha256:sha(s),...extra},pair);
test('recover two overlapping placements and independently check the moved attributes and four nets',()=>{
  const {candidate,report}=run();
  assert.equal(report.status,'NEEDS_NATIVE_REVIEW');
  assert.deepEqual(report.faults,[{kind:'OVERLAP',ref:'R2',other:'R1'}]);
  assert.equal(report.moves.length,2);assert.equal(report.routing.nets.length,4);
  const layout=verifyLayout(source,request,pair,report,candidate);
  assert.equal(layout.moves.length,2);
  assert.equal(compare(source,candidate,report.rules,report.routing.nets).status,'HOLD');
  assert.throws(()=>review(source,report.rules,candidate),/review-layout/);
  assert.ok(review(source,report.rules,candidate,undefined,undefined,layout).includes('trialFeatures'));
  for(const m of layout.moves){
    const board=parseBoard(candidate);
    const label=board.rows.find(s=>s.includes('"id":"'+m.ref+'Designator"'));
    assert.ok(label.includes('"x":'+m.to[0]+',"y":'+(m.to[1]+13)));
  }
  const bad=structuredClone(report);bad.moves[0].to[1]+=5;
  assert.throws(()=>verifyLayout(source,request,pair,bad,candidate),/坐标/);
  const movedHeader=candidate.replace('"x":26,','"x":30,');
  assert.throws(()=>verifyLayout(source,request,pair,{...report,sha256:sha(movedHeader)},movedHeader),/变化/);
});
test('reject locked devices, locked labels, connected copper and incomplete authorizations',()=>{
  for(const s of [source.replace('"x":150,"y":95','"x":150,"y":95,"groupId":"group"'),
    source.replace('"locked":false','"locked":true'),source.replace('"origin":"CENTER_MIDDLE"','"origin":"RIGHT_BOTTOM"'),
    source+line('old','SIG',40,40,50,40)]){
    assert.notEqual(s,source);
    assert.equal(run(s).candidate,null);
  }
  assert.equal(run(source,{jobs:request.jobs.slice(1)}).candidate,null);
  assert.equal(run(source,{}, {...rules,protectNets:['CTRL']}).candidate,null);
  assert.throws(()=>run(source,{sha256:'stale'}),/指纹/);
});
test('component-only exclusion and impossible packing stop the group without partial output',()=>{
  const zone=JSON.stringify({type:'REGION',id:'keep'})+'||'+JSON.stringify({layerId:1,regionType:'PROHIBIT',
    prohibitType:['COMPONENT'],path:[['R',80,160,160,140,0,0]]})+'|';
  assert.match(run(source+zone).report.reason,/无可用位置/);
  for(const placement of [{areas:[[80,20,141,56]]},{areas:[[0,0,300,180]]},{gapMil:0},{reviewedAreas:false},
    {parts:[{ref:'R1',envelope:[-10,-10,10,10]}]}])
    assert.equal(run(source,{placement:{...request.placement,...placement}}).candidate,null);
});
