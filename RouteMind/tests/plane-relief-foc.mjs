// Replay a private lab run. Only the aggregate result is kept in Git.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {escapeOptions,escapePlan,verifyEscapes,escapeChoices,escapeGroup,reliefPlots} from '../skills/routemind/scripts/fanout.mjs';
import {plotInset,regionsFor} from '../skills/routemind/scripts/plane-relief.mjs';
import {sha} from '../skills/routemind/scripts/copper.mjs';
import {hostVias} from '../skills/routemind/scripts/via-verify.mjs';

const root=process.argv[2];
const json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function capture(tag){
 const files=readdirSync(join(root,tag)).filter(f=>/^host-\w+\.json$/.test(f));
 return {...project(join(root,tag)),data:Object.fromEntries(files.map(f=>[f.slice(5,-5),json(join(tag,f))]))};
}
const {src,b,data,schematic:sch}=capture('source'),end=capture('poured'),rebuild=project(join(root,'rebuild'));
const raw=json('rebuild/repour.json'),request=json('selected.json'),report=json('report.json');
assert.equal(sch.digest,end.schematic.digest);
assert.equal(sch.digest,rebuild.schematic.digest);
const opts=escapeChoices(src,data,sch),direct=escapeGroup(opts);
const plane=opts.ctx.review.regions.get(16).find(t=>t.net==='VCC3V3'&&t.vias.length===31);
const clearance=plotInset(b,16,plane);
assert.equal(clearance,14.1);
const guard={net:plane.net,layer:16,ids:new Set(plane.vias.map(t=>t.id)),clearance};
const board=opts.ctx.b;
const mock={...board,shapes:board.shapes.filter(t=>!direct.old.includes(t)).concat(
 [...direct.jobs,...direct.detours].flatMap(t=>t.copper))};
assert.deepEqual(regionsFor(board,guard).map(t=>t.length),[31]);
assert.deepEqual(regionsFor(mock,guard).map(t=>t.length),[29,1,1]);
const {plan,request:derived,blocked,ctx}=escapeOptions(src,data,sch);
assert.deepEqual(derived,request);
assert.deepEqual(blocked,[]);
assert.equal(sha(plan.candidate),'592a49e9b82930ebf9bd0868c5e5597225c3f5644d1c2b0a324b1c0b7e7f1565');
const {verified:v,audit,review}=verifyEscapes(src,data,sch,request,plan.candidate,rebuild.src,raw,end.src,end.data);
assert.deepEqual(v,json('recheck.json'));
assert.deepEqual(v,json('poured/verified.json'));
assert.deepEqual(v,report.trial.escape);
assert.equal(report.trial.type,'escape-vias');
assert.equal(report.status,'HOLD');
assert.equal(v.hash,end.b.digest);
assert.equal(v.source,b.digest);
assert.deepEqual(v.items,['U700.26','U700.2']);
assert.deepEqual(v.edges,[2,0]);
assert.deepEqual(v.overlaps,[22,20]);
assert.deepEqual(v.drc,[0,31,0,0]);
assert.deepEqual(v.ratlines,[0,0,0,0]);
assert.deepEqual(v.tracks,[1441,1461]);
assert.deepEqual(v.sections.map(t=>t.net),['USART2_TX','NRST']);
assert.ok(v.sections.every(t=>t.layer===16&&t.mil[0]>20&&t.mil[1]>=8));
assert.deepEqual(v.detours.map(t=>t.net),['PWM_WL','VCC3V3','USART2_TX','NRST','SENS5_ADC']);
assert.deepEqual(v.detours.slice(1).map(t=>t.kind),['feed','shift','anchor','jog']);
assert.deepEqual([v.relocated,v.linesRemoved,v.linesCreated,v.protectedGroups,v.pins,v.drills,v.vias,v.flashes],[5,12,32,49,711,614,587,2348]);
assert.equal(v.diskOnly,1);
assert.deepEqual(v.format,{error:0,warning:0,info:1});
assert.ok(['fanout.html','fanout-checked.html','drills-checked.html','copper-checked.html'].every(f=>existsSync(join(root,f))));
const viaSet=b.shapes.filter(t=>t.via);
assert.equal(viaSet.filter(t=>t.value.locked).length,12);
assert.deepEqual(viaSet.filter(t=>!eqPos(t,end.b.items.get(t.id))).map(t=>t.id).sort(),[...plan.changed].sort());
function eqPos(t,q){return t.a.every((n,i)=>n===q.a[i])}
for(const t of viaSet){
 const q=end.b.items.get(t.id);
 assert.deepEqual(q.value,{...t.value,centerX:q.a[0],centerY:q.a[1]});
 if(t.value.locked)assert.deepEqual(q.a,t.a);
}
const plots=reliefPlots(ctx.review,review,request.detours);
assert.equal(plots.length,2);
assert.equal(plots.filter(r=>r.before.xy[0]!==r.after.xy[0]).length,1);
assert.deepEqual(plots.map(r=>[r.before.count,r.after.count]),[[31,31],[31,31]]);
assert.deepEqual(regionsFor(end.b,guard).map(t=>t.length),[31]);
for(const change of [
 q=>q.detours.pop(),
 q=>q.detours[1].relief.inset=8,
 q=>q.detours[3].to[0]++,
 q=>q.moves.reverse()
]){
 const fake=structuredClone(request);change(fake);
 assert.throws(()=>escapePlan(src,data,sch,fake),/联合移孔/);
}
const missing=structuredClone(end.data.bus);
missing.value.lengths=missing.value.lengths.filter(t=>t.net!=='NRST');
assert.throws(()=>hostVias(end.b,{...end.data,bus:missing},audit,new Set([...request.detours,...request.moves].map(t=>t.net))),/缺少/);
console.log('PASS two plane cuts, coupled edits, all 31 supply witnesses, 12 locked vias, 5 rejected inputs');
