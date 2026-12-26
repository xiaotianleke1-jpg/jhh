import {test} from 'node:test';
import assert from 'node:assert/strict';
import {audit,parseBoard,propose,sha,validateRules} from '../skills/routemind/scripts/copper.mjs';
import {repair} from '../skills/routemind/scripts/repair.mjs';
import {jam,rules,line,via,board,narrow,gap} from '../examples/fixtures.mjs';

const scope=t=>({sha256:sha(t),nets:['SIG'],stepMil:1,maxShiftMil:15});
const scan=(t,r)=>audit(parseBoard(t),r);
const matchGroups=[{nets:['SIG','GND'],maxSkewMil:4}];
const returnVia=[{nets:['SIG'],reference:'GND',maxDistanceMil:30}];

test('length hints use straight copper, mark missing data and protect both members',()=>{
  const t=board([line('a','SIG',0,0,12,16),line('b','GND',0,60,15,60)]);
  const r=scan(t,{matchGroups});
  assert.equal(r.issues[0].kind,'LENGTH_HINT');
  assert.deepEqual(r.measurements[0].traceMil,[20,15]);
  assert.equal(scan(gap,{matchGroups}).issues[0].kind,'NO_TRACE_DATA');
  assert.equal(repair(narrow,{...rules,matchGroups},scope(narrow)).candidate,null);
  for(const bad of [{matchGroups:[{nets:['A','A'],maxSkewMil:2}]},{returnVia:[{nets:['A'],reference:'A',maxDistanceMil:4}]},{minWidthMil:null}])
    assert.throws(()=>validateRules(bad));
});
test('reference via lookup handles no reference, nearest and inclusive threshold',()=>{
  const t=board([via('v','SIG',0,0)]);
  assert.equal(scan(t,{returnVia}).issues[0].distanceMil,null);
  const far=t+via('f','GND',80,0)+'\n'+via('near','GND',40,0)+'\n';
  assert.equal(scan(far,{returnVia}).issues[0].nearestId,'near');
  assert.deepEqual(scan(far+via('ok','GND',18,24),{returnVia}).counts,{});
});
test('lock and separate group records block even when NET has no group field',()=>{
  for(const text of [
    narrow.replace('"use":true','"use":true,"locked":true'),
    narrow+'{"type":"DIFFERENTIAL_PAIR"}||{"positiveNet":"SIG","negativeNet":"GND"}|',
    narrow+'{"type":"EQL_NET_GRP"}||{"nets":["SIG"]}|'
  ]){
    assert.throws(()=>propose(text,rules,{kind:'THIN',id:'n',sha256:sha(text)}),/保护/);
    assert.equal(repair(text,rules,scope(text)).candidate,null);
  }
});
test('local planner discovers the chain and widens another segment after re-reading',()=>{
  const t=jam+line('thin','SIG',200,0,250,0,{width:1});
  const {candidate,report}=repair(t,rules,scope(t));
  assert.equal(report.steps.length,2);
  assert.deepEqual(report.steps[0].request.ids,['a','b','c']);
  assert.equal(report.steps[1].request.sha256,report.steps[0].change.sha256);
  assert.equal(report.sha256,sha(candidate));
  assert.deepEqual(scan(candidate,rules).counts,{});
  const partial=repair(t,rules,{...scope(t),maxSteps:1});
  assert.equal(partial.candidate,null);
  assert.equal(partial.report.limitReached,true);
});
test('no automatic gap closure, stale data, protected nets or branch moves',()=>{
  for(const t of [gap,jam+via('fork','SIG',20,20)])assert.equal(repair(t,rules,scope(t)).candidate,null);
  assert.equal(repair(jam,rules,{...scope(jam),nets:['GND']}).candidate,null);
  assert.throws(()=>repair(gap,rules,scope(jam)),/指纹/);
  assert.throws(()=>repair(jam,rules,{...scope(jam),maxSteps:99}));
});
