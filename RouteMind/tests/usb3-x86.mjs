// Offline replay using PCB-only copies, saved native reports and format checks.
// No editor writes. A board hash pins the fault injection to a specific public sample.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseBoard,sha,lineDistance} from '../skills/routemind/scripts/copper.mjs';
import {recheckRoute} from '../skills/routemind/scripts/pair-recheck.mjs';
import {tunePairs} from '../skills/routemind/scripts/pair-tune.mjs';
const root=process.argv[2];
const read=name=>readFileSync(join(root,name),'utf8'),json=name=>JSON.parse(read(name).replace(/^\uFEFF/,''));
const src=read('X86-PC.epcb2');
assert.equal(sha(src),'9abe04a1c69404883698c2c743ec58fa5d64f05d12e667b0e1381b68d831c101');
const rows=src.split('\n'),removed=[102005,102006,110305,115201,115202,115203];
for(const [i,key,x] of [[102004,'endX',4100],[115204,'startX',4100],[110304,'endX',4800],[115200,'endX',4800]]){
  const [h,r]=rows[i].split('||'),v=JSON.parse(r.trim().slice(0,-1));v[key]=x;
  rows[i]=h+'||'+JSON.stringify(v)+'|';
}
const broken=rows.filter((_,i)=>!removed.includes(i)).join('\n');
assert.equal(sha(broken),'bee3169f117d20402eb33c42df273ee1ca4633651ba9240c65e65817f9ed99f0');
const raw=k=>json('pair82-'+k+'-drc.json'),board=k=>read('pair82-'+k+'/pcb/PCB.epcb2');
const format=json('format82.json'),initial=format['X86-PC.epcb2'];
assert.equal(initial.sha256,sha(src));assert.ok(initial.signature);
for(const k of ['gap','trial','hand','final']){
  const f=format['pair82-'+k+'/pcb/PCB.epcb2'];
  assert.equal(f.sha256,sha(board(k)));assert.equal(f.signature,initial.signature);assert.deepEqual(f.summary,initial.summary);
}
assert.ok(board('gap')===broken);
const base=raw('gap'),trial=board('trial'),hand=board('hand'),final=board('final');
const request=json('break82.json'),edited=json('hand82.json');
assert.deepEqual(edited,{...request,avoid:[[4430,-7036,4440,-7033]]});
const auto=recheckRoute(broken,request,trial,base,raw('trial'));
const manual=recheckRoute(broken,edited,hand,base,raw('hand'));
assert.notEqual(auto.candidateSha256,manual.candidateSha256);
function inspect(text){
  const current=parseBoard(text),old=parseBoard(broken);
  const added=current.shapes.filter(s=>!old.items.has(s.id));
  const addedRows=new Set(added.map(s=>s.index));
  assert.equal(added.length,10);assert.ok(current.rows.filter((_,i)=>!addedRows.has(i)).join('\n')===broken);
  const legs=['USB3_TXP3','USB3_TXN3'].map(n=>added.filter(s=>s.net===n));
  assert.ok(legs.every(ss=>ss.length===5&&ss.every(s=>s.layer===2&&!s.via&&s.r===2.25)));
  const edge=(s,t)=>lineDistance(s.a,s.b,t.a,t.b)-s.r-t.r;
  const min=Math.min(...legs[0].flatMap(s=>legs[1].map(t=>edge(s,t))));
  assert.ok(Math.abs(min-5)<1e-6);
  const box=[[4430,-7036],[4440,-7036],[4440,-7033],[4430,-7033]];
  const toBoundary=Math.min(...added.flatMap(s=>box.map((p,i)=>lineDistance(s.a,s.b,p,box[(i+1)%4])-s.r)));
  return {addedGapMil:+min.toFixed(6),toBoxBoundaryMil:+toBoundary.toFixed(6)};
}
const checks=[inspect(trial),inspect(hand)];
assert.ok(checks[0].toBoxBoundaryMil<0&&checks[1].toBoxBoundaryMil>=4);
const tuned=tunePairs(trial,raw('trial'),json('mtask.json'));
assert.ok(tuned.candidate===final);
const all=d=>d.value.before.details.flatMap(g=>g.list.flatMap(t=>t.list));
const stable=errors=>errors.map(e=>JSON.stringify(e,(k,v)=>k==='globalIndex'?undefined:v)).sort();
const original=all(json('x86-original-drc.json'));
for(const k of ['trial','hand'])assert.deepEqual(stable(all(raw(k))),stable(original));
const merged=raw('final');
assert.ok(merged.ok&&merged.value.target.uuid===base.value.target.uuid&&merged.value.before.active==='active');
assert.deepEqual(merged.value.before.ratlines,[]);
assert.equal(all(merged).length,50);
assert.deepEqual(stable(all(merged)),stable(original.filter(e=>e.errorType==='Clearance Error in the same footprint')));
console.log(JSON.stringify({status:'HOLD',sample:initial.sha256,method:'PCB only, intentional DP82 interruption, no repour',
  request,automatic:{...auto,...checks[0]},manual:{...manual,avoid:edited.avoid,...checks[1]},
  combined:{sha256:sha(final),tuned:tuned.report.edits,ratlines:0,remainingFootprintClearance:50},
  format:{sameDiagnosticsAcrossFiveFiles:true,summary:initial.summary,signature:initial.signature}},null,2));
