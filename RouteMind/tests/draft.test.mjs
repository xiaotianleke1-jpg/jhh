import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chooseDraft,chooseStep,validatePass,trackDelta,draftPage} from '../skills/routemind/scripts/draft.mjs';
import {runAgent} from '../skills/routemind/scripts/agent.mjs';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {jam} from '../examples/fixtures.mjs';

function fixture(){
 const schematic={issues:0,channels:0,pins:5,pinErrors:0,sha256:'page'};
 const action='escape-vias',q={action,sha256:'old',schematicHash:'page',moves:[{land:'U1.1'}]};
 const afterHoles={edges:1,contacts:2,drills:5,definitions:0,unresolved:['R1.1']};
 const v={status:'HOLD',source:'old',hash:'new',pins:5,drills:5,edges:[2,1],overlaps:[3,2],moved:1,
  drc:[0,3,0,0],ratlines:[0,0,0,0]};
 const r={status:'HOLD',source:'old',drc:0,ratlines:0,schematic,afterHoles,drills:{edges:2,touch:3},
  draft:{kind:'selected',action},trial:{type:action,schematic:{...schematic},hash:'new',drc:0,ratlines:0,
   escape:v,poured:{hash:'new',changed:3,drc:0,ratlines:0}}};
 return {r,q,v};
}
test('measured gap reports bind each interval, preserved lock, width and via count',()=>{
 const {r,q,v}=fixture();
 const action='wire-signals',engine='jhh-multi-v2',jobHash='trial',net='SIG';
 Object.assign(r,{draft:{kind:'selected',action},drc:2,ratlines:1});
 Object.assign(r.trial,{type:action,signals:v});
 const a=[10,10],b=[20,10],z=[30,10];
 const cut={from:{at:a},to:{at:z},start:0,count:2,width:7,layer:16};
 const route={net,cuts:[cut],islands:0,widths:[7,7],after:[[16,a,b],[16,b,z]],
  preserved:[{shape:[16,[0,10],a,7],locked:true},{shape:[16,z,[40,10],7],locked:false}]};
 Object.assign(q,{action,engine,jobHash,routes:[route],gaps:[]});
 Object.assign(v,{engine,jobHash,drc:[2,0,0,0],ratlines:[1,0,0,0],items:[net],zoneGaps:[],
  routes:[{net,breaks:1,islands:0,widths:[7]}],retained:{lines:2,vias:0,locked:1},
  breaks:1,islands:0,widths:[7],addedVias:0,addedLines:2});
 const run=({r,q,v})=>validatePass(r,'old','new',q,v,new Set());
 const input={r,q,v};
 assert.equal(run(input).breaks,1);
 for(const edit of [
  x=>x.v.breaks++,x=>x.v.islands++,x=>x.v.retained.locked--,x=>x.v.addedVias++,
  x=>x.v.widths[0]++,x=>x.v.addedLines++,x=>x.v.routes[0].breaks++,
  x=>x.q.routes[0].after[1][0]=2,x=>x.q.routes[0].after[1][1]=[21,10],
  x=>x.q.routes[0].cuts[0].count++,x=>x.q.routes[0].widths[1]++
 ]){
  const copy=structuredClone(input);
  edit(copy);
  assert.throws(()=>run(copy),Error,String(edit));
 }
});
test('interrupted inspection emits HOLD without a usable output or any change to its input',()=>{
 const dir=mkdtempSync(join(tmpdir(),'jhh-unit-draft-')),out=join(dir,'result');
 const board=join(dir,'pcb','demo.epcb2');
 mkdirSync(join(dir,'pcb'));
 writeFileSync(join(dir,'Review.eprj3'),JSON.stringify({format:'folder'}));
 writeFileSync(board,jam);
 let writes=0;
 const opts={out,draft:true,inspect:()=>{throw Error('offline capture failed')},rebuild:()=>writes++};
 assert.throws(()=>runAgent(dir,opts),/offline capture failed/);
 const report=JSON.parse(readFileSync(join(out,'report.json'),'utf8'));
 assert.equal(report.status,'HOLD');assert.equal(report.stop.kind,'failed');
 assert.equal(report.last,undefined);assert.equal(report.steps.length,0);
 assert.equal(writes,0);assert.equal(readFileSync(board,'utf8'),jam);
 assert.match(readFileSync(join(out,'index.html'),'utf8'),/offline capture failed/);
 assert.throws(()=>runAgent(dir,opts),/EEXIST/);
});
test('draft is opt-in and disallows mixed write modes before reading the project',()=>{
 for(const options of [{draft:true,trial:true},{draft:true,request:{}},{connectOnly:true},{repour:true}])
  assert.throws(()=>runAgent('unused',options),/连续试算|connect-only|重铺/);
});
test('draft stops at missing comparisons, pin ambiguity, unresolved package or contact intent',()=>{
 const {r,q}=fixture();
 for(const m of [x=>delete x.schematic,x=>x.schematic.pinErrors++,x=>x.schematic.channels++,
  x=>x.schematic.issues++,x=>delete x.schematic.sha256,x=>x.packages={changes:2},x=>x.sense={pending:1},
  x=>x.drills.definitions=1,x=>x.headerPreview=3,x=>x.format={error:1},x=>delete x.drc,x=>delete x.drills]){
  const test=structuredClone(r);m(test);
  assert.equal(chooseDraft(test,{escapes:{request:q}}).kind,'review');
 }
 assert.equal(chooseDraft(r,{escapes:{request:q}},true).kind,'scope');
 assert.equal(chooseDraft({...r,drills:{edges:0}},{}).kind,'clear');
 assert.equal(chooseDraft(r,{}).kind,'review');
 assert.deepEqual(chooseStep(r,{escapes:{request:q}}),q);
});
test('draft requires an unambiguous connection plan and orders placement by vias then length',()=>{
 const {r,q}=fixture();r.drc=3;r.ratlines=2;
 const chip={request:{...q,action:'restore-chip'}},stitch={request:{...q,action:'stitch-plane'}};
 assert.equal(chooseDraft(r,{chip,stitch}).kind,'review');
 assert.equal(chooseDraft(r,{}).kind,'review');
 assert.equal(chooseStep(r,{chip}),chip.request);
 assert.equal(chooseStep(r,{stitch}),stitch.request);
 const series={plans:[[4,90],[5,40],[4,60]].map(([vias,mil])=>({vias,mil,request:{...q,action:'place-series',mil}}))};
 assert.equal(chooseStep(r,{series},true).mil,60);assert.equal(series.plans[0].mil,90);
 for(const patch of [{action:'lock-board-vias'},{sha256:'wrong'},{schematicHash:'other'}])
  assert.throws(()=>chooseStep(r,{chip:{request:{...chip.request,...patch}}}),/候选/);
});
test('draft rejects different boards, stale evidence, repeated outputs or skipped native checks',()=>{
 const run=({r,q,v},seen=new Set(),previous)=>validatePass(r,'old','new',q,v,seen,previous);
 assert.equal(run(fixture()).after.edges,1);
 for(const m of [({r})=>r.failed=true,({r})=>r.source='other',({r})=>r.trial.hash='different',
  ({q})=>q.sha256='new',({q})=>q.schematicHash='other',({q})=>q.action='restore-chip',
  ({r})=>r.trial.schematic.pins++,({r})=>r.trial.poured.changed=0,({r})=>r.trial.poured.hash='other',
  ({v})=>v.drc.pop(),({v})=>v.ratlines[3]++,({v})=>v.drc[2]++,({v})=>v.status='OK',
  ({r})=>r.afterHoles.edges=2,({q})=>q.moves.pop(),({v})=>v.moved++,
  ({r})=>r.afterHoles.drills++,({v})=>v.overlaps[0]=1,
  x=>x.v={...x.v,pins:6}]){
  const f=fixture();m(f);assert.throws(()=>run(f));
 }
 assert.throws(()=>run(fixture(),new Set(['new'])),/重复/);
 const f=fixture(),prior={hash:'old',schematic:f.r.schematic,after:{edges:2,contacts:3}};
 assert.equal(run(f,undefined,prior).hash,'new');
 assert.throws(()=>run(f,undefined,{...prior,hash:'moved'}),/阶段间/);
 prior.after.edges++;assert.throws(()=>run(f,undefined,prior),/阶段间/);
});
test('draft comparison tracks moved holes, changed layers and equal-length reroutes independently',()=>{
 const tr={id:'t',net:'A',a:[0,0],b:[3,4],layer:1,r:2};
 const via={id:'v',net:'A',a:[3,4],b:[3,4],via:true,r:4};
 const b={shapes:[tr,via]};
 assert.deepEqual(trackDelta(b,{shapes:[via,tr]}),[]);
 const [s]=trackDelta(b,{shapes:[{...tr,layer:2},{...via,a:[4,3],b:[4,3]}]});
 assert.deepEqual(s.holes,[1,1]);assert.deepEqual(s.lines,[1,1]);assert.deepEqual(s.length,[5,5]);
 assert.deepEqual(s.vias,[1,1]);assert.equal(s.drawing[1][1][0],0);
 assert.deepEqual(trackDelta(b,{shapes:[]})[0].vias,[1,0]);
});
test('draft report does not interpolate PCB names as markup or replacement patterns',()=>{
 const html=draftPage({name:'</script><img src=x>$&',steps:[]});
 assert.equal(html.includes('<img'),false);assert.equal(html.includes('/*DATA*/'),false);
 assert.ok(html.includes('$&'));assert.equal(html.match(/<\/script>/g).length,1);
});
