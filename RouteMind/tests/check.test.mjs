import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseBoard,audit,propose,detour,compare,sha,lineDistance} from '../skills/routemind/scripts/copper.mjs';
import {rules,board,line,via,narrow,gap,jam,chain,obstacle} from '../examples/fixtures.mjs';

const thinReq=t=>({kind:'THIN',id:'n',sha256:sha(t)});
const move=t=>({ids:['a','b','c'],stepMil:1,maxShiftMil:12,sha256:sha(t)});
const scan=t=>audit(parseBoard(t),rules);
const joinGap=t=>propose(t,rules,{kind:'GAP_HINT',id:'l',otherId:'r',sha256:sha(t)});
test('crossing and parallel geometry including points',()=>{
  assert.equal(lineDistance([0,0],[2,2],[0,2],[2,0]),0);
  assert.equal(lineDistance([0,0],[1,0],[1,3],[1,3]),3);
  assert.equal(lineDistance([0,0],[3,0],[2,0],[4,0]),0);
});
test('layer isolation, strict spacing and spanning vias',()=>{
  const a=line('a','GND',0,0,22,0),b=line('b','SIG',10,-5,10,5,{layerId:2});
  assert.deepEqual(scan(board([a,b])).counts,{});
  assert.equal(scan(board([a,b,via('z','GND',10,0)])).counts.CONTACT,1);
  assert.equal(scan(board([a,line('c','SIG',0,6,30,6)])).counts.CLEARANCE,1);
  assert.deepEqual(scan(board([a,line('c','SIG',0,7,30,7)])).counts,{});
  assert.equal(scan(board([via('v','SIG',0,0,{holeDiameter:7})])).counts.VIA_RING,1);
});
test('non-PCB sections, empty records, locked data and CRLF preserved',()=>{
  const prefix='{"type":"DOCHEAD"}||{"docType":"FOOTPRINT"}|\r\n'+line('n','SIG',0,0,1,0)+'\r\n';
  const t=prefix+narrow+'{"type":"LINE","id":"gone"}|||';
  assert.equal(scan(t).emptyRecords,1);
  const out=propose(t,rules,thinReq(t)).candidate;
  assert.equal(out,t.replace('"width":2','"width":4'));
  assert.deepEqual(scan(out).counts,{});
});
test('wrong board, locked or protected net, duplicate IDs and invalid units refused',()=>{
  const locked=narrow.replace('"locked":false','"locked":true');
  assert.throws(()=>propose(locked,rules,thinReq(narrow)),/指纹/);
  assert.throws(()=>propose(locked,rules,thinReq(locked)),/锁定/);
  for(const name of ['differentialName','equalLengthGroupName']){
    const t=narrow.replace('"'+name+'":null','"'+name+'":"pair"');
    assert.throws(()=>propose(t,rules,thinReq(t)),/受保护/);
  }
  assert.throws(()=>parseBoard(narrow+narrow));
  assert.throws(()=>parseBoard(narrow+line('n','SIG',0,0,60,0)));
  assert.throws(()=>audit(parseBoard(gap),{clearanceMM:1}),/未知字段/);
});
test('widening into another trace refused',()=>{
  const s=board([line('n','SIG',0,0,20,0,{width:2}),line('g','GND',0,6,20,6)]);
  assert.throws(()=>propose(s,rules,thinReq(s)),/间距/);
});
test('short axial gap repaired only for selected IDs, reversed direction allowed',()=>{
  const out=joinGap(gap).candidate;
  assert.equal(out,gap.replace('"endX":20','"endX":28'));
  assert.equal(compare(gap,out,rules,['SIG']).status,'NEEDS_NATIVE_REVIEW');
  assert.equal(compare(gap,out,rules,['GND']).status,'HOLD');
  assert.throws(()=>joinGap(gap+via('v','GND',24,0)),/附近已有铜/);
});
test('blocked path, unknown via, and branch are not modified',()=>{
  assert.throws(()=>detour(jam,rules,{...move(jam),maxShiftMil:5}),/未找到/);
  for(const s of [jam+via('z','SIG',60,20),jam.replace('NORMAL','BLIND'),jam.replace('"locked":false','"locked":true')])
    assert.throws(()=>detour(s,rules,move(s)));
});
test('45-degree local repair preserves endpoints, obstacle and adjacent networks',()=>{
  const r=detour(jam,rules,move(jam)), t=parseBoard(r.candidate);
  assert.equal(Math.abs(r.report.shiftMil),9);
  assert.deepEqual(t.items.get('a').a,[0,0]);
  assert.deepEqual(t.items.get('c').a,[100,0]);
  assert.deepEqual(t.items.get('a').b,t.items.get('b').a);
  assert.deepEqual(t.items.get('c').b,t.items.get('b').b);
  assert.ok(r.candidate.includes(obstacle));
  assert.deepEqual(scan(r.candidate).counts,{});
  assert.equal(compare(jam,r.candidate,rules,['SIG']).status,'NEEDS_NATIVE_REVIEW');
});
test('modified rules, locked route, new loose endpoint and removed copper held',()=>{
  for(const t of [gap.replace('fixture','foo'),gap.replace('"endX":20','"endX":1'),board([chain[0]]),narrow.replace('"startY":15','"startY":30')])
    assert.equal(compare(t.includes('fixed')?narrow:gap,t,rules,['SIG','GND']).status,'HOLD');
});
test('CLI emits a new candidate only and refuses to overwrite it',()=>{
  const folder=mkdtempSync(join(tmpdir(),'routemind-test-'));
  try{
    const cli=fileURLToPath(new URL('../skills/routemind/scripts/routemind.mjs',import.meta.url));
    for(const [name,data] of [['b',narrow],['r',JSON.stringify(rules)],['request',JSON.stringify(thinReq(narrow))]])
      writeFileSync(join(folder,name),data);
    const call=(...a)=>spawnSync(process.execPath,[cli,...a],{cwd:folder,encoding:'utf8'});
    const args=['fix','b','r','request','out.candidate.epcb2'];
    assert.equal(call('scan','b','r').status,2);
    assert.equal(call(...args).status,0);assert.equal(call(...args).status,1);
    assert.equal(call('compare','b','out.candidate.epcb2','r','SIG').status,0);
    assert.equal(readFileSync(join(folder,'b'),'utf8'),narrow);
  }finally{rmSync(folder,{recursive:true,force:true});}
});
