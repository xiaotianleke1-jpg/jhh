import test from 'node:test';
import assert from 'node:assert/strict';
import {validateTiming,traceLimit,estimate,measureTiming} from '../skills/routemind/scripts/bus-time.mjs';
import {busSelection} from '../skills/routemind/scripts/bus-agent.mjs';
const model={topPsPerMm:5,innerPsPerMm:7,viaPs:4,packagePs:{DQ0:10,DQ1:17},targetPs:70,tolerancePs:1};
const mmToMil=n=>n/.0254;
test('convert a fixed escape and package budget to a per-trace inner length',()=>{
 validateTiming(model,['DQ1','DQ0']);
 const top=mmToMil(2.8);
 for(const [name,len] of [['DQ0',6],['DQ1',5]]){
  const {targetMil,toleranceMil}=traceLimit(model,name,top);
  assert.ok(Math.abs(targetMil-top-mmToMil(len))<1e-8);
  assert.ok(Math.abs(toleranceMil-mmToMil(1/7))<1e-8);
  const q=estimate(model,name,top,mmToMil(len));
  assert.equal(q.topPs,14);assert.equal(q.innerPs,7*len);
  assert.equal(q.totalPs,70);assert.ok(q.within);
  assert.ok(!estimate(model,name,top,mmToMil(len+.15)).within);
 }
 assert.throws(()=>traceLimit(model,'DQ0',mmToMil(20)),/预算/);
});
test('require a complete model and explicit per-net values, even when zero',()=>{
 for(const edit of [v=>v.viaPs=-1,v=>v.tolerancePs=0,v=>v.tolerancePs=70,v=>v.packagePs.DQ1=66,
  v=>v.packagePs.DQ1=-1,v=>v.packagePs.DQ0='0',v=>delete v.packagePs.DQ0,v=>v.packagePs.EXTRA=1,
  v=>v.innerPsPerMm=Infinity,v=>v.topPsPerMm=NaN,v=>v.offset=0,v=>delete v.viaPs]){
  const bad=structuredClone(model);edit(bad);assert.throws(()=>validateTiming(bad,['DQ0','DQ1']));
 }
 validateTiming({...model,viaPs:0,packagePs:{DQ0:0}},['DQ0']);
 assert.throws(()=>validateTiming(model,['DQ0','DQ0']));
});
test('timing budgets can be edited without granting permission to change width or bank membership',()=>{
 const q={nets:['DQ0','DQ1'],widthMil:4,targetMil:1000,toleranceMil:3};
 const timed={...q,timing:model};
 assert.deepEqual(busSelection(q,timed),timed);
 for(const edits of [{widthMil:3},{nets:['DQ1','DQ0']},{timing:null},{timing:{...model,viaPs:-1}}])
  assert.throws(()=>busSelection(q,{...timed,...edits}));
});
function sample(){
 const top=mmToMil(2.8),inner=mmToMil(6);
 const a={id:'a',layer:1,a:[0,0],b:[0,top],r:2,value:{locked:false},net:'DQ0'};
 const b={...a,id:'b',layer:15,a:[0,top],b:[inner,top]};
 const via={id:'c',net:'DQ0',via:true,value:{viaType:'NORMAL'}};
 const shapes=[a,b,via],board={digest:'in',shapes,items:new Map(shapes.map(t=>[t.id,t]))};
 const q={nets:['DQ0'],layer:15,timing:{...model,packagePs:{DQ0:10}}};
 const job={net:'DQ0',top:['a'],inner:['b'],via:'c',lengthMil:top+inner};
 const lines={source:'in',shapes:[a,b].map(t=>[t.id,t.net,t.layer,...t.a,...t.b,4,false])};
 return {lines,job,board,q,run:()=>measureTiming(board,q,[job],lines)};
}
test('verify layer assignment, multiplicity and native coordinates independently of planar length',()=>{
 assert.equal(sample().run().rows[0].totalPs,70);
 for(const edit of [s=>s.lines.source='stale',s=>s.lines.shapes[1][2]=1,s=>s.lines.shapes[1][5]++,
  s=>s.lines.shapes.push(s.lines.shapes[0]),s=>s.lines.shapes.pop(),s=>s.lines.shapes[0][8]=true,
  s=>s.job.top.push('a'),s=>s.job.lengthMil++,s=>s.q.timing.packagePs.DQ0+=4,
  s=>s.board.shapes.push({...s.board.shapes[0],id:'extra'})]){
  const s=sample();edit(s);assert.throws(s.run,undefined,String(edit));
 }
});
