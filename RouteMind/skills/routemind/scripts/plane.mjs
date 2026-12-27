// Inspect the actual copper plots even when a native connection error
// prevents the ordinary routing workflow. Only a separate reviewed request
// can add a branch to an existing conductor and a normal through via.
import {isDeepStrictEqual as eq} from 'node:util';
import {parseBoard,topology,sha,lineDistance,protectedRoute} from './copper.mjs';
import {boardRules} from './terminals.mjs';
import {hit} from './features.mjs';
import {reviewDrills} from './drill-audit.mjs';
import {camFiles} from './cam-files.mjs';
import {plotCheck,hostVias} from './via-verify.mjs';
import {isolatePours} from './pair-pours.mjs';
import {inspected} from './legacy.mjs';
import {schematicCheck,checkLink} from './schematic.mjs';
import {compareProbe} from './terminal-plots.mjs';
import {regionMap,inside} from './pour-region.mjs';
const check=(ok,m)=>{if(!ok)throw Error(m)};
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
const round=n=>+n.toFixed(4);
const gap=(s,t)=>lineDistance(s.a,s.b,t.a,t.b)-s.r-t.r;
const free=t=>t.value.locked===false&&!t.value.partitionId&&!t.value.groupId&&!t.value.ruleName;
export function reviewCopper(src,data,sch){
 const b=parseBoard(src),audit=reviewDrills(src,data,sch);
 const {details:d,geo,origin}=audit;
 const plots=plotCheck(b,data,geo,d);
 const regions=regionMap(b,camFiles(data.cam,data.net.value.target),origin);
 const viaPads=b.features.filter(f=>f.kind==='FP_VIA');
 const groups=[];
 for(const v of d.embedded){
  const f=viaPads.find(t=>t.id===v.component+'/'+v.local);
  check(f&&f.net===v.net&&distance(f.a,v.xy.map((x,i)=>x+origin[i]))<.001&&f.r*2===v.width,'封装过孔投影不符 '+v.ref);
  let part=groups.find(g=>g.ref===v.ref);
  if(!part){
   const c=data.pads.value.components.find(c=>c.id===v.component);
   part={ref:v.ref,pads:c.pads.length,mappings:c.map.length,holes:[]};groups.push(part);
  }
  part.holes.push({land:v.land,net:v.net,xy:v.xy,hole:v.diameter,diameter:v.width});
 }
 check(viaPads.length===d.embedded.length&&groups.every(t=>t.mappings===t.pads+t.holes.length),'封装过孔数量或映射未闭合');
 const layers=[...regions].map(([layer,rs])=>({layer,regions:rs.length,witnessed:rs.filter(r=>r.net).length}));
 const report={status:'HOLD',layers,plots,groups,embedded:d.embedded.length,boardVias:d.boardVias,
  holes:d.total,pads:d.pads,pins:d.probeRows,files:Object.keys(geo.files).length,format:d.format.error,diskOnly:geo.diskOnly.length};
 return {b,audit,plots,regions,report};
}
function checkRules(b,data,net,width,via){
 const {rules,selectors,regions}=boardRules(b);
 check([...regions.values()].every(r=>r.regionType==='PROHIBIT'),'局部约束需人工复核');
 const sel=selectors.get(JSON.stringify(['RULE_SELECTOR',['NET',net]]));
 const name=sel?.ruleKeyValue?.COPPER,rule=rules.get(JSON.stringify(['RULE','COPPER',name]));
 const ctx=rule?.ruleContext;
 check(name&&eq(sel.ruleKeyValue,{COPPER:name})&&eq(sel.copperValue,{})&&eq(sel.innerPlaneValue,{})&&
  rule.ruleState==='NORMAL'&&['sglPad','mulPad','track'].every(k=>ctx[k]?.isOpen&&ctx[k].content.length&&
  ctx[k].content.every(t=>t.connType==='DIRECT')),'仅支持明确指定直连的铺铜网络');
 const get=kind=>{
  const list=[...rules].filter(([id,r])=>JSON.parse(id)[1]===kind&&r.ruleState==='DEFAULT');
  check(list.length===1,'缺少唯一默认规则 '+kind);return list[0][1].ruleContext;
 };
 const radius=get('RADIUS'),safe=get('SAFE'),design=data.net.value.netlist.designRule;
 const tracks=Object.values(design.trackPhysics).filter(t=>t.isDefault),t=tracks[0];
 const q=t?.strokeValue?.[1],w=t?.unit==='mm'?width*.0254:width;
 check(tracks.length===1&&['mm','mil'].includes(t.unit)&&q?.min<=w&&w<=q.max&&
  design.netRule[net]?.ruleMap?.TrackPhysics===''&&radius.minRadius<=via.r&&via.r<=radius.maxRadius&&
  radius.minInner<=via.value.holeDiameter/2&&via.value.holeDiameter/2<=radius.maxInner,'线宽或孔径规则不符');
 const matrix=safe.safeSpacing?.[0]?.content;
 check(safe.isForAll==='ALL'&&safe.safeSpacing.length===1&&safe.safeSpacing[0].isOpen&&matrix?.length===13&&
  matrix.every((row,i)=>row.length===(i<11?i+1:i)&&row.every(v=>Number.isFinite(v)&&v>=0&&v<=12)),'间距规则不支持');
 return {clearanceMil:Math.max(8,...matrix.flat()),keepoutMarginMil:12,edgeMarginMil:12};
}
function findBranch(b,lines,via,region,limits){
 const net=via.net;
 const options=[];
 for(const t of lines){
  const vertical=t.a[0]===t.b[0],axis=vertical?1:0;
  if(!vertical&&t.a[1]!==t.b[1])continue;
  const lo=Math.ceil(Math.min(t.a[axis],t.b[axis])+2*t.r),hi=Math.floor(Math.max(t.a[axis],t.b[axis])-2*t.r);
  if(hi-lo>400)continue;
  const nearby=f=>Math.min(f.a[0],f.b[0])<=Math.max(t.a[0],t.b[0])+130+f.r&&
   Math.min(f.a[1],f.b[1])<=Math.max(t.a[1],t.b[1])+130+f.r&&
   Math.max(f.a[0],f.b[0])>=Math.min(t.a[0],t.b[0])-130-f.r&&
   Math.max(f.a[1],f.b[1])>=Math.min(t.a[1],t.b[1])-130-f.r;
  const obstacles=b.shapes.filter(nearby);
  const positions=[t.a[axis],t.b[axis]];
  for(let k=lo;k<=hi;k+=2)positions.push(k);
  for(const k of positions)for(let len=Math.ceil(via.r+2*t.r);len<=72;len+=2)for(const side of [-1,1]){
   const start=[...t.a];start[axis]=k;
   const end=[...start];end[1-axis]=round(end[1-axis]+len*side);
   const v={a:end,b:end,r:via.r,via:true,net},s={a:start,b:end,layer:1,r:t.r,net};
   if(obstacles.some(o=>(o.via||o.net!==net)&&gap(v,o)<limits.clearanceMil||
    (o.via||o.layer===1)&&o.net!==net&&gap(s,o)<limits.clearanceMil))continue;
   if(!inside(region,end,via.r+1))continue;
   if(b.features.some(f=>hit(v,f,limits,lineDistance,true)!==undefined||hit(s,f,limits,lineDistance,true)!==undefined))continue;
   const clearance=Math.min(...obstacles.filter(o=>o.via||o.net!==net).map(o=>gap(v,o)));
   options.push({track:t.id,from:start,to:end,lengthMil:len,clearance:round(clearance)});
  }
 }
 check(options.length,'铜区间没有可用的短支线与通孔位置');
 return options.sort((a,b)=>a.lengthMil-b.lengthMil||b.clearance-a.clearance)[0];
}
export function planePlan(src,data,sch,approval){
 const review=reviewCopper(src,data,sch);
 const {b,audit,regions}=review,{rows,rats}=audit.status;
 check(!audit.definitions&&!b.arcs.length&&!b.unsupported.length&&!b.guards.length&&!b.lockedLayers.has(12)&&
  b.digest===sha(src)&&rows.length===2&&rats.length===1,'要求唯一断路和两个可验证的原生端点');
 const r=rats[0],net=r.net,xy=k=>[r[k].x,r[k].y];
 check(/(?:^|[_-])(?:[ADPS]?GND)(?:$|[_-])/i.test(net),'仅试算有明确地网标识的断路');
 const endpoint=(id,type,layer)=>rows.some(e=>e.errorType==='Connection Error'&&e.net===net&&e.errorObjType===type&&
  eq(e.objs,[id])&&e.explanation.param?.type==='ConnectError'&&e.explanation.errData.obj1===id&&
  e.explanation.errData.net===net&&e.explanation.errData.obj1Type===type&&eq(e.explanation.errData.layerIds,[layer]));
 const vp=b.items.get(r.startId)?.via?'start':'end',pp=vp==='start'?'end':'start';
 const start=b.items.get(r[vp+'Id']),pad=b.features.find(f=>f.kind==='PAD'&&f.id.replace('/','')===r[pp+'Id']);
 check(r.locked===false&&start?.via&&pad?.mapped&&pad.layer===1&&pad.net===net&&start.net===net&&
  endpoint(start.id,'Via',12)&&endpoint(r[pp+'Id'],'SMD Pad',1)&&distance(start.a,xy(vp))<.0001&&distance(pad.center,xy(pp))<.0001&&
  Math.abs(distance(start.a,pad.center)-r.length)<.001&&data.pads.value.components.some(c=>c.id===pad.componentId&&c.locked===false),
  '飞线、顶层焊盘或通孔身份不符');
 const top=topology(b,net),connected=top.tracks.filter(t=>top.connected(pad,t)),vias=connected.filter(t=>t.via);
 const source=vias[0],lines=connected.filter(t=>!t.via);
 check(!top.connected(start,pad)&&vias.length===1&&lines.length>0&&lines.length<=16&&
  lines.every(t=>t.layer===1&&t.r===lines[0].r)&&[...connected,start].every(t=>free(t)&&!protectedRoute(b,t,{protectNets:[]}))&&
  source.value.viaType==='NORMAL'&&!source.value.unusedInnerLayers?.length&&source.value.topSolderExpansion===null&&
  source.value.bottomSolderExpansion===null&&!source.value.propagationDelay,'断路分支不支持自动接地');
 const bottom=regions.get(2).filter(q=>q.net===net).sort((a,b)=>b.vias.length-a.vias.length);
 const target=bottom[0],local=bottom.find(q=>q.vias.includes(source));
 check(target?.vias.length>=3&&target.vias.length>bottom[1]?.vias.length&&local?.vias.length===1&&
  target.vias.every(v=>!top.connected(pad,v)),'无法区分底层多孔铜区与单孔铜区');
 const width=2*lines[0].r,limits=checkRules(b,data,net,width,source);
 const branch=findBranch(b,lines,source,target,limits);
 const request={action:'stitch-plane',sha256:b.digest,schematicHash:sch.digest,net,land:pad.label,
  rat:[start.id,r[pp+'Id']],source:source.id,width,diameter:source.r*2,hole:source.value.holeDiameter,
  ...branch,witnesses:target.vias.map(t=>t.id).sort()};
 if(!approval)return {request,review,local,target};
 check(eq(request,approval),'板图、端点、目标铜区或补孔请求不符');
 const ids=['LINE','VIA'].map(type=>sha(type+JSON.stringify(request)).slice(0,16));
 const rowsOut=b.rows.slice(),track=b.items.get(branch.track);
 let ticket=0;
 for(const l of rowsOut)if(l.trim())ticket=Math.max(ticket,JSON.parse(l.slice(0,l.indexOf('||'))).ticket??0);
 check(Number.isSafeInteger(ticket)&&ticket<2147483645&&ids.every(id=>!src.includes(id)),'新图元记录冲突');
 const line={...track.value,startX:branch.from[0],startY:branch.from[1],endX:branch.to[0],endY:branch.to[1]};
 const hole={...source.value,centerX:branch.to[0],centerY:branch.to[1]};
 const newline=rowsOut[track.index].endsWith('\r')?'\r':'';
 const entry=(type,id,v)=>JSON.stringify({type,ticket:++ticket,id})+'||'+JSON.stringify(v)+'|'+newline;
 rowsOut.splice(track.index,0,entry('LINE',ids[0],line),entry('VIA',ids[1],hole));
 const candidate=rowsOut.join('\n'),after=parseBoard(candidate),updated=topology(after,net);
 check(after.shapes.length===b.shapes.length+2&&updated.connected(after.items.get(ids[1]),after.items.get(source.id))&&
  eq(after.features,b.features)&&eq(after.layers,b.layers),'新孔未接回原断路分支');
 return {candidate,ids,request,review,local,target};
}

const withoutProject=({projectId,...v})=>v;
export function verifyPlane(src,data,sch,request,candidate,saved,raw,isolated,last){
 return verifyAdditions(planePlan(src,data,sch,request),...arguments);
}
export function verifyAdditions(plan,src,data,sch,request,candidate,saved,raw,isolated,last){
 const a=plan.review,signals=request.action==='wire-signals',ids=new Set(plan.ids);
 const nets=signals?request.routes.map(t=>t.net):[request.net];
 check(candidate===plan.candidate,'布线候选与复核请求不符');
 const cache=isolatePours(candidate,saved,raw,true,true);
 check(cache.candidate===isolated&&cache.report.changed,'未隔离重铺数据');
 const before=schematicCheck(src,data,sch),after=checkLink(isolated,last,sch,before,data);
 const {target}=raw.value;
 check(target.uuid===a.b.uuid&&target.parentProjectUuid&&
  new Set([before.project,after.project,target.parentProjectUuid]).size===3,'需独立重铺和重开工程');
 check(eq(withoutProject(data.pair.value.pcb),withoutProject(last.pair.value.pcb)),'试修后网表变化');
 const stage=before=>inspected({ok:true,value:{action:'inspect',target,before}},target);
 const pre=stage(raw.value.before),post=stage(raw.value.after);
 const z=reviewCopper(isolated,last,sch),end=z.audit.status;
 check(!pre.rats.length&&!post.rows.length&&!post.rats.length&&!end.rows.length&&!end.rats.length,'试修后仍有飞线或规则错误');
 const fills=new Set(a.b.rows.filter(l=>l.startsWith('{"type":"POURED"')).flatMap(l=>
  JSON.parse(l.split('||')[1].trim().replace(/\|$/,'')).pourFill.map(f=>f.id).filter(Boolean)));
 check(pre.rows.every(e=>{
  const o=e.explanation.errData,t=z.b.items.get(o?.obj2);
  return e.errorType==='Clearance Error'&&o?.obj1Type==='Copper Region(Filled)'&&fills.has(o.obj1)&&
   t&&ids.has(t.id)&&(signals||t.id===plan.ids[1])&&(t.via?['Hole','Via'].includes(o.obj2Type):o.obj2Type==='Track')&&
   eq(e.objs,[o.obj1,o.obj2])&&o.obj2Suffix?.startsWith('('+t.net+'):');
 }),'旧铜区与新增图元以外的冲突');
 const old=a.audit.geo,next=z.audit.geo;
 for(const k of ['format','problems','diskOnly','components'])check(eq(old[k],next[k]),'意外变化 '+k);
 const additions=plan.ids.map(id=>z.b.items.get(id));
 check(ids.size===plan.ids.length&&additions.every(t=>t&&nets.includes(t.net)&&!a.b.items.has(t.id)),'新增图元或网络不符');
 const addedVias=additions.filter(t=>t.via).length,addedLines=ids.size-addedVias;
 check(addedLines>0&&(signals||addedVias===1&&addedLines===1&&additions[1].via)&&
  eq(old.lines,next.lines.filter(t=>!ids.has(t[0])))&&next.lines.length===old.lines.length+addedLines&&
  additions.every(t=>t.via||next.lines.some(l=>l[0]===t.id))&&z.b.shapes.length===a.b.shapes.length+ids.size,
  '原线被改动或新图元缺失');
 const left=a.audit.details,right=z.audit.details;
 for(const k of ['embedded','onPad','offsets','aliases','mounts','through','pads','probeRows','viaFindings'])
  check(eq(left[k],right[k]),'钻孔或飞针差异 '+k);
 check(!z.audit.definitions&&right.total===left.total+addedVias&&right.boardVias===left.boardVias+addedVias&&
  z.plots.layers===a.plots.layers&&z.plots.viaFlashes===a.plots.viaFlashes+addedVias*a.plots.layers,'新增孔或光绘数目不符');
 const vias=hostVias(z.b,last,right,new Set(nets));
 let details;
 if(signals){
  const routes=request.routes.map(t=>{
   const path=topology(z.b,t.net);
   const kept=new Set((t.preserved??[]).map(v=>v.id));
   for(const id of kept){
    const old=a.b.items.get(id),now=z.b.items.get(id);
    check(old&&now&&old.net===t.net&&!ids.has(id)&&a.b.rows[old.index]===z.b.rows[now.index],
     '原有出线、过孔或锁定属性被修改 '+t.net);
   }
   check(!path.ends.length&&path.parts===1&&eq(path.pads.map(p=>({label:p.label,center:p.center})),t.pads)&&
    path.tracks.length===t.after.length+kept.size&&path.tracks.every(v=>ids.has(v.id)||kept.has(v.id)),'自动布线未连接全部焊盘 '+t.net);
   const length=path.tracks.reduce((s,t)=>s+distance(t.a,t.b),0);
   check(Math.abs(length-(t.keptMil??0)-t.newMil)<.001,'保留线长与新增线长不一致');
   const width=t.spec.width,minimum=request.minimums?.find(([net])=>net===t.net)?.[1];
   const lines=path.tracks.filter(v=>!v.via&&ids.has(v.id));
   if(t.cuts){
    const actual=additions.filter(q=>q.net===t.net);
    check(request.engine==='jhh-multi-v2'&&t.cuts.length&&actual.length===lines.length&&
     eq(t.widths,actual.map(q=>q.r*2))&&eq(t.widths,t.cuts.flatMap(c=>Array(c.count).fill(c.width))),
     '重开后补线线宽与保留线头不符 '+t.net);
   }else check(lines.length&&lines.every(v=>v.r*2===width)&&(!request.minimums||width>=minimum),'重开后的新增线宽不符 '+t.net);
   return {net:t.net,pads:t.pads.length,newMil:t.newMil,vias:path.tracks.filter(v=>v.via).length,
    ...(t.cuts?{widths:[...new Set(t.widths)],breaks:t.cuts.length,islands:t.islands}:{}),
    ...(request.minimums?{width,minimum}:{}),
    ...(kept.size?{keptMil:t.keptMil,totalMil:round(length)}:{})};
  });
  const {width,diameter,hole}=request.routes[0].spec;
  details={items:nets,routes,addedLines,addedVias,width,diameter,hole};
  if(routes.some(t=>t.breaks)){
   details.widths=[...new Set(additions.filter(t=>!t.via).map(t=>t.r*2))].sort((a,b)=>a-b);
   delete details.width;
   details.breaks=routes.reduce((n,r)=>n+(r.breaks??0),0);
   details.islands=routes.reduce((n,r)=>n+(r.islands??0),0);
  }
  if(request.minimums){
   details.widths=[...new Set(routes.map(t=>t.width))].sort((a,b)=>b-a);
   if(details.widths.length>1)delete details.width;
  }
  const held=request.routes.flatMap(t=>t.preserved??[]);
  if(held.length){
   const keptVias=held.filter(t=>t.shape[0]==='via').length;
   details.retained={lines:held.length-keptVias,vias:keptVias,locked:held.filter(t=>t.locked).length,
    ends:request.routes.flatMap(t=>t.ports??[]).filter(t=>t.kind==='end').length};
  }
 }else{
  const connected=z.regions.get(2).find(r=>r.vias.some(v=>v.id===plan.ids[1]));
  check(connected?.net===request.net&&request.witnesses.every(id=>connected.vias.some(v=>v.id===id)),
   '新增孔未落入预期底层地铜区');
  details={items:[request.net,request.land],branch:{from:request.from,to:request.to,hole:request.hole,diameter:request.diameter,width:request.width},
   lengthMil:request.lengthMil,targetVias:[request.witnesses.length,connected.vias.length]};
 }
 let protectedGroups=0;
 for(const [layer,regions] of a.regions)for(const region of regions)if(region.vias.length>1){
  check(z.regions.get(layer)?.some(r=>r.net===region.net&&region.vias.every(v=>r.vias.some(t=>t.id===v.id))),
   '其他铜区的同网过孔被分隔');
  protectedGroups++;
 }
 const changed=Object.keys(old.files).filter(k=>old.files[k]!==next.files[k]);
 const allowed=/^(?:Gerber_(?:TopLayer\.GTL|BottomLayer\.GBL|InnerLayer\d+\.G\d+|DrillDrawingLayer\.GDD)|Drill_PTH_Through(?:_Via)?\.DRL)$/;
 const probe=d=>camFiles(d.cam,d.net.value.target).get('FlyingProbeTesting.json');
 compareProbe(probe(data),probe(last),[a.audit.status.rats.length,end.rats.length]);
 check(eq(Object.keys(old.files).sort(),Object.keys(next.files).sort())&&changed.every(k=>k==='FlyingProbeTesting.json'||allowed.test(k))&&
  ['Drill_PTH_Through.DRL','Drill_PTH_Through_Via.DRL'].every(k=>changed.includes(k)===(addedVias>0)),'制版文件差异超出预期');
 const verified={status:'HOLD',source:a.b.digest,candidate:sha(candidate),hash:z.b.digest,...details,protectedGroups,
  drills:[left.total,right.total],vias,flashes:z.plots.viaFlashes,layers:z.plots.layers,tracks:[a.plots.tracks,z.plots.tracks],
  drc:[a.audit.status.rows.length,pre.rows.length,post.rows.length,end.rows.length],ratlines:[a.audit.status.rats.length,0,0,0],
  repoured:cache.report.changed,outlines:cache.report.outlines,pins:after.summary.pins,format:right.format,
  changedFiles:changed,diskOnly:next.diskOnly.length,probeRows:right.probeRows,
  warning:signals?'只核对了新增信号布线、全板连通与制版几何。请复核线宽、回流、串扰、时序、工艺及原有格式问题。':'只验证新增支线、孔和地网连接。请复核回流、电流、噪声、孔工艺和原有格式问题。'};
 return {verified,after,audit:right,review:z};
}
