// Independent replay from original and re-opened native captures.
// Requires the lab output directory. Never commit those inputs.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {planePlan,verifyPlane,reviewCopper} from '../skills/routemind/scripts/plane.mjs';
import {drillAudit} from '../skills/routemind/scripts/drill-audit.mjs';
import {parseBoard,topology} from '../skills/routemind/scripts/copper.mjs';
const root=process.argv[2];
const json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function capture(tag){
 const files=readdirSync(join(root,tag)).filter(f=>/^host-\w+\.json$/.test(f));
 return {...project(join(root,tag)),data:Object.fromEntries(files.map(f=>[f.slice(5,-5),json(join(tag,f))]))};
}
const original=capture('source'),result=capture('poured'),rebuild=project(join(root,'rebuild'));
const {src,data,b,schematic:sch}=original;
assert.equal(b.digest,'07e075dc97ea69414a872fb78251768c8cb7ed351d162f7fbcae79661410fd0a');
assert.equal(result.schematic.digest,sch.digest);
assert.equal(rebuild.schematic.digest,sch.digest);
const report=json('report.json'),request=json('selected.json'),raw=json('rebuild/repour.json');
const plan=planePlan(src,data,sch,request);
assert.equal(plan.request.witnesses.length,86);
assert.equal(plan.local.vias.length,1);
assert.equal(plan.request.net,'SENSE_PGND');
assert.equal(plan.request.land,'C111.2');
assert.equal(plan.request.lengthMil,24);
assert.equal(parseBoard(plan.candidate).digest,'1f7d87cc0461984bc066343e2dd1e253aa4c1a9f4dbd0980d737fcfb619e3017');
const {b:next}=result,[wire,via]=plan.ids;
for(const t of b.shapes)assert.equal(b.rows[t.index],next.rows[next.items.get(t.id).index]);
const {connected}=topology(next,request.net);
assert.ok(connected(next.items.get(via),next.items.get(request.source)));
assert.ok(connected(next.items.get(wire),next.features.find(f=>f.label===request.land)));
assert.equal(next.shapes.length,b.shapes.length+2);
assert.equal(next.deleted,b.deleted);
assert.deepEqual(next.features,b.features);
assert.deepEqual(next.nets,b.nets);
assert.throws(()=>drillAudit(src,data,sch),/DRC/);
const run=(last=result.data,repour=raw,isolated=result.src)=>verifyPlane(src,data,sch,request,plan.candidate,rebuild.src,repour,isolated,last);
const {verified:v,review:z}=run();
assert.deepEqual(v,json('recheck.json'));
assert.deepEqual(v,json('poured/verified.json'));
assert.equal(report.status,'HOLD');
assert.equal(report.trial.type,'stitch-plane');
assert.deepEqual(report.trial.plane,v);
assert.deepEqual(report.copper,plan.review.report);
assert.ok(!report.notes.some(n=>n.reason.includes('物理焊盘数量不符')));
assert.ok(['copper.html','copper-checked.html','schematic.html','index.html'].every(k=>existsSync(join(root,k))));
assert.deepEqual(v.drc,[2,2,0,0]);
assert.deepEqual(v.ratlines,[1,0,0,0]);
assert.deepEqual(v.targetVias,[86,87]);
assert.deepEqual(v.drills,[613,614]);
assert.deepEqual(v.tracks,[1417,1418]);
assert.deepEqual([v.protectedGroups,v.layers,v.vias,v.flashes,v.repoured,v.outlines,v.format.error,v.changedFiles.length],
 [49,4,587,2348,49,49,16,8]);
assert.ok(z.report.groups.length===3&&z.report.groups.every(g=>g.pads===9&&g.holes.length===4&&g.mappings===13));
assert.throws(()=>planePlan(result.src,result.data,sch),/唯一断路/);
for(const edit of [q=>q.to[1]++,q=>q.witnesses.pop(),q=>q.hole++,q=>q.rat.reverse()]){
 const tampered=structuredClone(request);edit(tampered);
 assert.throws(()=>planePlan(src,data,sch,tampered),/补孔请求不符/);
}
const altered=structuredClone(data);
altered.pads.value.components.find(p=>p.ref==='U131').map.at(-1).net='INVALID';
assert.throws(()=>reviewCopper(src,altered,sch),/过孔映射/);
const wrong=structuredClone(data);
wrong.drc.value.before.ratlines[0].end.x++;
assert.throws(()=>planePlan(src,wrong,sch),/身份不符/);
const stale=structuredClone(raw);
stale.value.before.details[0].list[0].list[0].explanation.errData.obj2=request.source;
assert.throws(()=>run(result.data,stale),/冲突/);
const split=structuredClone(raw);
split.value.after.ratlines.push(data.drc.value.before.ratlines[0]);
assert.throws(()=>run(result.data,split),/飞线/);
for(const edit of [d=>d.bus.value.vias.find(v=>v[0]===via)[2]++,d=>d.lines.value.shapes.pop(),
 d=>d.bus.value.lengths[0].length++,d=>d.pair.value.project=data.pair.value.project]){
 const copy=structuredClone(result.data);edit(copy);assert.throws(()=>run(copy));
}
const {items,branch,hash,warning,changedFiles,...stats}=v;
console.log(JSON.stringify({...stats,addedLines:1,addedVias:1,changedFiles:changedFiles.length,
 embedded:z.report.embedded,footprints:z.report.groups.length,pads:z.report.pads,
 layersBefore:plan.review.report.layers,layersAfter:z.report.layers},null,2));
