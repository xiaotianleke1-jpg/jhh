// Independent FOC840 replay. Inputs are local, never distributed with the program.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {padPlan,verifyPads,verifyPadPours} from '../skills/routemind/scripts/pad-restore.mjs';
import {inspected} from '../skills/routemind/scripts/legacy.mjs';
const [dir,control]=process.argv.slice(2);
const json=f=>JSON.parse(readFileSync(join(dir,f),'utf8'));
function capture(name){
 const p=project(join(dir,name));
 const data=Object.fromEntries(readdirSync(join(dir,name)).filter(f=>/^host-\w+\.json$/.test(f)).map(f=>[f.slice(5,-5),json(join(name,f))]));
 return {...p,data};
}
const a=capture('source'),b=capture('trial'),c=capture('poured');
const {src,data,schematic:sch}=a;
assert.equal(a.b.digest,'704d9a3f6b122c3d57b06980a61ea4e42ed0bf46e82d21e69492740a841c185b');
assert.equal(b.b.digest,'766bf29d00bf17184a472ab1dacaf52877cc266305b7aa33ac933756298d385f');
for(const p of [b,c,project(join(dir,'rebuild'))])assert.equal(p.schematic.digest,sch.digest);
const preview=padPlan(src,data,sch);
assert.equal(preview.candidate,undefined);
const request=json('selected.json');
assert.deepEqual(preview.request,request);
const result=padPlan(src,data,sch,request);
assert.ok(result.candidate===b.src);
const pins=request.pins,contacts=pins.flatMap(j=>j.contacts);
assert.equal(pins.length,3);assert.equal(new Set(pins.map(p=>p.page)).size,2);
assert.equal(contacts.filter(t=>t.kind==='fill').length,1);assert.equal(contacts.filter(t=>t.kind==='track').length,7);
assert.equal(pins.filter(j=>pins.some(k=>j.to===k.from&&j.from===k.to)).length,2);
assert.equal(a.b.rows.length,b.b.rows.length);
const changed=a.b.rows.filter((l,i)=>l!==b.b.rows[i]);
assert.equal(changed.length,3);assert.ok(changed.every(l=>l.startsWith('{"type":"PAD_NET"')));
const verify=target=>verifyPads(src,data,sch,request,b.src,target).verified;
const v=verify(b.data);
assert.deepEqual(v,json('recheck.json'));
assert.deepEqual(v.drc,[15,0]);assert.deepEqual(v.ratlines,[3,0]);
assert.deepEqual([v.before.pinErrors,v.after.pinErrors,v.after.issues,v.before.pins,v.after.pads],[3,0,0,711,718]);
assert.deepEqual([v.probePins,v.unchangedFiles,v.lines,v.diskOnly.length,v.format.error],[741,16,1402,1,16]);
const saved=project(join(dir,'rebuild')).src,raw=json('rebuild/repour.json');
const proof=verifyPadPours(src,data,sch,request,b.src,b.data,saved,raw,c.src,c.data);
assert.deepEqual(proof,json('poured/verified.json'));
assert.deepEqual([proof.changed,proof.outlines,proof.matchedFiles,proof.drc,proof.ratlines],[49,49,17,0,0]);
const report=json('report.json');
assert.equal(report.status,'HOLD');assert.equal(report.trial.type,'restore-pads');
assert.equal(report.trial.hash,b.b.digest);assert.equal(report.trial.poured.hash,c.b.digest);
assert.equal(report.trial.poured.restoredTitle,true);
assert.ok(existsSync(join(dir,'schematic-checked.html')));
// Compare against the undamaged input only after completing the reconstruction.
assert.ok(project(control).src===result.candidate);
for(const change of [q=>q.pins.pop(),q=>q.pins[0].to='other',q=>q.pins[1].contacts.pop(),
 q=>q.pins[0].xy[0]++,q=>q.sha256='old',q=>q.schematicHash='old',q=>q.force=true]){
 const q=structuredClone(request);change(q);
 assert.throws(()=>padPlan(src,data,sch,q),/请求/);
}
for(const change of [
 d=>d.pads.value.components.find(p=>p.uid===pins[0].uid).locked=true,
 d=>d.drc.value.before.ratlines[0].locked=true,
 d=>d.drc.value.before.ratlines[1].net='unknown',
 d=>inspected(d.drc,d.net.value.target).rows.find(r=>r.explanation.errData?.obj1Type==='Copper Region(Filled)').explanation.errData.minDistance=.1,
 d=>inspected(d.drc,d.net.value.target).rows.find(r=>r.explanation.errData?.obj2Type==='SMD Pad').explanation.errData.layerIds=[2],
 d=>d.pads.value.components.find(p=>p.uid===pins[1].uid).map.find(m=>m.padNumber===pins[1].num).net='other'
]){
 const d=structuredClone(data);change(d);
 assert.throws(()=>padPlan(src,d,sch,request));
}
const altered=structuredClone(b.data);
altered.cam.value.archive=data.cam.value.archive;altered.cam.value.size=data.cam.value.size;
assert.throws(()=>verify(altered),/飞针文件/);
assert.throws(()=>verifyPads(src,data,sch,request,b.src+'\n',b.data),/重算/);
console.log(JSON.stringify({status:v.status,source:a.b.digest,candidate:b.b.digest,
 boardMatchesControl:true,schematicPages:v.after.pages,pinsChecked:v.after.pins,padsChecked:v.after.pads,
 restored:changed.length,trackContacts:7,fillContacts:1,lines:v.lines,diskOnly:v.diskOnly.length,
 unchangedFiles:v.unchangedFiles,probeRows:v.probePins,format:v.format,
 drc:[...v.drc,proof.drc],ratlines:[...v.ratlines,proof.ratlines],repoured:proof.changed,
 matchedAfterRepour:proof.matchedFiles},null,2));
