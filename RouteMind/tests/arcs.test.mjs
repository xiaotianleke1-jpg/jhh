import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arcGeometry,chords,copperArc,trackDistance} from '../skills/routemind/scripts/arcs.mjs';
import {parseBoard,audit,lineDistance,topology,sha} from '../skills/routemind/scripts/copper.mjs';
import {pairScan} from '../skills/routemind/scripts/pairs.mjs';
import {nativeLengths,probeRequest,reconcileLines} from '../skills/routemind/scripts/native-copper.mjs';
import {board,line} from '../examples/fixtures.mjs';
const approx=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' != '+y);
const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|';
const arc=(angle=180,extra={})=>({arcType:'DOT',angle,startX:10,startY:0,endX:-10,endY:0,layerId:1,width:2,netName:'SIG',...extra});
const segment=(a,b=a)=>({a,b});
const distance=(a,b)=>trackDistance(a,b,lineDistance);
const circle=(cx,cy,r,angle=180)=>copperArc('x',arc(angle,{startX:cx+r,startY:cy,endX:cx-r,endY:cy}));
test('signed major/minor arcs and conservative chords',()=>{
 const a=arcGeometry([10,0],[0,-10],270);
 approx(a.arcLength,15*Math.PI);
 const {points,error}=chords(a);
 assert.ok(error<=.0100001);
 for(let i=1;i<points.length;i++){
   const s=segment(points[i-1],points[i]);
   assert.ok(10-distance(s,segment([0,0]))<=error);
 }
 for(const angle of [0,NaN,360,-360])assert.throws(()=>arcGeometry([1,2],[4,5],angle));
 assert.throws(()=>copperArc('c',arc(180,{arcType:'CENT'})));
});
test('track distances include arc intersections, tangents, concentric arcs, endpoints and opposite sweeps',()=>{
 const a=circle(0,0,10);
 approx(distance(a,segment([0,0])),10);
 approx(distance(a,segment([0,10])),0);
 approx(distance(a,segment([-30,13],[30,13])),3);
 approx(distance(a,segment([-30,5],[30,5])),0);
 approx(distance(a,segment([0,-12])),Math.hypot(10,12));
 approx(distance(segment([0,-12]),circle(0,0,10,-180)),2);
 approx(distance(a,circle(0,0,13)),3);
 approx(distance(a,circle(15,0,10)),0);
 approx(distance(a,circle(23,0,10)),3);
 approx(distance(a,circle(0,23,10,-180)),3);
 approx(distance(a,circle(0,20,10,-180)),0);
 approx(distance(a,circle(0,3,4)),3);
});
test('actual arc connects both stubs, chord interior stays open, and unknown arcs stay protected',()=>{
 const pair=row('DIFFERENTIAL_PAIR','["DIFFERENTIAL_PAIR","P"]',{positiveNet:'SIG',negativeNet:'GND'});
 const sample=v=>board([pair,line('a','SIG',-30,0,-10,0),line('b','SIG',10,0,30,0),row('ARC','c',v),line('d','GND',0,-4,0,3)]);
 const b=parseBoard(sample(arc()));
 assert.equal(topology(b,'SIG').parts,1);
 assert.deepEqual(topology(b,'SIG').ends,[['a','a'],['b','b']]);
 const p=pairScan(b).pairs[0];
 approx(p.legs[0].lengthMil,40+Math.PI*10);
 approx(p.nearest.gapMil,4);
 assert.equal(audit(b,{clearanceMil:3}).counts.CONTACT,undefined);
 assert.ok(pairScan(parseBoard(sample(arc(180,{arcType:'CENT'})))).counts.UNKNOWN_ARC);
 const c=parseBoard(sample(arc())+line('f','GND',0,9,0,14));
 assert.equal(audit(c).counts.CONTACT,1);
});
const source=board([row('DIFFERENTIAL_PAIR','["DIFFERENTIAL_PAIR","P"]',{positiveNet:'SIG',negativeNet:'GND'}),
 line('a','SIG',0,0,10,0),line('b','GND',0,20,10,20),line('fc1234f5bfc1234a','SIG',10,0,10.1,0)]);
const target={uuid:'fixture',documentType:3,parentProjectUuid:'proj',tabId:'tab'};
const response=value=>({ok:true,value:{target,...value}});
const lengths=response({pairs:[{name:'P',legs:[{net:'SIG',lengthMil:10},{net:'GND',lengthMil:10}]}]});
const drc=response({action:'inspect',before:{active:'active',passed:true,ratlines:[],details:[]}});
const native=response({source:sha(source),ids:['a','b'],absent:['fc1234f5bfc1234a'],shapes:[
 ['a','SIG',1,0,0,10,0,4,false],['b','GND',1,0,20,10,20,4,false]
]});
const fix=(n=native,l=lengths,s=source)=>reconcileLines(s,sha(s),n,l,drc);
test('native reconciliation requires exact IDs, geometry, absence, length and a matching host tab',()=>{
 assert.deepEqual(probeRequest(source,native,sha(source)).check,native.value.absent);
 assert.equal(nativeLengths(parseBoard(source),lengths).differences.length,1);
 const {candidate,report}=fix();
 assert.equal(report.removed,1);assert.equal(report.after.matched,2);assert.ok(!candidate.includes(native.value.absent[0]));
 for(const change of [v=>v.absent=[],v=>v.ids.push('c'),v=>v.shapes[0][3]=1,v=>v.source='different',v=>v.shapes[0][8]=true]){
   const n=structuredClone(native);change(n.value);assert.throws(()=>fix(n));
 }
 const l=structuredClone(lengths);l.value.pairs[0].legs[0].lengthMil=10.1;
 assert.throws(()=>fix(native,l),/偏差/);
 l.value.target.tabId='tab2';assert.throws(()=>fix(native,l),/图页/);
 const bigger=source.replace('10.1,','11.1,'),bad=structuredClone(native);bad.value.source=sha(bigger);
 assert.throws(()=>fix(bad,lengths,bigger),/微短线/);
});
