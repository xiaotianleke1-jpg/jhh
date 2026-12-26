// Replay a local collection of FOC840 placement experiments. The CLI is
// used for fresh schema validation; native DRC snapshots are read from disk.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs';
import {nativeAudit,checkRepour} from '../skills/routemind/scripts/native.mjs';
import {placeRoute,verifyLayout} from '../skills/routemind/scripts/place.mjs';
import {metrics} from '../skills/routemind/scripts/length.mjs';
import {checkPair} from '../skills/routemind/scripts/validate.mjs';
const path=f=>join(process.argv[2],f),read=f=>readFileSync(path(f),'utf8'),json=f=>JSON.parse(read(f+'.json'));
const base=parseBoard(read('fixed.candidate.epcb2')),source=read('placed-c.epcb2'),damaged=parseBoard(source);
const initial=json('jhh-netlists'),nets=json('placed-c.request').jobs.map(j=>j.net);
assert.equal(base.digest,'41cfe23463858294ffa14ffcb9fd6573f4f6e3b25c7d637a5c53c5b4524144cf');
assert.equal(sha(source),'7736c95117543198b13c2dedae4e71788644569e6be12f1c5fe4c0f6919889c0');
const selected=base.shapes.filter(s=>nets.includes(s.net));
assert.equal(selected.length,52);
assert.equal(nets.length,12);
assert.equal(damaged.shapes.length,base.shapes.length-52);
assert.equal(base.features.filter(f=>nets.includes(f.net)).length,36);
assert.ok(!damaged.shapes.some(s=>nets.includes(s.net)));
const results=[];
const noCopper=b=>{
  const indices=new Set(b.shapes.map(s=>s.index));
  return b.rows.filter((r,i)=>!indices.has(i));
};
function compareObjects(before,after,moves){
  const source=noCopper(before),result=noCopper(after);
  assert.equal(source.length,result.length);
  const changed={COMPONENT:0,ATTR:0};
  const record=s=>[JSON.parse(s.slice(0,s.indexOf('||'))),JSON.parse(s.slice(s.indexOf('||')+2).trim().replace(/\|$/,''))];
  for(const [i,row] of source.entries())if(row!==result[i]){
    const [h,x]=record(row),[g,y]=record(result[i]);
    assert.deepEqual(h,g);
    assert.ok(['COMPONENT','ATTR'].includes(h.type));
    const move=moves.find(m=>m.id===(h.type==='COMPONENT'?h.id:x.parentId));
    assert.ok(move);
    if(h.type==='ATTR')assert.equal(x.key,'Designator');
    assert.deepEqual({...x,x:y.x,y:y.y},y);
    assert.ok(Math.abs(y.x-x.x-move.to[0]+move.from[0])<1e-6);
    assert.ok(Math.abs(y.y-x.y-move.to[1]+move.from[1])<1e-6);
    changed[h.type]++;
  }
  assert.deepEqual(changed,{COMPONENT:6,ATTR:6});
  const movedPads=after.features.filter(f=>moves.some(m=>m.id===f.componentId));
  assert.equal(movedPads.length,12);
  for(const p of movedPads){
    const old=before.features.find(f=>f.id===p.id),move=moves.find(m=>m.id===p.componentId);
    assert.equal(old.net,p.net);
    for(const k of [0,1])assert.ok(Math.abs(p.center[k]-old.center[k]-move.to[k]+move.from[k])<1e-6);
  }
  for(const s of before.shapes)if(!nets.includes(s.net))assert.equal(before.rows[s.index],after.rows[after.items.get(s.id).index]);
}
for(const [tag,digest] of [
  ['placed-a','da82b2757673021a96e12d434ec8af11259f6ac9973f56e67b6cb3a53f514ccb'],
  ['placed-c','05023eece4ada68d5635e95a293ef1c33b8a71a511dd4b9d2dafe53b58301263']]){
  assert.equal(read(tag+'.epcb2'),source);
  const file=tag+'/pcb/PCB1.epcb2',request=json(tag+'.request'),log=json(tag+'.report');
  const raw=read(tag+'.candidate.epcb2'),final=read(file);
  assert.equal(sha(final),digest);
  const layout=verifyLayout(source,request,initial,log,raw,final);
  assert.equal(layout.moves.length,6);
  assert.equal(layout.faults.filter(f=>f.kind==='OVERLAP').length,5);
  assert.equal(layout.faults.filter(f=>f.kind==='AREA').length,3);
  compareObjects(damaged,parseBoard(raw),layout.moves);
  const replay=placeRoute(source,{clearanceMil:6},request,initial);
  assert.equal(replay.report.status,'NEEDS_NATIVE_REVIEW',replay.report.reason);
  const geometry=b=>parseBoard(b).shapes.map(s=>[s.type,s.value]);
  assert.deepEqual(geometry(replay.candidate),geometry(final));
  assert.deepEqual(noCopper(parseBoard(replay.candidate)),noCopper(parseBoard(raw)));
  const reflow=json(tag+'-reflow').value;
  assert.equal(reflow.after.passed,true);
  const pours=checkRepour(raw,final);
  assert.equal(pours.changed,49);
  const native=nativeAudit(final,json(tag+'-netlists'),json(tag+'-check'));
  assert.equal(native.status,'VERIFY_FORMAT_AND_ENGINEERING');
  assert.deepEqual([native.pins,native.ratlines,native.violations.length],[711,0,0]);
  const format=checkPair(path('fixed.candidate.epcb2'),path(file));
  assert.equal(format.sha256,digest);assert.equal(format.status,'HOLD');
  assert.equal(format.after.error,16);assert.deepEqual(format.added,[]);
  results.push({tag,viaPenaltyMil:request.jobs[0].via.penaltyMil,quality:layout.quality,
    moves:layout.moves.map(({ref,from,to})=>({ref,from,to})),strategy:layout.strategy,
    replay:replay.report.attempts.map(({strategy,quality,status})=>({strategy,quality,status})),pours,
    beforeRepour:reflow.before.details.map(({name,count})=>({name,count})),native,
    format:{before:format.before,after:format.after,added:format.added}});
}
console.log(JSON.stringify({status:'HOLD',cli:'4.1.140.8cc86230',base:base.digest,injected:damaged.digest,
  nets,removed:52,pads:36,reference:metrics(base,nets),results,
  warning:'固定器件和区域已知，六颗电阻位置打乱后重新放置并布线。两组均为实验副本，16 项格式错误仍在。未验证实物及电气性能。'},null,2));
