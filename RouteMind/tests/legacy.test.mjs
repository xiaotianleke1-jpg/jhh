import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sha} from '../skills/routemind/scripts/copper.mjs';
import {migrateLegacy,recheckLegacy} from '../skills/routemind/scripts/legacy.mjs';
import {board,line} from '../examples/fixtures.mjs';
import {footprintAudit,footprintPage} from '../skills/routemind/scripts/footprint-review.mjs';

const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|';
const fields={Designator:'U1',Footprint:'fp',Device:'IC'};
const pn=(id,num,local,net,extra={})=>row('PAD_NET',JSON.stringify(['PAD_NET',id,num,...(local?[local]:[])]),
  {partitionId:'',padNet:net,padLen:0,...extra});
const header=[row('DOCHEAD','f',{uuid:'fp',docType:'FOOTPRINT'}),row('PANELIZE','PANELIZE',{on:false}),
  row('PAD','a',{layerId:1,num:'1',centerX:0,centerY:0,defaultPad:{padType:'RECT',width:5,height:5}})];
const src=header.join('\r\n')+'\r\n'+board([line('trace','SIG',0,0,15,0),
  row('COMPONENT','chip',{attrs:{'Unique ID':'uid'},x:0,y:0,angle:0,layerId:1}),
  ...Object.entries(fields).map(([key,value])=>row('ATTR',key,{parentId:'chip',key,value})),
  pn('chip','1',null,'GND',{padId:'a'}),pn('chip','1','a','SIG'),pn('gone','1','p','GND')]);
function report(s,plan=true){
  const rows=s.trimEnd().split('\n');
  const problems=plan?['PANELIZE','COMPONENT','PAD_NET'].map((type,i)=>{
    const index=rows.findIndex(r=>r.startsWith('{"type":"'+type+'"')&&(i!==2||r.includes('gone')));
    return {fileLine:index+1,docUuid:i?'fixture':'fp',docType:i?'PCB':'FOOTPRINT',type,id:JSON.parse(rows[index].split('||')[0]).id,
      severity:'error',field:['row','footprintPrimitives','id[1]'][i],code:i===2?'REF_DANGLING':'SCHEMA_REQUIRED'};
  }):[];
  return {ok:true,value:{docs:[{docType:'PCB',uuid:'fixture'}],input:{kind:'file',bytes:Buffer.byteLength(s),records:rows.length},
    summary:{error:problems.length,warning:0,info:0},problems}};
}
const target=id=>({uuid:'fixture',documentType:3,parentProjectUuid:id,tabId:'fixture@'+id});
const net=id=>({ok:true,value:{target:target(id),netlist:{version:'2.0.0',projectId:id,components:{
  uid:{props:{...fields,'Unique ID':'uid'},pinInfoMap:{1:{number:'1',net:'SIG'}}}},netClass:{},equalLengthNetGroup:{},differentialPair:{},differentialPairGroups:{},designRule:{width:5}}}});
const drc=id=>({ok:true,value:{action:'inspect',target:target(id),before:{passed:false,active:'active',ratlines:[],
  details:[{name:'Clearance',count:1,list:[{count:1,list:[{errorType:'Clearance',errorObjType:'Pad',
    explanation:{position:[1,4]},globalIndex:id}]}]}]}}});
const run=(s=src,f=report(s),n=net('p'))=>migrateLegacy(s,f,n,sha(s));
const candidate=run().candidate;
const verify=(changes={})=>{
  const args=[src,report(src),net('p'),drc('p'),sha(src),candidate,report(candidate,false),net('q'),drc('q')];
  return recheckLegacy(...Object.assign(args,changes));
};
test('legacy import audits physical pin, drops obsolete rows and preserves CRLF and existing copper',()=>{
  const r=run().report;
  assert.equal(r.conflicts[0].old,'GND');assert.equal(r.conflicts[0].native,'SIG');
  assert.equal(r.removed,2);assert.equal(r.extended,2);
  assert.ok(candidate.includes(line('trace','SIG',0,0,15,0)+'\r\n'));
  assert.ok(candidate.includes('"footprintPrimitives":true'));assert.ok(!candidate.includes('gone'));
  assert.equal(verify().status,'HOLD');assert.deepEqual(verify().violations,{Clearance:1});
});
test('migration refuses stale identity, incomplete format output and invalid parent claims',()=>{
  const missing=report(src);missing.value.problems.pop();
  assert.throws(()=>run(src,missing),/不完整/);
  assert.throws(()=>migrateLegacy(src,report(src),net('p'),'x'),/指纹/);
  const f=report(src);f.value.problems[0].fileLine++;
  assert.throws(()=>run(src,f),/行号/);
  assert.throws(()=>run(src.replace('gone','chipgone').replace('"trace"','"chipgone"')),/父对象/);
  assert.throws(()=>run(src.replace('"on":false','"on":true')),/拼板/);
});
test('unexpected net, unavailable physical pad and unique legacy delay cannot be discarded',()=>{
  const n=net('p');n.value.netlist.components.uid.pinInfoMap['1'].net='GND';
  assert.throws(()=>run(src,report(src),n),/新版焊盘/);
  assert.throws(()=>run(src.replace('"id":"a"','"id":"b"')),/新版焊盘/);
  assert.throws(()=>run(src.replace('"padId":"a"','"padId":"a","propagationDelay":2')),/独有信息/);
});
test('recheck requires independently reopened native data and exact candidate, including rules, DRC and rats',()=>{
  assert.throws(()=>verify({5:candidate+'\n'}),/重算/);
  assert.throws(()=>verify({7:net('p')}),/独立工程/);
  const n=net('q');n.value.netlist.designRule.width=8;
  assert.throws(()=>verify({7:n}),/设计规则/);
  assert.throws(()=>verify({8:drc('p')}),/同一工程/);
  const d=drc('q');d.value.before.details[0].list[0].list[0].explanation.position[0]++;
  assert.throws(()=>verify({8:d}),/DRC/);
  const r=drc('q');r.value.before.ratlines.push({net:'SIG'});
  assert.throws(()=>verify({8:r}),/飞线/);
});
test('same-footprint visual review resolves IDs, ignores text suffixes, refuses stale positions and escapes HTML',()=>{
  const input=src.replace(row('PAD','a',{layerId:1,num:'1',centerX:0,centerY:0,defaultPad:{padType:'RECT',width:5,height:5}}),
    ['a','b','c'].map((id,i)=>row('PAD',id,{layerId:1,num:['1','2',''][i],centerX:[-10,10,0][i],centerY:0,padAngle:90,
      defaultPad:{padType:'RECT',width:5,height:i===2?5:17}})).join('\n'))+
    pn('chip','2','b','GND')+'\n'+pn('chip','','c','')+'\n';
  const n=net('p'),d=drc('p'),g=d.value.before.details[0];
  Object.assign(n.value.netlist.components.uid.pinInfoMap,{2:{number:'2',net:'GND'},'':{number:'',net:''}});
  g.name='Clearance Error in the same footprint';
  g.count=g.list[0].count=3;
  g.list[0].list=['ab','ac','bc'].map(([a,b],i)=>({
    errorType:g.name,errorObjType:'Pad',ruleName:'</script>',objs:['chip'+a,'chip'+b],obj1:{suffix:'wrong'},
    explanation:{errData:{position:{x:[0,-0.2,0.2][i],y:0},isInSameComponent:true,obj1:'chip'+a,obj2:'chip'+b,minDistance:i?0:0.3,clearance:0.5}}
  }));
  const r=footprintAudit(input,n,d);
  assert.equal(r.items[0].ref,'U1');assert.equal(r.items[0].kind,'BRIDGE_REVIEW');
  assert.deepEqual(r.items[0].issues.map(i=>i.overlap),[0,1,1]);
  assert.equal(footprintPage(r).split('</script>').length,2);
  g.list[0].list[1].explanation.errData.position.y=100;g.list[0].list[0].explanation.errData.minDistance=0.1;
  const result=footprintAudit(input,n,d);
  assert.equal(result.unresolved.length,2);assert.equal(result.items[0].kind,'MANUAL');
});
