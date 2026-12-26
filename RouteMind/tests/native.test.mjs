import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nativeAudit,checkRepour,channelRepair} from '../skills/routemind/scripts/native.mjs';
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs';
import {board,line} from '../examples/fixtures.mjs';
const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|\n';
const fp=row('DOCHEAD','f',{docType:'FOOTPRINT',uuid:'fp'})+
  ['a','b'].map((id,i)=>row('PAD',id,{layerId:1,num:'1',centerX:20*i,centerY:0,
    defaultPad:{padType:'RECT',width:8,height:6}})).join('');
const fields={Device:'part',Designator:'U1',Footprint:'fp'};
const base=fp+board([line('line','SIG',0,0,20,0)])+
  row('COMPONENT','chip',{x:0,y:0,angle:0,layerId:1,locked:false,attrs:{'Unique ID':'u','Channel ID':'$2I1'}})+
  Object.entries(fields).map(([key,value])=>row('ATTR',key,{parentId:'chip',key,value})).join('')+
  ['a','b'].map(id=>row('PAD_NET',JSON.stringify(['PAD_NET','chip','1',id]),{padNet:'SIG'})).join('');
const doc=channel=>({version:'2.0.0',projectId:'p',components:{u:{props:{...fields,'Unique ID':'u','Channel ID':channel},
  pinInfoMap:{1:{number:'1',net:'SIG'}}}}});
const pair={ok:true,value:{pageUuid:'page',pageCount:1,project:'p',pcbUuid:'fixture',schematic:doc('$1I1'),pcb:doc('$2I1')}};
const target={documentType:3,uuid:'fixture',parentProjectUuid:'p',tabId:'tab'};
const issue={errorType:'Netlist Error',errorObjType:'Netlist Error',ruleName:'Import Changes'};
const drc={ok:true,value:{target,action:'inspect',before:{passed:false,active:'active',ratlines:[],
  details:[{count:1,list:[{list:[issue],count:1}]}]}}};
const fix=(s=base,p=pair,r=drc)=>channelRepair(s,p,r,sha(s));
test('channel-only correction preserves two physical pads, dry-run and native checks remain separate',()=>{
  const scan=nativeAudit(base,pair,drc);
  assert.equal(scan.sharedNumbers,1);
  assert.equal(scan.physicalPads,2);
  assert.equal(scan.pins,1);
  assert.equal(scan.violations.length,1);
  const {candidate,report}=fix();
  assert.equal(candidate,base.replace('$2I1','$1I1'));
  assert.equal(report.status,'NEEDS_NATIVE_REVIEW');
  assert.throws(()=>channelRepair(base,pair,drc,sha(candidate)));
  const ok=structuredClone(drc);ok.value.before={passed:true,details:[],active:'active',ratlines:[]};
  const next=structuredClone(pair);next.value.pcb=doc('$1I1');
  assert.equal(nativeAudit(candidate,next,ok).status,'VERIFY_FORMAT_AND_ENGINEERING');
  assert.equal(nativeAudit(candidate,pair,ok).status,'HOLD');
  ok.value.before.ratlines.push({net:'SIG'});
  assert.equal(nativeAudit(candidate,next,ok).status,'HOLD');
});
test('reject stale sessions, mixed faults, incomplete results, locked components and net changes',()=>{
  for(const edit of [
    d=>d.value.target.uuid='not board',d=>d.value.before.active='inactive',d=>d.value.before.ratlines.push({}),
    d=>d.value.before.details[0].count=2,d=>d.value.before.details[0].list[0].list[0].errorType='Clearance Error',
    d=>d.value.before.passed=true,d=>d.value.action='repour-copy'
  ]){const r=structuredClone(drc);edit(r);assert.throws(()=>fix(base,pair,r));}
  const wrong=structuredClone(pair);wrong.value.schematic.components.u.pinInfoMap['1'].net='GND';
  assert.throws(()=>fix(base,wrong));
  assert.throws(()=>fix(base.replace('"padNet":"SIG"','"padNet":"GND"')));
  assert.throws(()=>fix(base.replace('"angle":0,"layerId":1,"locked":false','"angle":0,"layerId":1,"locked":true')));
  assert.throws(()=>fix(base.replace('part"','other"')));
});
test('repour is limited to derived fill, a different rule or moved track must stop the workflow',()=>{
  const src=base+row('POUR','pour1',{net:'GND'})+row('POURED','["POURED","pour1"]',{pourFill:[{x:2}]});
  const copy=src.replace('"x":2','"x":5');
  assert.equal(checkRepour(src,copy).changed,1);
  assert.equal(checkRepour(src,copy.replace('"endX":20','"endX":21')).status,'HOLD');
  assert.equal(checkRepour(src,copy.replace('"net":"GND"','"net":"SIG"')).status,'HOLD');
  assert.equal(checkRepour(src,copy.replace('[{"x":5}]','[]')).status,'HOLD');
  assert.equal(checkRepour(base,base).status,'HOLD');
});
test('FOOTPRINT_NET must not stand in for the old via PAD_NET in 4.1.140',()=>{
  const src=base+row('FOOTPRINT_NET','["FOOTPRINT_NET","chip","e36"]',{net:'GND'});
  assert.ok(parseBoard(src).unsupported.some(x=>x.reason.includes('封装图元')));
});
const script=new (Object.getPrototypeOf(async()=>{}).constructor)('eda','__CLI__',
  readFileSync(new URL('../skills/routemind/scripts/native-check.js.txt',import.meta.url),'utf8'));
test('native inspection reads every ratline page and rejects a repour for another tab',async()=>{
  let writes=0;
  const api={dmt_SelectControl:{getCurrentDocumentInfo:()=>target},pcb_Drc:{check:(_a,_b,detail)=>detail?[]:true},
    pcb_Document:{getCalculatingRatlineStatus:()=>'active',getRatlines:({cursor})=>
      ({hasMore:!cursor,items:[{id:cursor||'first'}],nextCursor:'next',total:2})},
    pcb_PrimitivePour:{getAllPrimitiveId:()=>['p'],rebuildAllCopperRegions:()=>{writes++;return [{}]}}};
  const result=await script(api,{});
  assert.equal(result.before.ratlines.length,2);
  assert.equal(result.status,'HOLD');
  const args={action:'repour-copy',confirmCopy:true,project:'p',uuid:'fixture',tab:'bad'};
  await assert.rejects(script(api,{args}));
  assert.equal(writes,0);
  await script(api,{args:{...args,tab:'tab'}});
  assert.equal(writes,1);
});
