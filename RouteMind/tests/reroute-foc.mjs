// Six held-out straight traces. Test input comprises net names and one shared
// window. The removed coordinates are inspected only AFTER planning.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {parseBoard,sha,audit} from '../skills/routemind/scripts/copper.mjs';
import {route,suggest} from '../skills/routemind/scripts/route.mjs';
import {review} from '../skills/routemind/scripts/review.mjs';

const file=process.argv[2],out=process.argv[3];
const original=readFileSync(file,'utf8');
assert.equal(sha(original),'99a14067462a28cfc9f0ff59a5f963504896e97e383977be589ba01b4a3b8994');
const b=parseBoard(original),rules={clearanceMil:2};
const baseline=audit(b,rules);
assert.deepEqual(baseline.features,{PAD:722,FP_VIA:12,OUTLINE:1,KEEP_OUT:4});
assert.deepEqual(baseline.ignored,[]);
assert.deepEqual(audit(b,{...rules,keepoutMarginMil:2}).counts,{KEEP_OUT_MARGIN:3});
const withheld=['7bb773982b58e77c','68991144508ff304','76fa09727fc6449f','c1ab9e18370bfcea','a6183c05620ae880','f5f8dd3812f4a7d8'];
const removed=new Set(withheld.map(id=>b.items.get(id).index));
const damaged=b.rows.filter((_,i)=>!removed.has(i)).join('\n');
const nets=['ENCA','ENCB','ENCZ','HALL_U','HALL_V','HALL_W'];
rules.checkNets=nets;
assert.deepEqual(audit(b,rules).counts,{});
assert.deepEqual(audit(parseBoard(damaged),rules).counts,{OPEN_HINT:6});
const options={sha256:sha(damaged),reviewedWindow:true,
  connections:nets.map(net=>({net,bounds:[600,500,1900,750],stepMil:2}))};
assert.equal(suggest(original,rules,nets).suggestions.length,0);
const found=suggest(damaged,rules,nets);
assert.equal(found.suggestions.length,6);
const {candidate,report}=route(damaged,rules,options);
assert.equal(report.status,'NEEDS_NATIVE_REVIEW',JSON.stringify(report.attempts));
assert.equal(report.changed.length,6);
assert.equal(suggest(candidate,rules,nets).suggestions.length,0);
const c=parseBoard(candidate);
assert.ok(audit(c,rules).connectivity.every(n=>n.parts===1&&n.pads===3&&n.ends.length===0));
for(const id of withheld){
  const old=b.items.get(id);
  const actual=report.changed.map(k=>c.items.get(k)).find(s=>s.net===old.net);
  assert.deepEqual([actual.layer,actual.r],[old.layer,old.r]);
  assert.deepEqual(new Set([actual.a,actual.b]),new Set([old.a,old.b]));
}
assert.equal(readFileSync(file,'utf8'),original);
if(out){
  assert.ok(out.endsWith('.candidate.epcb2'));
  writeFileSync(out,candidate,{flag:'wx'});
  writeFileSync(out+'.html',review(damaged,rules,candidate).replace('走线复核</b>','FOC840 · 六段重布</b>'),{flag:'wx'});
  writeFileSync(out+'.json',JSON.stringify({options,found,report},null,2),{flag:'wx'});
}
console.log(JSON.stringify({before:baseline.features,inferred:found.suggestions.length,
  geometryRestored:report.changed.length,totalMil:report.attempts[0].score,status:report.status}));
