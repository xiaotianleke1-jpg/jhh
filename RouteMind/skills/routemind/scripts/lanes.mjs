// A lane is a user-reviewable mapping, never a timing specification.
import {parseBoard,sha,topology} from './copper.mjs';
import {channelGrid} from './bus-grid.mjs';
import {extendRoutes,total} from './bus-length.mjs';
import {readFileSync} from 'node:fs';
import {nativeBus,validate,requireOrdinary,checkCopper,verifyBusStages,addAvoid} from './bus.mjs';
import {readEvidence,boardRules} from './terminals.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const round=v=>+v.toFixed(6);
const median=a=>{const s=[...a].sort((x,y)=>x-y),i=s.length>>1;return s.length%2?s[i]:(s[i-1]+s[i])/2};
const key=t=>t.channel+'/'+t.index;
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export function laneMap(src){
 const b=parseBoard(src),groups=new Map();
 for(const n of b.nets.keys()){
  const m=/^M_(?:DATA_([A-Z])(\d+)|DQS_([A-Z])_D[PN](\d+))$/.exec(n);
  if(!m)continue;
  const channel=m[1]||m[3],index=m[1]?Math.floor(Number(m[2])/8):Number(m[4]);
  const group={channel,index,data:Array.from({length:8},(_,i)=>'M_DATA_'+channel+(index*8+i)),
   strobe:['P','N'].map(s=>'M_DQS_'+channel+'_D'+s+index)};
  groups.set(key(group),group);
 }
 const map={lanes:[...groups.values()].sort((a,b)=>a.channel.localeCompare(b.channel)||a.index-b.index)};
 const nets=laneNets(map);
 check(nets.every(n=>b.nets.has(n)),'命名不完整，请手工提供已确认的分组');
 return map;
}
export function laneNets(map){
 check(Array.isArray(map?.lanes)&&map.lanes.length&&map.lanes.length<=32,'需要 1 至 32 个字节组');
 const nets=map.lanes.flatMap(l=>{
  check(typeof l.channel==='string'&&/^[a-zA-Z0-9_-]{1,32}$/.test(l.channel)&&Number.isSafeInteger(l.index)&&l.index>=0&&
   Array.isArray(l.data)&&l.data.length===8&&Array.isArray(l.strobe)&&l.strobe.length===2,'每组需要八条数据线与两条选通信号');
  return [...l.data,...l.strobe];
 });
 check(new Set(map.lanes.map(key)).size===map.lanes.length&&new Set(nets).size===nets.length&&
  nets.every(n=>typeof n==='string'&&n.trim()===n&&n.length>0&&n.length<128),'重复或无效的组号或网络');
 return nets;
}

// A leave-one-out comparison never uses the selected group to set its own target.
export function compareLanes(groups){
 return groups.map(g=>{
  const peers=groups.filter(p=>p!==g&&p.channel===g.channel&&p.from===g.from&&p.to===g.to&&p.layer===g.layer);
  if(peers.length<4)return {...g,peers:peers.length,finding:'NO_BASELINE'};
  const offsets=peers.map(p=>p.offsetMil),baseline=median(offsets),mad=median(offsets.map(v=>Math.abs(v-baseline)));
  const delta=g.offsetMil-baseline,limit=Math.max(50,6*mad);
  return {...g,peers:peers.length,baselineMil:round(baseline),madMil:round(mad),deviationMil:round(delta),
   screenMil:round(limit),finding:Math.abs(delta)>limit?'OUTLIER':'REVIEW'};
 });
}
function measure(proof,data,map,unrouted=new Set(),bare=unrouted){
 const {state:{target,b,rows}}=proof,nets=laneNets(map);
 const lengths=nativeBus(b,target,data.bus,nets,bare);
 const byNet=Object.groupBy(b.shapes,t=>t.net),ends=Object.groupBy(rows,p=>p.net);
 const index=boardRules(b),regions=[];
 for(const [id,v] of index.regions){
  if(v.regionType!=='CONSTRAINT'||v.layerId!==1||v.prohibitType?.length!==0||v.locked!==false)continue;
  const sel=index.selectors.get(JSON.stringify(['RULE_SELECTOR',['REGION',id]]));
  if(sel?.ruleKeyValue?.SAFE)regions.push({id,safeRule:sel.ruleKeyValue.SAFE});
 }
 const groups=map.lanes.map(l=>{
  const members=[...l.data,...l.strobe].filter(n=>!unrouted.has(n)).map(net=>{
   const pads=ends[net]??[],tracks=byNet[net]??[],vias=tracks.filter(t=>t.via);
   const a=pads.find(p=>p.layer===1&&!p.hole),z=pads.find(p=>p.layer===12&&p.plated);
   const graph=topology(b,net);
   check(pads.length===2&&a&&z&&a.ref!==z.ref&&vias.length===1&&graph.parts===1&&!graph.ends.length&&
    !b.arcs.some(t=>t.net===net)&&!proof.rats.some(t=>t.net===net)&&
    !proof.errors.some(t=>t.errorType==='Connection Error'&&t.net===net),'需要连通的单过孔点对点网络 '+net);
   const layers=new Map();
   for(const s of tracks)if(!s.via)layers.set(s.layer,(layers.get(s.layer)??0)+dist(s.a,s.b));
   const layer=[...layers.keys()].find(k=>b.layers.get(k)==='SIGNAL');
   check(layer&&layers.has(1)&&layers.size===2&&Math.abs(layers.get(1)+layers.get(layer)-lengths.get(net))<1.1e-6,
    '内层或原生线长不符 '+net);
   return {net,from:a.ref,to:z.ref,pin:a.num,dest:z.num,layer,via:vias[0].id,
    topMil:round(layers.get(1)),innerMil:round(layers.get(layer)),lengthMil:lengths.get(net)};
  });
  const {from,to,layer}=members[0];
  check(members.every(t=>t.from===from&&t.to===to&&t.layer===layer),'同组器件或内层不一致 '+key(l));
  const [p,n]=members.slice(-2),ref=(p.lengthMil+n.lengthMil)/2;
  const lens=members.slice(0,-2).map(t=>t.lengthMil);
  const declared=Object.values(proof.netlist.differentialPair).filter(pair=>[pair.positiveNet,pair.negativeNet].some(s=>l.strobe.includes(s)));
  const assignment=!declared.length?'UNDECLARED':declared.length!==1||![declared[0].positiveNet,declared[0].negativeNet].every(s=>l.strobe.includes(s))?
   'CONFLICT':declared[0].positiveNet===p.net?'AS_LISTED':'REVERSED';
  return {channel:l.channel,index:l.index,id:key(l),from,to,layer,assignment,strobeMil:round(ref),
   strobeDiffMil:round(Math.abs(p.lengthMil-n.lengthMil)),offsetMil:lens.length?round(median(lens)-ref):null,
   spreadMil:lens.length?round(Math.max(...lens)-Math.min(...lens)):null,members:members.map(t=>({...t,deltaMil:round(t.lengthMil-ref)}))};
 });
 return {lengths,report:{status:'HOLD',source:b.digest,mapping:sha(JSON.stringify(map.lanes)),nets:nets.length,
  ratlines:proof.rats.length,drc:proof.errors.length,ignored:b.ignored.length,deleted:b.deleted,regions,groups:unrouted.size?groups:compareLanes(groups),
  warning:'分组须对照引脚表。只比较平面长度，未计封装、传播速度、过孔、回流和控制器时序。统计异常不等于电气错误。'}};
}
// Only used for planning. Never publish a normal length audit for a partly routed group.
export function laneInputs(proof,data,map,unrouted){
 const names=new Set(map.lanes.flatMap(g=>g.data));
 check(unrouted.size>0&&[...unrouted].every(n=>names.has(n)),'只可排除已核实的未布数据网络');
 return measure(proof,data,map,unrouted);
}
export function laneAudit(src,data,map){return measure(readEvidence(src,data,true),data,map).report}
// Broken inner segments still have a physical length. Check all vias and
// all intact group members, leaving the caller to prove the remaining tips.
export function partialLanes(proof,data,map,broken,bare=new Set()){
 const names=new Set(map.lanes.flatMap(l=>l.data));
 check(broken.size&&[...broken].every(n=>names.has(n)),'断点不属于数据线');
 check([...bare].every(n=>broken.has(n)),'未布线网络超出断点范围');
 return measure(proof,data,map,broken,bare);
}

// Build a single chain in traversal order. Coordinates may run either way in the source.
function chain(lines,start,finish,tolerance,net,endLimit){
 const remaining=new Set(lines),points=[],ordered=[];
 let at=start;
 while(remaining.size){
  const options=[];
  for(const s of remaining)for(const end of ['a','b']){
   const d=dist(at,s[end]);if(d<=(ordered.length?1e-6:tolerance))options.push({s,end,d});
  }
  options.sort((a,b)=>a.d-b.d);
  check(options.length&&(!options[1]||options[1].d>options[0].d+1e-6),'分支或断开的线段 '+net);
  const {s,end}=options[0];
  if(!points.length)points.push(s[end]);
  at=s[end==='a'?'b':'a'];ordered.push(s);points.push(at);remaining.delete(s);
 }
 check(points.length>=2&&dist(at,finish)<endLimit,'链尾未接到目标 '+net);
 return {points,ordered};
}
function shapes(proof,member){
 const {b,host}=proof.state,net=member.net,layer=member.layer;
 const g=topology(b,net),all=b.shapes.filter(t=>t.net===net),drill=all.find(s=>s.via);
 const source=g.pads.find(p=>p.layer===1),pad=g.pads.find(p=>p.layer===null);
 check(source?.mapped&&pad?.mapped&&g.pads.length===2&&dist(pad.a,pad.b)<1e-6&&
  [member.from,member.to].every(ref=>host.filter(c=>c.ref===ref).length===1&&host.find(c=>c.ref===ref).locked===false),
  '需要两个可编辑且映射明确的焊盘 '+net);
 const top=all.filter(t=>t.layer===1),inner=all.filter(t=>t.layer===layer);
 check(all.length===top.length+inner.length+1&&inner.length<=1500&&all.every(s=>{
  const v=s.value;
  return v.locked===false&&!v.groupId&&!v.groupID&&!v.partitionId&&
   (s.via?v.viaType==='NORMAL'&&!v.ruleName&&!v.unusedInnerLayers?.length:
    s.r===inner[0].r&&Object.keys(v).every(k=>['partitionId','groupId','netName','layerId','startX','startY','endX','endY','width','locked','zIndex'].includes(k)));
 }),'锁定、分组或不支持的图元 '+net);
 const a=chain(top,source.center,drill.a,.0001,net,.0001),z=chain(inner,drill.a,pad.center,.72,net,pad.r-inner[0].r);
 check(z.points.flat().every(Number.isSafeInteger),'只对齐到整 mil 网格的既有内层路径补长 '+net);
 return {net,original:[...z.points],ordered:z.ordered,path:z.points,link:{net,source,pad,at:drill.a,drill,
  lines:a.ordered,path:a.points,all:[drill,...top]}};
}
// Split only those original spans that received a jog. Leave every other record byte-identical.
function serialize(proof,r,routes){
 const {b,idx}=proof.state,replace=new Map(),jobs=[],seen=new Set();
 for(const t of routes){
  let cursor=0;
  const added=[],removed=[],inner=[];
  for(const [i,s] of t.ordered.entries()){
   const next=t.path.indexOf(t.original[i+1],cursor+1);
   check(next>cursor,'补长丢失原有转折点');
   if(next===cursor+1)inner.push(s.id);
   else{
    const lines=[];
    for(let j=cursor;j<next;j++){
     const [startX,startY]=t.path[j],[endX,endY]=t.path[j+1],value={...s.value,startX,startY,endX,endY};
     const id=sha(JSON.stringify(['lane',b.digest,s.id,j,value])).slice(0,16);
     check(!seen.has(id)&&!idx.used.has(id),'新增走线编号冲突');seen.add(id);
     lines.push(JSON.stringify({type:'LINE',id,ticket:1})+'||'+JSON.stringify(value)+'|'+(b.rows[s.index].endsWith('\r')?'\r':''));
     inner.push(id);added.push(id);
    }
    removed.push(s.id);replace.set(s.index,lines);
   }
   cursor=next;
  }
  check(cursor===t.path.length-1&&Math.abs(total(t)-r.targetMil)<=r.toleranceMil,'整组未达到指定长度窗口 '+t.net);
  jobs.push({net:t.net,from:t.link.source.label,to:t.link.pad.label,initialMil:round(t.untuned),lengthMil:round(total(t)),
   top:t.link.lines.map(s=>s.id),at:t.link.at,via:t.link.drill.id,inner,added,removed,jogs:t.jogs});
 }
 check(replace.size>0,'没有需要修改的线段');
 const candidate=b.rows.flatMap((row,i)=>replace.get(i)??[row]).join('\n'),after=parseBoard(candidate);
 const inserted=new Set([...seen].map(id=>after.items.get(id)?.index));
 check(!inserted.has(undefined)&&inserted.size===seen.size&&after.rows.filter((_,i)=>!inserted.has(i)).join('\n')===
  b.rows.filter((_,i)=>!replace.has(i)).join('\n'),'候选回读有额外差异');
 for(const t of jobs){
  const graph=topology(after,t.net);
  check(graph.parts===1&&!graph.ends.length&&graph.tracks.length===t.top.length+t.inner.length+1,'补长后未连通 '+t.net);
 }
 return {candidate,jobs,added:seen.size,removed:replace.size};
}
function planLane(src,data,map,req){
 check(req?.sha256===sha(src)&&req.confirmPins===true&&Number.isFinite(req.offsetMil)&&
  Object.keys(req).every(k=>['sha256','mapping','group','confirmPins','offsetMil','toleranceMil','clearanceMil','padGapMil',
   'holeGapMil','edgeMil','acceptIgnored','acceptDeleted','region','avoid'].includes(k)),'需要确认板图、组内引脚及实验参数');
 const proof=readEvidence(src,data,true),{report:a,lengths}=measure(proof,data,map);
 const g=a.groups.find(g=>g.id===req.group),b=proof.state.b;
 check(req.mapping===a.mapping&&g&&g.assignment!=='CONFLICT','分组或差分声明冲突');
 const members=g.members.slice(0,8),routes=members.map(t=>shapes(proof,t));
 const drill=routes[0].link.drill,diameterMil=drill.r*2,widthMil=routes[0].ordered[0].r*2,holeMil=drill.value.holeDiameter;
 const r={sha256:b.digest,acceptIgnored:req.acceptIgnored,acceptDeleted:req.acceptDeleted,from:g.from,to:g.to,layer:g.layer,
  diameterMil,widthMil,holeMil,stepMil:1,marginMil:260,targetMil:round(g.strobeMil+req.offsetMil),
  toleranceMil:req.toleranceMil,clearanceMil:req.clearanceMil,padGapMil:req.padGapMil,holeGapMil:req.holeGapMil,
  edgeMil:req.edgeMil,region:req.region,avoid:req.avoid};
 const index=validate(proof,r,true);
 for(const t of routes){
  requireOrdinary(proof,index,t.net);
  check(t.link.drill.r*2===diameterMil&&t.link.drill.value.holeDiameter===holeMil&&t.ordered[0].r*2===widthMil&&
    total(t)<=r.targetMil+r.toleranceMil,'不能缩短原线或混用线宽孔径 '+t.net);
 }
 const target=new Set(routes.map(t=>t.net));
 const fixed={...b,shapes:b.shapes.filter(s=>!target.has(s.net)),features:[...b.features]};
 addAvoid(fixed,r);
 checkCopper(fixed,r,routes);
 const grid=channelGrid(fixed,routes.map(t=>t.link),r,routes.flatMap(t=>t.path));
 extendRoutes(routes,grid,r);
 const gaps=checkCopper(fixed,r,routes);
 const {candidate,jobs,added,removed}=serialize(proof,r,routes);
 const lens=jobs.map(t=>t.lengthMil);
 return {proof,candidate,lengths,r,report:{status:'HOLD',source:b.digest,candidateSha256:sha(candidate),group:g.id,
  strobe:g.members.slice(8).map(t=>t.net),referenceMil:g.strobeMil,targetMil:r.targetMil,offsetMil:req.offsetMil,
  toleranceMil:r.toleranceMil,gaps,initialSpreadMil:g.spreadMil,spreadMil:round(Math.max(...lens)-Math.min(...lens)),
  lines:added,removed,vias:0,jobs,warning:'只对已有布线补长。保持原有过孔和选通信号，需在独立副本重铺、复测并核对电气约束。'}};
}
export function tuneLane(src,data,map,req){
 const {candidate,report}=planLane(src,data,map,req);
 return {candidate,report};
}
export function recheckLane(src,data,map,req,candidate,trial,saved,repour,isolated,last){
 const plan=planLane(src,data,map,req);
 const report=verifyBusStages(plan,plan.r,candidate,trial,saved,repour,isolated,last,plan.lengths);
 const after=laneAudit(isolated,last,map),g=after.groups.find(t=>t.id===req.group);
 check(g.strobeMil===report.referenceMil&&g.members.slice(0,8).every(t=>Math.abs(t.deltaMil-req.offsetMil)<=req.toleranceMil+1e-6),
  '选通信号或相对长度偏差不符合请求');
 return {...report,matchedLengths:after.nets,afterOffsetMil:g.offsetMil,afterDeviationMil:g.deviationMil};
}

// Only use propagation rates, package/via contributions and limits supplied
// for this exact board. The result is an estimate, never a DDR timing signoff.
export function delayTemplate(report){
 return {sha256:report.source,mapping:report.mapping,
  layers:Object.fromEntries([1,...report.groups.map(g=>g.layer)].map(l=>[l,null])),
  extraPs:Object.fromEntries(report.groups.flatMap(g=>g.members.map(t=>[t.net,null]))),
  limits:Object.fromEntries(report.groups.map(g=>[g.id,{minPs:null,maxPs:null,strobePs:null}]))};
}
export function estimateDelay(report,model){
 check(model?.sha256===report.source&&model.mapping===report.mapping&&model.layers&&model.extraPs&&model.limits,
  '延时参数须绑定当前板图与网络分组');
 const rates=model.layers;
 const groups=report.groups.map(g=>{
  const limits=model.limits[g.id];
  check([rates[1],rates[g.layer]].every(v=>Number.isFinite(v)&&v>0)&&
   [limits?.minPs,limits?.maxPs,limits?.strobePs].every(Number.isFinite)&&
   limits.minPs<=limits.maxPs&&limits.strobePs>=0,'缺少单位长度延时或组内约束 '+g.id);
  const times=g.members.map(t=>{
   const extra=model.extraPs[t.net];
   check(Number.isFinite(extra)&&extra>=0,'缺少封装和换层延时 '+t.net);
   const ps=t.topMil*rates[1]+t.innerMil*rates[g.layer]+extra;
   check(Number.isFinite(ps),'估算溢出 '+t.net);
   return ps;
  });
  const ref=times[8]/2+times[9]/2,skew=Math.abs(times[8]-times[9]);
  const members=g.members.map((t,i)=>{
   const delta=times[i]-ref;
   const finding=i>=8?(skew>limits.strobePs?'STROBE_SKEW':'IN_WINDOW'):
    delta<limits.minPs?'EARLY':delta>limits.maxPs?'LATE':'IN_WINDOW';
   return {net:t.net,delayPs:round(times[i]),deltaPs:round(delta),finding};
  });
  return {id:g.id,strobeSkewPs:round(skew),members};
 });
 return {status:'HOLD',source:report.source,mapping:report.mapping,groups,
  warning:'只按给定分层单位延时和逐网附加延时线性估算，未模拟串扰、端接、波形或眼图。'};
}
export function lanePage(src,audit,tuned,req,result){
 const b=parseBoard(src);
 check(audit.source===b.digest&&(!result||result.candidateSha256===sha(tuned)),'复核页与板图不符');
 const groupByNet=Object.groupBy(b.shapes,s=>s.net),path=s=>[...s.a,...s.b,s.layer];
 const geometry=audit.groups.flatMap(g=>g.members.map(t=>[t.net,groupByNet[t.net].map(path)]));
 const candidate=result?parseBoard(tuned):null;
 const changed=result?.jobs.map(t=>[t.net,t.inner.map(id=>path(candidate.items.get(id))),t.added.map(id=>path(candidate.items.get(id)))]);
 const payload=JSON.stringify({audit,model:delayTemplate(audit),geometry,changed,req,result}).replaceAll('<','\\u003c');
 return readFileSync(new URL('./lanes.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
