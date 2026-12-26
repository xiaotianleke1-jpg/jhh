import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseBoard,audit,propose,sha} from '../skills/routemind/scripts/copper.mjs';
import {repair} from '../skills/routemind/scripts/repair.mjs';
import {route,suggest} from '../skills/routemind/scripts/route.mjs';
import {board,line,via,rules,chain,narrow} from '../examples/fixtures.mjs';
const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|\n';
const pad=(x,y,opt={})=>row('PAD','pad1',{layerId:1,netName:'GND',centerX:x,centerY:y,num:'1',
  defaultPad:{padType:'RECT',width:12,height:6,radius:0},...opt});
const region=(path,prohibitType=['TRACK'],layerId=12)=>row('REGION','zone',{layerId,regionType:'PROHIBIT',prohibitType,path:[path]});
const circle=(x,y,r)=>['CIRCLE',x,y,r];
const testTrace=board([line('trace','SIG',0,0,40,0)]);
const scan=(text,config=rules)=>audit(parseBoard(text),config);
const plan=t=>repair(t,rules,{sha256:sha(t),nets:['SIG'],stepMil:1,maxShiftMil:15});

test('independent pin map detects wrong, missing, ambiguous or undeclared pad networks before edits',()=>{
  const text=narrow+pad(90,20),cfg={...rules,expectedPads:{'1':'GND'}};
  assert.deepEqual(scan(text,cfg).counts,{THIN:1});
  for(const bad of [narrow,text+pad(130,20).replace('pad1','pad2'),narrow+pad(90,20,{netName:'SIG'})]){
    assert.equal(scan(bad,cfg).counts.PIN_NET,1);
    assert.throws(()=>propose(bad,cfg,{id:'n',kind:'THIN',sha256:sha(bad)}),/核对引脚/);
  }
  assert.equal(scan(narrow+pad(90,20,{netName:'UNDECLARED'}),{expectedPads:{'1':'UNDECLARED'}}).counts.PIN_NET,1);
  for(const m of [{},null,[],{'1':''},{'1':true}])assert.throws(()=>scan(text,{expectedPads:m}));
});

test('net topology crosses layers only through modeled copper',()=>{
  const src=board([line('x','SIG',0,0,10,0),line('y','SIG',10,0,35,0,{layerId:2})]);
  const check=t=>scan(t,{checkNets:['SIG']});
  assert.deepEqual(check(src).counts,{OPEN_HINT:1});
  assert.equal(check(src+pad(10,0,{netName:'SIG'})).connectivity[0].parts,2);
  assert.equal(check(src+pad(10,0,{netName:'SIG',layerId:12})).connectivity[0].parts,1);
  assert.equal(check(src+via('v','SIG',10,0)).connectivity[0].parts,1);
  assert.throws(()=>scan(src,{checkNets:['SIG','SIG']}));
});

test('net-only routing requires two independent pieces, anchored ends and unambiguous intent',()=>{
  const src=board([line('x','SIG',0,0,20,0),line('y','SIG',70,0,90,0)]);
  const wires=src+pad(0,0,{netName:'SIG'})+pad(90,0,{netName:'SIG'}).replace('pad1','pad2');
  const config={clearanceMil:2,checkNets:['SIG']};
  assert.equal(suggest(src,config,['SIG']).refused.length,1);
  assert.equal(suggest(wires,config,['SIG']).suggestions.length,1);
  const third=wires+line('extra','SIG',10,40,20,40);
  assert.equal(suggest(third,config,['SIG']).refused.length,1);
  const run=t=>route(t,config,{sha256:sha(t),reviewedWindow:true,connections:[
    {net:'SIG',bounds:[0,-20,90,20],stepMil:3}]});
  assert.equal(run(third).candidate,null);
  const output=run(wires);
  assert.equal(output.report.before.OPEN_HINT,1);
  assert.deepEqual(output.report.after,{});
  assert.equal(suggest(output.candidate,config,['SIG']).suggestions.length,0);
});

test('rectangular pad clearance uses actual edge, layer and rotation',()=>{
  assert.deepEqual(scan(testTrace+pad(20,8)).counts,{});
  assert.deepEqual(scan(testTrace+pad(20,7)).counts,{PAD_CLEARANCE:1});
  assert.deepEqual(scan(testTrace+pad(20,7,{padAngle:90})).counts,{PAD_CONTACT:1});
  assert.deepEqual(scan(testTrace+pad(20,0,{layerId:2})).counts,{});
  assert.deepEqual(scan(testTrace+pad(20,0,{layerId:12})).counts,{PAD_CONTACT:1});
  assert.deepEqual(scan(testTrace+pad(20,0,{netName:'SIG'})).counts,{});
  assert.deepEqual(scan(testTrace+pad(20,0,{netName:''})).counts,{PAD_CONTACT:1});
});

test('component rotation, local pad IDs and instance networks are independent',()=>{
  const fp=row('DOCHEAD','f',{docType:'FOOTPRINT',uuid:'part'})+pad(10,0,{netName:''});
  function component(id,x,net){
    return row('COMPONENT',id,{layerId:1,x,y:-10,angle:90})+
      row('ATTR',id+'fp',{parentId:id,key:'Footprint',value:'part'})+
      row('PAD_NET',JSON.stringify(['PAD_NET',id,'1','pad1']),{padNet:net});
  }
  const src=fp+testTrace+component('U1',10,'SIG')+component('U2',30,'GND');
  const result=scan(src);
  assert.equal(result.features.PAD,2);
  assert.deepEqual(result.ignored,[]);
  assert.deepEqual(result.counts,{PAD_CONTACT:1});
  assert.equal(result.issues[0].otherId,'U2/pad1');
  assert.equal(scan(testTrace+component('U1',20,'SIG')).unsupported.length,2);
});

test('explicit keepout margin, concave polygon, outline and independent VIA mask',()=>{
  const r=region(circle(20,8,5));
  assert.deepEqual(scan(testTrace+r).counts,{});
  assert.deepEqual(scan(testTrace+r,{keepoutMarginMil:1.1}).counts,{KEEP_OUT_MARGIN:1});
  assert.deepEqual(scan(testTrace+region(circle(20,3,3),['VIA'])).counts,{});
  assert.deepEqual(scan(board([via('v','SIG',20,3)])+region(circle(20,3,3),['VIA'])).counts,{KEEP_OUT:1});
  const path=[10,-5,'L',30,-5,30,5,25,5,25,-2,15,-2,15,5,10,5];
  assert.equal(scan(testTrace+region(path)).counts.KEEP_OUT,1);
  const outline=row('POLY','edge',{polyType:'BOARD_OUTLINE',layerId:11,path});
  assert.equal(scan(testTrace+outline).counts.BOARD_EDGE,1);
  assert.equal(scan(board([line('inside','SIG',12.5,0,12.5,2)])+outline,{edgeMarginMil:1}).counts.BOARD_EDGE,1);
  assert.deepEqual(scan(testTrace+region(['R',0,5,40,10,0,0])).counts,{KEEP_OUT:1});
});

test('repairs clear pad and keepout collisions, with no detached same-net pad',()=>{
  const bend=board(chain);
  for(const feature of [pad(50,20),region(circle(50,20,4))]){
    const {candidate,report}=plan(bend+feature);
    assert.equal(report.status,'NEEDS_NATIVE_REVIEW');
    assert.deepEqual(scan(candidate).counts,{});
  }
  assert.equal(plan(bend+region(circle(50,20,7))+pad(35,20,{netName:'SIG'})).candidate,null);
  const thin=narrow+pad(30,-7.5);
  assert.throws(()=>propose(thin,rules,{kind:'THIN',id:'n',sha256:sha(thin)}),/间距/);
  assert.throws(()=>plan(bend+region(['ARC',2,3,4])),/解析/);
});

test('router navigates around keepouts, pads and different layer masks',()=>{
  const t=board([line('a','SIG',0,0,10,0),line('b','SIG',100,0,110,0)]);
  const run=data=>route(data,rules,{sha256:sha(data),reviewedWindow:true,connections:[
    {from:['a','b'],to:['b','a'],stepMil:2,bounds:[0,-30,110,30]}]});
  for(const feature of [region(circle(50,0,6)),pad(50,0,{defaultPad:{padType:'OVAL',width:12,height:20}})]){
    const {candidate,report}=run(t+feature);
    assert.equal(report.status,'NEEDS_NATIVE_REVIEW');
    assert.ok(report.traces[0].lengthMil>90);
    assert.deepEqual(scan(candidate).counts,{});
  }
  assert.equal(run(t+region(circle(50,0,6),['TRACK'],2)).report.traces[0].lengthMil,90);
});
