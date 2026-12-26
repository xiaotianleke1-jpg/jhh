// Controlled open-circuit experiment. Routing sees only the damaged copy,
// its native evidence and the reviewed request. No intact copper is supplied.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {sha,parseBoard} from '../skills/routemind/scripts/copper.mjs';
import {terminalScan,repairTerminals,recheckTerminals,recheckTerminalPours} from '../skills/routemind/scripts/terminals.mjs';
const read=f=>readFileSync(join(process.argv[2],f),'utf8'),json=f=>JSON.parse(read(f).replace(/^\uFEFF/,''));
const load=(p,full=true)=>Object.fromEntries(['net','pads','fmt','drc',...(full?['lines','lengths']:[])].map(k=>[k,json(p+'-'+k+'.json')]));
const cut=read('tips-cut.epcb2'),first=load('tipcut'),req=json('terminal.request.json');
assert.equal(sha(cut),'cfe3ab307ea41c98c123a39860980d9b530bd25b74eafe224300782f4c1c2fb4');
assert.ok(read('tipcut/pcb/PCB.epcb2')===cut);
const {candidate}=repairTerminals(cut,first,req);
assert.equal(sha(candidate),'ce1c5fc5722cdf863ab8d88f2a7104dd09b3c93769c97827c7b34b7e3e854e31');
assert.ok(read('tips.candidate.epcb2')===candidate&&read('tipfix/pcb/PCB.epcb2')===candidate);
const last=load('tipfix'),r=recheckTerminals(cut,first,req,candidate,last);
assert.deepEqual(r.ratlines,[5,0]);assert.deepEqual(r.drc,[61,50]);
assert.deepEqual(r.nativeLengths,[234,234]);assert.deepEqual(r.nativeLines,[37298,37303]);
assert.equal(r.pads,6521);assert.equal(r.resolved.filter(e=>e==='Connection Error').length,10);
assert.equal(r.resolved.filter(e=>e==='Differential Pair Error').length,1);
assert.deepEqual([r.before.OPEN,r.after.AT_PAD,r.added],[5,5,5]);
assert.equal(r.jobs.filter(j=>j.regions.length).length,2);
const intact=read('bound.candidate.epcb2'),control=load('pinfix',false);
assert.equal(sha(intact),'ddb1411b7b6e90933f1ac3748c4fc4572d0fcc3b93a0df04d5e594a847d28349');
assert.ok(read('pinfix/pcb/PCB.epcb2')===intact);
const baseline=terminalScan(intact,control);
assert.deepEqual(baseline.counts,{OPEN:0,AT_PAD:5,REVIEW:0});
assert.equal(baseline.ratlines,0);assert.equal(baseline.drc,50);
const before=parseBoard(intact),after=parseBoard(candidate);
const old=new Set(),added=new Set();
const xy=s=>[s.a,s.b].map(p=>p.map(x=>+x.toFixed(6))).sort();
for(const j of r.jobs){
 const orig=baseline.loose.find(x=>x.net===j.net&&x.pad===j.pad);
 assert.ok(orig);assert.equal(j.ids.length,1);
 const a=before.items.get(orig.id),b=after.items.get(j.ids[0]);
 assert.deepEqual([a.net,a.r,a.layer,xy(a)],[b.net,b.r,b.layer,xy(b)]);
 old.add(a.index);added.add(b.index);
}
assert.ok(before.rows.filter((_,i)=>!old.has(i)).join('\n')===cut);
assert.ok(after.rows.filter((_,i)=>!added.has(i)).join('\n')===cut);
const cleared=req.jobs.filter(j=>j.net.endsWith('2'));
assert.throws(()=>repairTerminals(cut,first,{...req,jobs:cleared,regions:[]}),/路径/);
assert.throws(()=>repairTerminals(cut,first,{...req,jobs:cleared.slice(0,1)}),/一起/);
const hole=req.jobs.find(j=>j.reviewPolygonHole);
assert.throws(()=>repairTerminals(cut,first,{...req,jobs:[{...hole,reviewPolygonHole:false}]}),/孔属性/);
const saved=read('tipfill/pcb/PCB.epcb2'),repour=json('tipfill-repour.json');
const isolated=read('tips-poured.candidate.epcb2');
assert.ok(read('tipfinal/pcb/PCB.epcb2')===isolated);
const pours=recheckTerminalPours(candidate,last,saved,repour,isolated,load('tipfinal'),true);
assert.deepEqual([pours.preservedLibraryDocs.length,pours.changed,pours.outlines,pours.unchangedDRC],[14,94,94,50]);
const iso=isolated.split('\n');
assert.equal(after.rows.length,iso.length);
const changes=after.rows.filter((s,i)=>s!==iso[i]);
assert.equal(changes.length,94);
assert.ok(changes.every(s=>s.startsWith('{"type":"POURED"')));
const summary={...r,request:req,control:baseline.source,controlCounts:baseline.counts,
 restoredGeometry:old.size,unchangedExistingRows:true,pcbOnly:true,pours,
 negativeTests:['unreviewed region','partial differential pair','unreviewed polygon hole']};
console.log(JSON.stringify(summary,null,2));
