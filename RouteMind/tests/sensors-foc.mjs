// Repeat the routing experiment. Never remove copper from a file on disk.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseBoard,audit,sha,topology} from '../skills/routemind/scripts/copper.mjs';
import {padInputs,routePads} from '../skills/routemind/scripts/pads.mjs';
import {nativeAudit,checkRepour} from '../skills/routemind/scripts/native.mjs';
import {checkPair} from '../skills/routemind/scripts/validate.mjs';
const path=f=>join(process.argv[2],f),read=f=>readFileSync(path(f),'utf8'),json=f=>JSON.parse(read(f+'.json'));
const source='fixed.candidate.epcb2',base=read(source),b=parseBoard(base);
assert.equal(sha(base),'41cfe23463858294ffa14ffcb9fd6573f4f6e3b25c7d637a5c53c5b4524144cf');
const nets=['_3V','','_F'].flatMap(s=>['HALL_U','HALL_V','HALL_W','ENCA','ENCB','ENCZ'].map(n=>n+s));
const anchor='72d05cf624a142d9',selected=s=>nets.includes(s.net);
const removed=new Set(b.shapes.filter(s=>selected(s)&&s.id!==anchor).map(s=>s.index));
const damaged=b.rows.filter((_,i)=>!removed.has(i)).join('\n');
const jobs=nets.map(net=>{
  const [diameterMil,holeMil]=({HALL_U_3V:[14,7.874],HALL_W_3V:[15.748,7.874],ENCZ_3V:[21.6535,9.8425]})[net]??[20,12];
  const via={layers:[1,2,16,15],diameterMil,holeMil,maxVias:4,penaltyMil:70,minRingMil:3};
  return {net,widthMil:net.endsWith('_3V')?7:7.874,via,
    ...net==='HALL_W_3V'?{escape:{id:anchor,pin:'U700.2',layer:16}}:{}};
});
const recipe={jobs,sha256:sha(damaged),reviewedWindow:true,bounds:[520,300,2090,1450],stepsMil:[8,6,4,3],maxOrders:4};
const pair=json('jhh-netlists'),input={clearanceMil:6};
const {rules,req}=padInputs(damaged,input,recipe,pair),raw=parseBoard(damaged);
assert.equal(removed.size,115);
assert.equal(Object.keys(rules.expectedPads).length,48);
assert.equal(raw.shapes.filter(selected).length,1);
assert.deepEqual(audit(raw,rules).counts,{UNROUTED:17,OPEN_HINT:1});
const bad=structuredClone(req);
Object.assign(bad.jobs.find(j=>j.net==='HALL_V_F').via,{diameterMil:17.7165,holeMil:7.874});
const wrong=routePads(damaged,rules,bad);
assert.equal(wrong.candidate,null);assert.match(wrong.report.reason,/HALL_V_F 不满足 viaSize/);
const stale=structuredClone(pair);
Object.values(stale.value.schematic.components).find(c=>c.props.Designator==='U700').pinInfoMap['2'].net='GND';
assert.throws(()=>padInputs(damaged,input,recipe,stale),/不一致/);
const badAnchor=structuredClone(req);
badAnchor.jobs.find(j=>j.escape).escape.pin='U700.3';
assert.match(routePads(damaged,rules,badAnchor).report.reason,/指定焊盘/);
const {candidate,report}=routePads(damaged,rules,req);
assert.equal(report.status,'NEEDS_NATIVE_REVIEW');
assert.equal(report.traces.length,30);
const trial=parseBoard(candidate);
assert.deepEqual(audit(trial,rules).issues,[]);
for(const net of nets)assert.equal(topology(trial,net).parts,1);
const geometry=board=>board.shapes.filter(selected).map(s=>[s.type,s.value]);
function stats(board){
  const all=board.shapes.filter(selected),vias=all.filter(s=>s.via).length;
  const mil=all.reduce((sum,s)=>sum+Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1]),0);
  return {lines:all.length-vias,vias,lengthMil:+mil.toFixed(4),lengthMm:+(mil*.0254).toFixed(3)};
}
const result={status:'NEEDS_NATIVE_REVIEW',source:sha(base),damaged:sha(damaged),removed:removed.size,
  nets,keptVia:anchor,keptPin:'U700.2',pads:48,links:report.traces.length,
  reference:stats(b),routed:stats(trial),newVias:report.vias,
  checks:['wrong via rejected','pin mismatch rejected','wrong escape rejected']};
function unchanged(next){
  for(const s of raw.shapes)assert.equal(raw.rows[s.index],next.rows[next.items.get(s.id).index]);
  assert.equal(next.shapes.length,raw.shapes.length+112);
  assert.deepEqual(next.features,raw.features);
}
unchanged(trial);
if(process.argv.includes('--native')){
  const file='sens18-run3/pcb/PCB1.epcb2',final=read(file),prior=read('sens18-run3.candidate.epcb2');
  assert.equal(sha(final),'7dcb59cfdf340977e62232a068e4a59cac055d69cf09eb179eb0c7cfe6162d42');
  const saved=parseBoard(final);
  unchanged(saved);
  assert.deepEqual(geometry(saved),geometry(trial));
  const pours=checkRepour(prior,final),reflow=json('sens3-reflow').value;
  assert.equal(pours.status,'CHECK_NATIVE_DRC');assert.equal(pours.changed,49);
  assert.equal(reflow.after.passed,true);
  const native=nativeAudit(final,json('sens3-netlists'),json('sens3-check'));
  assert.equal(native.status,'VERIFY_FORMAT_AND_ENGINEERING');
  assert.equal(native.ratlines,0);
  const format=checkPair(path(source),path(file));
  assert.equal(format.status,'HOLD');assert.equal(format.sha256,native.sha256);
  assert.deepEqual(format.added,[]);assert.equal(format.after.error,16);
  Object.assign(result,{status:'HOLD',pours,native,cli:'4.1.140.8cc86230',
    beforeRepour:reflow.before.details.map(({name,count})=>({name,count})),
    format:{before:format.before,after:format.after,added:format.added}});
}
console.log(JSON.stringify({...result,warning:'试验副本上重布已布局的传感器子电路，未验证电气性能，禁止直接投板。'},null,2));
