// Independent replay from original and re-opened native captures.
// Requires the lab output directory. Never commit those inputs.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {packagePlan,verifyPackage} from '../skills/routemind/scripts/package-links.mjs';
import {parseBoard} from '../skills/routemind/scripts/copper.mjs';
const root=process.argv[2];
const json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function capture(tag){
 const files=readdirSync(join(root,tag)).filter(f=>/^host-\w+\.json$/.test(f));
 return {...project(join(root,tag)),data:Object.fromEntries(files.map(f=>[f.slice(5,-5),json(join(tag,f))]))};
}
const original=capture('source'),result=capture('poured'),rebuild=project(join(root,'rebuild'));
const {src,data,b,schematic:sch}=original;
import {drillAudit,reviewDrills} from '../skills/routemind/scripts/drill-audit.mjs';
import {schematicCheck} from '../skills/routemind/scripts/schematic.mjs';
assert.equal(b.digest,'83be2ae32c61e4c0c0b650fea86cd88d254634d4bb9bd69d8b086dbd99d6fefb');
assert.equal(rebuild.schematic.digest,sch.digest);
assert.equal(result.schematic.digest,sch.digest);
const report=json('report.json'),request=json('selected.json'),raw=json('rebuild/repour.json');
const initial=schematicCheck(src,data,sch);
assert.equal(initial.summary.pinErrors,0);
assert.equal(initial.summary.pins,711);
assert.throws(()=>reviewDrills(src,data,sch),/封装过孔/);
assert.throws(()=>drillAudit(src,data,sch),/DRC/);
const {view,request:q}=packagePlan(src,data,sch);
assert.deepEqual(q,request);
assert.deepEqual(view.summary,report.packages);
assert.deepEqual(q.changes.map(v=>[v.label,v.from,v.to]),[
 ['U131.e36','VCC3V3','GND'],['U132.e37','VCC12','GND'],['U133.e38','SENSE_PGND','GND']]);
assert.deepEqual(q.fields.map(f=>f.value),['',true,true,false]);
const {candidate}=packagePlan(src,data,sch,q);
const board=parseBoard(candidate);
assert.equal(board.digest,'b4dfc3096ba91d4fe66ba2dc7c4c1aae5bff033354788c662161bfdc435471e6');
const netOnly=packagePlan(src,data,sch,{...request,fields:[]}).candidate;
// Only changing the three faulty mappings reconstructs the previous six-net board byte for byte.
assert.equal(parseBoard(netOnly).digest,'f3468a90a6edd19a9bc06d7b2c56f77389b0ff0ebcd18662eb184a8453845dcf');
assert.deepEqual(b.rows.map((s,i)=>s===board.rows[i]?0:i+1).filter(Boolean),[...q.fields,...q.changes].map(t=>t.line).sort((a,b)=>a-b));
for(const t of b.shapes)assert.equal(b.rows[t.index],result.b.rows[result.b.items.get(t.id).index]);
assert.deepEqual(b.nets,result.b.nets);
const rebuilt={saved:rebuild.src,raw,isolated:result.src};
const run=(last=result.data,r=rebuilt)=>verifyPackage(src,data,sch,request,candidate,last,r);
const {verified:v}=run();
assert.deepEqual(v,json('recheck.json'));
assert.deepEqual(v,json('poured/verified.json'));
assert.deepEqual(v,report.trial.packages);
assert.equal(report.status,'HOLD');
assert.equal(report.trial.type,'package-links');
assert.ok(['package-links.html','package-checked.html','copper-checked.html','schematic.html','index.html'].every(k=>existsSync(join(root,k))));
assert.deepEqual(v.format,[16,12]);
assert.deepEqual(v.drc,[15,0]);
assert.deepEqual(v.ratlines,[3,0]);
assert.deepEqual([v.references,v.embedded,v.settings,v.vias,v.flashes,v.drills,v.tracks,v.poured.outlines,v.unchanged],
 [12,12,4,586,2344,613,1429,49,16]);
const clean=packagePlan(result.src,result.data,sch).request;
assert.equal(clean.changes.length+clean.fields.length,0);
assert.throws(()=>packagePlan(result.src,result.data,sch,clean),/请求/);
for(const edit of [r=>r.changes.pop(),r=>r.changes[0].to='VCC5',r=>r.fields.pop(),r=>r.fields[3].value=true]){
 const bad=structuredClone(q);edit(bad);
 assert.throws(()=>packagePlan(src,data,sch,bad),/请求/);
}
for(const edit of [d=>d.bus.value.vias.find(t=>t[0]===q.changes[0].component+q.changes[0].local)[1]='VCC12',
 d=>d.pair.value.project=data.pair.value.project,d=>d.lines.value.shapes.pop(),
 d=>d.fmt.value.problems.pop()]){
 const last=structuredClone(result.data);edit(last);assert.throws(()=>run(last));
}
const stale=structuredClone(raw);stale.value.after.ratlines.push(data.drc.value.before.ratlines[0]);
assert.throws(()=>run(result.data,{...rebuilt,raw:stale}),/飞线/);
const {corrected,hash,poured,warning,...stats}=v;
console.log(JSON.stringify({...stats,correctedVias:corrected.length,repoured:poured.changed,outlines:poured.outlines,
 pinErrors:initial.summary.pinErrors,netOnlyRestoresReference:true},null,2));
