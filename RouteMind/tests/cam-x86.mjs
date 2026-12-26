// Three independent offline copies. No raw manufacturing outputs in the repo.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {camAudit,normalizeRounds,recheckRounds} from '../skills/routemind/scripts/cam.mjs';
import {camFiles} from '../skills/routemind/scripts/cam-files.mjs';
import {sha} from '../skills/routemind/scripts/copper.mjs';
const read=f=>readFileSync(join(process.argv[2],f),'utf8'),json=f=>JSON.parse(read(f).replace(/^\uFEFF/,''));
const snap=p=>Object.fromEntries(['net','pads','fmt','lines','lengths','drc','cam'].map(k=>[k,json(p+'-'+k+'.json')]));
const board=p=>read(p+'/pcb/PCB.epcb2');
const src=board('camprobe'),data=snap('camprobe'),req=json('cam-request.json');
assert.equal(sha(src),'8e7fa2635657f468d951f31e242fd9269d8c33ed35f0e828f62250ccf3f8473a');
assert.ok(src===read('ddr-poured.candidate.epcb2'));
assert.deepEqual([...req.pins].sort(),['F_USB1.1','F_USB3.1']);
const a=camAudit(src,data),{candidate}=normalizeRounds(src,data,req);
assert.equal(sha(candidate),'4be7b974b2793ce63ce61e4ad1bbf828c8e35b0e0bf1c4c4cc83552dcebf14b7');
assert.ok(candidate===read('camfix.candidate.epcb2')&&candidate===board('camfix')&&candidate===board('camtest'));
const from='"hole":{"holeType":"ROUND","width":43.308,"height":31.4961}';
assert.ok(src.split(from).length===2&&src.replace(from,from.replace('43.308','31.4961'))===candidate);
assert.equal(a.unresolved,0);assert.equal(a.cases.length,16);assert.equal(a.clearances,50);
const bridges=a.cases.filter(c=>c.kind==='BRIDGE_REVIEW'),cutouts=a.cases.filter(c=>c.kind==='SLOT_REVIEW');
assert.ok(bridges.length===14&&bridges.every(c=>c.count===3&&c.overlaps.every(x=>Math.abs(x-1)<.001)));
assert.ok(cutouts.length===2&&cutouts.every(c=>c.count===4&&Math.abs(c.diameter*.0254-4)<.00001));
assert.equal(a.polygons.length,81);assert.equal(a.pads,6521);
assert.deepEqual(a.holes,{platedPads:1093,slots:48,vias:4542,nonPlatedPads:15,cutouts:9,total:5659});
const b=snap('camfix'),c=snap('camtest');
assert.equal(new Set([data,b,c].map(t=>t.net.value.target.parentProjectUuid)).size,3);
const result=[b,c].map(last=>recheckRounds(src,data,req,candidate,last));
for(const r of result){
 assert.equal(r.status,'HOLD');assert.equal(r.remaining,0);assert.equal(r.matchedFiles,18);
 assert.equal(r.records,1);assert.equal(r.ratlines,0);assert.equal(r.drc,50);
}
assert.throws(()=>normalizeRounds(src,data,{...req,pins:['F_USB1.1']}),/共享封装/);
assert.throws(()=>normalizeRounds(src,data,{...req,sha256:sha(candidate)}),/指纹/);
assert.throws(()=>camFiles(b.cam,data.net.value.target),/图页/);
const tamper=structuredClone(data.cam),buf=Buffer.from(tamper.value.archive,'base64');
buf[700]^=1;tamper.value.archive=buf.toString('base64');
assert.throws(()=>camFiles(tamper,data.net.value.target));
console.log(JSON.stringify({sample:'X86-PC after DDR reroute and repour, isolated offline copies',status:'HOLD',request:req,
 candidateSha256:sha(candidate),copies:3,matchedFiles:result.map(r=>r.matchedFiles),
 layersRequiringApertureResolution:result.map(r=>r.normalizedLayers.length),pads:a.pads,holes:a.holes,
 sharedRecordsChanged:1,roundFieldWarnings:[a.rounds.length,result[0].remaining],unchangedDrillMm:0.8,
 polygonApiWarnings:a.polygons.length,drilledAtWarningCenters:0,
 topBridges:bridges.map(p=>p.ref),nonPlated4mm:cutouts.map(p=>p.ref),ratlines:a.ratlines,
 unchangedDRC:a.drc,warning:result[0].warning},null,2));
