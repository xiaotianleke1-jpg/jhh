// Independent replay from original and re-opened native captures.
// Requires the lab output directory. Never commit those inputs.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {project} from '../skills/routemind/scripts/agent-host.mjs';
import {packagePlan,verifyPackage} from '../skills/routemind/scripts/package-links.mjs';
import {parseBoard} from '../skills/routemind/scripts/copper.mjs';
const root=process.argv[2];
const json=f=>JSON.parse(readFileSync(join(root,f),'utf8'));
function capture(tag){
 const files=readdirSync(join(root,tag)).filter(f=>/^host-\w+\.json$/.test(f));
 return {...project(join(root,tag)),data:Object.fromEntries(files.map(f=>[f.slice(5,-5),json(join(tag,f))]))};
}
const {src,b,data,schematic:sch}=capture('source'),trial=capture('trial');
assert.equal(b.digest,'f3468a90a6edd19a9bc06d7b2c56f77389b0ff0ebcd18662eb184a8453845dcf');
const report=json('report.json'),request=json('selected.json');
assert.equal(request.action,'package-links');
assert.equal(request.changes.length,0);
assert.equal(request.fields.length,4);
const {candidate}=packagePlan(src,data,sch,request),out=parseBoard(candidate);
assert.equal(candidate,trial.src);
assert.equal(out.digest,'b4dfc3096ba91d4fe66ba2dc7c4c1aae5bff033354788c662161bfdc435471e6');
assert.deepEqual(b.shapes,out.shapes);
assert.deepEqual(b.features,out.features);
assert.equal(b.rows.filter((l,i)=>out.rows[i]!==l).length,4);
assert.equal(trial.schematic.digest,sch.digest);
const {verified:v}=verifyPackage(src,data,sch,request,candidate,trial.data);
assert.deepEqual(v,report.trial.packages);
assert.deepEqual(v,json('trial/verified.json'));
assert.deepEqual(v,json('recheck.json'));
assert.deepEqual(v.ratlines,[0,0]);
assert.deepEqual(v.drc,[0,0]);
assert.deepEqual(v.format,[16,12]);
assert.equal(v.references,12);
assert.equal(v.unchanged,17);
assert.equal(v.files,17);
assert.equal(v.corrected.length,0);
assert.ok(existsSync(join(root,'package-checked.html')));
const {warning,hash,corrected,...summary}=v;
console.log(JSON.stringify({...summary,correctedVias:corrected.length},null,2));
