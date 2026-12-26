// Replay the public X86 routing experiment on local PCB-only lab copies.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseBoard,sha,lineDistance} from '../skills/routemind/scripts/copper.mjs';
import {viaFeedback} from '../skills/routemind/scripts/pair-feedback.mjs';
import {isolatePours} from '../skills/routemind/scripts/pair-pours.mjs';
import {recheckRoute} from '../skills/routemind/scripts/pair-recheck.mjs';
const root=process.argv[2],read=k=>readFileSync(join(root,k),'utf8'),json=k=>JSON.parse(read(k).replace(/^\uFEFF/,''));
const src=read('X86-PC.epcb2');
if(sha(src)!=='9abe04a1c69404883698c2c743ec58fa5d64f05d12e667b0e1381b68d831c101')throw Error('wrong file');
const removed=[92194,92193,101800,115458,92210,92214,94538,94539,115583,94566,94549,94546];
const cuts=[[101802,'endX',5790],[115457,'endX',5790],[92212,'startX',5920],[92216,'startX',5920],[115582,'endY',-6490],[105173,'startY',-6490],[94548,'endY',-6360],[94545,'endY',-6360]];
const rows=src.split('\n');
for(const [i,key,x] of cuts){const [h,r]=rows[i].split('||'),v=JSON.parse(r.trim().slice(0,-1));v[key]=x;rows[i]=h+'||'+JSON.stringify(v)+'|';}
const broken=rows.filter((s,i)=>!removed.includes(i)).join('\n'),work=parseBoard(broken);
const tasks=['DP101','DP99'].map((name,i)=>({name,sha256:work.digest,acceptIgnored:work.ignored.length,acceptDeleted:work.deleted,layer:i?2:1,widthMil:4.5,gapMil:5,clearanceMil:4,maxSkewMil:i?2.5:1,maxLengthMil:160,gridMil:2.5,bounds:i?[5850,-6510,5960,-6340]:[5770,-6090,5940,-5980],pads:i?[['PCH2.BA24','PU16.14'],['PCH2.AW24','PU16.15']]:[['PU16.4','SSD2.41'],['PU16.3','SSD2.43']],through:{layers:i?[2,1]:[1,2],diameterMil:18,holeMil:10,minRingMil:4,pitchMil:23}}));
assert.ok(read('cross-pcie-gap/pcb/PCB.epcb2')===broken);
assert.equal(sha(broken),'8fc33bc9973aa25aab0ced6e1f099a47b4a90b98e6e70f77d55003c8b077bfa8');
assert.deepEqual(tasks,json('via2-jobs.json'));
const first=read('cross-pcie-auto/pcb/PCB.epcb2'),last=read('cross-pcie-retry/pcb/PCB.epcb2');
const before=json('cross-pcie-gap-drc.json'),probe=json('cross-pcie-auto-drc.json'),fixed=json('cross-pcie-retry-drc.json');
const fmt=json('via-format.json');
for(const [name,text] of [['X86-PC.epcb2',src],['cross-pcie-gap/pcb/PCB.epcb2',broken],['cross-pcie-auto/pcb/PCB.epcb2',first],['cross-pcie-retry/pcb/PCB.epcb2',last]]){
  assert.equal(fmt[name].sha256,sha(text));assert.equal(fmt[name].signature,fmt['X86-PC.epcb2'].signature);
}
const errors=d=>d.value.before.details.flatMap(g=>g.list.flatMap(t=>t.list));
const stable=d=>errors(d).map(e=>JSON.stringify(e,(k,v)=>k==='globalIndex'?undefined:v)).sort();
assert.equal(errors(probe).length,62);assert.equal(probe.value.before.ratlines.length,0);
assert.throws(()=>recheckRoute(broken,tasks,first,before,probe),/发生变化/);
const feedback=viaFeedback(broken,tasks,first,probe);
assert.deepEqual(feedback.request,json('pcie2-request.json'));
assert.deepEqual(feedback.report.fixes.map(p=>p.shiftMil),[0.25,-0.25]);
assert.equal(feedback.report.fixes.reduce((n,p)=>n+p.errors,0),10);
const result=recheckRoute(broken,feedback.request,last,before,fixed);
assert.deepEqual(stable(fixed),stable(json('x86-original-drc.json')));
assert.deepEqual(result.newVias,[1,1,1,1]);assert.deepEqual(result.newLines,[4,4,4,4]);
const old=parseBoard(src),trial=parseBoard(last),added=trial.shapes.filter(s=>!work.items.has(s.id));
const inserted=new Set(added.map(s=>s.index));
assert.equal(added.length,20);assert.ok(trial.rows.filter((_,i)=>!inserted.has(i)).join('\n')===broken);
const vias=added.filter(s=>s.via);
assert.equal(vias.length,4);
for(const hole of vias){
  const match=old.shapes.find(s=>s.via&&s.net===hole.net&&s.a.every((v,i)=>v===hole.a[i]));
  assert.ok(match);assert.equal(match.r,hole.r);assert.equal(match.value.holeDiameter,hole.value.holeDiameter);
  for(const s of trial.shapes)if(s.net!==hole.net)
    assert.ok(lineDistance(hole.a,hole.a,s.a,s.b)-s.r-hole.r>=4-1e-6);
}
const summary={...result,sample:sha(src),injected:{removed:removed.length,shortened:cuts.length},tasks,
   rejected:{drc:errors(probe).length,ratlines:0,firstSha256:sha(first)},adjustment:feedback.report.fixes,
   sameAsOriginal:{viaCentersAndDiameters:true,originalDRC:true},format:fmt['X86-PC.epcb2'].summary};
const rebuilt=json('cross-pcie-pour-repour.json'),saved=read('cross-pcie-pour/pcb/PCB.epcb2');
const reopened=json('cross-pcie-pour-drc.json'),isolated=json('pcie-final-drc.json');
const expected=stable(fixed);
assert.deepEqual(rebuilt.value.pours,{outlines:94,rebuilt:94});
for(const snapshot of [rebuilt.value.before,rebuilt.value.after,reopened.value.before,isolated.value.before]){
  assert.equal(snapshot.active,'active');assert.deepEqual(snapshot.ratlines,[]);
  assert.deepEqual(stable({value:{before:snapshot}}),expected);
}
assert.ok(reopened.ok&&isolated.ok);
assert.equal(reopened.value.target.uuid,work.uuid);assert.equal(isolated.value.target.uuid,work.uuid);
const clean=isolatePours(last,saved,rebuilt),final=read('pcie-final/pcb/PCB.epcb2');
assert.ok(clean.candidate===final);
const recorded=final.split('\n'),prev=last.split('\n');
assert.equal(recorded.length,prev.length);
const changes=prev.filter((line,i)=>line!==recorded[i]);
assert.equal(changes.length,94);
assert.ok(changes.every(line=>line.startsWith('{"type":"POURED"')));
const format=json('via-final-format.json')['pcie-final/pcb/PCB.epcb2'];
assert.equal(format.sha256,sha(final));assert.equal(format.signature,fmt['X86-PC.epcb2'].signature);
summary.repour={...clean.report,reopenedAndIsolatedMatch:true,ratlines:0,drc:expected.length,formatMatch:true};
console.log(JSON.stringify(summary,null,2));
