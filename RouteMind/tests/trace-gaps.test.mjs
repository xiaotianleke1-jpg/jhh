import {test} from 'node:test';
import assert from 'node:assert/strict';
import {traceGaps,checkInterval} from '../skills/routemind/scripts/trace-gaps.mjs';

function chain(){
 const net='N',layer=16;
 const tracks=[[0,20,0],[50,70,1],[70,100,1],[130,150,2]].map(([x,y,group],i)=>({
  id:'t'+i,type:'LINE',net,group,layer,r:3,a:[x,0],b:[y,0],value:{locked:i===0}
 }));
 const ends=tracks.map((t,i)=>[t.id,i%2?'a':'b']);
 const g={tracks,parts:3,ends,pads:[{group:0},{group:2}],connected:(a,b)=>a.group===b.group};
 const rows=tracks.map(({id})=>({net,errorType:'Connection Error',errorObjType:'Track',objs:[id],
  explanation:{param:{type:'ConnectError'},errData:{obj1:id,obj1Type:'Track',layerIds:[layer],net}}}));
 const rats=[0,2].map(i=>({net,startId:tracks[i].id,endId:tracks[i+1].id,
  start:{x:tracks[i].b[0],y:0},end:{x:tracks[i+1].a[0],y:0},length:30,locked:false}));
 return {g,rows,rats,read:()=>({net,...traceGaps(g,rows,rats,net)})};
}
const line=(a,b)=>({net:'N',layer:16,r:3,a,b});
test('two gaps spanning a padless island retain locked copper and use the measured tips',()=>{
 const f=chain(),copy=structuredClone(f.g.tracks);
 f.rows.reverse();
 const j=f.read();
 assert.equal(j.islands,1);
 assert.equal(j.span,60);
 assert.equal(j.breaks[0].from.locked,true);
 assert.deepEqual(j.air,[[[20,0],[50,0]],[[100,0],[130,0]]]);
 const previous=[];
 for(const cut of j.breaks){
  const t=line(cut.from.at,cut.to.at);
  checkInterval(j,cut,[t],previous);
  previous.push(t);
 }
 assert.deepEqual(f.g.tracks,copy);
});
test('refuse unmatched or ambiguous errors, endpoints and constraints',()=>{
 for(const edit of [
  f=>f.g.tracks[1].r++,f=>f.g.tracks[1].layer++,f=>f.g.tracks[1].value.groupId='fixed',
  f=>f.g.tracks[1].id='t0',f=>f.g.ends[1]=['t0','a'],f=>f.rows.pop(),
  f=>f.rows[1]=f.rows[0],f=>f.rows[1].explanation.errData.layerIds=[1],
  f=>f.rows[1].objs=['t2'],f=>f.rats[0].start.x++,f=>f.rats[1].length++,
  f=>f.rats[0].locked=true,f=>f.rats[1].startId='t0',f=>f.rats.pop(),
  f=>{f.g.tracks[2].group=0;f.g.tracks[3].group=1}
 ]){
  const f=chain();edit(f);
  assert.throws(f.read,Error,String(edit));
 }
});
test('only the intended endpoints can contact a patch, including on the same net',()=>{
 const j=chain().read(),cut=j.breaks[0];
 const a=[20,0],z=[50,0],t=line(a,z),cross=line([35,-10],[35,10]);
 const check=(lines,prev=[])=>checkInterval(j,cut,lines,prev);
 for(const bad of [{layer:2},{r:4},{net:'X'},{via:true},{a:[21,0]},{b:[49,0]}])
  assert.throws(()=>check([{...t,...bad}]));
 assert.throws(()=>check([t],[cross]),/相交/);
 assert.throws(()=>check([line(a,[20,10]),line([20,10],z)]),/转角/);
 assert.throws(()=>check([line(a,[20.5,0]),line([20.5,0],z)]));
 assert.throws(()=>check([line(a,[30,0]),line([31,0],z)]));
 check([t],[{...cross,layer:2}]);
 j.pads=[{kind:'PAD',layer:16,a:[35,0],b:[35,0],r:4}];
 assert.throws(()=>check([t]),/焊盘/);
 j.pads[0].layer=1;
 check([t]);
 assert.throws(()=>check([t],[{...cross,via:true,layer:null,a:[35,0],b:[35,0]}]));
 j.seed.push(cross);
 assert.throws(()=>check([t]),/相交/);
});
test('measured near-diagonal keeps both exact endpoints and rejects a larger skew',()=>{
 const j=chain().read(),cut=j.breaks[0];
 const a=cut.from.at,z=cut.to.at;
 z[1]=30.005;j.seed[1].b[1]=z[1];
 checkInterval(j,cut,[line(a,z)],[]);
 z[1]=30.015;j.seed[1].b[1]=z[1];
 assert.throws(()=>checkInterval(j,cut,[line(a,z)],[]));
});
