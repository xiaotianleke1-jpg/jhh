// Requires two private native artifacts. The reference is used only after
// the inferred pose and the entire independent recheck have been validated.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {chipPlan,verifyChip} from '../skills/routemind/scripts/chip-recovery.mjs';
import {reviewCopper} from '../skills/routemind/scripts/plane.mjs';
const [root,baseline]=process.argv.slice(2),json=p=>JSON.parse(readFileSync(p,'utf8'));
function load(folder){
 const data={};
 for(const f of readdirSync(folder))if(/^host-\w+\.json$/.test(f))data[f.slice(5,-5)]=json(join(folder,f));
 return {...project(folder),data};
}
const source=load(join(root,'source')),build=project(join(root,'rebuild')),end=load(join(root,'poured'));
const {src,b,data,schematic:sch}=source;
const request=json(join(root,'selected.json')),raw=json(join(root,'rebuild/repour.json'));
const {candidate,view}=chipPlan(src,data,sch,request);
const verify=(last=end.data,r=raw)=>verifyChip(src,data,sch,request,build.src,r,end.src,last,end.schematic);
const {verified:v,review}=verify();
assert.deepEqual(v,json(join(root,'recheck.json')));
assert.deepEqual(v,json(join(root,'report.json')).trial.chip);
assert.deepEqual(v,json(join(root,'poured/verified.json')));
assert.equal(v.status,'HOLD');
assert.equal(v.ref,'U700');
const rotated=request.pose.turn===270,flip=request.pose.turn===180;
assert.deepEqual(v.angle,[flip?270:rotated?180:90,90]);
assert.deepEqual(v.drc,[flip?120:rotated?179:184,0,0,0]);
assert.deepEqual(v.ratlines,[flip?33:rotated?32:31,0,0,0]);
assert.deepEqual(v.crossed,[flip?6:10,0]);
assert.equal(v.format.error,flip?16:0);
assert.equal(v.retainedFootprintVias??0,flip?12:0);
if(flip)assert.deepEqual(v.center[0],v.center[1]);
assert.deepEqual([v.pads,v.connected,v.pins,v.drills,v.vias,v.rows,v.sameNetHoles,v.edgeHoles],
 [49,34,711,614,587,2,7,4]);
assert.deepEqual(view.ports.filter(p=>p.open&&!p.touching.length),[]);
assert.deepEqual([v.anchors,v.omitted.length,v.omitted[0].net,v.omitted[0].mil],[flip?20:rotated?21:18,1,'SWCLK',.0354]);
const best=request.pose.attempts.find(t=>t.turn===request.pose.turn);
assert.equal(best.count,flip?19:rotated?21:16);
assert.equal(view.ports.filter(p=>p.residual!==null&&p.residual<=.08).length,best.count);
assert.equal(view.ports.flatMap(p=>p.holes).filter(h=>h.marginMil<0).length,4);
assert.equal(v.poured.changed,49);
for(const p of [build,end])assert.deepEqual(p.schematic.files,sch.files);
for(const t of b.shapes)assert.equal(b.rows[t.index],end.b.rows[end.b.items.get(t.id).index]);
const recovered=candidate.split('\n');
assert.equal(b.rows.filter((l,i)=>l!==recovered[i]).length,2);

// The known good design was held out from fitting.
const ref=load(baseline),audit=reviewCopper(ref.src,ref.data,ref.schematic).audit;
assert.equal(ref.b.digest,flip?'d70cc21df69443b8197234e632fbc8b6d107bd864470b293e10269f3720733c7':
 'f75e78c62745580b6aaa6bd09b7c78261effc19bcf1568ac4a55e47b1991ae85');
assert.ok(candidate===ref.src);
assert.deepEqual(review.audit.geo.files,audit.geo.files);
assert.equal(Object.keys(audit.geo.files).length,17);
assert.deepEqual(review.audit.details,audit.details);
assert.deepEqual(review.audit.geo.components,audit.geo.components);
assert.throws(()=>reviewCopper(src,data,sch),/过孔网络不符/);
assert.throws(()=>chipPlan(ref.src,ref.data,ref.schematic),/缺少完整/);
for(const mutate of [
 r=>r.pose.target=270,r=>r.pose.to[0]++,r=>r.anchors[0].net='OTHER',
 r=>r.crossed.pop(),r=>r.edited.pop(),r=>r.candidate=r.sha256
]){
 const bad=structuredClone(request);mutate(bad);
 assert.throws(()=>chipPlan(src,data,sch,bad),/请求/);
}
for(const mutate of [
 d=>d.drc.value.before.ratlines[0].end.x++,
 d=>d.pads.value.components.find(c=>c.ref===v.ref).locked=true,
 d=>d.lines.value.shapes[0][3]++,d=>d.bus.value.vias.pop(),
 d=>d.pads.value.components.find(c=>c.ref===v.ref).pads[0].angle=null
]){
 const bad=structuredClone(data);mutate(bad);
 assert.throws(()=>chipPlan(src,bad,sch));
}
for(const mutate of [
 d=>d.bus.value.lengths.find(t=>t.net==='SWCLK').length+=.0354,
 d=>d.pads.value.components.find(c=>c.ref===v.ref).pads[0].angle+=90,
 d=>d.cam.value.archive=d.cam.value.archive.slice(4),
 d=>d.bus.value.vias[0][2]+=1
]){
 const bad=structuredClone(end.data);mutate(bad);
 assert.throws(()=>verify(bad));
}
for(const p of [source,build,end,ref])p.unchanged();
console.log('PASS '+(flip?'half turn':rotated?'rotation':'translation')+', exact board recovery, 17 CAM files, 15 negative replays');
