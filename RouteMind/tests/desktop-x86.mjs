// Run against a local --trial output. No board, exports, paths or session IDs are published.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {sha} from '../skills/routemind/scripts/copper.mjs';
import {suggestTerminals,recheckTerminals} from '../skills/routemind/scripts/terminals.mjs';
import {laneAudit,laneMap} from '../skills/routemind/scripts/lanes.mjs';
import {camAudit} from '../skills/routemind/scripts/cam.mjs';

const read=f=>readFileSync(join(process.argv[2],f),'utf8'),json=f=>JSON.parse(read(f));
const capture=p=>Object.fromEntries(['net','pads','fmt','drc','lines','lengths',...(p==='source'?['bus','cam']:[])]
 .map(k=>[k,json(p+'/host-'+k+'.json')]));
const src=read('source/pcb/PCB.epcb2'),candidate=read('trial/pcb/PCB.epcb2'),r=json('report.json');
const a=capture('source'),b=capture('trial');
assert.equal(sha(src),'cfe3ab307ea41c98c123a39860980d9b530bd25b74eafe224300782f4c1c2fb4');
assert.equal(sha(candidate),'4d792a02f98e98cf32724ad5caf393b955b8236ba03a6d0bba0fedd71def268a');
assert.equal(r.source,sha(src));assert.equal(r.trial.hash,sha(candidate));
assert.equal(r.status,'HOLD');assert.equal(r.pairs,117);assert.equal(r.mode,'trial');
const plan=suggestTerminals(src,a),req=plan.request;
assert.ok(plan.preview.candidate===candidate);
assert.deepEqual(req,json('selected.json'));assert.deepEqual(req.regions,[]);
assert.deepEqual(req.jobs.map(j=>j.net),['USB_PN1','USB_PP1']);
assert.deepEqual(plan.blocked.map(p=>p.name).sort(),['DP162','DP80']);
assert.equal(plan.report.counts.OPEN,5);
const verify=()=>recheckTerminals(src,a,req,candidate,b);
const after=verify();
assert.deepEqual(after,json('recheck.json'));
assert.deepEqual(after.ratlines,[5,3]);assert.deepEqual(after.drc,[61,57]);
assert.deepEqual(after.nativeLines,[37298,37300]);
assert.equal(after.after.OPEN,3);assert.equal(after.after.AT_PAD,2);
assert.equal(after.resolved.length,4);assert.ok(after.resolved.every(x=>x==='Connection Error'));
assert.deepEqual([r.drc,r.trial.drc],after.drc);assert.deepEqual([r.ratlines,r.trial.ratlines],after.ratlines);
const map=laneMap(src);assert.deepEqual(map,json('lane-map.json'));
const memory=laneAudit(src,a,map);assert.equal(memory.nets,160);assert.equal(memory.groups.length,16);
const cam=camAudit(src,a);assert.equal(cam.holes.total,5659);
assert.deepEqual(r.pages.map(p=>p.file),['terminals.html','cam.html','lanes.html']);
for(const p of r.pages)assert.ok(read(p.file).length>1000);
// A shift of exactly two display indices is expected on the remaining three tracks.
// Validate rejection of a wrong shift, a real coordinate change or a changed physical ID.
const rows=b.drc.value.before.details.flatMap(g=>g.list.flatMap(t=>t.list));
const tracks=rows.filter(e=>e.errorType==='Connection Error'&&e.errorObjType==='Track');
assert.equal(tracks.length,3);
const row=tracks[0],old=row.obj1.suffix;
const err=row.explanation.errData;
row.obj1.suffix=err.obj1Suffix=old.replace(/\d+$/,n=>String(Number(n)+1));
assert.throws(verify,/其他 DRC/);
row.obj1.suffix=err.obj1Suffix=old;
const x=err.position.x;err.position.x+=0.01;
assert.throws(verify,/其他 DRC/);
err.position.x=x;row.objs[0]+='changed';
assert.throws(verify,/其他 DRC/);
const summary={status:'HOLD',source:r.source,candidate:r.trial.hash,nets:r.nets,pairs:r.pairs,blocked:plan.blocked.map(t=>t.name),
 repaired:r.trial.items,added:after.added,ratlines:after.ratlines,drc:after.drc,nativeLines:after.nativeLines,
 pads:after.pads,holes:cam.holes.total,laneNets:memory.nets,groups:memory.groups.length,
 limitation:'受控断线样本。未重铺或验证原理图、电气性能及量产。'};
console.log(JSON.stringify(summary,null,2));
