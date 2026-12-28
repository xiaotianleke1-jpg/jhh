// Replay two local X86-PC experiments. Do not publish the input captures.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs';
import {emptyPlan} from '../skills/routemind/scripts/empty-pads.mjs';
import {compareFormats} from '../skills/routemind/scripts/footprint-pages.mjs';
import {verifyHeaders} from '../skills/routemind/scripts/header-verify.mjs';
import {camInspection} from '../skills/routemind/scripts/cam.mjs';
import {matchSheets} from '../skills/routemind/scripts/sense-link.mjs';
const [first,second,output]=process.argv.slice(2);
assert.ok(first&&second,'Expected the empty-pad and the subsequent header run directories');
function capture(root,stage){
 const dir=join(root,stage),names=['fmt','net','pads','lines','lengths','drc','cam','pair','bus'];
 const data=Object.fromEntries(names.map(k=>[k,json(join(dir,'host-'+k+'.json'))]));
 return {...project(dir),data};
}
const formats=(root,stage)=>json(join(root,stage,'library-formats.json'));
const a=capture(first,'source'),b=capture(first,'trial'),e=json(join(first,'selected.json'));
const plan=emptyPlan(a.src,a.data,a.schematic,e);
assert.deepEqual(plan.view.blocked.map(t=>t.refs),[['PEX16_1']]);
assert.equal(e.edits.find(t=>t.kind==='split').nc1,'ie0');
assert.equal(a.meta,b.meta);
const v=plan.verify(b,b.data);
v.format=compareFormats(formats(first,'source'),formats(first,'trial'),a.schematic,plan.next,plan.pages);
assert.deepEqual(v,json(join(first,'recheck.json')));
assert.deepEqual(v.differences,[16,11]);
assert.deepEqual(v.electrical,{errors:[2,1],warnings:151,floating:736});
assert.deepEqual(v.format,{pages:9,existing:551});
assert.deepEqual([v.renamed,v.probeNames,v.unchangedFiles,v.drills,v.pads,v.lines,v.bus,v.drc,v.ratlines],
 [11,22,17,5659,6507,37148,160,1,0]);
const s=capture(second,'source'),t=capture(second,'trial'),r=project(join(second,'rebuild')),z=capture(second,'poured');
assert.equal(s.b.digest,b.b.digest);
assert.equal(s.schematic.digest,b.schematic.digest);
for(const copy of [s,t,z])assert.equal(copy.meta,b.meta);
assert.notEqual(b.data.pair.value.project,s.data.pair.value.project);
const req=json(join(second,'selected.json')),raw=json(join(second,'rebuild','repour.json'));
const local={trial:t.schematic,rebuild:r.schematic,poured:z.schematic,
 before:formats(second,'source'),after:formats(second,'poured')};
const w=verifyHeaders(s.src,s.data,s.schematic,req,t.src,t.data,r.src,raw,z.src,z.data,local);
assert.deepEqual(w,json(join(second,'recheck.json')));
assert.deepEqual(w,json(join(second,'poured','verified.json')));
assert.deepEqual(w.items,['F_USB1','F_USB3']);
assert.deepEqual(w.pinDifferences,[11,1]);
assert.deepEqual(w.localLibrary.electrical,{errors:[1,0],warnings:151,floating:736});
assert.deepEqual(w.localLibrary.format,{pages:1,existing:38});
assert.deepEqual([w.transient,w.poured.outlines,w.poured.changed,w.drills,w.localLibrary.bus,w.drc,w.ratlines],
 [8,94,94,5659,160,1,0]);
assert.deepEqual(w.innerClearanceMil,[5.099,5.099]);
const final=camInspection(z.src,z.data),pins=matchSheets(z.data,z.schematic,[],final);
assert.deepEqual(pins.differences,[{ref:'PEX16_1',num:'1',pcb:'',sch:null}]);
assert.equal(pins.channels,14);
assert.deepEqual(final.proof.errors.map(t=>[t.errorType,t.ruleName]),[['Netlist Error','Import Changes']]);
for(const p of [a,b,s,t,r,z])p.unchanged();
const result={sample:'X86-PC / 4 layers',status:'HOLD',assumptions:[
 'G7 slots and unplated holes have no electrical role',
 'One of two NC2 holes was selected as NC1 for testing only',
 'The fitted USB headers have position 9 missing and pin 2 on the pin 1 supply'
],emptyPads:{instances:v.items.length,renamed:v.renamed,probeNames:v.probeNames,
 unchangedFiles:v.unchangedFiles,pinDifferences:v.differences,electrical:v.electrical,formats:v.format,
 pads:v.pads,tracks:v.lines},headers:{moved:w.moved,transient:w.transient,rebuilt:w.poured.changed,
 pinDifferences:w.pinDifferences,electrical:w.localLibrary.electrical,formats:w.localLibrary.format,
 innerClearanceMil:w.innerClearanceMil,fabricationFiles:w.files,probeRows:w.pins},
 final:{drills:w.drills,memoryLengths:w.localLibrary.bus,pcbErrors:w.drc,ratlines:w.ratlines,
 outstanding:'Import Changes, one locked PCIe pad with no schematic pin',channelDifferences:pins.channels,
 hardwareValidated:false}};
if(output)write(output,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result,null,2));
