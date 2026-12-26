// Read-only fault injection against the author's exact PCB snapshot.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {repair} from '../skills/routemind/scripts/repair.mjs';
import {review as reviewPage} from '../skills/routemind/scripts/review.mjs';
import {parseBoard,sha,audit,propose,compare,detour} from '../skills/routemind/scripts/copper.mjs';
const source=readFileSync(process.argv[2],'utf8');
assert.equal(sha(source),'99a14067462a28cfc9f0ff59a5f963504896e97e383977be589ba01b4a3b8994');
const b=parseBoard(source);
const rules={clearanceMil:2,minWidthMil:{IW_ADC:7.874}};
const base=audit(b,rules);
assert.deepEqual([base.lines,base.vias,base.emptyRecords,base.counts],[1403,578,153,{}]);
const thin='5140dfa104c8ac04',i=b.items.get(thin).index;
const damage=b.rows.slice();
damage[i]=damage[i].replace('"width":7.874','"width":1');
const narrow=damage.join('\n');
const repaired=propose(narrow,rules,{id:thin,kind:'THIN',sha256:sha(narrow)});
assert.equal(repaired.candidate,source);
assert.deepEqual(repaired.report.before,{THIN:1});

const ids=['e06f62bead5422b1','7c3641c720c45407','70304b3149eb2d08'];
function simulate(d){
const rows=b.rows.slice();
for(const id of ids){
  const j=b.items.get(id).index;
  rows[j]=rows[j].replaceAll('1338.5827',(1338.5827-d).toFixed(4))
    .replace('1850.3937',(1850.3937-d).toFixed(4)).replace('1795.2756',(1795.2756+d).toFixed(4));
}
const bad=rows.join('\n');
const auto=repair(bad,rules,{sha256:sha(bad),nets:['IW_ADC'],stepMil:1,maxShiftMil:26});
assert.equal(auto.report.status,'NEEDS_NATIVE_REVIEW',JSON.stringify(auto.report));
assert.equal(auto.report.steps.length,1);
if(d===20&&process.argv[3]){
  assert.ok(process.argv[3].endsWith('.candidate.epcb2'));
  writeFileSync(process.argv[3],auto.candidate,{flag:'wx'});
  writeFileSync(process.argv[3]+'.html',reviewPage(bad,rules,auto.candidate),{flag:'wx'});
  writeFileSync(process.argv[3]+'.json',JSON.stringify(auto.report,null,2),{flag:'wx'});
}
const shifted=detour(bad,rules,{sha256:sha(bad),ids,stepMil:1,maxShiftMil:26});
assert.equal(auto.candidate===shifted.candidate,true,'自动选择应与手工指定三段相同');
const review=compare(bad,shifted.candidate,rules,['IW_ADC']);
assert.equal(review.status,'NEEDS_NATIVE_REVIEW');
assert.deepEqual(shifted.report.before,{CONTACT:2});
assert.deepEqual(shifted.report.after,{});
assert.deepEqual(new Set(review.changed),new Set(ids));
const out=parseBoard(shifted.candidate);
assert.deepEqual(out.items.get(ids[0]).a,b.items.get(ids[0]).a);
assert.deepEqual(out.items.get(ids[2]).b,b.items.get(ids[2]).b);
return {injectionMil:d,injectedContacts:audit(parseBoard(bad),rules).issues,detour:shifted.report,
  automatic:{trials:auto.report.trials,selected:auto.report.steps[0].request.ids,matched:true},review};
}
const trials=[10,12,14,16,18,20].map(simulate);
assert.equal(readFileSync(process.argv[2],'utf8'),source);
console.log(JSON.stringify({source:base,rules,widthRepair:repaired.report,
  byteExactRecovery:true,trials},null,2));
