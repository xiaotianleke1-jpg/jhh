// Repeat the whole comparison without editing any project or contacting the host.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs';
import {recheckLegacy,recheckTuned} from '../skills/routemind/scripts/legacy.mjs';
import {footprintAudit} from '../skills/routemind/scripts/footprint-review.mjs';
const dir=process.argv[2],read=name=>readFileSync(join(dir,name),'utf8');
const load=(name,file)=>{
  const src=read(file);
  assert.ok(src===read(name+'/pcb/PCB.epcb2'),'staged board differs from stored file');
  return [src,...['fmt','net','drc'].map(kind=>JSON.parse(read(name+'-'+kind+'.json').replace(/^\uFEFF/,'')))];
};
const start=load('fpbase','X86-PC.epcb2'),mid=load('fpfix','migrate.candidate.epcb2'),end=load('combo','combined.candidate.epcb2');
const source='9abe04a1c69404883698c2c743ec58fa5d64f05d12e667b0e1381b68d831c101';
const migration=recheckLegacy(...start,source,...mid);
assert.equal(migration.conflictingLegacy,427);
assert.deepEqual([migration.components,migration.pins,migration.mappings,migration.legacy,migration.superseded],[1066,6496,6521,6618,1792]);
assert.equal(migration.sha256,'5009eb4b80c9dbed95fb3f3263f03ec948683f626e27596e2c5ff67f51a45b09');
const request={names:['DP163','DP165'],sha256:migration.sha256,acceptIgnored:297,acceptDeleted:16427,maxStepMil:4,clearanceMil:4.5};
const tune=recheckTuned(...mid,request,...end);
assert.equal(tune.candidateSha256,'fa69e8bac43722348832926805e9a0fa03e36ab5505767ba7dfe8bee39c490ac');
assert.deepEqual([tune.nativeBefore,tune.nativeAfter,tune.ratlines],[52,50,0]);
assert.deepEqual(tune.format,{error:0,warning:0,info:1});
const a=parseBoard(mid[0]),z=parseBoard(end[0]);
const diff=a.rows.flatMap((s,i)=>s===z.rows[i]?[]:[i]);
assert.equal(z.rows.length,a.rows.length);
assert.equal(diff.length,6);
assert.deepEqual(diff.map(i=>{
  const frozen=s=>{
    const [h,v]=s.split('||'),{startX,startY,endX,endY,...attrs}=JSON.parse(v.trim().slice(0,-1));
    assert.equal(JSON.parse(h).type,'LINE');return {h,attrs};
  };
  const prior=frozen(a.rows[i]);assert.deepEqual(prior,frozen(z.rows[i]));
  return JSON.parse(prior.h).id;
}).sort(),tune.edits.flatMap(e=>e.ids).sort());
const r=footprintAudit(end[0],end[2],end[3]);
assert.deepEqual([r.templates,r.items.length,r.clearances,r.unresolved.length],[5,16,50,0]);
const bridges=r.items.filter(g=>g.kind==='BRIDGE_REVIEW'),slots=r.items.filter(g=>g.kind==='SLOT_REVIEW');
assert.equal(bridges.length,14);
for(const g of bridges){
  assert.deepEqual(g.issues.map(i=>i.gapMil).sort(),[0,0,3]);
  assert.deepEqual(g.issues.map(i=>i.overlap).sort(),[0,1,1]);
}
assert.deepEqual(slots.map(g=>g.ref),['MH5','MH7']);
assert.ok(slots.every(g=>g.issues.length===4&&g.issues.every(i=>i.rimVertex===0)));
assert.ok(r.items.every(g=>g.issues.every(i=>i.limitMil===5)));
const tampered=structuredClone(end[3]);
tampered.value.before.details[0].list[0].list[0].explanation.errData.clearance=0.48;
assert.throws(()=>recheckTuned(...mid,request,...end.slice(0,3),tampered),/其他 DRC/);
console.log(JSON.stringify({migration,request,tune,review:{templates:r.templates,clearances:r.clearances,
  bridges:bridges.map(g=>g.ref),slots:slots.map(g=>g.ref),unresolved:r.unresolved.length,status:r.status}},null,2));
