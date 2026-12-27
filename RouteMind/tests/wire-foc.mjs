// Independent replay from original and re-opened native captures.
// Requires the lab output directory. Never commit those inputs.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {wireOptions,wirePlan,verifySignals} from '../skills/routemind/scripts/wire-signals.mjs';
import {parseBoard,topology} from '../skills/routemind/scripts/copper.mjs';
const root=process.argv[2];
const json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function capture(tag){
 const files=readdirSync(join(root,tag)).filter(f=>/^host-\w+\.json$/.test(f));
 return {...project(join(root,tag)),data:Object.fromEntries(files.map(f=>[f.slice(5,-5),json(join(tag,f))]))};
}
const original=capture('source'),result=capture('poured'),rebuild=project(join(root,'rebuild'));
const {src,data,b,schematic:sch}=original;
assert.equal(b.digest,'e10664bea9eed4eb408b1366ad386d1e47f71ba0a6d78b46d546aa1f62df1565');
assert.equal(result.schematic.digest,sch.digest);
assert.equal(rebuild.schematic.digest,sch.digest);
const report=json('report.json'),request=json('selected.json'),raw=json('rebuild/repour.json');
const options=wireOptions(src,data,sch);
assert.deepEqual(options.plans.map(p=>p.request.routes[0].spec.width),[6,5]);
assert.deepEqual(options.plans[0].request,request);
const plan=wirePlan(src,data,sch,request),candidate=parseBoard(plan.candidate),next=result.b;
assert.equal(candidate.digest,'fe9a46db19a9b79ca60ca0c8489d82c72a1e7349b5fc18ff1ee11458ef0ed9fd');
assert.equal(next.shapes.length,b.shapes.length+122);
assert.equal(next.deleted,b.deleted);
assert.deepEqual(next.features,b.features);
assert.deepEqual(next.nets,b.nets);
for(const t of b.shapes)assert.equal(b.rows[t.index],next.rows[next.items.get(t.id).index]);
assert.equal(request.routes.length,6);
let totalMil=0;
for(const t of request.routes){
 const untouched=topology(b,t.net);
 assert.equal(untouched.pads.length,4);
 assert.equal(untouched.parts,4);
 assert.equal(untouched.tracks.length,0);
 assert.deepEqual(t.before,[]);
 assert.equal(t.air.length,3);
 const {tracks,parts,ends}=topology(next,t.net);
 assert.equal(parts,1);
 assert.equal(ends.length,0);
 assert.ok(tracks.every(q=>q.via?q.r*2===19.685&&q.value.holeDiameter===11.811:q.r===3&&[1,2,16].includes(q.layer)));
 const length=tracks.reduce((n,q)=>n+Math.hypot(q.a[0]-q.b[0],q.a[1]-q.b[1]),0);
 assert.equal(+length.toFixed(4),t.newMil);
 totalMil+=length;
}
const run=(last=result.data,repour=raw,isolated=result.src)=>verifySignals(src,data,sch,request,plan.candidate,rebuild.src,repour,isolated,last);
const {verified:v}=run();
assert.deepEqual(v,json('recheck.json'));
assert.deepEqual(v,json('poured/verified.json'));
assert.equal(report.status,'HOLD');
assert.equal(report.trial.type,'wire-signals');
assert.deepEqual(report.trial.signals,v);
assert.equal(report.signalCount,2);
assert.ok(['signals.html','copper-checked.html','schematic.html','index.html'].every(k=>existsSync(join(root,k))));
assert.deepEqual(v.drc,[24,108,0,0]);
assert.deepEqual(v.ratlines,[18,0,0,0]);
assert.deepEqual(v.drills,[591,613]);
assert.deepEqual(v.tracks,[1329,1429]);
assert.deepEqual([v.addedLines,v.addedVias,v.protectedGroups,v.layers,v.vias,v.flashes,v.repoured,v.outlines,v.format.error,v.changedFiles.length],
 [100,22,49,4,586,2344,49,49,16,8]);
assert.throws(()=>wireOptions(result.src,result.data,sch),/未布/);
const altered=structuredClone(request);
altered.routes[0].after.pop();
assert.throws(()=>wirePlan(src,data,sch,altered),/与请求不符/);
const wrong=structuredClone(data);
wrong.drc.value.before.ratlines[0].end.x++;
assert.throws(()=>wireOptions(src,wrong,sch),/飞线/);
const changed=structuredClone(data);
changed.net.value.netlist.designRule.netRule[request.routes[0].net].ruleMap.TrackPhysics='custom';
assert.throws(()=>wireOptions(src,changed,sch));
const stale=structuredClone(raw);
stale.value.before.details[0].list[0].list[0].explanation.errData.obj2=b.shapes[0].id;
assert.throws(()=>run(result.data,stale),/冲突/);
const split=structuredClone(raw);
split.value.after.ratlines.push(data.drc.value.before.ratlines[0]);
assert.throws(()=>run(result.data,split),/飞线/);
for(const edit of [d=>d.bus.value.vias.find(v=>plan.ids.includes(v[0]))[2]++,d=>d.lines.value.shapes.pop(),
 d=>d.bus.value.lengths[0].length++,d=>d.pair.value.project=data.pair.value.project]){
 const copy=structuredClone(result.data);edit(copy);assert.throws(()=>run(copy));
}
const {items,routes,hash,warning,changedFiles,...stats}=v;
console.log(JSON.stringify({...stats,netCount:routes.length,padCount:routes.reduce((n,t)=>n+t.pads,0),
 totalMil:+totalMil.toFixed(4),changedFiles:changedFiles.length},null,2));
