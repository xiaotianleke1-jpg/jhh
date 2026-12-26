// Requires the user's local FOC840 test output. No project files included.
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {drillPlan,drillRequest,drillAudit,verifyDrills} from '../skills/routemind/scripts/drill-audit.mjs';
import {physicalState} from '../skills/routemind/scripts/pad-proof.mjs';
const root=process.argv[2],json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function capture(tag){
 const files=readdirSync(join(root,tag)).filter(f=>/^host-\w+\.json$/.test(f));
 return {...project(join(root,tag)),data:Object.fromEntries(files.map(f=>[f.slice(5,-5),json(join(tag,f))]))};
}
const before=capture('source'),after=capture('trial');
const {src,data,schematic:sch}=before;
assert.equal(before.b.digest,'a9382201f45d4780812d291f2210032f0a1c56f59952aa3605ed9793091d0548');
assert.equal(after.b.digest,'62d620ab916a48111d30790b304f540b5b4cbd5a20d852065c800416e62797ed');
assert.equal(after.schematic.digest,sch.digest);
const audit=drillAudit(src,data,sch),req=json('selected.json');
assert.deepEqual(drillRequest(audit),req);
const plan=drillPlan(src,data,sch,req);
assert.ok(plan.candidate===after.src);
const verify=last=>verifyDrills(src,data,sch,req,after.src,last).verified;
const verified=verify(after.data);
assert.deepEqual(verified,json('recheck.json'));
assert.equal(json('report.json').trial.type,'smd-holes');
assert.ok(existsSync(join(root,'drills-checked.html')));
assert.deepEqual([verified.status,verified.files,verified.definitions,verified.instances,verified.components,verified.pins,
 verified.lines,verified.diskOnly,verified.drc,verified.ratlines],['HOLD',17,60,111,10,711,1402,1,0,0]);
assert.deepEqual([audit.total,audit.boardVias,audit.embedded.length,audit.through,audit.mounts,audit.offsets.length,
 audit.pads,audit.probeRows,audit.aliases.length,audit.format.error,audit.viaFindings],[617,578,12,23,4,8,718,741,33,16,12]);
assert.deepEqual(audit.exposure,{flashes:695,intersections:34});
assert.deepEqual([audit.onPad.length,audit.onPad.filter(p=>p.marginMil<0).length],[22,11]);
assert.ok(audit.embedded.every(v=>v.net==='GND'&&v.land===v.ref+'.9'));
assert.ok(audit.onPad.some(v=>v.land==='U700.49'&&v.marginMil>100));
assert.ok(audit.onPad.some(v=>v.land==='U700.48'&&v.marginMil<0));
assert.deepEqual(after.b.features,before.b.features);
assert.deepEqual(after.b.shapes,before.b.shapes);
assert.equal(before.b.rows.length,after.b.rows.length);
let changed=0;
for(const [i,line] of before.b.rows.entries()){
 const other=after.b.rows[i];if(line===other)continue;
 assert.ok(line.startsWith('{"type":"PAD"'));
 assert.ok(line.replace('"hole":{"holeType":"ROUND","width":0,"height":0}','"hole":null')===other);
 changed++;
}
assert.equal(changed,60);
// This audit cannot release a board to routing. The generic checks remain strict.
assert.throws(()=>physicalState(src,data.net,data.pads),/孔类型/);
assert.throws(()=>physicalState(after.src,after.data.net,after.data.pads),/物理焊盘/);
for(const edit of [q=>q.groups.pop(),q=>q.groups[0].pads[0].instances.pop(),q=>q.groups[2].refs.push('extra'),
 q=>q.viaPads[0].marginMil++,q=>q.sha256='old',q=>q.schematicHash='old',q=>q.force=true]){
 const r=structuredClone(req);edit(r);assert.throws(()=>drillPlan(src,data,sch,r),/复核请求/);
}
for(const edit of [
 d=>d.pads.value.components.find(c=>c.ref==='U131').map.find(m=>m.primitiveId==='e36').net='other',
 d=>d.pads.value.components.find(c=>c.ref==='U700').pads[0].hole=['ROUND',1],
 d=>d.fmt.value.problems.find(p=>p.code==='REF_DANGLING').id='unknown',
 d=>d.lines.value.source='bad'
]){
 const copy=structuredClone(data);edit(copy);
 assert.throws(()=>drillPlan(src,copy,sch,req));
}
assert.throws(()=>verify(data),/复检失败/);
assert.throws(()=>verifyDrills(src,data,sch,req,after.src+'\n',after.data),/额外|之外/);
const {warning,...summary}=verified;
console.log(JSON.stringify({...summary,boardVias:audit.boardVias,platedPads:audit.through,mounts:audit.mounts,
 offsetHoles:audit.offsets.length,pads:audit.pads,probeAliases:audit.aliases.length,confirmedViaReferences:audit.viaFindings,
 exposure:audit.exposure},null,2));
