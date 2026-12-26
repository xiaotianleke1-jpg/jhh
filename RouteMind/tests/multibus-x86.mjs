// End-to-end replay on saved independent host outputs. Do not publish the raw inputs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs';
import {planBundle,verifyBundle,busInputs,busSelection} from '../skills/routemind/scripts/bus-agent.mjs';
const read=f=>readFileSync(join(process.argv[2],f),'utf8'),json=f=>JSON.parse(read(f));
const capture=p=>Object.fromEntries(['net','pads','fmt','lines','lengths','drc','bus'].map(k=>[k,json(p+'/host-'+k+'.json')]));
const board=p=>read(p+'/pcb/PCB.epcb2');
const src=board('source'),data=capture('source'),trial=board('trial'),b=capture('trial');
const isolated=board('poured'),last=capture('poured'),saved=board('rebuild'),raw=json('rebuild/repour.json');
const inputHash='cc4d27a370862b5d74e7ed3ffb451bd8b9d0d6c0fbf2731c629ad7de89c0b2d4';
assert.equal(sha(src),inputHash);
assert.equal(sha(trial),'c467afe428e4149881b01652ea4fb8e3fe21eb4f9a5a6380ca5b622dfd6ba303');
const {request:q,basis}=busInputs(src,data);
assert.deepEqual(q,json('bus.json'));assert.deepEqual(q,json('selected.json'));
assert.equal(q.banks.length,2);
assert.deepEqual(q.nets,Array.from({length:16},(_,i)=>'M_DATA_A'+i));
const initial=parseBoard(src);
assert.ok(q.nets.every(n=>!initial.shapes.some(s=>s.net===n)&&!initial.arcs.some(s=>s.net===n)));
for(const [i,g] of q.banks.entries()){
 assert.deepEqual(g.nets,q.nets.slice(8*i,8*i+8));
 const ref=basis.banks[i];
 assert.equal(ref.group,'A/'+i);
 assert.equal(ref.peers.length,6);
 assert.ok(ref.peers.every(p=>!basis.banks.some(t=>p.id===t.group)));
 assert.equal(ref.samples,48);
 assert.equal(ref.offsetMil,300.511718);
 assert.equal(g.targetMil,[3265.559644,2915.628652][i]);
}
assert.throws(()=>busSelection(q,{...q,banks:q.banks.toReversed()}));
const forged=structuredClone(q);
forged.banks[1].avoid=[[0,0,0,0]];
assert.throws(()=>planBundle(src,data,forged),/避让框无效/);
const {verified:v,audit}=verifyBundle(src,data,q,trial,b,saved,raw,isolated,last);
assert.deepEqual(v,json('recheck.json'));assert.deepEqual(v,json('poured/verified.json'));
const r=json('report.json');
assert.equal(r.status,'HOLD');assert.equal(r.trial.type,'bus');
assert.equal(r.trial.poured.hash,sha(isolated));assert.equal(r.trial.hash,sha(trial));
assert.deepEqual(v.ratlines,[16,0,0,0]);assert.deepEqual(v.drc,[82,162,50,50]);
assert.deepEqual([v.lines,v.vias,v.preserved,v.stale,v.outlines],[890,16,144,112,94]);
assert.equal(audit.groups.length,16);assert.equal(audit.nets,160);
assert.deepEqual(v.sequence,[1,0]);
const original=new Map(data.bus.value.lengths.map(t=>[t.net,t.length]));
const final=new Map(last.bus.value.lengths.map(t=>[t.net,t.length]));
assert.equal(original.size,160);assert.equal(final.size,160);
for(const [net,n] of original)assert.equal(final.get(net),q.nets.includes(net)?v.actual[net]:n);
const groups=v.banks.map((bank,i)=>{
 const g=q.banks[i];
 assert.deepEqual(Object.keys(bank.actual),g.nets);
 for(const n of g.nets)assert.ok(Math.abs(final.get(n)-g.targetMil)<=g.toleranceMil);
 assert.equal(bank.nativeSpreadMil,r.trial.banks[i].spreadMil);
 return {group:bank.basis.group,samples:bank.basis.samples,strobeMil:bank.basis.strobeMil,targetMil:g.targetMil,
  toleranceMil:g.toleranceMil,initialSpreadMil:bank.initialSpreadMil,nativeSpreadMil:bank.nativeSpreadMil,
  lines:bank.lines,vias:bank.vias,gaps:bank.gaps};
});
assert.equal(v.nativeSpreadMil,Math.max(...groups.map(g=>g.nativeSpreadMil)));
const candidate=parseBoard(trial);
const ids=v.jobs.flatMap(j=>[...j.top,j.via,...j.inner]);
const rows=new Set(ids.map(id=>candidate.items.get(id).index));
assert.equal(rows.size,906);
assert.ok(candidate.rows.filter((_,i)=>!rows.has(i)).join('\n')===src);
console.log(JSON.stringify({status:r.status,source:inputHash,candidate:sha(trial),groups,sequence:v.sequence,
 lines:v.lines,vias:v.vias,preserved:v.preserved,ratlines:v.ratlines,drc:v.drc,stale:v.stale,
 outlines:v.outlines,changed:v.changed,nativeLines:v.nativeLines,nativeVias:v.nativeVias,pads:v.pads,format:v.format},null,2));
