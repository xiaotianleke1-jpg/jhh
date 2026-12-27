// Independent replay from original and re-opened native captures.
// Requires the lab output directory. Never commit those inputs.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {treeOptions,treePlan} from '../skills/routemind/scripts/tree-route.mjs';
import {parseBoard,topology} from '../skills/routemind/scripts/copper.mjs';
import {verifyTrees} from '../skills/routemind/scripts/via-verify.mjs';
const root=process.argv[2];
const json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function capture(tag){
 const files=readdirSync(join(root,tag)).filter(f=>/^host-\w+\.json$/.test(f));
 return {...project(join(root,tag)),data:Object.fromEntries(files.map(f=>[f.slice(5,-5),json(join(tag,f))]))};
}
const original=capture('source'),result=capture('poured'),rebuild=project(join(root,'rebuild'));
const {src,data,b,schematic:sch}=original;
assert.equal(b.digest,'3ccd6b07044801da97185bb928fac5e97f8f30386753c7e7de8f6c199addbeef');
assert.equal(result.schematic.digest,sch.digest);
assert.equal(rebuild.schematic.digest,sch.digest);
const request=json('selected.json'),raw=json('rebuild/repour.json'),report=json('report.json');
const options=treeOptions(src,data,sch);
assert.equal(options.plans.length,1);
assert.deepEqual(options.plans[0].request,request);
const order=request.routes.map(t=>t.net);
assert.equal(order.length,4);
assert.equal(request.routes.flatMap(t=>t.pads).length,16);
assert.equal(options.plans[0].unchanged.length,2);
assert.ok(options.attempts.some(a=>a.reason?.includes('底层线长')));
const plan=treePlan(src,data,sch,order,request);
assert.equal(parseBoard(plan.candidate).digest,'48349245b802dc7823935257c65052f19e518d924809a1dff98ed5fd2db8ea39');
assert.equal(result.b.deleted,b.deleted);
assert.equal(result.b.rows.at(-1),b.rows.at(-1));
for(const t of b.shapes){
 if(order.includes(t.net))assert.ok(!result.b.items.has(t.id));
 else assert.deepEqual(result.b.items.get(t.id).value,t.value);
}
for(const net of order){
 const t=topology(result.b,net);
 assert.equal(t.parts,1);assert.equal(t.ends.length,0);
 assert.equal(t.pads.length,4);
 assert.ok(t.tracks.every(s=>plan.ids.includes(s.id)));
}
const run=(last=result.data,repour=raw,isolated=result.src)=>verifyTrees(src,data,sch,request,plan.candidate,rebuild.src,repour,isolated,last);
const {verified:v}=run();
assert.deepEqual(json('recheck.json'),v);
assert.deepEqual(json('poured/verified.json'),v);
assert.equal(report.trial.type,'route-trees');assert.equal(report.status,'HOLD');
assert.deepEqual(report.trial.trees,v);
assert.equal(report.trial.hash,result.b.digest);
assert.ok(['drills.html','tree-routes.html','drills-checked.html'].every(k=>existsSync(join(root,k))));
assert.deepEqual(v.drc,[0,55,0,0]);assert.deepEqual(v.ratlines,[0,0,0,0]);
assert.deepEqual(v.tracks,[1407,1417]);assert.deepEqual(v.overlaps,[19,17]);assert.deepEqual(v.edges,[8,8]);
assert.deepEqual(v.routedVias,[16,12]);assert.deepEqual(v.routedLines,[50,60]);
assert.deepEqual([v.repoured,v.outlines,v.vias,v.flashes,v.drills,v.pins,v.format.error,v.changedFiles.length],
 [49,49,586,2344,613,711,16,7]);
const edited=structuredClone(request);
edited.routes[0].after[0][1][0]++;
assert.throws(()=>treePlan(src,data,sch,order,edited),/复核请求/);
assert.throws(()=>treePlan(src,data,sch,[order[0],order[0]]),/不同网络/);
assert.throws(()=>treePlan(src,data,sch,['SENSE_PGND']),/铺铜/);
for(const edit of [d=>d.bus.value.vias[0][2]++,d=>d.bus.value.lengths[0].length++,d=>d.lines.value.shapes.pop(),
 d=>d.pair.value.project=data.pair.value.project]){
 const copy=structuredClone(result.data);edit(copy);assert.throws(()=>run(copy));
}
const forged=structuredClone(raw);
forged.value.before.details[0].list[0].list[0].explanation.errData.obj2='other';
assert.throws(()=>run(result.data,forged),/冲突/);
const split=structuredClone(raw);
split.value.after.ratlines.push({net:'SENSE_PGND'});
assert.throws(()=>run(result.data,split),/飞线|重铺/);
assert.throws(()=>run(result.data,raw,result.src+'\n'),/隔离/);
const {hash,items,warning,changedFiles,routes,...stats}=v;
console.log(JSON.stringify({...stats,unchangedOutputs:17-changedFiles.length,
 searches:options.attempts.length,kept:options.plans[0].unchanged.length,
 routes:routes.map(({net,...r})=>r)},null,2));
