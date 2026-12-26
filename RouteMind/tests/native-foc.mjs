// Recheck a complete collection of FOC840 snapshots in a local lab directory.
// No engineering files or customer netlists are distributed with the tests.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseBoard,compare,sha} from '../skills/routemind/scripts/copper.mjs';
import {nativeAudit,checkRepour,channelRepair} from '../skills/routemind/scripts/native.mjs';
import {checkPair} from '../skills/routemind/scripts/validate.mjs';
const root=process.argv[2];
const path=file=>join(root,file),read=file=>readFileSync(path(file),'utf8');
const data=name=>JSON.parse(read(name+'.json'));
const original='reference/pcb/PCB1.epcb2',file='jhh-test/pcb/PCB1.epcb2';
const base=read(original),injected=read('injected.epcb2'),routed=read('six.candidate.epcb2');
const repoured=read('six/pcb/PCB1.epcb2'),fixed=read(file);
assert.equal(sha(base),'99a14067462a28cfc9f0ff59a5f963504896e97e383977be589ba01b4a3b8994');
const source=parseBoard(base);
const cut=new Set(['9c062a668961f296','d2959e95f2ebb839','0de9fe0812d054c5',
  '20e42f3f31d7b2b2','e58c79b390feaccd','1d03bf53da2baee2'].map(id=>source.items.get(id).index));
assert.equal(source.rows.filter((_,i)=>!cut.has(i)).join('\n'),injected);
const nets=['BOOT0','USART2_RX'];
const test=compare(injected,routed,{clearanceMil:6,checkNets:nets},nets);
assert.equal(test.status,'NEEDS_NATIVE_REVIEW');
const raw=parseBoard(injected),rebuilt=parseBoard(routed);
for(const [id,x] of raw.items)assert.equal(rebuilt.rows[rebuilt.items.get(id).index],raw.rows[x.index]);
assert.equal(test.changed.length,8);
const pours=checkRepour(routed,repoured);
assert.equal(pours.status,'CHECK_NATIVE_DRC');
assert.equal(pours.changed,49);
const lists=data('six-netlists'),drc=data('six-reopened');
const channel=channelRepair(repoured,lists,drc,sha(repoured));
assert.equal(channel.candidate,fixed);
assert.equal(channel.report.channels.length,233);
const after=nativeAudit(fixed,data('jhh-netlists'),data('jhh-check'));
assert.equal(after.status,'VERIFY_FORMAT_AND_ENGINEERING');
assert.deepEqual([after.pageCount,after.components,after.pins,after.physicalPads,after.nc],[21,233,711,718,25]);
const summary=o=>o.details.map(g=>({name:g.name,count:g.count}));
const rounds=['v3-repour','six-repour'].map(name=>{
  const r=data(name).value;
  return {before:summary(r.before),after:summary(r.after),pours:r.pours};
});
const format=checkPair(path(original),path(file));
assert.equal(format.status,'HOLD');
assert.deepEqual(format.added,[]);
assert.equal(format.sha256,after.sha256);
assert.equal(format.after.error,16);
console.log(JSON.stringify({status:'HOLD',cli:'4.1.140.8cc86230',source:sha(base),
  referenceDRC:summary(data('ref-drc').value.before),injected:sha(injected),nets,added:test.changed.length,
  localClearanceMil:6,stepMil:3,rounds,pours,changedChannels:channel.report.channels.length,
  native:after,format:{before:format.before,after:format.after,added:format.added},
  warning:'公开测试样本，模拟两条跨层断线。严格格式校验仍未通过，未验证器件选型、功率、热、信号完整性或实物。'},null,2));
