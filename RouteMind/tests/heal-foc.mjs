// Offline replay on fixed snapshots, not a new native DRC invocation.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {audit,parseBoard,sha,topology} from '../skills/routemind/scripts/copper.mjs';
import {nativeAudit,checkRepour} from '../skills/routemind/scripts/native.mjs';
import {checkPair} from '../skills/routemind/scripts/validate.mjs';
import {heal} from '../skills/routemind/scripts/heal.mjs';
import {metrics} from '../skills/routemind/scripts/length.mjs';
const path=f=>join(process.argv[2],f),read=f=>readFileSync(path(f),'utf8'),json=f=>JSON.parse(read(f+'.json'));
const reference=read('fixed.candidate.epcb2'),base=parseBoard(reference),pair=json('jhh-netlists');
assert.equal(base.digest,'41cfe23463858294ffa14ffcb9fd6573f4f6e3b25c7d637a5c53c5b4524144cf');
const init=json('heal18-initial'),rules=json('heal18-rules'),nets=init.jobs.map(j=>j.net);
assert.equal(nets.length,18);
assert.ok(init.jobs.every(j=>!j.escape&&j.widthMil===7.874));
const len=s=>Math.hypot(s.a[0]-s.b[0],s.a[1]-s.b[1]);
const cuts=new Set(nets.map(n=>base.shapes.filter(s=>s.net===n&&!s.via).sort((a,b)=>len(b)-len(a))[0].index));
const source=base.rows.filter((_,i)=>!cuts.has(i)).join('\n'),damaged=parseBoard(source);
assert.equal(source,read('heal18b.epcb2'));
assert.deepEqual(audit(base,{...rules,checkNets:nets}).counts,{});
const plan=heal(source,rules,init,pair);
assert.equal(plan.candidate,null);
assert.deepEqual(plan.report.before,{OPEN_HINT:18});
assert.equal(plan.report.needed.length,5);
const exit=plan.report.plans.find(x=>x.net==='HALL_W_3V').escape;
assert.deepEqual(exit,{id:'72d05cf624a142d9',pin:'U700.2',layer:16});
const geometry=b=>b.shapes.map(s=>[s.type,s.value]);
const verify=(b,ids)=>{
  assert.deepEqual(b.features,damaged.features);
  const nonroutes=b=>{
    const copper=new Set(b.shapes.map(s=>s.index));
    return b.rows.filter((_,i)=>!copper.has(i));
  };
  assert.deepEqual(nonroutes(b),nonroutes(damaged));
  for(const s of damaged.shapes){
    if(ids.has(s.id))assert.ok(!b.items.has(s.id));
    else assert.equal(b.rows[b.items.get(s.id).index],damaged.rows[s.index]);
  }
};
const choices=[];
let last;
for(const count of [0,1,5]){
  const req=json('chosen-'+count);
  assert.deepEqual(req.monitorNets,nets);
  assert.deepEqual(req.allowRebuild,plan.report.needed.slice(0,count));
  const {candidate,report:r}=heal(source,rules,req,pair);
  assert.equal(r.status,'NEEDS_NATIVE_REVIEW',r.reason);
  const actual=parseBoard(read('selected-'+count+'.candidate.epcb2')),replayed=parseBoard(candidate);
  assert.deepEqual(geometry(replayed),geometry(actual));
  const ids=new Set(r.removed);
  for(const id of ids)assert.ok(req.allowRebuild.includes(damaged.items.get(id).net));
  verify(actual,ids);
  const opens=nets.filter(n=>topology(actual,n).parts!==1);
  assert.deepEqual(opens,plan.report.needed.slice(count));
  assert.deepEqual(r.outstanding.map(i=>i.net),opens);
  assert.equal(r.bridges.length,13);
  assert.equal(r.nets.length,13+count);
  choices.push({rebuild:count,bridges:r.bridges.length,removed:r.removed.length,added:r.added.length,open:opens});
  last=actual;
}
const prior=read('heal18b.candidate.epcb2'),file='heal18b/pcb/PCB1.epcb2',final=read(file);
assert.equal(sha(final),'23a6d1510e6d07be78cd5497f847bf732e892c126fc9dba6a228286d29f435f1');
assert.deepEqual(geometry(parseBoard(prior)),geometry(last));
const pours=checkRepour(prior,final);
assert.equal(pours.status,'CHECK_NATIVE_DRC');assert.equal(pours.changed,49);
const reflow=json('heal18-reflow').value;
assert.equal(reflow.after.passed,true);
const native=nativeAudit(final,json('heal18-netlists'),json('heal18-check'));
assert.equal(native.status,'VERIFY_FORMAT_AND_ENGINEERING');
assert.deepEqual([native.pins,native.ratlines,native.violations.length],[711,0,0]);
const format=checkPair(path('fixed.candidate.epcb2'),path(file));
assert.equal(format.sha256,native.sha256);assert.equal(format.status,'HOLD');
assert.deepEqual(format.added,[]);assert.equal(format.after.error,16);
console.log(JSON.stringify({status:'HOLD',source:base.digest,injected:damaged.digest,removedLongestLines:cuts.size,
  reference:metrics(base,nets),previousFullReroute:metrics(parseBoard(read('sens18-run3.candidate.epcb2')),nets),
  repaired:metrics(last,nets),autoDetectedExit:exit,rebuild:plan.report.needed,choices,pours,
  beforeRepour:reflow.before.details.map(({name,count})=>({name,count})),native,format,
  warning:'仅 5 网重布加 13 网补线的最终副本完成原生复核。局部修复方案仅作离线对照。保留 16 个格式错误，未验证硬件。'},null,2));
