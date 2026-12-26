// Inject a logical net assignment error without changing geometry.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {audit,parseBoard,sha} from '../skills/routemind/scripts/copper.mjs';
import {repair} from '../skills/routemind/scripts/repair.mjs';
import {route} from '../skills/routemind/scripts/route.mjs';
import {review} from '../skills/routemind/scripts/review.mjs';
const source=readFileSync(process.argv[2],'utf8'),out=process.argv[3];
const original=parseBoard(source);
assert.equal(original.digest,'99a14067462a28cfc9f0ff59a5f963504896e97e383977be589ba01b4a3b8994');
const corrupted=source.replaceAll('"padNet":"BOOT0"','"padNet":"USART2_RX"')
  .replaceAll('"netName":"BOOT0"','"netName":"USART2_RX"');
// Explicit fixture truth from the intact version. No schematic sign-off implied.
const expectedPads={'R700.1':'BOOT0','U700.46':'BOOT0','U700.11':'USART2_RX','R751.2':'USART2_RX','R752.2':'USART2_RX'};
const rules={clearanceMil:2,expectedPads},bad=parseBoard(corrupted);
assert.deepEqual(audit(original,rules).counts,{});
const baseline=audit(bad,{clearanceMil:2}),scan=audit(bad,rules);
assert.deepEqual(baseline.counts,{});
assert.deepEqual(scan.counts,{PIN_NET:2});
assert.deepEqual(scan.issues.map(f=>f.label).sort(),['R700.1','U700.46']);
const sha256=sha(corrupted);
const rep=repair(corrupted,rules,{sha256,nets:['USART2_RX'],stepMil:1,maxShiftMil:1});
const run=route(corrupted,rules,{sha256,reviewedWindow:true,
  connections:[{net:'USART2_RX',bounds:[975,880,1730,1250],stepMil:4}]});
for(const r of [rep,run]){
  assert.equal(r.candidate,null);
  assert.equal(r.report.status,'HOLD');
  assert.deepEqual(r.report.conflicts,scan.issues);
}
assert.equal(rep.report.trials,0);
assert.equal(run.report.attempts.length,0);
assert.equal(sha(readFileSync(process.argv[2])),original.digest);
if(out){
  assert.ok(out.endsWith('.html'));
  writeFileSync(out,review(corrupted,rules).replace('走线复核</b>','FOC840 · 模拟错接</b>'),{flag:'wx'});
}
console.log(JSON.stringify({geometryOnly:baseline.counts,withReference:scan.counts,
  action:rep.report.status,attempts:run.report.attempts.length}));
