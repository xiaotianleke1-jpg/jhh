import test from 'node:test';
import assert from 'node:assert/strict';
import {checkTiePad,requireTieConsent,checkTieRebuild,tiePage} from '../skills/routemind/scripts/ties.mjs';
import {compareLinkLayer,compareLinkProbe} from '../skills/routemind/scripts/tie-plots.mjs';

const pad={groupId:0,netName:'',layerId:1,num:'1',centerX:-10,centerY:0,padAngle:270,hole:null,
 defaultPad:{padType:'RECT',width:5,height:17,radius:0},specialPad:[],padOffsetX:0,padOffsetY:0,
 relativeAngle:null,plated:false,padType:'NORMAL',topSolderExpansion:null,topPasteExpansion:null,locked:false,padLen:0};
test('sense tie retains outer edge with both pad orientations',()=>{
 for(const angle of [0,90,270]){
  const rot=angle!==0;
  for(const sign of [1,-1]){
   const p=checkTiePad({...pad,centerX:sign*10,num:sign===1?'2':'1',padAngle:angle,
    defaultPad:{...pad.defaultPad,width:rot?5:17,height:rot?17:5}});
   assert.equal(p.centerX,sign*11);
   assert.equal(Math.abs(p.centerX)+p.defaultPad[rot?'height':'width']/2,18.5);
  }
 }
 assert.equal(checkTiePad({...pad,num:'',centerX:0,defaultPad:{...pad.defaultPad,height:5}}),undefined);
});
test('sense tie refuses drilled, moved, locked or custom apertures',()=>{
 for(const d of [{hole:{}},{locked:true},{padOffsetY:.01},{centerX:10},{topSolderExpansion:0},{layerId:2},
  {specialPad:[1]},{padAngle:45},{defaultPad:{...pad.defaultPad,width:6}}])assert.throws(()=>checkTiePad({...pad,...d}));
});
const items=[{ref:'PR2',nets:['S','V'],center:[0,0]}];
test('all links require exact approved nets, both sources and placement acknowledgement',()=>{
 const v={items,sha256:'board',schematic:'sheet'};
 const r={action:'convert-sense-ties',confirmIntent:true,acceptBoardFills:true,sha256:v.sha256,schematic:v.schematic,
  ties:[{ref:'PR2',nets:['S','V']}]};
 requireTieConsent(v,r);
 for(const d of [{ties:[]},{ties:[...r.ties,...r.ties]},{ties:[{ref:'PR2',nets:['V','S']}]},
  {acceptBoardFills:false},{confirmIntent:false},{schematic:'old'},{sha256:'old'},{force:true}]){
  assert.throws(()=>requireTieConsent(v,{...r,...d}));
 }
 const html=tiePage({...v,warning:'</script><script>bad()'});
 assert.ok(html.includes('id="save" disabled')&&!html.includes('<script>bad()'));
});
const macro='%AMRoundRect*1,1,$1,$2,$3*1,1,$1,$4,$5*1,1,$1,0-$2,0-$3*1,1,$1,0-$4,0-$5*20,1,$1,$2,$3,$4,$5,0*20,1,$1,$4,$5,0-$2,0-$3,0*20,1,$1,0-$2,0-$3,0-$4,0-$5,0*20,1,$1,0-$4,0-$5,$2,$3,0*4,1,4,$2,$3,$4,$5,0-$2,0-$3,0-$4,0-$5,$2,$3,0*%';
function render(after,mask=false){
 const w=mask?8890:6350,y=after?27940:25400;
 const aperture=h=>mask?'RoundRect,0.0508X-0.0635X-'+h*127/10000+'X-0.0635X'+h*127/10000:'R,0.127X'+h*254/10000;
 return ['%FSLAX45Y45*%','%MOMM*%',mask?macro:'','%ADD10'+aperture(after?15:17)+'*%','%ADD11'+aperture(5)+'*%',
  ...(after?['G04 PolygonModel Start*','G36*','G01X-'+w+'Y-19050D02*','G01X-'+w+'Y19050D01*',
   'G01X'+w+'Y19050D01*','G01X'+w+'Y-19050D01*','G01X-'+w+'Y-19050D01*','G37*']:[]),
  'G04 Pad Start*','G54D10*','G01X0Y'+y+'D03*','G01X0Y-'+y+'D03*','G54D11*',
  ...(!after?['G01X0Y0D03*']:[]),'G01X61000Y0D03*','G04 Pad End*','M02*'].join('\n');
}
test('positive plots match exact pad and strip union, macro diameter is not radius',()=>{
 for(const mask of [false,true]){
  const a=render(false,mask),b=render(true,mask);
  compareLinkLayer(a,b,items,mask);
  for(const bad of [b.replace('Y19050','Y19051'),b.replace('X61000','X61001'),b.replace('Y27940','Y27941'),
   b.replace('G36*','%LPC*%\nG36*'),b.replace('G01X61000Y0D03*','G01X61000Y0D01*')]){
   assert.throws(()=>compareLinkLayer(a,bad,items,mask));
  }
 }
 const a=render(false,true),b=render(true,true);
 assert.throws(()=>compareLinkLayer(a,b.replaceAll('8890','11430'),items,true));
 assert.throws(()=>compareLinkLayer(a,b.replace('$1','$2'),items,true));
});
test('probe preserves external pins and only accepts one-to-one exporter relabeling',()=>{
 const pin=(name,y,h,net)=>[1,name,0,y,'T','SMD',net,'','R',5,h,0,0,0];
 const before={pins:{rows:[pin('PR2_1',10,17,'NET_1'),pin('PR2_2',-10,17,'V'),pin('PR2_999',0,5,'NET_3'),pin('U1_1',50,5,'NET_2')]}};
 const after={pins:{rows:[pin('PR2_1',11,15,'NET_2'),pin('PR2_2',-11,15,'V'),pin('U1_1',50,5,'NET_4')]}};
 assert.equal(compareLinkProbe(before,after,items),3);
 for(const [i,k,v] of [[2,6,'NET_2'],[2,3,51],[1,6,'W'],[0,10,16]]){
  const q=structuredClone(after);q.pins.rows[i][k]=v;
  assert.throws(()=>compareLinkProbe(before,q,items));
 }
});
test('repour refuses stale project captures, new errors or flying leads',()=>{
 const board=id=>({net:{value:{target:{parentProjectUuid:id}}},drc:{value:{before:clean}}});
 const clean={ratlines:[],passed:true,details:[]};
 const run=(after,id='d',changed=1)=>checkTieRebuild(board('a'),board('b'),{value:{
  before:clean,after,target:{parentProjectUuid:'c'}}},{changed},board(id));
 run(clean);
 assert.throws(()=>run(clean,'b'));
 assert.throws(()=>run(clean,'d',0));
 assert.throws(()=>run({...clean,ratlines:[1]}));
 assert.throws(()=>run({...clean,passed:false}));
});
