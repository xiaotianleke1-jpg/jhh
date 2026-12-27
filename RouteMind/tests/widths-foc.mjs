// Replay a complete offline JLCEDA capture. Do not distribute the source project.
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {topology,lineDistance} from '../skills/routemind/scripts/copper.mjs';
import {wireOptions,wirePlan,verifySignals} from '../skills/routemind/scripts/wire-signals.mjs';
const dir=process.argv[2],read=file=>JSON.parse(readFileSync(join(dir,file),'utf8'));
function load(tag){
 const root=join(dir,tag),data={};
 for(const file of readdirSync(root))if(/^host-\w+\.json$/.test(file))data[file.slice(5,-5)]=read(join(tag,file));
 return {...project(root),data};
}
const {b,src,data,schematic:sch}=load('source'),end=load('poured'),rebuild=project(join(dir,'rebuild'));
assert.equal(b.digest,'e10664bea9eed4eb408b1366ad386d1e47f71ba0a6d78b46d546aa1f62df1565');
for(const p of [end,rebuild])assert.equal(p.schematic.digest,sch.digest);
const request=read('selected.json'),{routes,minimums,zones,guards}=request;
const protectedMode=request.style==='protected';
assert.ok(protectedMode||request.style==='adaptive');
const options=wireOptions(src,data,sch,undefined,zones,minimums);
assert.ok(options.plans.some(p=>JSON.stringify(p.request)===JSON.stringify(request)));
assert.deepEqual(routes.map(t=>t.spec.width),[10,10,10,10,8,10]);
assert.deepEqual(minimums.map(t=>t[0]),routes.map(r=>r.net));
if(protectedMode){
 assert.equal(guards.length,3);
 assert.equal(zones,undefined);
 assert.deepEqual(minimums.map(t=>t[1]),Array(6).fill(5));
}else{
 assert.deepEqual(zones,[[2,1920,2255,1975,2310]]);
 assert.deepEqual(minimums.map(t=>t[1]),[10,10,10,10,8,10]);
}
const plan=wirePlan(src,data,sch,request);
const {verified:v}=verifySignals(src,data,sch,request,plan.candidate,rebuild.src,read('rebuild/repour.json'),end.src,end.data);
assert.deepEqual(v,read('recheck.json'));
assert.deepEqual(v,read('poured/verified.json'));
assert.deepEqual(v,read('report.json').trial.signals);
assert.equal(v.status,'HOLD');
assert.deepEqual(v.ratlines,[18,0,0,0]);
assert.deepEqual(v.drc.slice(2),[0,0]);
assert.equal(v.drc[0],24);
assert.equal(v.pins,711);
assert.deepEqual(v.drills,[591,614]);
assert.equal(v.format.error,16);
assert.equal(v.protectedGroups,49);
assert.equal(v.repoured,49);
assert.deepEqual(end.b.features,b.features);
assert.deepEqual(end.b.nets,b.nets);
for(const t of b.shapes)assert.equal(b.rows[t.index],end.b.rows[end.b.items.get(t.id).index]);
for(const [i,t] of routes.entries()){
 const path=topology(end.b,t.net);
 assert.equal(topology(b,t.net).tracks.length,0);
 assert.equal(path.parts,1);assert.equal(path.ends.length,0);
 assert.equal(path.pads.length,4);
 assert.equal(v.routes[i].width,t.spec.width);
 assert.equal(v.routes[i].minimum,minimums[i][1]);
 for(const c of path.tracks){
  assert.ok(plan.ids.includes(c.id));
  if(!c.via)assert.equal(c.r*2,t.spec.width);
  if(c.via||c.layer===2)for(const g of guards??[])
   assert.ok(lineDistance(c.a,c.b,g.at,g.at)-c.r-g.radius>=(c.via?6:8)-1e-7);
 }
}
if(protectedMode){
 const changed=structuredClone(request);
 changed.guards[0].radius--;
 assert.throws(()=>wirePlan(src,data,sch,changed),/请求/);
 assert.throws(()=>wireOptions(src,data,sch,undefined,[],routes.map(t=>[t.net,10])),/10 mil/);
}else assert.deepEqual(v.zoneGaps,[13.6]);
const edited=structuredClone(request);
edited.routes[4].spec.width=10;
assert.throws(()=>wirePlan(src,data,sch,edited),/请求/);
const {items,warning,changedFiles,routes:confirmed,...stats}=v;
console.log(JSON.stringify({...stats,style:request.style,guardCount:guards?.length??0,
 widths:confirmed.map(t=>t.width),totalMil:+routes.reduce((s,t)=>s+t.newMil,0).toFixed(4)},null,2));
