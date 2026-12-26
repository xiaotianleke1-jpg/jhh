import {test} from 'node:test';
import assert from 'node:assert/strict';
import {board,line,via} from '../examples/fixtures.mjs';
import {sha,parseBoard,topology,lineDistance} from '../skills/routemind/scripts/copper.mjs';
import {routePair} from '../skills/routemind/scripts/pair-route.mjs';
import {pairWindow} from '../skills/routemind/scripts/pair-window.mjs';
import {pairScan} from '../skills/routemind/scripts/pairs.mjs';
import {recheckRoute} from '../skills/routemind/scripts/pair-recheck.mjs';
const row=(type,id,v)=>JSON.stringify({type,id,ticket:1})+'||'+JSON.stringify(v)+'|';
const pair=row('DIFFERENTIAL_PAIR','["DIFFERENTIAL_PAIR","P1"]',{positiveNet:'SIG',negativeNet:'GND'});
const req=(text,extra={})=>({sha256:sha(text),acceptIgnored:0,acceptDeleted:0,name:'P1',layer:1,
 widthMil:4,gapMil:6,clearanceMil:4,maxSkewMil:0.02,maxLengthMil:260,gridMil:5,
 bounds:[0,0,250,250],pads:[['A','B'],['C','D']],...extra});
function sample({vertical=false,broken=false,extra=[],lock=false,reverse=false,shift=0}={}){
  const pos=(x,y)=>vertical?[y,x]:[x,y];
  const pin=(num,netName,x,y)=>{
    const [centerX,centerY]=pos(x,y);
    return row('PAD',num,{num,layerId:1,netName,centerX,centerY,defaultPad:{padType:'RECT',width:6,height:6,radius:0}});
  };
  const parts=[pair];
  for(const [n,f,t,y] of [['SIG','A','B',90],['GND','C','D',100]]){
    const target=(reverse?190-y:y)+shift;
    parts.push(pin(f,n,25,y),pin(t,n,225,target));
    if(broken)parts.push(line(f,n,...pos(25,y),...pos(55,y),{locked:lock}),line(t,n,...pos(195,target),...pos(225,target)));
  }
  return board([...parts,...extra]);
}
for(const vertical of [true,false])for(const broken of [true,false]){
  test('paired detour on '+(vertical?'vertical':'horizontal')+(broken?' broken traces':' four bare pads'),()=>{
    const source=sample({vertical,broken,extra:[via('hole','X',...vertical?[95,125]:[125,95])]});
    const task=req(source),{candidate,report}=routePair(source,task);
    assert.ok(candidate,report.reason);assert.equal(report.status,'HOLD');assert.equal(report.mode,broken?'RECONNECT':'PAD');
    assert.equal(candidate,routePair(source,task).candidate);
    const b=parseBoard(candidate),original=parseBoard(source);
    const ids=new Set(report.legs.flatMap(s=>s.ids));
    const unmodified=b.rows.filter(row=>!row||!ids.has(JSON.parse(row.split('||')[0]).id));
    assert.deepEqual(unmodified,original.rows);
    assert.equal(report.skewMil,0);assert.ok(report.spine.length>=6);
    const p=pairScan(b,{name:'P1',minGapMil:6,maxSkewMil:0}).pairs[0];
    assert.deepEqual(p.issues,[]);assert.equal(p.nearest.gapMil,6);
    for(const leg of report.legs){
      assert.equal(topology(b,leg.net).parts,1);assert.ok(leg.lengthMil<=260);
      for(const id of leg.ids){
        const s=b.items.get(id),v=b.items.get('hole');
        assert.ok(lineDistance(s.a,s.b,v.a,v.b)-s.r-v.r>=4-1e-7);
      }
    }
  });
}
test('fractional goal and multiple manual avoidance windows change both legs together',()=>{
  const text=sample({shift:13.225}),task=req(text);
  const first=routePair(text,task);
  const {candidate,report}=routePair(text,{...task,avoid:[[105,78,127,125],[155,120,165,132]]});
  assert.ok(candidate);assert.notEqual(first.candidate,candidate);
  assert.equal(report.skewMil,0);assert.ok(report.spine.some(([x,y])=>y<70||y>133));
  assert.equal(sha(candidate),report.candidateSha256);
  assert.ok(pairWindow(parseBoard(text),task,first.report).includes('框选避让区'));
});
test('no route on obstruction, excessive length, misplaced pads, unequal pitch, locked stubs and stale scope',()=>{
  const text=sample();
  assert.equal(routePair(text,req(text,{avoid:[[100,0,130,250]]})).candidate,null);
  assert.equal(routePair(text,req(text,{maxLengthMil:190})).candidate,null);
  for(const mod of [{sha256:'stale'},{extra:12},{gapMil:5},{gridMil:0},{avoid:[[1,-1,2,3]]},
    {pads:[['A','D'],['C','B']]},{layer:2},{acceptIgnored:1}])assert.throws(()=>routePair(text,req(text,mod)));
  for(const s of [sample({broken:true,lock:true}),sample({reverse:true}),sample({extra:[line('stray','SIG',99,10,99,50)]})])
    assert.throws(()=>routePair(s,req(s)));
});
test('native differential recheck rejects stale geometry, changed requests and unrelated DRC',()=>{
  const src=sample({broken:true}),r=req(src),candidate=routePair(src,r).candidate;
  const probe=(ratlines=[],details=[])=>({ok:true,value:{action:'inspect',target:{uuid:'fixture',documentType:3},
    before:{active:'active',passed:!details.length,ratlines,details}}});
  const rats=['SIG','GND'].map((net,i)=>({net,startId:r.pads[i][0],endId:r.pads[i][1],locked:false,
    start:{x:55,y:90+i*10},end:{x:195,y:90+i*10}}));
  const list=rats.flatMap(({net,startId,endId})=>[startId,endId].map(id=>({net,errorType:'Connection Error',
    objs:[id],explanation:{param:{type:'ConnectError'}}})));
  const base=probe(rats,[{name:'Connection Error',count:4,list:[{list}]}]);
  assert.equal(recheckRoute(src,r,candidate,base,probe()).localRouteVerified,true);
  assert.throws(()=>recheckRoute(src,r,candidate+'\n',base,probe()));
  for(const alter of [p=>p.ratlines[0].start.x++,p=>p.ratlines[0].locked=true,p=>p.ratlines[1].endId='wrong',
    p=>p.details[0].count--,p=>p.details[0].list[0].list[1].objs[0]='other']){
    const tamper=structuredClone(base);alter(tamper.value.before);
    assert.throws(()=>recheckRoute(src,r,candidate,tamper,probe()));
  }
  assert.throws(()=>recheckRoute(src,r,candidate,base,probe(rats)));
  assert.throws(()=>recheckRoute(src,r,candidate,base,probe([],[{name:'New',count:1,list:[{list:[{errorType:'New'}]}]}])));
});
test('guarded corridor detours around a copper arc and fill, and refuses an unknown sweep',()=>{
  const arc={layerId:1,netName:'X',arcType:'DOT',startX:155,startY:65,endX:95,endY:65,angle:180,width:4};
  const fill={layerId:1,netName:'X',fillStyle:'SOLID',width:.2,path:[[112,84,'L',137,84,137,106,112,106,112,84]]};
  const settings=(s,opts)=>req(s,{acceptIgnored:1,...opts});
  for(const obstacle of [row('ARC','bend',arc),row('FILL','solid',fill)]){
    const src=sample({extra:[obstacle]}),request=settings(src),out=routePair(src,request);
    assert.ok(out.candidate&&out.report.legs.every(l=>l.lengthMil>200));
    const html=pairWindow(parseBoard(src),request,out.report);
    assert.match(html,obstacle.includes('ARC')?/"points":\[\[155,65\]/:/实心铜区/);
    assert.equal(routePair(src,settings(src,{bounds:[10,77,238,113]})).candidate,null);
  }
  const invalid=sample({extra:[row('ARC','bend',{...arc,arcType:'CENT'})]});
  assert.throws(()=>routePair(invalid,settings(invalid)),/无法确定/);
});
test('curved outline, inner copper and slotted footprint pads are conservatively reserved',()=>{
  const outline=row('POLY','border',{layerId:11,width:1,polyType:'BOARD_OUTLINE',
    path:[10,0,'L',240,0,'ARC',90,250,10,'L',250,70,0,70,0,10,'ARC',90,10,0]});
  const text=sample({extra:[outline]});
  assert.equal(parseBoard(text).guards[0].kind,'OUTLINE');
  assert.equal(routePair(text,req(text,{acceptIgnored:1})).candidate,null);
  const inner=row('LAYER','inner',{layerId:15,layerType:'SIGNAL',use:true});
  const extra=row('FILL','c',{layerId:15,width:.2,path:[['CIRCLE',90,95,12]]});
  const fp=row('DOCHEAD','lib',{docType:'FOOTPRINT',uuid:'socket'})+'\n'+
    row('PAD','p',{layerId:12,num:'1',centerX:5,centerY:0,padAngle:30,hole:{holeType:'SLOT',width:7,height:5},
      defaultPad:{padType:'OVAL',width:12,height:9}})+'\n';
  const src=fp+sample({extra:[inner,extra,row('ATTR','F',{parentId:'U1',key:'Footprint',value:'socket'}),
    row('COMPONENT','U1',{layerId:1,x:125,y:90,angle:90})]});
  const b=parseBoard(src),p=b.guards.find(g=>g.id==='U1/p');
  assert.equal(p.layer,null);assert.equal(p.r,7.5);assert.deepEqual(p.a,[125,95]);
  assert.equal(b.guards.find(g=>g.id==='c').layer,15);
  assert.equal(routePair(src,req(src,{acceptIgnored:1,bounds:[10,77,238,113]})).candidate,null);
});
