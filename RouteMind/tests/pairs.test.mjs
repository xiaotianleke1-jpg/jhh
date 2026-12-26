import {test} from 'node:test';
import assert from 'node:assert/strict';
import {board,line,via} from '../examples/fixtures.mjs';
import {parseBoard,sha,protectedRoute} from '../skills/routemind/scripts/copper.mjs';
import {pairScan} from '../skills/routemind/scripts/pairs.mjs';
import {pairReview} from '../skills/routemind/scripts/pair-review.mjs';
import {tunePairs} from '../skills/routemind/scripts/pair-tune.mjs';
const row=(type,id,value)=>JSON.stringify({type,id})+'||'+JSON.stringify(value)+'|';
const pad=(num,netName,x,y)=>row('PAD',num,{num,layerId:1,netName,centerX:x,centerY:y,defaultPad:{padType:'RECT',width:6,height:6,radius:0}});
const pair=row('DIFFERENTIAL_PAIR','["DIFFERENTIAL_PAIR","P1"]',{positiveNet:'SIG',negativeNet:'GND'});
const sample=(other=[],props={})=>board([pair,pad('1','SIG',0,0),pad('2','SIG',60,60),pad('3','GND',0,-10),pad('4','GND',113,-10),
  line('a','SIG',20,0,50,0),line('b','SIG',50,0,60,10,props),line('c','SIG',60,10,60,40),
  line('left','SIG',0,0,20,0),line('up','SIG',60,40,60,60),line('d','GND',0,-10,113,-10),...other]);
const source=sample();
const host={ok:true,value:{action:'inspect',target:{uuid:'fixture',documentType:3},before:{passed:false,active:'active',ratlines:[],details:[
  {name:'Differential Pair Error',list:[{list:[{objs:['SIG','GND'],explanation:{param:{type:'DifferentPairLengthError'},errData:{
    net_P:'SIG',net_N:'GND',toleranceUnit:'mil',toleranceScope:0,unableComputeDelay:false,value_P:10+Math.SQRT2,value_N:11.3
  }}}]}]}]}}};
function tune(text=source,req={},probe=host){
  return tunePairs(text,probe,{sha256:sha(text),names:['P1'],acceptDeleted:0,acceptIgnored:0,clearanceMil:4,maxStepMil:4,...req});
}
test('declared pairs stay protected and compare track edges, widths, skew and merged projections',()=>{
  const b=parseBoard(source);
  assert.ok(protectedRoute(b,b.shapes[0],{protectNets:[]}));
  const p=pairScan(b,{name:'P1',minGapMil:6,maxGapMil:7,maxSkewMil:1,minWidthMil:5,maxUnpairedMil:61}).pairs[0];
  assert.equal(p.nearest.gapMil,6);assert.deepEqual(p.issues,['WIDTH','UNPAIRED','SKEW']);
  assert.equal(p.legs[1].unpairedMil,63);
  const split=parseBoard(board([pair,line('a','SIG',0,0,100,0),line('b','GND',0,10,50,10),line('c','GND',100,10,30,10)]));
  assert.equal(pairScan(split,{minGapMil:5,maxGapMil:7}).pairs[0].legs[0].unpairedMil,0);
  assert.throws(()=>pairScan(b,{maxGapMil:5}));assert.throws(()=>pairScan(b,{name:'missing'}));
  assert.throws(()=>pairScan(b,{maxViaDifference:-1}));
});
test('metadata polarity conflicts, via contact, disjoint layers and unsafe labels',()=>{
  const conflict=parseBoard(board([pair,line('a','SIG',0,0,40,0)],{differentialName:'P1',isPositiveNet:false}));
  assert.equal(pairScan(conflict).counts.PAIR_POLARITY,1);
  const p=pairScan(parseBoard(sample([via('v','SIG',0,-10)])),{maxViaDifference:0});
  assert.equal(p.counts.CONTACT,1);assert.equal(p.counts.VIA_COUNT,1);
  const b=parseBoard(board([pair,line('a','SIG',0,0,50,0),line('b','GND',0,0,50,0,{layerId:2})]));
  assert.equal(pairScan(b).counts.CONTACT,undefined);
  const html=parseBoard(source.replace('P1','</script><script>'));
  assert.ok(!pairReview(html,pairScan(html)).includes('</script><script>'));
});
test('only 3 segments change, outer endpoints and pair minimum clearance survive tuning',()=>{
  const {candidate,report}=tune();
  assert.equal(report.status,'HOLD');assert.equal(report.edits[0].after,0);
  const b=parseBoard(candidate),orig=parseBoard(source);
  assert.equal(b.rows.filter((r,i)=>orig.rows[i]!==r).length,3);
  assert.equal(pairScan(b).pairs[0].nearest.gapMil,6);
  assert.deepEqual(b.shapes[0].a,[20,0]);assert.deepEqual(b.shapes[2].b,[60,40]);
  assert.equal(candidate,tune().candidate);
});
test('stale probes, unauthorized scope, locked copper and unequal-length groups stop repair',()=>{
  for(const req of [{sha256:'bad'},{acceptDeleted:1},{maxStepMil:1},{names:['P1','P1']},{clearanceMil:7}])
    assert.throws(()=>tune(source,req));
  for(const props of [{locked:true},{partitionId:'u'},{groupId:1}])assert.throws(()=>tune(sample([],props)));
  assert.throws(()=>tune(sample([row('EQL_NET_GRP','X',{nets:['SIG']})])));
  for(const change of [h=>h.target.uuid='bad',h=>h.before.ratlines.push(1),h=>h.before.details=[],
    h=>h.before.details[0].list[0].list[0].explanation.errData.value_N=12]){
    const probe=structuredClone(host);change(probe.value);assert.throws(()=>tune(source,{},probe));
  }
});
