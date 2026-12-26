import {test} from 'node:test';
import assert from 'node:assert/strict';
import {polygonFlash,drillMargin,drawnTracks,matchTracks,compareProbe} from '../skills/routemind/scripts/terminal-plots.mjs';
import {spacingRegions} from '../skills/routemind/scripts/terminals.mjs';

const plot=[
 'G04 Scale: 100 percent, Rotated: No, Reflected: No*','%FSLAX45Y45*%','%MOMM*%',
 '%AMPolygonMacro7*4,1,3,-0.254,-0.254,0.254,-0.254,0,0.254,-0.254,-0.254,0*%',
 '%ADD15PolygonMacro7*%','%ADD16C,0.127*%','G04 Pad Start*','G54D15*','G01X25400Y-25400D03*',
 'G04 Pad End*','G04 Track Start*','G54D16*','G01X0Y0D02*','G01X25400Y-25400D01*','G04 Track End*','M02*'
].join('\n');
const xy=[10,-10],poly=[[10,-10],[0,10],[-10,-10],[10,-10]];
test('flashed macro verifies the full polygon in local coordinates and refuses changed shapes',()=>{
 assert.equal(polygonFlash(plot,xy,poly),3);
 for(const text of [plot.replace('1,3','0,3'),plot.replace('0,0.254','0,0.245'),plot.replace('Y-25400D03','Y-25405D03'),
   plot.replace('G04 Pad End*','G01X25400Y-25400D03*\nG04 Pad End*'),plot.replace('M02*','%LPC*%\nM02*'),
   plot.replace('0*%','25*%'),plot.replace('No, Reflected','Yes, Reflected')]){
  assert.throws(()=>polygonFlash(text,xy,poly));
 }
 assert.throws(()=>polygonFlash(plot,xy,poly.toReversed()));
});
test('drill clearance accounts for the whole polygon and swept slot, not just center hits',()=>{
 const slot={xy:[35,-10],length:10};
 assert.ok(drillMargin(xy,poly,[slot])>5);
 assert.throws(()=>drillMargin(xy,poly,[{...slot,length:22}]),/侵入/);
 assert.throws(()=>drillMargin(xy,poly,[{...slot,xy}]));
 assert.throws(()=>drillMargin(xy,poly,[]));
});
test('geometric exposure delta retains every old occurrence and matches every new straight stroke',()=>{
 const [t]=drawnTracks(plot),jobs=[{a:xy,b:[0,0],width:5}];
 const arc={...t,arc:['3',3,4]};
 assert.equal(matchTracks([arc,arc],[arc,t,arc],jobs),1);
 assert.throws(()=>matchTracks([arc,arc],[arc,t],jobs));
 for(const bad of [{tool:.13},{at:[4,0]},{arc:['2',1,1]}])assert.throws(()=>matchTracks([],[{...t,...bad}],jobs));
 assert.throws(()=>matchTracks([],[t,t],jobs));
 assert.throws(()=>drawnTracks(plot.replace('G01X0Y0D02*','')));
});
test('probe permits only the ratline remark when independently corroborated',()=>{
 const file=remark=>JSON.stringify({remark,pins:[[1,2]]}),a=file(['fly_line']),b=file([]);
 compareProbe(a,b,[5,0]);compareProbe(a,a,[5,3]);
 assert.throws(()=>compareProbe(a,b,[5,3]));
 assert.throws(()=>compareProbe(a,b.replace('[1,2]','[1,3]'),[5,0]));
 assert.throws(()=>compareProbe(a,file(['operator']),[5,0]));
});
test('a single pure spacing selector must govern the exact rectangle and target layer',()=>{
 const region={regionType:'CONSTRAINT',layerId:1,locked:false,prohibitType:[],path:[['R',0,10,10,10,0,0]]};
 const guard={id:'r',reason:'约束区域',layer:1,vertices:[[0,10],[10,10],[10,0],[0,0]]};
 const matrix=Array.from({length:13},(_,i)=>Array(i<11?i+1:i).fill(4));
 const rule={ruleState:'NORMAL',ruleContext:{unit:'mil',isForAll:'ALL',safeSpacing:[{isOpen:true,content:matrix}]}};
 const selector={ruleKeyValue:{SAFE:'space'},copperValue:{},innerPlaneValue:{}};
 const index={regions:new Map([['r',region]]),selectors:new Map([['["RULE_SELECTOR",["REGION","r"]]',selector]]),
  rules:new Map([['["RULE","SAFE","space"]',rule]])};
 const choose=(t=[1,1],layer=1)=>spacingRegions(index,{guards:[guard]},[{to:t,layer}],[{clearanceMil:5}]);
 assert.equal(choose()[0].safeRule,'space');
 assert.deepEqual(choose([0,1]),[]);assert.deepEqual(choose([1,1],2),[]);
 for(const [obj,key,val] of [[selector,'ruleKeyValue',{SAFE:'space',DIFFER_ENTAIL:'other'}],[guard,'vertices',[]],
  [region,'prohibitType',['track']],[region,'locked',true],[matrix[0],0,6],[rule.ruleContext,'unit','mm']]){
  const old=obj[key];obj[key]=val;assert.deepEqual(choose(),[]);obj[key]=old;
 }
});
