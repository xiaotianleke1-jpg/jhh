// Reproduce a controlled no-copper DDR data group. Never read original paths
// in the router. The intact board is used solely to check the experiment.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {sha,parseBoard,lineDistance} from '../skills/routemind/scripts/copper.mjs';
import {routeBus,recheckBus,nativeBus} from '../skills/routemind/scripts/bus.mjs';
import {hit} from '../skills/routemind/scripts/features.mjs';
const read=f=>readFileSync(join(process.argv[2],f),'utf8');
const json=f=>JSON.parse(read(f).replace(/^\uFEFF/,''));
const capture=(p,extra=false)=>Object.fromEntries(['net','pads','lines','lengths','fmt','drc',...(extra?['bus']:[])].map(k=>[k,json(p+'-'+k+'.json')]));
const src=read('ddr-empty.epcb2'),input=capture('ddrempty'),req=json('ddr.request.json');
const cand=read('ddr.candidate.epcb2'),trial=capture('ddrroute',true),saved=read('ddrfill/pcb/PCB.epcb2');
const repour=json('ddrfill-repour.json'),final=read('ddr-poured.candidate.epcb2'),last=capture('ddrfinal',true);
const expected=Array.from({length:8},(_,i)=>'M_DATA_A'+i);
const control=parseBoard(read('tipfinal/pcb/PCB.epcb2'));
assert.equal(control.digest,'e2ee33bab540957d1eab8455eaa0be7c65ebb4e4debf9271db531e84fb87dda7');
const targeted=b=>b.shapes.filter(s=>expected.includes(s.net));
const unroute=b=>{
 const rows=new Set(targeted(b).map(s=>s.index));
 assert.ok(b.rows.filter((_,i)=>!rows.has(i)).join('\n')===src);
 return [targeted(b).filter(s=>!s.via).length,targeted(b).filter(s=>s.via).length];
};
assert.deepEqual(unroute(control),[734,8]);
assert.equal(sha(src),'3e4aaaefbfb1c251daafc596bbfcebf66edcb0c6cb4ff8ab40b3f9a45e7f5b68');
assert.ok(!('nets' in req)&&!('avoid' in req));
for(const [p,file] of [['ddrempty',src],['ddrroute',cand],['ddrfinal',final]])assert.ok(read(p+'/pcb/PCB.epcb2')===file);
const report=recheckBus(src,input,req,cand,trial,saved,repour,final,last);
assert.equal(report.candidateSha256,'e863f84f290e539bf77056cfea6710590cb3d59571153fc96966632edb495593');
assert.equal(report.isolatedSha256,'8e7fa2635657f468d951f31e242fd9269d8c33ed35f0e828f62250ccf3f8473a');
assert.deepEqual(report.jobs.map(j=>j.net).sort(),expected);
assert.deepEqual(report.ratlines,[8,0,0,0]);
assert.deepEqual(report.drc,[66,113,50,50]);
assert.equal(report.stale,63);
assert.deepEqual([report.changed,report.outlines],[94,94]);
assert.equal(report.nativeSpreadMil,7.117749);
assert.equal(report.status,'HOLD');
assert.deepEqual(unroute(parseBoard(cand)),[242,8]);
const opened=parseBoard(final);
const fake=structuredClone(last.bus);fake.value.vias[0][2]+=.01;
assert.throws(()=>nativeBus(opened,last.net.value.target,fake,expected),/过孔/);
assert.throws(()=>routeBus(src,input,{...req,nets:['UNKNOWN']}),/匹配/);
assert.throws(()=>routeBus(src,input,{...req,avoid:[[3600,-2200,3900,-2000]]}),/扇出/);
assert.throws(()=>routeBus(src,input,{...req,region:{...req.region,safeRule:'DEFAULT'}}),/选择器/);
const avoid=[[4510,-1312,4522,-1290]];
const altered=routeBus(src,input,{...req,avoid});
const [left,low,right,high]=avoid[0];
const area={left,low,right,high,layer:null,kind:'KEEP_OUT',via:true,track:true,r:0,
 vertices:[[left,low],[left,high],[right,high],[right,low]]};
const blocked=s=>hit(s,area,{keepoutMarginMil:req.padGapMil},lineDistance,true)!==undefined;
assert.ok(targeted(opened).some(blocked));
const second=parseBoard(altered.candidate);
assert.deepEqual(unroute(second),[254,8]);assert.ok(!targeted(second).some(blocked));
assert.ok(altered.report.jobs.every(j=>Math.abs(j.lengthMil-req.targetMil)<=req.toleranceMil));
const {jobs,attempts,actual,...summary}=report;
console.log(JSON.stringify({experiment:'X86-PC CPU1 to DIMMA1, controlled removal of 734 lines and 8 vias, planar target for testing only',
 control:control.digest,request:req,...summary,
 stages:['unrouted','routed with old fills','repoured','reopened isolated fills'],
 lengths:jobs.map(({net,initialMil,jogs})=>({net,initialMil,nativeMil:actual[net],jogs})).sort((a,b)=>a.net.localeCompare(b.net)),
 manual:{avoid,status:'HOLD',verification:'offline geometry only',lines:altered.report.lines,
 spreadMil:altered.report.spreadMil,candidateSha256:altered.report.candidateSha256}},null,2));
