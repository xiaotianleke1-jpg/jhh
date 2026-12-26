import {test} from 'node:test';
import assert from 'node:assert/strict';
import {route} from '../skills/routemind/scripts/route.mjs';
import {parseBoard,audit,compare,topology,sha,propose} from '../skills/routemind/scripts/copper.mjs';
import {board,line,via} from '../examples/fixtures.mjs';
const left=line('L','SIG',0,40,20,40),right=layerId=>line('R','SIG',140,40,160,40,{layerId});
const wall=line('BLOCK','GND',80,0,80,80,{locked:true});
const rules={clearanceMil:4,minRingMil:3,checkNets:['SIG']};
const stack={layers:[1,2],diameterMil:14,holeMil:6,maxVias:2,penaltyMil:25};
const run=(text,via=stack,overrides={})=>route(text,{...rules,...overrides},{sha256:sha(text),reviewedWindow:true,
  connections:[{from:['L','b'],to:['R','a'],bounds:[0,0,160,80],stepMil:5,via:via??undefined}]});
const blocked=board([left,right(1),wall]);

test('existing via expansion requires opt-in, exact dimensions and intact drill and location',()=>{
  const t=board([via('old','SIG',40,40)]);
  const opts={clearanceMil:2,minRingMil:3,maxRepairViaMil:10};
  const expand=(s,o=opts)=>propose(s,o,{sha256:sha(s),id:'old',kind:'VIA_RING'});
  assert.throws(()=>expand(t,rules),/maxRepairViaMil/);
  assert.throws(()=>expand(t,{...opts,maxRepairViaMil:9}),/maxRepairViaMil/);
  assert.throws(()=>expand(t,{...opts,protectNets:['SIG']}),/保护/);
  assert.throws(()=>expand(board([via('old','SIG',40,40,{locked:true})])),/锁定/);
  assert.throws(()=>expand(board([via('old','SIG',40,40),line('bar','GND',0,48.5,80,48.5)])),/间距/);
  const {candidate}=expand(t);
  assert.equal(candidate,board([via('old','SIG',40,40,{viaDiameter:10})]));
  assert.equal(compare(t,candidate,opts,['SIG']).status,'NEEDS_NATIVE_REVIEW');
  for(const mods of [{centerX:41},{holeDiameter:3},{viaDiameter:11}]){
    const wrong=board([via('old','SIG',40,40,{viaDiameter:10,...mods})]);
    assert.equal(compare(t,wrong,opts,['SIG']).scopeIntact,false);
  }
});

test('two through vias bypass a wall without changing pre-existing copper',()=>{
  assert.equal(run(blocked,null).candidate,null);
  assert.equal(run(blocked,{...stack,maxVias:1}).candidate,null);
  const {candidate,report}=run(blocked);
  assert.equal(report.status,'NEEDS_NATIVE_REVIEW');
  const before=parseBoard(blocked),after=parseBoard(candidate);
  assert.deepEqual(report.traces[0].layers,[1,2,1]);
  assert.equal(report.traces[0].vias.length,2);
  assert.equal(report.traces[0].cost,170);
  assert.equal(audit(after,rules).vias,2);
  assert.equal(topology(after,'SIG').parts,1);
  assert.deepEqual(audit(after,rules).counts,{});
  for(const s of before.shapes)assert.equal(before.rows[s.index],after.rows[after.items.get(s.id).index]);
  assert.equal(run(board([left,right(1)])).report.traces[0].vias.length,0);
});

test('different layers require explicit stack and an actual, centered via',()=>{
  const t=board([left,right(2)]);
  assert.equal(run(t,null).candidate,null);
  const {candidate,report}=run(t,{...stack,maxVias:1});
  assert.equal(report.traces[0].vias.length,1);
  const missing=candidate.split('\n').filter(r=>!r.includes('"type":"VIA"')).join('\n');
  assert.equal(compare(t,missing,{clearanceMil:4},['SIG']).status,'HOLD');
  assert.equal(compare(t,t+via('unused','SIG',40,55),{clearanceMil:4},['SIG']).status,'HOLD');
  assert.equal(topology(parseBoard(missing),'SIG').parts,2);
});

test('unknown layers, locks, undersized rings, unsupported rules and bad budgets fail closed',()=>{
  for(const opts of [{maxVias:0},{maxVias:1.1},{penaltyMil:0},{holeMil:12,minRingMil:1},
    {layers:[1,16]},{layers:[1,1]},{holeMil:-1},{minRingMil:0},{ruleName:'blind'}]){
    assert.equal(run(blocked,{...stack,...opts}).candidate,null);
  }
  assert.equal(run(blocked.replace('"use":true','"use":true,"locked":true')).candidate,null);
  assert.equal(run(blocked,stack,{minRingMil:5}).candidate,null);
  assert.equal(run(blocked,stack,{protectNets:['SIG']}).candidate,null);
  assert.equal(run(blocked,stack,{minRingMil:0}).candidate,null);
  assert.ok(run(blocked,{...stack,minRingMil:4},{minRingMil:0}).candidate);
});

test('via keepout and tracks on an unselected interior layer veto drilling',()=>{
  const extra='{"type":"LAYER","id":"L15"}||{"layerId":15,"layerType":"SIGNAL","use":true}|\n';
  const noHoles='{"type":"REGION","id":"r"}||{"regionType":"PROHIBIT","layerId":15,"prohibitType":["VIA"],"path":[["CIRCLE",80,40,100]]}|';
  assert.equal(run(blocked+extra+noHoles).candidate,null);
  const under=blocked+extra+line('shield','GND',0,40,160,40,{layerId:15,width:80});
  assert.equal(run(under).candidate,null);
  const t=blocked+extra+line('bar','GND',60,0,60,80,{layerId:15,width:10});
  const {report}=run(t);
  assert.equal(report.status,'NEEDS_NATIVE_REVIEW');
  for(const v of report.traces[0].vias)assert.ok(Math.abs(v.at[0]-60)>=16);
});

test('off-grid endpoint kept exact, every segment axial or diagonal',()=>{
  const t=board([left,line('R','SIG',139.521,48.125,160,48.125,{layerId:2})]);
  const trace=run(t).report.traces[0];
  assert.deepEqual(trace.path.at(-1),[139.521,48.125]);
  for(let i=1;i<trace.path.length;i++){
    const [x,y]=trace.path[i].map((v,j)=>Math.abs(v-trace.path[i-1][j]));
    assert.ok(x===0||y===0||Math.abs(x-y)<1e-7);
  }
});
