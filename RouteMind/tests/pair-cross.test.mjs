import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseBoard,lineDistance,topology,sha} from '../skills/routemind/scripts/copper.mjs';
import {routePair} from '../skills/routemind/scripts/pair-route.mjs';
import {viaFeedback} from '../skills/routemind/scripts/pair-feedback.mjs';
import {isolatePours} from '../skills/routemind/scripts/pair-pours.mjs';
import {source,request} from '../examples/differential.mjs';
import {line} from '../examples/fixtures.mjs';
const through={layers:[1,2,1],diameterMil:18,holeMil:10,minRingMil:4,pitchMil:32};
const task=(text,extra={})=>({...request,sha256:sha(text),through:{...through,...extra}});
const run=(text=source,extra={})=>routePair(text,task(text,extra));
function endpointsOnBottom(text){
  return text.split('\n').map(row=>/"num":"[24]"/.test(row)?row.replace('"layerId":1','"layerId":2'):row).join('\n');
}
test('paired plated holes bridge two barriers with balanced lengths and preserved originals',()=>{
  const {candidate,report}=run();
  assert.equal(report.status,'HOLD');
  const b=parseBoard(candidate),orig=parseBoard(source),insert=b.shapes.filter(s=>!orig.items.has(s.id));
  assert.equal(insert.filter(s=>s.via).length,4);
  assert.equal(insert.filter(s=>!s.via).length,14);
  const indices=new Set(insert.map(s=>s.index));
  assert.equal(b.rows.filter((_,i)=>!indices.has(i)).join('\n'),source);
  for(const leg of report.legs){
    assert.deepEqual(leg.layers,[1,1,2,2,2,1,1]);assert.equal(leg.vias.length,2);
    assert.equal(topology(b,leg.net).parts,1);
    for(const v of leg.vias){
      const via=b.items.get(v.id);
      assert.ok(via.via);assert.equal(via.value.holeDiameter,10);
      for(const s of b.shapes.filter(t=>t.net!==leg.net))
        assert.ok(lineDistance(via.a,via.a,s.a,s.b)-via.r-s.r>=6-1e-6);
    }
  }
  assert.equal(report.skewMil,0);assert.equal(report.legs[0].lengthMil,report.legs[1].lengthMil);
});
test('an inner-layer obstacle moves the through hole or stops the entire route',()=>{
  const inner=source+line('inner','GND',130,0,130,220,{layerId:16})+'\n';
  const {report}=run(inner);
  assert.ok(report.legs[0].vias.every(v=>Math.abs(v.at[0]-130)>16));
  assert.equal(run(inner,{centers:[[130,110],[350,110]]}).candidate,null);
  const locked=source.replace('"layerName":"L15","use":true,"show":true,"locked":false','"layerName":"L15","use":true,"show":true,"locked":true');
  assert.throws(()=>run(locked),/未锁定/);
  assert.equal(routePair(source,{...task(source),avoid:[[1,0,479,219]]}).candidate,null);
});
test('single transition and asymmetric endpoint-layer checks',()=>{
  const both=endpointsOnBottom(source);
  const {candidate,report}=run(both,{layers:[1,2]});
  assert.ok(candidate);assert.deepEqual(report.legs.map(l=>l.vias.length),[1,1]);
  assert.throws(()=>run(source,{layers:[1,2]}));
  assert.throws(()=>run(both,{layers:[2,1]}));
  assert.throws(()=>run(both,{layers:[1,2],centers:[[0,1],[2,3]]}));
  assert.equal(run(both,{layers:[1,2],centers:[[150,110]]}).candidate,null);
});
test('invalid via scope, stale jobs and duplicate jobs refuse',()=>{
  for(const bad of [{holeMil:12},{minRingMil:0},{pitchMil:25},{layers:[1,1,1]},{layers:[1,14,1]},
    {layers:[1,2,15,1]},{unrecognized:true},{centers:[[1,null],[2,10]]}])assert.throws(()=>run(source,bad));
  assert.throws(()=>routePair(source,[task(source),task(source)]));
  assert.throws(()=>routePair(source,[task(source+' ')]));
  const task1=task(source);assert.throws(()=>viaFeedback(source,task1,'invalid',{}),/初次候选/);
  assert.throws(()=>viaFeedback(source,task1,run().candidate,{}),/原生/);
});
test('two pairs in one job are all-or-nothing',()=>{
  const rows=source.split('\n').filter(l=>l.startsWith('{"type":"PAD"')||l.includes('"type":"NET"')&&l.includes('DATA_'));
  const more=rows.map(l=>{
    const [h,v]=l.split('||'),head=JSON.parse(h.replace('DATA_','BUS_')),p=JSON.parse(v.slice(0,-1));
    if(head.type==='NET')p.differentialName='DP2';
    else{head.id+='b';p.num+='b';p.centerY+=240;p.netName=p.netName.replace('DATA_','BUS_')}
    return JSON.stringify(head)+'||'+JSON.stringify(p)+'|';
  });
  const text=source+more.join('\n')+'\n';
  const r1=task(text),r2={...task(text),name:'DP2',bounds:[0,240,480,460],pads:[['1b','2b'],['3b','4b']]};
  const good=routePair(text,[r1,r2]);
  assert.ok(good.candidate);assert.equal(good.report.jobs.length,2);
  assert.equal(good.report.jobs[1].sha256,good.report.jobs[0].candidateSha256);
  const fail=routePair(text,[r1,{...r2,maxLengthMil:10}]);
  assert.equal(fail.candidate,null);assert.match(fail.report.reason,/DP2/);
});
test('isolate only regenerated caches, refuse rule, line, selector or outline drift',()=>{
  const row=(type,id,v)=>JSON.stringify({type,id,ticket:1})+'||'+(v?JSON.stringify(v):'')+'|\n';
  const base=source+row('POUR','g',{netName:'GND'})+row('RULE','q',{gap:10});
  const key=JSON.stringify(['POURED','g']);
  const old=row('POURED',key,{pourFill:[]}),updated=row('POURED',key,{pourFill:[{id:'new'}]});
  const blank=JSON.stringify(['RULE_SELECTOR',['DIFF_PAIR','DP9']]);
  const sel=row('RULE_SELECTOR',blank,{ruleOrder:4,ruleKeyValue:{},copperValue:{},innerPlaneValue:{}});
  const input=base+old+sel;
  const save=base+updated+row('RULE_SELECTOR',blank,null)+row('PRIMITIVE','cursor',{display:true});
  const probe={ok:true,value:{target:{uuid:parseBoard(source).uuid,documentType:3},action:'repour-copy',
    pours:{outlines:1,rebuilt:1},before:{active:'active'},after:{active:'active',ratlines:[]}}};
  const {candidate,report}=isolatePours(input,save,probe);
  const font={uuid:'FONT',docType:'FONT',version:'1'};
  const user={uuid:'0123456789abcdef0123456789abcdef',username:'local',nickname:'tester'};
  const typeface=(v,w=1)=>row('DOCHEAD',undefined,v)+row('FONT','["A"]',{width:w,height:3,path:[]});
  const sourceFont=input+typeface(font),withUser={...font,user};
  const isolated=isolatePours(sourceFont,save+typeface(withUser),probe,true,true,true);
  assert.equal(isolated.candidate,candidate+typeface(font));
  assert.equal(isolated.report.skippedFontUser,true);
  assert.throws(()=>isolatePours(sourceFont,save+typeface(withUser),probe,true,true));
  for(const extra of [typeface(withUser,2),typeface({...withUser,version:'2'}),
    typeface({...font,user:{...user,extra:'x'}}),typeface({...font,user:{...user,uuid:'bad'}})])
    assert.throws(()=>isolatePours(sourceFont,save+extra,probe,true,true,true));
  assert.throws(()=>isolatePours(input+typeface(withUser),save+typeface({...font,user:{...user,nickname:'edited'}}),
    probe,true,true,true));
  const titled=save.replace('Pair coupon','PCB');
  assert.throws(()=>isolatePours(input,titled,probe,true));
  const renamed=isolatePours(input,titled,probe,true,true);
  assert.equal(renamed.candidate,candidate);
  assert.equal(renamed.report.restoredTitle,true);
  assert.throws(()=>isolatePours(input,titled.replace('"parent":""','"parent":"other"'),probe,true,true));
  assert.throws(()=>isolatePours(input,save.replace('Pair coupon','Unknown'),probe,true,true));
  assert.equal(candidate,base+updated+sel);assert.equal(report.changed,1);assert.equal(report.skippedDisplay,1);
  for(const trial of [save.replace('"gap":10','"gap":1'),save.replace('"startX":150','"startX":30'),
    save.replace(updated,''),save.replace('"netName":"GND"','"netName":"DATA_N"')])
    assert.throws(()=>isolatePours(input,trial,probe));
  assert.throws(()=>isolatePours(input.replace('DP9','DP1'),save.replace('DP9','DP1'),probe));
  assert.throws(()=>isolatePours(input,save,{}));
  const uuid='0123456789abcdef',head=row('DOCHEAD',undefined,{uuid,docType:'FOOTPRINT'});
  const library=head+row('META','meta',{title:'unplaced'});
  assert.throws(()=>isolatePours(library+input,save,probe),/记录缺失/);
  assert.equal(isolatePours(library+input,save,probe,true).candidate,library+candidate);
  assert.throws(()=>isolatePours(library+input,head+save,probe,true),/记录缺失/);
  const link=row('ATTR','used',{key:'Footprint',value:uuid});
  assert.throws(()=>isolatePours(library+input+link,save+link,probe,true),/仍有引用/);
  assert.throws(()=>isolatePours(library+input,save.replace('"gap":10','"gap":1'),probe,true));
});
