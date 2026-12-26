import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {captureTerminals} from '../skills/routemind/scripts/terminal-capture.mjs';
import {example,request,simulated} from '../examples/terminal-fixture.mjs';
import {via} from '../examples/fixtures.mjs';
import {terminalScan,repairTerminals,recheckTerminals,terminalPage} from '../skills/routemind/scripts/terminals.mjs';
const src=example(),first=simulated(src),req=request(src);
const {candidate,report}=repairTerminals(src,first,req);
const final=simulated(candidate,false);
test('read-only collection refuses GUI, excludes mismatched folders and rejects disk changes or stale reports',t=>{
 const root=mkdtempSync(join(process.cwd(),'terminal-lab-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 mkdirSync(join(root,'pcb'));
 const file=join(root,'pcb','board.epcb2'),path=join(root,'lab.eprj3'),prefix=join(root,'snap');
 writeFileSync(file,src);writeFileSync(path,'{}');
 const session={sessionId:'sid',origin:'cli',headless:true,status:'alive',mode:'OFFLINE',path};
 const run=(cmd,args)=>{
  assert.equal(cmd,'lceda-pro');
  if(args[0]==='session')return JSON.stringify({ok:true,value:[session]});
  if(args[0]==='format')return JSON.stringify(first.fmt);
  assert.equal(args[0],'invoke');
  const key=['net','pads','drc','lines','lengths'][['legacy-net','native-pads','native-check','native-lines','native-pair-lengths']
   .findIndex(n=>args[4].endsWith(n+'.js.txt'))];
  assert.ok(key);assert.ok(!args.join(' ').includes('repour-copy'));
  return JSON.stringify(first[key]);
 };
 const capture=()=>captureTerminals('sid',file,prefix,run);
 session.origin='user';assert.throws(capture,/离线/);session.origin='cli';
 session.path=file;assert.throws(capture,/离线/);session.path=path;
 assert.throws(()=>captureTerminals('sid',file,prefix,(cmd,args)=>{
  if(args[0]==='format')writeFileSync(file,src+'\n');return run(cmd,args);
 }),/改变/);
 assert.ok(!existsSync(prefix+'-net.json'));writeFileSync(file,src);
 assert.equal(capture().counts.OPEN,1);assert.throws(capture,/前缀/);
});
test('plated slot stays an exclusion except for a host-confirmed terminal, including a two-segment approach',()=>{
 assert.equal(terminalScan(src,first).counts.OPEN,1);
 assert.deepEqual(report.jobs[0].path,[[20,0],[30,10],[60,10]]);
 const result=recheckTerminals(src,first,req,candidate,final);
 assert.deepEqual(result.ratlines,[1,0]);
 assert.equal(result.status,'HOLD');assert.equal(result.after.AT_PAD,1);
 assert.throws(()=>repairTerminals(candidate,final,request(candidate)),/断路证据/);
 const html=terminalPage(src,first,req,result);
 assert.ok(html.includes('J1.2')&&!html.includes('/*DATA*/'));
});
test('a ratline without the right IDs, geometry and paired DRC objects cannot authorize a route',()=>{
 for(const change of [{locked:true},{startId:'other'},{endId:'u4'},{end:{x:55,y:10}},{net:'GND'},{length:12}]){
  const d=structuredClone(first);Object.assign(d.drc.value.before.ratlines[0],change);
  assert.equal(terminalScan(src,d).counts.REVIEW,1);
  assert.throws(()=>repairTerminals(src,d,req),/断路证据/);
 }
 const d=structuredClone(first);
 d.drc.value.before.details[0].list[0].list[1].explanation.errData.layerIds=[2];
 assert.equal(terminalScan(src,d).counts.OPEN,0);
});
test('strict scope, rule limits, locked anchor, conflicting copper and length mismatch fail closed',()=>{
 for(const v of [{pad:'u1'},{label:'J1.4'},{widthMil:3},{maxSkewMil:0.1},{maxLengthMil:40},{clearanceMil:2},{rule:'missing'},{ignoreGuard:true}]){
  assert.throws(()=>repairTerminals(src,first,{...req,jobs:[{...req.jobs[0],...v}]}));
 }
 const locked=example([],true);
 assert.throws(()=>repairTerminals(locked,simulated(locked),request(locked)),/锁定/);
 const blocked=example([via('wall','GND',36,6,{viaDiameter:18})]);
 assert.throws(()=>repairTerminals(blocked,simulated(blocked),request(blocked)),/路径/);
 const changed=structuredClone(first);
 changed.lengths.value.pairs[0].legs[1].lengthMil+=1;
 assert.throws(()=>repairTerminals(src,changed,req),/长度与宿主/);
});
test('reject stale files, evidence mixed across tabs, altered traces and new DRC',()=>{
 const change=fn=>{const d=structuredClone(final);fn(d);return ()=>recheckTerminals(src,first,req,candidate,d)};
 assert.throws(()=>recheckTerminals(src,first,req,candidate+'\n',final),/重算/);
 assert.throws(change(d=>{d.lines.value.target.tabId='other'}),/图页/);
 assert.throws(change(d=>{d.lines.value.shapes[0][3]+=.01}),/直线属性/);
 assert.throws(change(d=>{d.net.value.netlist.designRule.unit='mm'}),/网表/);
 assert.throws(change(d=>{d.drc.value.before=first.drc.value.before}),/断路/);
});
