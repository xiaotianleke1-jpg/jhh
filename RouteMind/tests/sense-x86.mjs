// Usage: node tests/sense-x86.mjs <runAgent output> [independent native capture]
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {json,project} from '../skills/routemind/scripts/agent-host.mjs';
import {senseAudit} from '../skills/routemind/scripts/sense.mjs';
import {matchSheets} from '../skills/routemind/scripts/sense-link.mjs';
const folder=process.argv[2],dir=join(folder,'source'),read=f=>json(join(folder,f));
function capture(path){
 const p=project(path);
 const data=Object.fromEntries(readdirSync(path).filter(f=>/^host-\w+\.json$/.test(f))
  .map(f=>[f.slice(5,-5),json(join(path,f))]));
 const v=senseAudit(p.src,data,p.schematic);
 p.unchanged();
 return {v,p,data};
}
const {v,p,data}=capture(dir),s=v.sheets;
assert.deepEqual(v,read('sense.json'));
assert.deepEqual([v.groups.length,v.bridges,v.pending.length,v.violations,v.drc,v.ratlines],[7,14,0,42,43,0]);
assert.deepEqual(v.stats,{nets:28,lines:395,vias:28,incomplete:0});
assert.equal(s.groups.filter(g=>g.ok).length,7);
assert.ok(s.groups.every(g=>g.controller.every(pin=>pin.includes('ISEN'))));
assert.equal(s.groups.flatMap(g=>g.controller).length,14);
assert.deepEqual([s.active,s.deleted,s.components,s.aliases.length,s.channels,s.differences.length],[35,1,1066,253,42,88]);
assert.deepEqual(s.headers.map(h=>h.ref).sort(),['F_USB1','F_USB3']);
for(const h of s.headers){
 assert.equal(h.sites[1].diameter,null);assert.ok(h.sites[8].diameter>0);
 assert.equal(h.pitch,100);
}
assert.ok(!read('report.json').trial);
const original=data.pair.value.pages;
data.pair.value.pages=original.slice(1);
assert.throws(()=>matchSheets(data,p.schematic,v.groups,{}),/同一工程/);
data.pair.value.pages=original;
if(process.argv[3]){
 const independent=capture(process.argv[3]);
 assert.notEqual(independent.data.pair.value.project,data.pair.value.project);
 // Archives contain host timestamps. Compare all extracted facts independently.
 const facts=({archive,...rest})=>rest;
 assert.deepEqual(facts(independent.v),facts(v));
}
console.log(JSON.stringify({sample:'X86-PC / mounting trial with matched schematics',status:v.status,
 nativeCopies:process.argv[3]?2:1,source:v.source,schematic:s.source,active:s.active,deleted:s.deleted,
 components:s.components,groups:v.groups.length,bridges:v.bridges,controllerPins:s.groups.flatMap(g=>g.controller).length,
 ...v.stats,aliases:s.aliases.length,pinRows:s.differences.length,onlyInSchematic:s.differences.filter(t=>t.pcb===null).length,
 onlyInPCB:s.differences.filter(t=>t.sch===null).length,channelDifferences:s.channels,anonymous:s.anonymous.length,
 headerConflicts:s.headers.map(h=>h.ref).sort(),nativeDRC:v.drc,bridgeClearances:v.violations,ratlines:v.ratlines}));
