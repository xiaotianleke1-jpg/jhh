// Replay fresh offline CLI captures. Keep the folders, board and output archives private.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {sha} from '../skills/routemind/scripts/copper.mjs';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {schematicCheck,verifyChannels,channelPlan} from '../skills/routemind/scripts/schematic.mjs';
const [dir,bad]=process.argv.slice(2);
const read=p=>JSON.parse(readFileSync(p,'utf8'));
function capture(folder){
 const p=project(folder);
 const data=Object.fromEntries(readdirSync(folder).filter(f=>/^host-\w+\.json$/.test(f)).map(f=>[f.slice(5,-5),read(join(folder,f))]));
 assert.ok(!JSON.stringify(data.pair).includes('\uFFFD'));
 return {...p,data};
}
const a=capture(join(dir,'source')),b=capture(join(dir,'trial'));
const c=capture(join(bad,'source'));
const report=read(join(dir,'report.json')),failure=read(join(bad,'report.json'));
assert.equal(a.b.digest,'99a14067462a28cfc9f0ff59a5f963504896e97e383977be589ba01b4a3b8994');
assert.equal(b.b.digest,'766bf29d00bf17184a472ab1dacaf52877cc266305b7aa33ac933756298d385f');
assert.equal(c.b.digest,'95c03d03e02e394ed25d527461707e72e5e536eab9cae09576884e8e1190922a');
assert.equal(a.schematic.digest,b.schematic.digest);assert.equal(a.schematic.digest,c.schematic.digest);
assert.equal(new Set([a,b,c].map(p=>p.data.pair.value.project)).size,3);
assert.equal(report.status,'HOLD');assert.equal(report.trial.type,'channels');
const {request}=channelPlan(a.src,a.data,a.schematic);
for(const file of ['channels.json','selected.json'])assert.deepEqual(request,read(join(dir,file)));
const verify=data=>verifyChannels(a.src,a.data,a.schematic,b.src,data);
const {after,verified:v}=verify(b.data);
assert.deepEqual(v,read(join(dir,'recheck.json')));
assert.deepEqual(v.before,report.schematic);assert.deepEqual(v.after,report.trial.schematic);
assert.equal(sha(b.src),report.trial.hash);
assert.equal(after.rows.filter(p=>p.points.length>1).length,7);
assert.equal(after.rows.filter(p=>p.schematic==='').length,25);
assert.ok(after.rows.every(p=>p.ok&&!p.channel&&p.pages.length));
assert.deepEqual([v.before.pages,v.before.components,v.before.channels,v.after.channels,v.after.pins,v.after.pads],[21,233,233,0,711,718]);
assert.deepEqual(v.drc,[1,0]);assert.deepEqual(v.ratlines,[0,0]);
assert.deepEqual([v.format.error,v.lines,v.diskOnly.length,v.matchedFiles],[16,1402,1,17]);
const ids=a.b.rows.filter((row,i)=>row!==b.b.rows[i]);
assert.equal(ids.length,233);assert.ok(ids.every(r=>r.startsWith('{"type":"COMPONENT"')));
const tamper=structuredClone(b.data);
tamper.net.value.netlist.components[Object.keys(tamper.net.value.netlist.components)[0]].props.Description='STALE';
assert.throws(()=>verify(tamper),/网表不一致/);
assert.throws(()=>verify({...b.data,cam:a.data.cam}),/同一图页/);
const changed=structuredClone(b.data.lines);changed.value.shapes[0][3]+=1;
assert.throws(()=>verify({...b.data,lines:changed}),/走线记录/);
const diff=schematicCheck(c.src,c.data,c.schematic);
assert.throws(()=>channelPlan(c.src,c.data,c.schematic),/不一致/);
assert.deepEqual(diff.summary,failure.schematic);
assert.equal(diff.summary.pinErrors,1);assert.equal(diff.summary.issues,1);
const broken=diff.rows.filter(t=>!t.ok);
assert.equal(broken.length,1);assert.equal(broken[0].pages.length,1);
assert.notEqual(broken[0].schematic,broken[0].pcb);
assert.equal(broken[0].points[0].net,broken[0].pcb);
assert.equal(failure.failed,true);assert.equal(failure.trial,undefined);
for(const file of ['channels.json','trial','recheck.json'])assert.ok(!existsSync(join(bad,file)));
console.log(JSON.stringify({status:report.status,source:v.source,candidate:v.candidateSha256,
 pages:v.before.pages,components:v.before.components,pins:v.before.pins,pads:v.before.pads,
 shared:v.before.shared,nc:v.before.nc,channelDifferences:[v.before.channels,v.after.channels],
 drc:v.drc,ratlines:v.ratlines,matchedFiles:v.matchedFiles,lines:v.lines,diskOnly:v.diskOnly.length,
 format:v.format,wrongPin:{issues:diff.summary.pinErrors,drc:failure.drc,ratlines:failure.ratlines,blocked:failure.failed}},null,2));
