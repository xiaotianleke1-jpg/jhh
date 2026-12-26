// Reproduce on the pinned public PCB. No writes or editor control.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs';
import {pairScan} from '../skills/routemind/scripts/pairs.mjs';
import {tunePairs} from '../skills/routemind/scripts/pair-tune.mjs';
import {checkPair} from '../skills/routemind/scripts/validate.mjs';
const [file,beforePath,copy,afterPath]=process.argv.slice(2);
const read=path=>readFileSync(path,'utf8'),json=path=>JSON.parse(read(path).replace(/^\uFEFF/,''));
const source=read(file),raw=json(beforePath),trial=read(copy),after=json(afterPath);
const req={names:['DP163','DP165'],sha256:'9abe04a1c69404883698c2c743ec58fa5d64f05d12e667b0e1381b68d831c101',
  acceptIgnored:6921,acceptDeleted:16427,maxStepMil:4,clearanceMil:4.5};
const {candidate,report}=tunePairs(source,raw,req);
assert.ok(candidate===trial,'The second board does not match the deterministic candidate');
assert.equal(sha(trial),'e1f31ec978d5832b67a7f7637c2fe5d1a16efbe149e867322ff3611d8bb90b67');
const b=parseBoard(source),scan=pairScan(b),lines=trial.split('\n');
assert.equal(scan.pairs.length,117);
assert.equal(lines.length,b.rows.length);
const diff=b.rows.flatMap((s,i)=>s===lines[i]?[]:[i]);
assert.equal(diff.length,6);
const ids=report.edits.flatMap(e=>e.ids).sort();
const frozen=row=>{
  const [head,payload]=row.split('||'),{startX,startY,endX,endY,...v}=JSON.parse(payload.trim().slice(0,-1));
  return {head,v};
};
assert.deepEqual(diff.map(i=>{
  assert.deepEqual(frozen(b.rows[i]),frozen(lines[i]));
  const header=JSON.parse(lines[i].split('||')[0]);assert.equal(header.type,'LINE');return header.id;
}).sort(),ids);
function check(probe,n){
  assert.equal(probe.ok,true);
  const {before,target,action}=probe.value;
  assert.equal(action,'inspect');assert.equal(target.uuid,b.uuid);assert.equal(target.documentType,3);
  assert.equal(before.active,'active');assert.deepEqual(before.ratlines,[]);assert.equal(before.passed,false);
  const leftover=before.details.flatMap(d=>d.list.flatMap(g=>g.list));
  const footprint=leftover.filter(e=>e.errorType==='Clearance Error in the same footprint');
  assert.equal(leftover.length,50+n);assert.equal(footprint.length,50);
  assert.equal(leftover.filter(e=>e.errorType==='Differential Pair Error').length,n);
  return footprint.map(e=>JSON.stringify(e,(k,v)=>k==='globalIndex'?undefined:v)).sort();
}
assert.deepEqual(check(raw,2),check(after,0));
const format=checkPair(file,copy,(cmd,args,opts)=>execFileSync(cmd,[...args.slice(0,-1),'10000'],opts));
assert.deepEqual(format.before,format.after);assert.deepEqual(format.added,[]);
assert.equal(format.source,req.sha256);assert.equal(format.sha256,report.candidateSha256);
console.log(JSON.stringify({source:'https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/X86-PC-eprj3',
  ...report,declared:scan.pairs.length,screen:scan.counts,changedLineRecords:diff.length,
  native:{differential:[2,0],sameFootprint:[50,50],sameExceptGlobalIndex:true,ratlines:[0,0]},
  format:{summary:format.after,added:format.added},noRepour:true,pcbOnly:true},null,2));
