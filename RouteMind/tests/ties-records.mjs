// Opt-in replay. The local capture directory contains private project data.
// Publish only counts from the object built at the end.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs';
import {tiePlan,checkTieRebuild} from '../skills/routemind/scripts/ties.mjs';
import {isolatePours} from '../skills/routemind/scripts/pair-pours.mjs';
const [root,output]=process.argv.slice(2);
assert.ok(output,'expected local run and new summary path');
const capture=key=>{
 const dir=join(root,key);
 const data=Object.fromEntries(['fmt','net','lines','lengths','pads','cam','bus','pair','drc']
  .map(k=>[k,json(join(dir,'host-'+k+'.json'))]));
 return {...project(dir),data};
};
const a=capture('source'),t=capture('trial'),f=capture('poured'),r=project(join(root,'rebuild'));
for(const q of [t,f,r]){
 assert.equal(q.schematic.digest,a.schematic.digest);
 assert.equal(q.b.uuid,a.b.uuid);
 if(q!==r)assert.ok(q.meta===a.meta);
}
const req=json(join(root,'selected.json'));
const plan=tiePlan(a.src,a.data,a.schematic,req);
assert.ok(plan.candidate===t.src);
const raw=json(join(root,'rebuild/repour.json'));
const rebuilt=isolatePours(t.src,r.src,raw,true);
assert.ok(rebuilt.candidate===f.src);
const first=plan.verify(t.src,t.data),last=plan.verify(f.src,f.data);
checkTieRebuild(a.data,t.data,raw,rebuilt.report,f.data);
const {preview:v}=plan,report=json(join(root,'poured/verified.json'));
assert.deepEqual(report,json(join(root,'recheck.json')));
assert.deepEqual(report,{...last,drc:[v.drc,first.drc,last.drc],status:'HOLD',
 outlines:rebuilt.report.outlines,changed:rebuilt.report.changed,warning:v.warning});
assert.deepEqual({...first,hash:last.hash},last);
assert.deepEqual(report.drc,[43,1,1]);
assert.equal(report.ratlines,0);
assert.equal(report.differences,88);
assert.equal(report.channels,14);
assert.equal(report.bus,160);
assert.equal(v.items.length,14);
assert.equal(v.groups,7);
assert.equal(report.plots.regions,42);
assert.equal(report.holes,5659);
const selected=structuredClone(req);
selected.ties[0].nets.reverse();
assert.throws(()=>tiePlan(a.src,a.data,a.schematic,selected),/逐处确认/);
const marker=f.data.drc.value.before.details[0].list[0].list[0];
const prior=marker.ruleName;
try{
 marker.ruleName='unexpected';
 assert.throws(()=>plan.verify(f.src,f.data),/间距项/);
}finally{marker.ruleName=prior}
for(const q of [a,t,r,f])q.unchanged();
const summary={case:'X86-PC experimental sense links, intentional contact assumed for isolated test only',
 groups:v.groups,links:v.items.length,footprints:v.footprints,stages:['input','trial','reopened after repour'],
 drc:report.drc,ratlines:[0,first.ratlines,last.ratlines],repoured:report.outlines,
 retainedPins:last.pads,removedAnonymousPads:v.items.length,drills:last.holes,components:last.components,
 unchangedMemoryLengths:last.bus,matchedPairLegs:last.pairLegs,plots:last.plots,
 remainingPinDifferences:last.differences,remainingChannelDifferences:last.channels,status:report.status};
write(output,summary);
console.log(JSON.stringify(summary));
