// Independent replay from original and re-opened native captures.
// Requires the lab output directory. Never commit those inputs.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {floatingPlan,verifyFloating} from '../skills/routemind/scripts/floating-vias.mjs';
import {sha,parseBoard} from '../skills/routemind/scripts/copper.mjs';
const root=process.argv[2];
const json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function capture(tag){
 const files=readdirSync(join(root,tag)).filter(f=>/^host-\w+\.json$/.test(f));
 return {...project(join(root,tag)),data:Object.fromEntries(files.map(f=>[f.slice(5,-5),json(join(tag,f))]))};
}
const original=capture('source'),result=capture('poured'),rebuild=project(join(root,'rebuild'));
const {src,data,b,schematic:sch}=original;
import {schematicCheck} from '../skills/routemind/scripts/schematic.mjs';
import {inspected} from '../skills/routemind/scripts/legacy.mjs';
import {fileDigests,camFiles} from '../skills/routemind/scripts/cam-files.mjs';
// jhh-lead-final/poured is the input to fault injection, after the previous repour.
const baseline='9851e9b7b40bdf4f93e30ecc5d3ad0a13cf6716d2b41492c5fc39d7567091b9f';
assert.equal(b.digest,'2694e1a6464e1863e7298a695c07f63a4d16682b411a5dc409009cd38297a075');
assert.equal(sch.digest,result.schematic.digest);
assert.equal(sch.digest,rebuild.schematic.digest);
const report=json('report.json'),request=json('selected.json'),raw=json('rebuild/repour.json');
const preview=floatingPlan(src,data,sch);
assert.equal(preview.candidate,undefined);
assert.deepEqual(preview.request,request);
assert.equal(request.acceptReferences,12);
const {candidate}=floatingPlan(src,data,sch,request);
const initial=parseBoard(candidate);
assert.equal(sha(candidate),baseline);
assert.equal(b.rows.length,initial.rows.length);
const lines=new Set(request.changes.map(t=>t.line));
assert.equal(lines.size,12);
for(const [i,row] of b.rows.entries()){
 if(!lines.has(i+1))assert.equal(initial.rows[i],row);
 else{
  const [a,m]=row.slice(0,-1).split('||').map(JSON.parse);
  const [z,n]=initial.rows[i].slice(0,-1).split('||').map(JSON.parse);
  const [type,c,id]=JSON.parse(a.id);
  assert.equal(type,'FOOTPRINT_NET');
  assert.deepEqual(JSON.parse(z.id),['PAD_NET',c,id,id]);
  assert.equal(a.ticket,z.ticket);
  assert.equal(m.net,n.padNet);
 }
}
const status=inspected(data.drc,data.net.value.target);
assert.equal(status.rats.length,0);
assert.equal(status.rows.length,36);
for(const t of request.changes){
 const id=t.component+t.local;
 const get=d=>d.bus.value.vias.find(v=>v[0]===id);
 const left=get(data),right=get(result.data);
 assert.equal(t.to,'GND');
 assert.equal(left[1],'');
 assert.equal(right[1],t.to);
 assert.deepEqual(left.slice(2),right.slice(2));
 assert.deepEqual(status.rows.filter(e=>e.objs[1]===id).map(e=>e.errorObjType).sort(),
  ['Copper Region(Filled) to Hole','Copper Region(Filled) to Via','SMD Pad to Via']);
}
for(const board of [original,result]){
 const s=schematicCheck(board.src,board.data,sch);
 assert.equal(s.summary.pins,711);
 assert.equal(s.issues.length,0);
}
const files=d=>fileDigests(camFiles(d.cam,d.net.value.target),true);
assert.deepEqual(files(data),files(result.data));
const run=(last=result.data,repour=raw,isolated=result.src,trial=candidate)=>verifyFloating(src,data,sch,request,trial,last,
 {raw:repour,saved:rebuild.src,isolated});
const {verified:v}=run();
assert.deepEqual(v,json('recheck.json'));
assert.deepEqual(v,json('poured/verified.json'));
assert.deepEqual(report.trial.packages,v);
assert.equal(report.trial.type,'restore-via-nets');
assert.equal(report.status,'HOLD');
assert.deepEqual(v.format,[0,12]);
assert.deepEqual(v.floating,[12,0]);
assert.deepEqual(v.drc,[36,0,0,0]);
assert.deepEqual(v.ratlines,[0,0,0,0]);
assert.deepEqual([v.drills,v.vias,v.flashes,v.tracks,v.diskOnly,v.files,v.unchanged],[612,585,2340,1438,1,17,17]);
assert.ok(['index.html','package-links.html','package-checked.html','copper-checked.html'].every(f=>existsSync(join(root,f))));
const first=request.changes[0],uid=first.component+first.local;
const mapping=d=>d.pads.value.components.find(c=>c.id===first.component).map.find(t=>t.primitiveId===first.local);
for(const edit of [d=>mapping(d).net='GND',d=>d.bus.value.vias.find(v=>v[0]===uid)[1]='GND',
 d=>d.pads.value.components.find(c=>c.id===first.component).pads.find(p=>p.id===first.padId).pad[1]++,
 d=>d.bus.value.vias.find(v=>v[0]===uid)[6]=true,d=>d.pads.value.components.find(c=>c.id===first.component).locked=true,
 d=>d.lines.value.source='other',d=>d.drc.value.before.details.pop(),d=>d.fmt.value.summary.error++]){
 const copy=structuredClone(data);edit(copy);
 assert.throws(()=>floatingPlan(src,copy,sch),undefined,String(edit));
}
for(const edit of [r=>r.changes.pop(),r=>r.acceptReferences=0,r=>r.changes[0].to='SW',r=>r.changes[1].xy[0]++]){
 const copy=structuredClone(request);edit(copy);
 assert.throws(()=>floatingPlan(src,data,sch,copy),undefined,String(edit));
}
for(const edit of [d=>mapping(d).net='',d=>d.bus.value.vias.find(v=>v[0]===uid)[1]='',d=>d.fmt.value.problems.pop(),
 d=>d.pair.value.project=data.pair.value.project]){
 const copy=structuredClone(result.data);edit(copy);assert.throws(()=>run(copy),undefined,String(edit));
}
const stale=structuredClone(raw);stale.value.after.passed=false;assert.throws(()=>run(result.data,stale));
assert.throws(()=>run(result.data,raw,result.src,src));
assert.throws(()=>floatingPlan(result.src,result.data,sch));
const {corrected,warning,hash,poured,...stats}=v;
console.log(JSON.stringify({...stats,changedRows:lines.size,matchedPriorBoard:true,repoured:poured.changed,outlines:poured.outlines},null,2));
