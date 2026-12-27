import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lockRow,syncLibrary} from '../skills/routemind/scripts/lock-vias.mjs';
const record=(h,v)=>JSON.stringify(h)+'||'+JSON.stringify(v)+'|';
const pad={type:'PAD_NET',ticket:26,id:'["PAD_NET","c","p","p"]'};
const body={partitionId:'',padNet:'GND',padLen:null,propagationDelay:null,attrsMap:null};
const t={component:'c',local:'p',label:'U1.p',from:'GND',to:'GND',flagged:true,xy:[5.00000000001,-10.25],hole:12,width:24};
test('detached vias preserve exact dimensions and lock to original coordinates',()=>{
 const raw=record(pad,body),a=lockRow(raw+'\r',t,'hash');
 const [h,v]=a.row.trim().slice(0,-1).split('||').map(s=>JSON.parse(s));
 assert.deepEqual(h,{type:'VIA',ticket:26,id:a.id});
 assert.ok(a.row.endsWith('\r'));assert.match(a.id,/^[a-f0-9]{16}$/);
 assert.deepEqual([v.centerX,v.centerY,v.holeDiameter,v.viaDiameter,v.locked,v.netName],[5,-10.25,12,24,true,'GND']);
 assert.notEqual(a.id,lockRow(raw,t,'other').id);
});
test('reject changed identity, special mapping data, subgrid shift and a disguised net change',()=>{
 for(const edit of [{attrsMap:{}},{padLen:1},{partitionId:'part'},{padNet:'PWR'},{propagationDelay:0}]){
  assert.throws(()=>lockRow(record(pad,{...body,...edit}),t,'hash'));
 }
 for(const edit of [{flagged:false},{from:'SW'},{to:'SW'},{local:'z'},{xy:[5.00001,-10.25]}]){
  assert.throws(()=>lockRow(record(pad,body),{...t,...edit},'hash'));
 }
 assert.throws(()=>lockRow(record({...pad,ticket:0},body),t,'hash'));
});
const head=(docType,uuid)=>record({type:'DOCHEAD'},{docType,uuid});
const old=head('FOOTPRINT','A')+'\n'+record({type:'VIA',id:'x'},{netName:''}),next=head('FOOTPRINT','A');
const page=head('SCH_PAGE','S')+'\n'+record({type:'ATTR'},{value:'unchanged'});
const file=(name,text)=>({name,text}),sheet={folder:'Example',files:[file('a',old+'\n'+page),file('b',page)]};
test('synchronize exact footprint blocks only and leave electrical sheets intact',()=>{
 const update=syncLibrary(sheet,'A',old,next,['a']);
 assert.equal(update.files[0].text,next+'\n'+page);
 assert.equal(sheet.files[0].text,old+'\n'+page);
 assert.deepEqual(update.files[1],sheet.files[1]);
 assert.match(update.digest,/^[a-f0-9]{64}$/);
});
test('reject absent, extra, duplicate and mismatched library blocks',()=>{
 for(const text of [page,old+'\n'+old,old+' ',head('SCH_PAGE','A')]){
  assert.throws(()=>syncLibrary({...sheet,files:[file('a',text)]},'A',old,next,['a']));
 }
 for(const pages of [[],['b'],['a','b']])assert.throws(()=>syncLibrary(sheet,'A',old,next,pages));
});
