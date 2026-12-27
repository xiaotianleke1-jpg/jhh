// Local-only replay. Stdout intentionally contains only sanitized results.
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {project,json} from '../skills/routemind/scripts/agent-host.mjs';
import {sha} from '../skills/routemind/scripts/copper.mjs';
import {camFiles} from '../skills/routemind/scripts/cam-files.mjs';
import {headerPlan} from '../skills/routemind/scripts/header-plan.mjs';
import {headerPlots} from '../skills/routemind/scripts/header-plots.mjs';
import {verifyHeaders} from '../skills/routemind/scripts/header-verify.mjs';
const dir=process.argv[2],read=f=>json(join(dir,f)),load=d=>project(join(dir,d));
const capture=d=>Object.fromEntries(readdirSync(join(dir,d)).filter(f=>/^host-\w+\.json$/.test(f))
 .map(f=>[f.slice(5,-5),read(d+'/'+f)]));
const p=load('source'),t=load('trial'),r=load('rebuild'),z=load('poured');
for(const copy of [t,r,z])assert.equal(copy.schematic.digest,p.schematic.digest);
for(const copy of [t,z])assert.equal(sha(copy.meta),sha(p.meta));
const req=read('selected.json'),data=capture('source'),trial=capture('trial'),last=capture('poured');
const plan=headerPlan(p.src,data,p.schematic,req);
assert.equal(sha(plan.candidate),t.b.digest);
const changes=p.b.rows.filter((row,i)=>row!==t.b.rows[i]).map(row=>JSON.parse(row.split('||')[0]).type);
assert.deepEqual(changes.sort(),['FILL','PAD','PAD_NET','PAD_NET']);
const v=verifyHeaders(p.src,data,p.schematic,req,t.src,trial,r.src,read('rebuild/repour.json'),z.src,last);
assert.deepEqual(v,read('recheck.json'));assert.deepEqual(v,read('poured/verified.json'));
assert.deepEqual(v.items,['F_USB1','F_USB3']);assert.deepEqual(v.pinDifferences,[88,78]);
assert.deepEqual([v.drc,v.ratlines,v.transient,v.poured.outlines,v.drills,v.files],[43,0,8,94,5659,18]);
assert.ok(v.innerClearanceMil.every(n=>n>=5));
const a=plan.inspection.files,b=camFiles(last.cam,last.net.value.target);
const reject=(file,edit)=>{
 const tampered=new Map(b);
 const text=edit(b.get(file));
 assert.notEqual(sha(text),sha(b.get(file)));tampered.set(file,text);
 assert.throws(()=>headerPlots(a,tampered,req.items,true));
};
reject('Gerber_TopLayer.GTL',s=>s.replace(/X-?\d+Y-?\d+D03\*/,'X500Y800D03*'));
reject('Gerber_InnerLayer1.G1',s=>s.replace(/G03X-?\d+Y-?\d+I-?\d+J-?\d+D01\*/,'G03X0Y0I0J1D01*'));
reject('Drill_PTH_Through.DRL',s=>s.replace(/X-?\d+\./,'X10000.'));
reject('FlyingProbeTesting.json',text=>{
 const p=JSON.parse(text);p.pins.rows.find(row=>row[1]==='F_USB1_2')[6]='wrong';return JSON.stringify(p);
});
for(const doc of [p,t,r,z])doc.unchanged();
console.log(JSON.stringify({sample:'X86-PC / keyed header experiment',status:v.status,projects:4,
 source:v.source,trial:v.hash,reopened:v.poured.hash,changedRecords:changes,headers:v.items,
 marginMil:req.items.map(t=>t.copperMargin),pinDifferences:v.pinDifferences,
 drc:[v.drc,v.drc+v.transient,v.poured.drc],ratlines:v.ratlines,pours:v.poured.outlines,
 files:v.files,drills:v.drills,probeRows:v.pins,innerClearanceMil:v.innerClearanceMil,
 rejected:['top flash','inner arc','plated drill','probe net']}));
