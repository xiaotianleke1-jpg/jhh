// Requires the private three-project output of a completed native trial.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {lockPlan,verifyLocked} from '../skills/routemind/scripts/lock-vias.mjs';
const root=process.argv[2],json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function load(tag){
 const folder=join(root,tag),data={};
 for(const f of readdirSync(folder))if(/^host-\w+\.json$/.test(f))data[f.slice(5,-5)]=json(join(tag,f));
 return {...project(folder),data};
}
const {src,b,schematic:sch,data}=load('source'),end=load('poured'),mid=project(join(root,'rebuild'));
const req=json('selected.json'),raw=json('rebuild/repour.json'),plan=lockPlan(src,data,sch,req);
assert.equal(b.digest,'d70cc21df69443b8197234e632fbc8b6d107bd864470b293e10269f3720733c7');
assert.equal(req.action,'lock-board-vias');
assert.equal(req.links.length,12);
assert.deepEqual(req.pages,['P10.esch2','P8.esch2','P9.esch2']);
assert.deepEqual(plan.schematic.files,end.schematic.files);
assert.deepEqual(end.schematic.pages,sch.pages);
assert.deepEqual(mid.schematic.files,end.schematic.files);
for(const [i,old] of sch.files.entries()){
 const current=end.schematic.files[i],lines=old.text.split('\n');
 assert.equal(old.name,current.name);
 if(!req.pages.includes(old.name)){assert.equal(old.text,current.text);continue}
 const keep=lines.filter(l=>!l.startsWith('{"type":"VIA"'));
 assert.equal(lines.length-keep.length,4);
 assert.equal(current.text,keep.join('\n'));
}
for(const old of b.shapes)assert.equal(end.b.rows[end.b.items.get(old.id).index],b.rows[old.index]);
assert.deepEqual(end.b.features,b.features.filter(f=>f.kind!=='FP_VIA'));
for(const link of req.links){
 const q=end.b.items.get(link.id),f=b.features.find(t=>t.id===link.component+'/'+link.local);
 assert.ok(q.via&&q.value.locked);
 assert.equal(q.net,'GND');assert.equal(q.net,f.net);assert.equal(f.r,q.r);
 assert.equal(q.value.holeDiameter,12);
 assert.ok(Math.hypot(q.a[0]-f.a[0],q.a[1]-f.a[1])<1e-6);
}
const verify=(last=end.data,schAfter=end.schematic)=>verifyLocked(src,data,sch,req,mid.src,raw,end.src,last,schAfter).verified;
const v=verify();
assert.deepEqual(v,json('recheck.json'));
assert.deepEqual(v,json('poured/verified.json'));
assert.deepEqual(v,json('report.json').trial.lockedVias);
assert.equal(v.status,'HOLD');assert.deepEqual(v.format,[16,0]);
assert.deepEqual(v.drc,[0,0,0,0]);assert.deepEqual(v.ratlines,[0,0,0,0]);
assert.deepEqual([v.vias,v.drills,v.pins,v.flashes,v.files,v.tracks,v.poured.changed],[587,614,711,2348,17,1437,49]);
for(const edit of [r=>r.links.pop(),r=>r.acceptDetached=false,r=>r.links[3].to='VBUS',r=>r.pages.pop()]){
 const changed=structuredClone(req);edit(changed);
 assert.throws(()=>lockPlan(src,data,sch,changed),/请求/);
}
assert.throws(()=>verify(end.data,sch),/图页/);
for(const edit of [
 d=>d.bus.value.vias.find(v=>v[0]===req.links[0].id)[6]=false,
 d=>d.bus.value.vias.find(v=>v[0]===req.links[0].id)[1]='',
 d=>d.bus.value.vias.find(v=>v[0]===req.links[0].id)[2]++,
 d=>d.cam.value.archive=d.cam.value.archive.slice(4)
]){
 const changed=structuredClone(end.data);edit(changed);assert.throws(()=>verify(changed));
}
console.log('PASS locked via replay, independent sheet and PCB comparison, native CAM and nine negative cases');
