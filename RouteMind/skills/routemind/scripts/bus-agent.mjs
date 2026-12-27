// Infer a geometric trial only from the current board. No reference layout needed.
import {isDeepStrictEqual as equal} from 'node:util';
import {boardRules,readEvidence} from './terminals.mjs';
import {compareLanes,laneInputs,laneMap,laneNets,laneAudit} from './lanes.mjs';
import {routeBus,recheckBus,routeBanks,verifyBusStages} from './bus.mjs';
import {validateTiming} from './bus-time.mjs';
const check=(v,msg)=>{if(!v)throw Error(msg)};
const round=n=>+n.toFixed(6);
const id=g=>g.channel+'/'+g.index;
const median=values=>{
 const a=values.toSorted((x,y)=>x-y);
 return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
};
const same=(a,msg)=>{check(a.length&&a.every(v=>equal(a[0],v)),msg);return a[0]};
export function identifyBus(map,rats){
 const open=new Set(rats.map(t=>t.net));
 const matches=map.lanes.filter(l=>l.data.some(n=>open.has(n)));
 if(!matches.length)return null;
 check(matches.length===1&&open.size===rats.length&&[...open].every(n=>matches[0].data.includes(n)),
  '仅自动规划同一字节组内的独立数据线，其他飞线需先复核');
 return {group:id(matches[0]),nets:matches[0].data.filter(n=>open.has(n))};
}
export function identifyBuses(map,rats){
 const open=new Set(rats.map(t=>t.net));
 const banks=map.lanes.map(g=>({group:id(g),nets:g.data.filter(n=>open.has(n))})).filter(t=>t.nets.length);
 if(!banks.length)return null;
 const nets=banks.flatMap(g=>g.nets);
 check(banks.length<=4&&nets.length===rats.length&&open.size===rats.length&&new Set(nets).size===nets.length,
  '自动规划只接受一至四个字节组的独立数据线，其他飞线需先复核');
 return {banks,nets};
}
export function inferTarget(groups,group){
 const g=compareLanes(groups).find(t=>t.id===group);
 check(g&&g.peers>=4&&Number.isFinite(g.baselineMil)&&g.madMil<=Math.max(10,Math.abs(g.baselineMil)*.1),
  '相同通道、器件和内层的已布对照组不足或偏差过大');
 check(g.assignment!=='CONFLICT'&&Number.isFinite(g.strobeMil)&&g.strobeMil>0,'选通信号归属冲突或缺少长度');
 const targetMil=round(g.strobeMil+g.baselineMil);
 check(targetMil>6,'无法推导几何线长');
 const peers=groups.filter(t=>t.channel===g.channel&&t.id!==g.id&&t.from===g.from&&t.to===g.to&&t.layer===g.layer);
 check(peers.length===g.peers&&peers.every(t=>t.assignment!=='CONFLICT'&&Number.isFinite(t.offsetMil)),'对照组不完整或选通归属冲突');
 return {targetMil,peers,g};
}
function inferPitch(rows,from,nets){
 const pads=rows.filter(p=>p.ref===from&&p.layer===1&&!p.hole);
 const steps=nets.map(n=>{
  const here=pads.filter(p=>p.net===n);
  check(here.length===1,'缺少唯一源端焊盘 '+n);
  const [x,y]=here[0].xy;
  return Math.min(...pads.filter(p=>p!==here[0]).map(p=>Math.hypot(p.xy[0]-x,p.xy[1]-y)));
 });
 const pitch=+median(steps).toFixed(1);
 check(pitch>=10&&pitch<=150&&steps.every(v=>Math.abs(pitch-v)<=.2),'无法从源端相邻焊盘识别统一节距');
 return {pitch,pads:pads.filter(p=>nets.includes(p.net))};
}
function inferRules(b,index,pads){
 const rules=[...index.rules].filter(([k,r])=>JSON.parse(k)[1]==='SAFE'&&r.ruleState==='DEFAULT');
 check(rules.length===1,'需要唯一默认间距矩阵');
 const matrices=[rules[0][1].ruleContext.safeSpacing[0].content];
 const guards=b.guards.filter(g=>g.reason==='约束区域'&&g.layer===1&&pads.some(({xy:[x,y]})=>x>=g.left&&x<=g.right&&y>=g.low&&y<=g.high));
 check(guards.length<=1,'扇出区有多个约束区');
 const settings={};
 if(guards.length){
  const {id}=guards[0],zone=index.regions.get(id);
  const safeRule=index.selectors.get(JSON.stringify(['RULE_SELECTOR',['REGION',id]]))?.ruleKeyValue?.SAFE;
  const rule=index.rules.get(JSON.stringify(['RULE','SAFE',safeRule]));
  const rect=zone?.path?.[0];
  check(zone?.regionType==='CONSTRAINT'&&zone.path.length===1&&rect[0]==='R'&&rect[5]===0&&rect[6]===0&&
   pads.every(({xy:[x,y]})=>x>rect[1]&&x<rect[1]+rect[3]&&y<rect[2]&&y>rect[2]-rect[4])&&
   typeof safeRule==='string'&&safeRule&&rule?.ruleState==='NORMAL','无法确认扇出区规则');
  settings.region={id,safeRule};
  matrices.push(rule.ruleContext.safeSpacing[0].content);
 }
 return {...settings,clearanceMil:Math.max(4,...matrices.flatMap(m=>[m[0][0],m[2][0]])),
  holeGapMil:Math.max(5,...matrices.map(m=>m[2][2])),
  padGapMil:Math.max(5,...matrices.flatMap(m=>[m[1][0],m[2][1],m[3][0],m[3][2]])),
  edgeMil:Math.max(12,...matrices.flat(2))};
}
export function busInputs(src,data){
 const map=laneMap(src),proof=readEvidence(src,data,true);
 const selected=identifyBuses(map,proof.rats);
 check(selected,'缺少可识别的未布内存数据线');
 const {lengths,report}=laneInputs(proof,data,map,new Set(selected.nets));
 const specs=busSpecs(proof,report,selected);
 if(specs.length===1)return {map,lengths,...specs[0]};
 return {map,lengths,request:{sha256:proof.state.b.digest,nets:selected.nets,banks:specs.map(p=>p.request)},
  basis:{banks:specs.map(p=>p.basis)}};
}
// A partially broken lane is never a calibration sample, even if some
// members remain intact. The two strobe lengths are still required.
export function busSpecs(proof,report,selected){
 const {b,rows}=proof.state;
 const byNet=Object.groupBy(b.shapes,s=>s.net);
 const planned=new Set(selected.banks.map(g=>g.group));
 for(const g of report.groups)if(g.members.length!==10)planned.add(g.id);
 return selected.banks.map(({group,nets})=>{
  const {targetMil,peers,g}=inferTarget(report.groups.filter(t=>t.id===group||!planned.has(t.id)),group);
  const samples=peers.flatMap(p=>p.members.slice(0,8)).map(t=>{
   const lines=byNet[t.net].filter(s=>!s.via),via=b.items.get(t.via);
   const widths=new Map();
   for(const s of lines)widths.set(s.r*2,(widths.get(s.r*2)??0)+Math.hypot(s.a[0]-s.b[0],s.a[1]-s.b[1]));
   const [widthMil,len]=[...widths].sort((a,b)=>b[1]-a[1])[0];
   check(len>t.lengthMil/2&&via?.via&&via.value.viaType==='NORMAL','无法确认主要线宽或过孔类型 '+t.net);
   return {widthMil,diameterMil:via.r*2,holeMil:via.value.holeDiameter};
  });
  const spec=same(samples,'已布对照网络的线宽或过孔规格不一致');
  const {pitch,pads}=inferPitch(rows,g.from,nets);
  const request={sha256:b.digest,acceptIgnored:b.ignored.length,acceptDeleted:b.deleted,from:g.from,to:g.to,nets,
   layer:g.layer,...spec,pitchMil:pitch,...inferRules(b,boardRules(b),pads),stepMil:1,marginMil:10*Math.ceil(8*pitch/10),
   targetMil,toleranceMil:6};
  const basis={group,strobeMil:g.strobeMil,offsetMil:g.baselineMil,madMil:g.madMil,assignment:g.assignment,
   peers:peers.map(p=>({id:p.id,offsetMil:p.offsetMil})),samples:samples.length,targetMil};
  return {request,basis};
 });
}
export function busSelection(expected,provided){
 if(!provided)return expected;
 if(expected.banks){
  check(Array.isArray(provided.banks)&&provided.banks.length===expected.banks.length&&
   equal({...provided,banks:null},{...expected,banks:null}),'联合布线请求不完整');
  for(const [i,q] of expected.banks.entries()){
   check(provided.banks[i]&&typeof provided.banks[i]==='object','缺少字节组');
   busSelection(q,provided.banks[i]);
  }
  return provided;
 }
 const fixed=({avoid,targetMil,toleranceMil,timing,...rest})=>rest;
 check(equal(fixed(expected),fixed(provided)),'请求超出已识别的网络、板图或布线参数');
 if(Object.hasOwn(provided,'timing'))validateTiming(provided.timing,expected.nets);
 check(Number.isFinite(provided.targetMil)&&provided.targetMil>0&&Number.isFinite(provided.toleranceMil)&&
  provided.toleranceMil>0&&provided.toleranceMil<provided.targetMil,'需要有效的目标长度和容差');
 return provided;
}
export function planBundle(src,data,provided){
 const input=busInputs(src,data);
 const request=busSelection(input.request,provided);
 const trial=request.banks?routeBanks(src,data,request.banks,input.map.lanes):routeBus(src,data,request);
 return {...trial,request,map:input.map,basis:input.basis};
}
export function verifyBundle(src,data,request,candidate,trial,saved,raw,isolated,last){
 const input=busInputs(src,data);
 busSelection(input.request,request);
 const verify=request.banks?verifyBusStages:recheckBus;
 const tail=[request,candidate,trial,saved,raw,isolated,last,input.lengths];
 const verified=request.banks?verify(routeBanks(src,data,request.banks,input.map.lanes),...tail):verify(src,data,...tail);
 const audit=laneAudit(isolated,last,input.map);
 if(request.banks){
  const planned=new Set(input.basis.banks.map(g=>g.group));
  const banks=input.basis.banks.map((basis,i)=>{
   const {g,targetMil}=inferTarget(audit.groups.filter(t=>t.id===basis.group||!planned.has(t.id)),basis.group);
   check(g.strobeMil===basis.strobeMil&&targetMil===basis.targetMil,'重铺后选通或对照组出现变化');
   const actual=Object.fromEntries(request.banks[i].nets.map(n=>[n,verified.actual[n]]));
   const lens=Object.values(actual);
   return {...verified.banks[i],actual,basis,measuredOffsetMil:g.offsetMil,
     nativeSpreadMil:round(Math.max(...lens)-Math.min(...lens)),drc:verified.drc,ratlines:verified.ratlines,warning:verified.warning};
  });
  return {verified:{...verified,banks,basis:input.basis,preserved:laneNets(input.map).length-request.nets.length,
   nativeSpreadMil:Math.max(...banks.map(g=>g.nativeSpreadMil))},audit};
 }
 const target=audit.groups.find(g=>g.id===input.basis.group);
 check(target&&target.strobeMil===input.basis.strobeMil&&target.baselineMil===input.basis.offsetMil,'选通或对照组长度发生变化');
 return {verified:{...verified,basis:input.basis,preserved:laneNets(input.map).length-request.nets.length,
   measuredOffsetMil:target.offsetMil},audit};
}
