// Independent replay from original and re-opened native captures.
// Requires the lab output directory. Never commit those inputs.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {wireOptions,wirePlan,verifySignals,signalFences,zoneCheck} from '../skills/routemind/scripts/wire-signals.mjs';
import {parseBoard,topology} from '../skills/routemind/scripts/copper.mjs';
const root=process.argv[2];
const json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function capture(tag){
 const files=readdirSync(join(root,tag)).filter(f=>/^host-\w+\.json$/.test(f));
 return {...project(join(root,tag)),data:Object.fromEntries(files.map(f=>[f.slice(5,-5),json(join(tag,f))]))};
}
const original=capture('source'),result=capture('poured'),rebuild=project(join(root,'rebuild'));
const {src,data,b,schematic:sch}=original;
assert.equal(b.digest,'d367e17354e6a1f24d1ce3ccdec674f47f34c4f03df8e5882d285bb5108ec6e9');
assert.equal(result.schematic.digest,sch.digest);
assert.equal(rebuild.schematic.digest,sch.digest);
const report=json('report.json'),request=json('selected.json'),raw=json('rebuild/repour.json');
assert.equal(report.leadCount,74);
assert.equal(request.zones.length,1);
assert.equal(request.zones[0][0],16);
const options=wireOptions(src,data,sch,undefined,request.zones);
const ref=wireOptions(src,data,sch).plans[0];
const base=wirePlan(src,data,sch,ref.request),old=parseBoard(base.candidate);
const fences=signalFences(request.zones,request.routes[0].spec.layers,request.routes.flatMap(t=>t.pads.map(p=>p.center)));
assert.throws(()=>zoneCheck(base.ids.map(id=>old.items.get(id)),fences),/侵入/);
assert.deepEqual(options.plans.map(p=>p.request.routes[0].spec.width),[6,5]);
assert.deepEqual(options.plans[0].request,request);
const plan=wirePlan(src,data,sch,request),candidate=parseBoard(plan.candidate),next=result.b;
// The new default must still find the pre-existing, verified routing even
// when ground protection leaves no room around these locked fanouts.
const fallback=wireOptions(src,data,sch,undefined,request.zones,[]).plans[0].request;
assert.equal(fallback.style,'standard');
assert.deepEqual(fallback.routes,request.routes);
assert.deepEqual(fallback.gaps,request.gaps);
assert.equal(wirePlan(src,data,sch,fallback).candidate,plan.candidate);
assert.equal(candidate.digest,'b459dc4e568f8b15f243664c77c6b7dd2c771b18442c746fbf7b672e06796a52');
assert.equal(next.shapes.length,b.shapes.length+56);
assert.equal(next.deleted,b.deleted);
assert.deepEqual(next.features,b.features);
assert.deepEqual(next.nets,b.nets);
for(const t of b.shapes)assert.equal(b.rows[t.index],next.rows[next.items.get(t.id).index]);
assert.equal(request.routes.length,6);
assert.deepEqual(zoneCheck(plan.ids.map(id=>next.items.get(id)),fences),[15.7883]);
let totalMil=0,addedMil=0;
const ports=request.routes.flatMap(t=>t.ports);
assert.deepEqual(['via','end','pad'].map(kind=>ports.filter(p=>p.kind===kind).length),[17,2,1]);
for(const t of request.routes){
 const untouched=topology(b,t.net);
 assert.equal(untouched.pads.length,4);
 assert.equal(untouched.parts,t.ports.length);
 assert.deepEqual(new Set(untouched.tracks.map(v=>v.id)),new Set(t.preserved.map(v=>v.id)));
 assert.ok(t.preserved.every(v=>v.locked));
 assert.deepEqual(t.before,[]);
 assert.equal(t.air.length,untouched.parts-1);
 const {tracks,parts,ends}=topology(next,t.net);
 assert.equal(parts,1);
 assert.equal(ends.length,0);
 const added=tracks.filter(q=>plan.ids.includes(q.id));
 assert.ok(added.every(q=>q.via?q.r*2===19.685&&q.value.holeDiameter===11.811:q.r===3&&[1,2,16].includes(q.layer)));
 const length=tracks.reduce((n,q)=>n+Math.hypot(q.a[0]-q.b[0],q.a[1]-q.b[1]),0);
 const sum=list=>list.reduce((n,q)=>n+Math.hypot(q.a[0]-q.b[0],q.a[1]-q.b[1]),0);
 assert.equal(+sum(added).toFixed(4),t.newMil);
 assert.equal(+sum(untouched.tracks).toFixed(4),t.keptMil);
 addedMil+=sum(added);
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
assert.deepEqual(v.drc,[23,23,0,0]);
assert.deepEqual(v.ratlines,[14,0,0,0]);
assert.deepEqual(v.drills,[608,612]);
assert.deepEqual(v.tracks,[1386,1438]);
assert.deepEqual([v.addedLines,v.addedVias,v.protectedGroups,v.layers,v.vias,v.flashes,v.repoured,v.outlines,v.format.error,v.changedFiles.length],
 [52,4,49,4,585,2340,49,49,12,8]);
assert.throws(()=>wireOptions(result.src,result.data,sch),/未布/);
const altered=structuredClone(request);
altered.routes[0].after.pop();
assert.throws(()=>wirePlan(src,data,sch,altered),/与请求不符/);
assert.deepEqual(v.retained,{lines:57,vias:17,locked:74,ends:2});
assert.deepEqual(v.zoneGaps,[15.7883]);
// Move the nearest edge. Edits to the far edge can yield the same valid path and gap.
for(const change of [r=>r.gaps[0]++,r=>r.zones[0][4]++,r=>r.routes[0].preserved[0].locked=false,
 r=>r.routes[0].preserved.pop(),r=>r.routes[0].ports[0].at[1]++]){
 const copy=structuredClone(request);change(copy);
 assert.throws(()=>wirePlan(src,data,sch,copy),undefined,String(change));
}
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
 baseline:{addedMil:+ref.stats.newMil.toFixed(4),addedVias:ref.stats.newVias,violatesZone:true},addedMil:+addedMil.toFixed(4),
 totalMil:+totalMil.toFixed(4),changedFiles:changedFiles.length},null,2));
