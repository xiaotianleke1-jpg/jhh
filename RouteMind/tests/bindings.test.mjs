import {test} from 'node:test';
import assert from 'node:assert/strict';
import {board,line,via} from '../examples/fixtures.mjs';
import {sha,parseBoard} from '../skills/routemind/scripts/copper.mjs';
import {bindFootprints,padAudit,bindingPage} from '../skills/routemind/scripts/pad-proof.mjs';
const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|';
const hidden={keyVisible:false,valueVisible:false,locked:false,x:null,y:null};
const attr=(id,key,value,more={})=>row('ATTR',id,{...hidden,parentId:'chip',key,value,...more});
const link=(num,id)=>row('PAD_NET',JSON.stringify(['PAD_NET','chip',num,id]),{padNet:'SIG'});
const doc=(docType,uuid)=>row('DOCHEAD',uuid,{docType,uuid});
const canvas=row('CANVAS','cv',{originX:100,originY:-200});
const pad=row('PAD','a',{layerId:1,num:'1',centerX:110,centerY:-195,plated:false,
 defaultPad:{padType:'RECT',width:8,height:4}});
const header=[doc('DEVICE','IC'),row('META','info',{attributes:{Footprint:'fp'}}),doc('FOOTPRINT','fp'),canvas,
 row('ATTR','code',{...hidden,key:'Footprint',value:'fp'}),pad].join('\r\n')+'\r\n';
const part=row('COMPONENT','chip',{x:80,y:30,angle:90,attrs:{'Unique ID':'uid'},locked:false,layerId:1});
const source=header+board([line('trace','SIG',75,40,90,40),part,attr('dev','Device','IC'),
 attr('ref','Designator','U1',{valueVisible:true}),link('1','a')]);
const target={uuid:'fixture',documentType:3,parentProjectUuid:'prj',tabId:'tab'};
const nets={ok:true,value:{target,netlist:{projectId:'prj',version:'2.0.0',components:{
 uid:{props:{'Unique ID':'uid',Designator:'U1',Device:'IC',Footprint:'fp'},pinInfoMap:{1:{net:'SIG'}}}},
 designRule:{},netClass:{},equalLengthNetGroup:{},differentialPair:{},differentialPairGroups:{}}}};
const probe={ok:true,value:{target,components:[{id:'chip',uid:'uid',ref:'U1',fp:'fp',locked:false,x:80,y:30,angle:90,layer:1,
 map:[{primitiveId:'a',padNumber:'1',net:'SIG'}],pads:[{id:'chipa',parent:'chip',num:'1',layer:1,angle:90,net:'SIG',
 pad:['RECT',8,4],hole:null,plated:false,dx:0,dy:0,x:75,y:40}]}]}};
const run=(s=source,p=probe)=>bindFootprints(s,nets,p,sha(s));
const result=run();
test('inherited footprint is resolved with native evidence, preserving CRLF and all original rows',()=>{
 const {report,candidate}=result;
 assert.equal(report.inserted,1);assert.equal(report.maxAxisErrorMil,0);
 assert.deepEqual(report.shifted[0].origin,[100,-200]);
 assert.equal(candidate.split('\r\n').filter(l=>!l.includes('"chipcode"')).join('\r\n'),source);
 assert.throws(()=>run(candidate),/没有需要/);
 assert.throws(()=>run(source.replace('"Footprint":"fp"','"Footprint":"other"')),/默认封装/);
 assert.throws(()=>bindFootprints(source,nets,probe,'outdated'),/指纹/);
});
test('origin is applied before rotation to PAD, footprint VIA and local keepout geometry',()=>{
 const extra=via('v','SIG',102,-195)+'\r\n'+row('FILL','disk',{layerId:12,path:['CIRCLE',103,-196,4]});
 const b=parseBoard(result.candidate.replace(pad,pad+'\r\n'+extra)+link('v','v')+'\r\n');
 assert.deepEqual(b.features.find(p=>p.id==='chip/a').center,[75,40]);
 assert.deepEqual(b.features.find(p=>p.id==='chip/v').center,[75,32]);
 assert.deepEqual(b.guards.find(p=>p.id==='chip/disk').a,[76,33]);
 assert.throws(()=>run(source.replace(canvas,canvas+'\n'+canvas)),/画布重复/);
 assert.throws(()=>run(source.replace(',"originY":-200','')),/原点不完整/);
});
test('reject stale tab, wrong net, wrong pin, wrong shape or offset above rounding tolerance',()=>{
 for(const change of [{x:75.051},{net:'GND'},{id:'chipb'},{angle:0},{parent:'foreign'},{pad:['RECT',8,5]}]){
  const p=structuredClone(probe);Object.assign(p.value.components[0].pads[0],change);
  assert.throws(()=>run(source,p));
 }
 const p=structuredClone(probe);p.value.target.tabId='other';
 assert.throws(()=>padAudit(source,nets,p),/图页/);
 assert.throws(()=>run(source.replace('"padNet":"SIG"','"padNet":"GND"')),/网络/);
});
test('protect locked and referenced attributes, and reject ID conflicts',()=>{
 const shadow=attr('old','Designator','U1');
 const s=source+shadow+'\r\n';
 assert.equal(run(s).candidate,result.candidate);
 assert.throws(()=>run(source+attr('old','Designator','U1',{keyVisible:true})),/可见/);
 assert.throws(()=>run(s+attr('pointer','Other','old')),/另有引用/);
 assert.throws(()=>run(source+attr('chipcode','Other','foo')),/编号冲突/);
 assert.throws(()=>run(source+attr('ref','Other','foo')),/编号重复/);
 const locked=structuredClone(probe);locked.value.components[0].locked=true;
 assert.throws(()=>run(source.replace(part,part.replace('"locked":false','"locked":true')),locked),/禁止改动/);
});
test('offline review escapes board text and requires the same digest',()=>{
 const label='</script><script>alert("test")</script>',sub=o=>JSON.parse(JSON.stringify(o).replaceAll('U1',()=>JSON.stringify(label).slice(1,-1)));
 const s=source.replace('"U1"',JSON.stringify(label)),n=sub(nets),p=sub(probe);
 const {candidate,report}=bindFootprints(s,n,p,sha(s));
 const html=bindingPage(candidate,n,p,{...report,ends:[],nativeViolations:0});
 assert.ok(!html.includes(label));assert.equal(html.match(/<\/script>/g).length,1);
 assert.throws(()=>bindingPage(s,n,p,report),/不一致/);
});
