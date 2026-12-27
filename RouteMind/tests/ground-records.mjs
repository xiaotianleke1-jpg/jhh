// Optional local replay. Publish only the aggregate counts below.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {json,project,write} from '../skills/routemind/scripts/agent-host.mjs';
import {groundPlan} from '../skills/routemind/scripts/ground-symbols.mjs';

const [full,single,output]=process.argv.slice(2);
assert.ok(output,'expected two local run directories and a new summary file');
const capture=path=>({...project(path),data:Object.fromEntries(
 ['net','fmt','bus','lines','lengths','drc','pair','cam','pads','sheet'].map(k=>[k,json(join(path,'host-'+k+'.json'))]))});
function replay(dir,count){
 const a=capture(join(dir,'source')),b=capture(join(dir,'trial'));
 const request=json(join(dir,'selected.json'));
 assert.ok(a.meta===b.meta&&a.src===b.src);
 assert.equal(request.mounts.length,count);
 const plan=groundPlan(a.src,a.data,a.schematic,request);
 const v=plan.verify(b.src,b.schematic,b.data);
 assert.deepEqual(v,json(join(dir,'recheck.json')));
 const x=v.before,y=v.after;
 assert.equal(v.status,'HOLD');
 assert.deepEqual([x.pcb,y.pcb,v.ratlines],[1,1,0]);
 assert.deepEqual([x.pinDiff,y.pinDiff],[88,88-12*count]);
 assert.deepEqual([x.drc,y.drc,x.warnings,y.warnings],[5,count===6?2:5,151,151]);
 assert.deepEqual([x.format,y.format,y.legacy,y.orphan],[112,count===6?80:110,52,28]);
 assert.deepEqual([v.components,v.pads,v.drills,v.files,v.lines,v.bus],[1066,6507,5659,18,37148,160]);
 const notSelected=plan.view.items.filter(t=>!v.refs.includes(t.ref));
 for(const {uid} of notSelected)assert.deepEqual(a.data.pair.value.schematic.components[uid],b.data.pair.value.schematic.components[uid]);
 assert.throws(()=>plan.verify(b.src,{...b.schematic,digest:a.schematic.digest},b.data),/偏离/);
 if(count===1){
  const next=groundPlan(b.src,b.data,b.schematic);
  assert.deepEqual(next.view.items.map(t=>t.ref),notSelected.map(t=>t.ref));
 }
 a.unchanged();b.unchanged();
 return {selected:count,unchangedInstances:notSelected.length,pinDifferences:[x.pinDiff,y.pinDiff],
  sheetPinToPadErrors:[x.drc,y.drc],unchangedWarnings:y.warnings,pageFormatErrors:[x.format,y.format],
  remainingLegacyFields:y.legacy,unresolvedSegments:y.orphan,removedGroundFlags:v.removedFlags,
  correctedGroundReferences:v.correctedMarks,pcbErrors:[x.pcb,y.pcb],channelDifferences:y.channels,
  components:v.components,pads:v.pads,drills:v.drills,unchangedFiles:v.files,lines:v.lines,
  memoryLengths:v.bus,ratlines:v.ratlines,boardBytesEqual:true,status:v.status};
}
const result={case:'X86-PC experimental ground symbols on an isolated four-layer design',
 all:replay(full,6),single:replay(single,1)};
write(output,result);
console.log(JSON.stringify(result));
