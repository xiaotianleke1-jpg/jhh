import {writeFileSync,mkdtempSync} from 'node:fs';
import {outputBase} from '../skills/routemind/scripts/agent-host.mjs';
import {join} from 'node:path';
import {rules,narrow,gap,jam,board} from './fixtures.mjs';
import {routePads} from '../skills/routemind/scripts/pads.mjs';
import {rules as routeRules,request,source} from './window.mjs';
import * as cross from './crossover.mjs';
import * as mixed from './mixed.mjs';
import * as layout from './layout.mjs';
import * as differential from './differential.mjs';
import {example,simulated,request as terminalRequest} from './terminal-fixture.mjs';
import {repairTerminals,terminalPage} from '../skills/routemind/scripts/terminals.mjs';
import {routePair} from '../skills/routemind/scripts/pair-route.mjs';
import {pairWindow} from '../skills/routemind/scripts/pair-window.mjs';
import {placeRoute,verifyLayout} from '../skills/routemind/scripts/place.mjs';
import {heal} from '../skills/routemind/scripts/heal.mjs';
import {repair} from '../skills/routemind/scripts/repair.mjs';
import {route} from '../skills/routemind/scripts/route.mjs';
import {review} from '../skills/routemind/scripts/review.mjs';
import {sha,parseBoard,audit,propose,detour,compare} from '../skills/routemind/scripts/copper.mjs';
const folder=mkdtempSync(join(outputBase(),'routemind-'));
const save=(n,s)=>writeFileSync(join(folder,n),typeof s==='string'?s:JSON.stringify(s,null,2));
console.log('演示数据目录',folder);
save('rules.json',rules);
{
  const src=example(),data=simulated(src),req=terminalRequest(src);
  const {candidate,report}=repairTerminals(src,data,req);
  save('terminal.epcb2',src);save('terminal.request.json',req);
  for(const [k,snap] of Object.entries(data))save('sim-'+k+'.json',snap);
  save('terminal.candidate.epcb2',candidate);
  save('terminal.html',terminalPage(src,data,req,report));
  console.log('terminal (simulated)',report.added,report.status);
}
{
  const {source,request}=differential;
  const {candidate,report}=routePair(source,request);
  if(!candidate)throw Error(report.reason);
  save('pair.epcb2',source);save('pair.request.json',request);save('pair.report.json',report);
  save('pair.candidate.epcb2',candidate);
  save('pair.html',pairWindow(parseBoard(source),request,report));
  console.log('pair',report.legs.map(s=>s.lengthMil),report.status);
  const jump={...request,through:{layers:[1,2,1],diameterMil:18,holeMil:10,pitchMil:32,minRingMil:4}};
  const bridged=routePair(source,jump);
  if(!bridged.candidate)throw Error(bridged.report.reason);
  save('pair-cross.request.json',jump);save('pair-cross.report.json',bridged.report);
  save('pair-cross.candidate.epcb2',bridged.candidate);
  save('pair-cross.html',pairWindow(parseBoard(source),jump,bridged.report));
  console.log('pair-cross',bridged.report.legs.map(s=>s.vias.length),bridged.report.status);
}
{
  const {source,rules,request,pair}=layout;
  const {candidate,report}=placeRoute(source,rules,request,pair);
  if(!candidate)throw Error('布局演示失败 '+report.reason);
  const proof=verifyLayout(source,request,pair,report,candidate);
  save('layout.epcb2',source);save('layout.rules.json',rules);save('layout.request.json',request);
  save('layout.netlists.json',pair);save('layout.report.json',report);save('layout.candidate.epcb2',candidate);
  save('layout.html',review(source,report.rules,candidate,undefined,undefined,proof));
}
{
  const {source,rules,request,pair}=mixed;
  const {report}=heal(source,rules,request,pair);
  const plan={request,bridges:report.bridges.map(t=>t.net),plans:report.plans};
  const full=heal(source,rules,{...request,allowRebuild:['CTRL']},pair);
  if(!full.candidate||report.needed[0]!=='CTRL')throw Error('混合修复演示失败 '+full.report.reason);
  save('mixed.epcb2',source);save('mixed.rules.json',rules);save('mixed.request.json',request);
  save('mixed.netlists.json',pair);save('mixed.plan.html',review(source,report.rules,undefined,undefined,plan));
  save('mixed.result.html',review(source,report.rules,full.candidate));
}
const scope={sha256:sha(jam),nets:['SIG'],stepMil:1,maxShiftMil:12};
const bare=board([[20,20],[90,20],[90,80]].map(([centerX,centerY],i)=>{
  const num='U'+(i+1)+'.1';
  return JSON.stringify({type:'PAD',id:'pad'+i,ticket:1})+'||'+JSON.stringify({
    num,netName:'SIG',layerId:1,centerX,centerY,defaultPad:{padType:'RECT',width:12,height:8,radius:0}
  })+'|';
}));
const pinRules={clearanceMil:3,checkNets:['SIG'],expectedPads:{'U1.1':'SIG','U2.1':'SIG','U3.1':'SIG'}};
const pinRequest={sha256:sha(bare),reviewedWindow:true,bounds:[0,0,120,100],stepsMil:[5,2],jobs:[{net:'SIG',widthMil:4}]};
for(const [name,data,params,config,plan] of [
  ['pads',bare,pinRequest,pinRules,routePads],
  ['window',source,request,routeRules,route],
  ['cross',cross.source,cross.request,cross.rules,route],
  ['repair',jam,scope,rules,repair]
]){
  const {candidate,report}=plan(data,config,params);
  save(name+'.epcb2',data);
  save(name+'.rules.json',config);
  save(name+'.request.json',params);
  save(name+'.report.json',report);
  if(!candidate)throw Error(JSON.stringify(report));
  save(name+'.candidate.epcb2',candidate);
  save(name+'.html',review(data,config,candidate));
  console.log(name,report.changed.length,'个图元',report.status);
}
for(const [name,text,job] of [
  ['thin',narrow,{kind:'THIN',id:'n'}],
  ['gap',gap,{kind:'GAP_HINT',id:'l',otherId:'r'}],
  ['detour',jam,{ids:['a','b','c'],stepMil:1,maxShiftMil:12}]
]){
  const req={sha256:sha(text),...job};
  save(name+'.epcb2',text);save(name+'.request.json',req);
  save(name+'.scan.json',audit(parseBoard(text),rules));
  const {report,candidate}=(job.ids?detour:propose)(text,rules,req);
  save(name+'.candidate.epcb2',candidate);
  save(name+'.report.json',report);
  const checked=compare(text,candidate,rules,['SIG']);
  save(name+'.compare.json',checked);
  console.log(name,report.before,'=>',report.after,checked.status);
  if(checked.status==='HOLD')process.exitCode=1;
}
