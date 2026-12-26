import test from 'node:test';
import assert from 'node:assert/strict';
import {compareLanes,laneNets,estimateDelay} from '../skills/routemind/scripts/lanes.mjs';
import {extendRoutes,total} from '../skills/routemind/scripts/bus-length.mjs';
import {channelGrid} from '../skills/routemind/scripts/bus-grid.mjs';
import {lineDistance} from '../skills/routemind/scripts/copper.mjs';

const data=Array.from({length:8},(_,i)=>'DQ'+i);
const strobe=['DQS_P','DQS_N'];
const lane={channel:'A',index:0,data,strobe};
test('lane map requires eight unique data nets and an unshared strobe pair',()=>{
 assert.deepEqual(laneNets({lanes:[lane]}),[...data,...strobe]);
 for(const l of [{data:data.slice(1)},{channel:'bad/1'},{strobe:['DQ1','DQS_N']},{index:-1}])
  assert.throws(()=>laneNets({lanes:[{...lane,...l}]}));
 assert.throws(()=>laneNets({lanes:[lane,{...lane,index:1}]}));
});
test('leave-one-out compares matching endpoints, channel and layer only',()=>{
 const rows=[15,298,301,299,305,302].map((offsetMil,index)=>({channel:'A',from:'U1',to:'J1',layer:15,index,offsetMil}));
 const other=[{channel:'B'},{to:'J2'},{layer:16}].map(x=>({...rows[0],...x}));
 const [a,b]=compareLanes([...rows,...other]);
 assert.equal(a.peers,5);assert.equal(a.baselineMil,301);assert.equal(a.madMil,2);
 assert.equal(a.deviationMil,-286);assert.equal(a.finding,'OUTLIER');assert.equal(b.finding,'REVIEW');
 assert.equal(compareLanes(rows.slice(0,4))[0].finding,'NO_BASELINE');
});
test('user-supplied rates and extra delays can reverse a geometric comparison',()=>{
 const nets=[...data,...strobe],members=nets.map((net,i)=>({net,topMil:10,innerMil:i===0?80:90}));
 const report={source:'board',mapping:'map',groups:[{id:'A/0',layer:15,members}]};
 const extraPs=Object.fromEntries(nets.map(n=>[n,0]));extraPs.DQ0=50;extraPs.DQS_P=12;
 const model={sha256:'board',mapping:'map',layers:{1:1,15:2},extraPs,limits:{'A/0':{minPs:-5,maxPs:8,strobePs:10}}};
 const result=estimateDelay(report,model),g=result.groups[0];
 assert.equal(result.status,'HOLD');assert.equal(g.strobeSkewPs,12);assert.equal(g.members[0].delayPs,220);
 assert.equal(g.members[0].deltaPs,24);assert.equal(g.members[0].finding,'LATE');
 assert.equal(g.members[1].finding,'EARLY');assert.equal(g.members[9].finding,'STROBE_SKEW');
 for(const x of [{sha256:'other'},{layers:{1:1}},{extraPs:{}},{limits:{}},{mapping:'wrong'}])
  assert.throws(()=>estimateDelay(report,{...model,...x}));
});
test('a folded trace cannot acquire a new jog cutting across an existing leg',()=>{
 const r={stepMil:1,marginMil:120,widthMil:3.5,clearanceMil:4,padGapMil:5,edgeMil:12,layer:15,targetMil:830,toleranceMil:2};
 const board={shapes:[],arcs:[],features:[],guards:[]};
 const link={net:'D0',at:[0,0],path:[[-15,-15],[0,0]],drill:{r:9},pad:{center:[0,-40],a:[0,-40],b:[0,-40],r:12}};
 const t={link,path:[[0,0],[300,0],[310,-10],[310,-30],[300,-40],[0,-40]]};
 assert.throws(()=>extendRoutes([t],channelGrid(board,[link],r),r),/网格/);
 const grid=channelGrid(board,[link],r,t.path),old=[...t.path];
 extendRoutes([t],grid,r);
 assert.ok(old.every(p=>t.path.includes(p)));assert.ok(Math.abs(total(t)-830)<=2);
 for(let i=1;i<t.path.length;i++)for(let j=1;j<i-1;j++)
  assert.ok(lineDistance(t.path[i-1],t.path[i],t.path[j-1],t.path[j])>r.widthMil);
});
