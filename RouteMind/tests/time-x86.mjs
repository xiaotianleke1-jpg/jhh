// Compare two deterministic plans with identical inputs. Only the second is replayed natively here. Do not publish the raw inputs.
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
assert.equal(sha(trial),'e4143fe92aff5175329770f1289a1fdf0df44055d90131532d47c6d52b8539c9');
const q=json('selected.json'),report=json('report.json');
assert.deepEqual(q,json('bus.json'));
const {request,basis}=busInputs(src,data);
assert.deepEqual(busSelection(request,q),q);
assert.equal(q.banks.length,2);
assert.equal(q.nets.length,16);
const initial=parseBoard(src);
assert.ok(q.nets.every(n=>!initial.shapes.some(t=>t.net===n)));
for(const [i,g] of q.banks.entries()){
 assert.equal(basis.banks[i].group,'A/'+i);
 assert.deepEqual(g.timing,{topPsPerMm:6,innerPsPerMm:6.6,viaPs:4,targetPs:i?513:572,
  tolerancePs:1,packagePs:Object.fromEntries(g.nets.map((n,k)=>[n,14+2*k]))});
}
const plain=planBundle(src,data);
assert.equal(sha(plain.candidate),'c467afe428e4149881b01652ea4fb8e3fe21eb4f9a5a6380ca5b622dfd6ba303');
const {verified:v,audit}=verifyBundle(src,data,q,trial,b,saved,raw,isolated,last);
assert.deepEqual(v,json('recheck.json'));
assert.deepEqual(v,json('poured/verified.json'));
assert.equal(report.status,'HOLD');assert.equal(report.trial.type,'bus');
assert.equal(report.trial.poured.hash,sha(isolated));assert.equal(report.trial.hash,sha(trial));
assert.deepEqual(v.ratlines,[16,0,0,0]);assert.equal(v.drc[0],82);assert.deepEqual(v.drc.slice(2),[50,50]);
assert.equal(v.drc[1],50+v.stale);
assert.deepEqual([v.lines,v.vias,v.preserved,v.outlines],[874,16,144,94]);
assert.equal(audit.groups.length,16);assert.equal(audit.nets,160);
const original=new Map(data.bus.value.lengths.map(t=>[t.net,t.length]));
const final=new Map(last.bus.value.lengths.map(t=>[t.net,t.length]));
for(const [net,n] of original)assert.equal(q.nets.includes(net)?0:final.get(net),n);
const next=parseBoard(isolated),base=parseBoard(plain.candidate);
const round=x=>+x.toFixed(6);
// Sum from the disk objects without using traceLimit, estimate or measureTiming.
function score(board,g){
 const rows=g.nets.map(net=>{
  const tracks=board.shapes.filter(t=>t.net===net);
  assert.equal(tracks.filter(t=>t.via).length,1);
  const length=l=>tracks.filter(t=>!t.via&&t.layer===l).reduce((s,t)=>s+Math.hypot(t.a[0]-t.b[0],t.a[1]-t.b[1]),0);
  const a=length(1),z=length(g.layer);
  assert.ok(a>0&&z>0);
  const totalPs=(a*6+z*6.6)*.0254+4+g.timing.packagePs[net];
  return {net,totalPs,errorPs:totalPs-g.timing.targetPs,mil:a+z};
 });
 const ps=rows.map(t=>round(t.totalPs));
 return {rows,summary:{spreadPs:round(Math.max(...ps)-Math.min(...ps)),
  maxErrorPs:round(Math.max(...rows.map(t=>Math.abs(t.errorPs)))),within:rows.filter(t=>Math.abs(t.errorPs)<=1).length}};
}
const groups=q.banks.map((g,i)=>{
 const old=score(base,g),now=score(next,g),bank=v.banks[i];
 assert.equal(old.summary.within,1);assert.equal(now.summary.within,8);
 assert.deepEqual(report.bus.banks[i].timing,bank.timing);
 for(const t of now.rows){
  const m=bank.timing.rows.find(r=>r.net===t.net);
  assert.equal(round(t.totalPs),m.totalPs);assert.equal(round(t.errorPs),m.errorPs);
  assert.ok(Math.abs(t.mil-final.get(t.net))<1.1e-6);
  assert.equal(m.within,true);
 }
 assert.equal(now.summary.maxErrorPs,bank.timing.maxErrorPs);
 assert.equal(now.summary.spreadPs,bank.timing.spreadPs);
 return {group:basis.banks[i].group,targetPs:g.timing.targetPs,planar:old.summary,compensated:now.summary,
  planarSpreadMil:bank.nativeSpreadMil,lines:bank.lines,vias:bank.vias};
});
const candidate=parseBoard(trial),ids=v.jobs.flatMap(j=>[...j.top,j.via,...j.inner]);
const rows=new Set(ids.map(id=>candidate.items.get(id).index));
assert.equal(rows.size,890);
assert.ok(candidate.rows.filter((_,i)=>!rows.has(i)).join('\n')===src);
console.log(JSON.stringify({status:report.status,source:inputHash,candidate:sha(trial),assumed:true,
 topPsPerMm:6,innerPsPerMm:6.6,viaPs:4,tolerancePs:1,packagePs:[14,16,18,20,22,24,26,28],
 groups,sequence:v.sequence,lines:v.lines,vias:v.vias,preserved:v.preserved,ratlines:v.ratlines,drc:v.drc,stale:v.stale,
 outlines:v.outlines,changed:v.changed,nativeLines:v.nativeLines,nativeVias:v.nativeVias,pads:v.pads,format:v.format},null,2));
