// Local-only replay. The input is the prior experimental bus after the CAM
// cleanup, not the untouched public board. No manufacturing signoff is implied.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {sha,parseBoard} from '../skills/routemind/scripts/copper.mjs';
import {laneMap,laneAudit,tuneLane,recheckLane} from '../skills/routemind/scripts/lanes.mjs';
const read=n=>readFileSync(join(process.argv[2],n),'utf8'),json=n=>JSON.parse(read(n).replace(/^\uFEFF/,''));
const capture=p=>Object.fromEntries(['net','pads','drc','fmt','lengths','lines','bus'].map(k=>[k,json(p+'-'+k+'.json')]));
const copy=p=>read(p+'/pcb/PCB.epcb2');
const src=copy('laneinput'),data=capture('laneinput'),map=json('lane-map.json'),req=json('lane-export.json');
const candidate=copy('lanetrial'),trial=capture('lanetrial'),saved=copy('lanefill'),repour=json('lanefill-repour.json');
const isolated=copy('lanefinal'),last=capture('lanefinal');
assert.equal(sha(src),'4be7b974b2793ce63ce61e4ad1bbf828c8e35b0e0bf1c4c4cc83552dcebf14b7');
assert.ok(src===read('camfix.candidate.epcb2')&&candidate===read('lane.candidate.epcb2')&&isolated===read('lane-poured.candidate.epcb2'));
assert.deepEqual(laneMap(src),map);assert.deepEqual(req,json('lane-request.json'));
const baseline=laneAudit(src,data,map),g=baseline.groups[0];
assert.deepEqual(baseline.groups.filter(p=>p.finding==='OUTLIER').map(p=>p.id),['A/0']);
assert.deepEqual(baseline.groups.filter(p=>p.assignment==='REVERSED').map(p=>p.id),['B/5','B/6']);
assert.equal(baseline.groups.filter(p=>p.assignment==='UNDECLARED').length,14);
assert.equal(g.peers,7);assert.equal(req.offsetMil,g.baselineMil);
assert.equal(g.baselineMil,302.236603);assert.equal(g.offsetMil,34.607068);
const r=recheckLane(src,data,map,req,candidate,trial,saved,repour,isolated,last);
assert.equal(r.candidateSha256,'7daebb06635b83de7d288fcf28939ba2750953791bc462306ba051695c3aee3d');
assert.equal(r.isolatedSha256,'9c32224e4ca540c896baecf0ba87590d3c88371e001514937a6e078020435c50');
assert.equal(r.status,'HOLD');assert.equal(r.matchedLengths,160);
assert.equal(r.afterDeviationMil,0.121728);assert.equal(r.nativeSpreadMil,1.921789);
assert.deepEqual(r.drc,[50,60,50,50]);assert.deepEqual(r.ratlines,[0,0,0,0]);
assert.deepEqual([r.removed,r.lines,r.stale,r.changed],[16,184,10,94]);
const before=parseBoard(src),after=parseBoard(candidate);
const exclude=(b,ids)=>{
 const rows=new Set(ids.map(id=>b.items.get(id).index));
 return b.rows.filter((s,i)=>!rows.has(i)).join('\n');
};
assert.ok(exclude(before,r.jobs.flatMap(t=>t.removed))===exclude(after,r.jobs.flatMap(t=>t.added)));
for(const t of r.jobs){
 const original=before.shapes.filter(s=>s.net===t.net&&s.layer===g.layer);
 const vertices=t.inner.flatMap(id=>[after.items.get(id).a,after.items.get(id).b]).map(p=>p.join());
 assert.ok(original.flatMap(s=>[s.a,s.b]).every(p=>vertices.includes(p.join())));
}
const old=new Map(data.bus.value.lengths.map(t=>[t.net,t.length]));
const changed=last.bus.value.lengths.filter(t=>old.get(t.net)!==t.length).map(t=>t.net);
assert.deepEqual(changed,map.lanes[0].data);
assert.ok(r.jobs.every(j=>Math.abs(r.actual[j.net]-r.targetMil)<=req.toleranceMil));
assert.throws(()=>tuneLane(src,data,map,{...req,confirmPins:false}),/确认/);
assert.throws(()=>tuneLane(src,data,map,{...req,offsetMil:0}),/缩短/);
const bad={...data,bus:structuredClone(data.bus)};
bad.bus.value.lengths[8].length+=1;
assert.throws(()=>laneAudit(src,bad,map),/线长/);
console.log(JSON.stringify({sample:'X86-PC after experimental DDR routing and CAM normalization',status:r.status,
 request:req,groups:baseline.groups.length,matchedNetworks:r.matchedLengths,unchangedNetworks:old.size-changed.length,
 undeclared:14,reverseOrder:['B/5','B/6'],referenceMil:r.referenceMil,peerCount:g.peers,
 medianOffsetMil:[g.offsetMil,r.afterOffsetMil],deviationMil:[g.deviationMil,r.afterDeviationMil],
 spreadMil:[r.initialSpreadMil,r.nativeSpreadMil],actualMil:r.actual,replaced:r.removed,newLines:r.lines,
 viaCount:r.nativeVias,changedPours:r.changed,ratlines:r.ratlines,drc:r.drc,
 candidate:r.candidateSha256,isolated:r.isolatedSha256,warning:r.warning},null,2));
