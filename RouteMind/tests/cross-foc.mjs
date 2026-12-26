// Deliberately remove two vias and their four attached tracks, in memory only.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {parseBoard,sha,audit,topology,lineDistance,compare} from '../skills/routemind/scripts/copper.mjs';
import {repair} from '../skills/routemind/scripts/repair.mjs';
import {route,suggest} from '../skills/routemind/scripts/route.mjs';
import {review} from '../skills/routemind/scripts/review.mjs';

const source=readFileSync(process.argv[2],'utf8'),out=process.argv[3];
const before=parseBoard(source);
assert.equal(before.digest,'99a14067462a28cfc9f0ff59a5f963504896e97e383977be589ba01b4a3b8994');
const ids=['9c062a668961f296','d2959e95f2ebb839','0de9fe0812d054c5','20e42f3f31d7b2b2','e58c79b390feaccd','1d03bf53da2baee2'];
const cut=new Set(ids.map(id=>before.items.get(id).index));
const damaged=before.rows.filter((_,i)=>!cut.has(i)).join('\n');
if(process.argv[4]){
  assert.ok(process.argv[4].endsWith('injected.epcb2'));
  writeFileSync(process.argv[4],damaged,{flag:'wx'});
}
const nets=['BOOT0','USART2_RX'],rules={clearanceMil:6,checkNets:nets};
const strict={...rules,minRingMil:3,maxRepairViaMil:14};
const sample=parseBoard(damaged);
assert.deepEqual(audit(before,rules).counts,{});
assert.deepEqual(audit(sample,rules).counts,{OPEN_HINT:2});
const request={sha256:sha(damaged),reviewedWindow:true,fallbackStepsMil:[3],connections:nets.map((net,i)=>({
  net,bounds:[975,880,1730,1250],stepMil:4,
  via:{layers:i?[16,2]:[16,1],maxVias:1,diameterMil:17.7165,holeMil:7.874,minRingMil:3,penaltyMil:40}
}))};
const suggestions=suggest(damaged,rules,nets);
assert.equal(suggestions.suggestions.length,2);
const {candidate,report}=route(damaged,rules,request);
assert.equal(report.status,'NEEDS_NATIVE_REVIEW',JSON.stringify(report.attempts));
assert.deepEqual(report.stepMil,[3,3]);
assert.ok(report.attempts.some(x=>x.steps[0]===4&&x.reason));
const next=parseBoard(candidate);
assert.deepEqual(audit(next,rules).counts,{});
assert.equal(report.traces.length,2);
for(const t of report.traces){
  assert.equal(t.vias.length,1);
  const a=suggestions.suggestions.find(x=>x.net===t.net);
  assert.deepEqual(t.path[0],a.a);
  assert.deepEqual(t.path.at(-1),a.b);
  assert.equal(t.layers[0],a.layer);
  assert.equal(t.layers.at(-1),a.toLayer);
  assert.equal(topology(next,t.net).parts,1);
}
const newHoles=report.changed.map(k=>next.items.get(k)).filter(o=>o.via);
assert.equal(newHoles.length,2);
for(const v of newHoles){
  assert.ok((2*v.r-v.value.holeDiameter)/2>=3);
  for(const s of next.shapes.filter(s=>s.net!==v.net))
    assert.ok(lineDistance(v.a,v.a,s.a,s.b)-s.r-v.r>=rules.clearanceMil-1e-7);
}
for(const [id,s] of sample.items)assert.equal(next.rows[next.items.get(id).index],sample.rows[s.index]);
const oldRing=audit(before,strict).issues;
assert.equal(oldRing.length,4);
assert.deepEqual(audit(next,strict).issues,oldRing);
const held=route(damaged,strict,request);
assert.equal(held.report.status,'HOLD');
assert.equal(held.candidate,null);
const scope=['HALL_U_3V','PWM_WL','PWM_VH'];
const trial=repair(source,strict,{sha256:before.digest,nets:scope,stepMil:1,maxShiftMil:1});
assert.equal(trial.report.status,'HOLD');
assert.equal(trial.candidate,null);
assert.equal(trial.report.steps.length,3);
assert.deepEqual(trial.report.after,{VIA_RING:1});
for(const s of trial.report.steps)assert.deepEqual(s.change.edits,{viaDiameter:13.874});
const risk=oldRing.find(f=>f.blockingPad==='U720.6');
assert.ok(risk.beforeMil>0&&risk.afterMil<0);
const unsafe=before.rows.slice(),i=before.items.get(risk.id).index;
unsafe[i]=unsafe[i].replace('"viaDiameter":13.7795','"viaDiameter":13.874');
assert.notEqual(unsafe[i],before.rows[i]);
assert.equal(compare(source,unsafe.join('\n'),strict,scope).scopeIntact,false);
assert.equal(sha(readFileSync(process.argv[2])),before.digest);
if(out){
  assert.ok(out.endsWith('.candidate.epcb2'));
  writeFileSync(out,candidate,{flag:'wx'});
  writeFileSync(out+'.html',review(damaged,strict,candidate).replace('走线复核</b>','FOC840 · 模拟规则</b>'),{flag:'wx'});
  writeFileSync(out+'.json',JSON.stringify({rules,strict,request,suggestions,report,wholeBoardCheck:held.report,oldRing,ringTrial:trial.report},null,2),{flag:'wx'});
}
console.log(JSON.stringify({crossings:report.traces.map(t=>({net:t.net,layers:t.layers,length:t.lengthMil})),
  wholeBoard3mil:held.report.status,oldRingWarnings:oldRing.length,addedRingWarnings:0,
  simulatedExpansions:trial.report.steps.length,blockedBy:risk.blockingPad}));
