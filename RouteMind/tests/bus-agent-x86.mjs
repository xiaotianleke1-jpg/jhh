// End-to-end replay on saved independent host outputs. Do not publish the raw inputs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs';
import {planBundle,verifyBundle,busInputs} from '../skills/routemind/scripts/bus-agent.mjs';
const read=f=>readFileSync(join(process.argv[2],f),'utf8'),json=f=>JSON.parse(read(f));
const capture=p=>Object.fromEntries(['net','pads','fmt','lines','lengths','drc','bus'].map(k=>[k,json(p+'/host-'+k+'.json')]));
const board=p=>read(p+'/pcb/PCB.epcb2');
const src=board('source'),data=capture('source'),trial=board('trial'),b=capture('trial');
const isolated=board('poured'),last=capture('poured'),saved=board('rebuild'),raw=json('rebuild/repour.json');
const boardHash='3e4aaaefbfb1c251daafc596bbfcebf66edcb0c6cb4ff8ab40b3f9a45e7f5b68';
assert.equal(sha(src),boardHash);
assert.equal(sha(trial),'d9eae97c60e84aa402934a82986afbc652607a6acb673083dbc2709fd245f956');
// No request, reference board or experimental lengths supplied.
const p=planBundle(src,data);
assert.ok(p.candidate===trial);
const {basis,request:q}=p;
assert.deepEqual(q,json('bus.json'));assert.deepEqual(q,json('selected.json'));
assert.deepEqual([q.from,q.to,q.pitchMil,q.widthMil,q.layer,q.diameterMil,q.holeMil],['CPU1','DIMMA1',31.5,3.5,15,18,10]);
assert.deepEqual([basis.group,basis.peers.length,basis.samples,basis.strobeMil,basis.offsetMil,q.targetMil],
 ['A/0',7,56,2965.047926,302.236603,3267.284529]);
assert.equal(q.nets.length,8);
assert.ok(q.nets.every((n,i)=>n==='M_DATA_A'+i));
const inputs=parseBoard(src);
assert.ok(q.nets.every(n=>!inputs.shapes.some(s=>s.net===n)&&!inputs.arcs.some(s=>s.net===n)));
assert.deepEqual([p.report.lines,p.report.vias],[370,8]);
const {verified:v,audit}=verifyBundle(src,data,q,trial,b,saved,raw,isolated,last);
assert.deepEqual(v,json('recheck.json'));assert.deepEqual(v,json('poured/verified.json'));
const r=json('report.json');
assert.equal(r.status,'HOLD');assert.equal(r.trial.type,'bus');
assert.equal(r.trial.poured.hash,sha(isolated));assert.equal(r.trial.hash,sha(trial));
assert.deepEqual(v.ratlines,[8,0,0,0]);assert.deepEqual(v.drc,[66,126,50,50]);
assert.deepEqual([v.stale,v.preserved,v.changed,v.outlines],[76,152,94,94]);
assert.equal(audit.groups.length,16);assert.equal(audit.nets,160);
assert.equal(v.nativeSpreadMil,4.745166);assert.equal(v.nativeSpreadMil,r.trial.spreadMil);
assert.ok(Object.values(v.actual).every(n=>Math.abs(q.targetMil-n)<=q.toleranceMil));
const before=data.bus.value.lengths,after=new Map(last.bus.value.lengths.map(t=>[t.net,t.length]));
assert.equal(before.length,160);
for(const row of before)assert.equal(after.get(row.net),q.nets.includes(row.net)?v.actual[row.net]:row.length);
const bad=structuredClone(data);
bad.bus.value.lengths.find(t=>q.nets.includes(t.net)).length=.01;
assert.throws(()=>busInputs(src,bad),/原生长度/);
bad.bus.value.lengths=data.bus.value.lengths.map(o=>({...o}));
bad.bus.value.lengths.find(t=>t.net==='M_DATA_A10').length+=1;
assert.throws(()=>busInputs(src,bad),/原生线长/);
const summary={status:'HOLD',source:boardHash,candidate:r.trial.hash,basis,spec:{layer:q.layer,widthMil:q.widthMil,
 pitchMil:q.pitchMil,diameterMil:q.diameterMil,holeMil:q.holeMil,toleranceMil:q.toleranceMil},
 lines:v.lines,vias:v.vias,actual:v.actual,spreadMil:v.nativeSpreadMil,initialSpreadMil:v.initialSpreadMil,
 offsetMil:v.measuredOffsetMil,unchangedLengths:v.preserved,ratlines:v.ratlines,drc:v.drc,stale:v.stale,
 outlines:v.outlines,updated:v.changed,gaps:v.gaps,
 limitation:'单组受控实验，数据与选通分组按名称推断。几何参考不能验证时序、阻抗、回流路径或实板性能。'};
console.log(JSON.stringify(summary,null,2));
