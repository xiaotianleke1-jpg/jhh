// Replay a private four-stage trial without opening EDA or writing to it.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {seriesOptions,seriesPlan,checkRow,verifySeries} from '../skills/routemind/scripts/series-bank.mjs';
const root=process.argv[2],json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function load(tag){
 const folder=join(root,tag),data={};
 for(const f of readdirSync(folder))if(/^host-\w+\.json$/.test(f))data[f.slice(5,-5)]=json(join(tag,f));
 return {...project(folder),data};
}
const start=load('source'),mid=load('placed'),end=load('poured'),rebuilt=project(join(root,'rebuild'));
const {src,data,schematic:sch,b}=start;
const request=json('selected.json'),raw=json('rebuild/repour.json');
const plan=seriesPlan(src,data,sch,request),options=seriesOptions(src,data,sch,plan.review);
assert.equal(b.digest,'9fdc7889d70e219b88a423fff3699d87ae21b74d15b9fbfe68c0e45da7a61d1b');
assert.equal(plan.placed,mid.src);
assert.deepEqual(options.plans.find(t=>t.request.gap===request.gap).request,request);
assert.deepEqual(options.plans.map(p=>p.request.gap),[24,18,30]);
assert.deepEqual(request.moves.map(m=>m.ref),['R732','R731','R730','R735','R734','R733']);
assert.equal(new Set(request.moves.flatMap(t=>[t.input,t.output])).size,12);
assert.equal(request.routes.length,12);
assert.equal(request.routes.flatMap(t=>t.pads).length,36);
assert.equal(b.rows.filter((l,i)=>l!==mid.b.rows[i]).length,12);
for(const p of [mid,rebuilt,end])assert.deepEqual(sch.files,p.schematic.files);
for(const t of b.shapes)assert.equal(b.rows[t.index],end.b.rows[end.b.items.get(t.id).index]);
const verify=(last=end.data)=>verifySeries(src,data,sch,request,mid.data,plan.candidate,rebuilt.src,raw,end.src,last).verified;
const v=verify();
assert.deepEqual(v,json('recheck.json'));
assert.deepEqual(v,json('poured/verified.json'));
assert.deepEqual(v,json('report.json').trial.series);
assert.equal(v.status,'HOLD');
assert.deepEqual(v.ratlines,[24,0,0,0]);assert.deepEqual([v.drc[0],...v.drc.slice(2)],[36,0,0]);
assert.deepEqual([v.pins,v.layers,v.protectedGroups,v.repoured,v.diskOnly,v.addedVias],[711,4,49,49,1,4]);
assert.deepEqual(v.drills,[608,612]);assert.deepEqual(v.format,{error:0,warning:0,info:1});
for(const edit of [
 r=>r.moves[0].to[0]++,r=>r.moves[1].input='OTHER',r=>r.routes[0].after.pop(),r=>r.placed=r.sha256
]){
 const bad=structuredClone(request);edit(bad);
 assert.throws(()=>seriesPlan(src,data,sch,bad),/请求/);
}
for(const edit of [
 d=>d.pads.value.components.find(t=>t.ref==='R730').x++,
 d=>d.drc.value.before.ratlines.pop(),
 d=>d.pair.value.pcb.netClass={tampered:true}
]){
 const bad=structuredClone(mid.data);edit(bad);
 assert.throws(()=>checkRow(plan,src,data,sch,bad));
}
for(const edit of [
 d=>d.bus.value.lengths[0].length++,d=>d.bus.value.vias.pop(),d=>d.cam.value.archive=d.cam.value.archive.slice(4)
]){
 const bad=structuredClone(end.data);edit(bad);assert.throws(()=>verify(bad));
}
for(const p of [start,mid,rebuilt,end])p.unchanged();
console.log('PASS four independent projects, physical component/pad shifts, original copper and ten negative cases');
