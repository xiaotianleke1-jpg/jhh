// Recover one displaced top-side IC from native airwires and existing copper.
// No reference design, placement library or previous board revision is read.
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as eq} from 'node:util';
import {parseBoard,lineDistance,sha} from './copper.mjs';
import {separation} from './features.mjs';
import {displacedEvidence,holeMargin} from './drill-audit.mjs';
import {hostVias} from './via-verify.mjs';
import {reviewCopper} from './plane.mjs';
import {isolatePours} from './pair-pours.mjs';
import {inspected} from './legacy.mjs';
import {schematicCheck} from './schematic.mjs';

const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const round=x=>+x.toFixed(4);
const xy=p=>[p.x,p.y];
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
const sub=(p,q)=>p.map((x,i)=>x-q[i]);
const add=(p,q)=>p.map((x,i)=>round(x+q[i]));
const rot=([x,y],deg)=>({0:[x,y],90:[-y,x],180:[-x,-y],270:[y,-x]})[deg];
const move=(p,m)=>add(rot(sub(p,m.from),m.turn),m.to);
const nativeId=p=>p.id.replace('/','');
export function quarterAngle(value){
 const axis=Math.round(value/90)*90;
 check(Number.isFinite(value)&&Math.abs(value-axis)<1e-9,'非正交旋转角');
 return ((axis%360)+360)%360;
}
const median=xs=>{
 const a=xs.toSorted((x,y)=>x-y),n=a.length;
 return round((a[(n-1)>>1]+a[n>>1])/2);
};
function spread(points){
 const a=points[0],b=points.toSorted((p,q)=>dist(a,q)-dist(a,p))[0];
 return points.some(c=>Math.abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]))>1);
}

// Estimate translation independently for each quarter turn. A cloud of
// rounded endpoints needs support from precise, non-collinear anchors too.
export function fitChip(from,angle,anchors){
 const n=anchors.length;
 check([0,90,180,270].includes(angle)&&from.length===2&&from.every(Number.isFinite),'芯片方向或位置无效');
 check(n>=6&&n<=512&&new Set(anchors.map(t=>t.net)).size===n&&new Set(anchors.map(t=>t.label)).size===n&&
  anchors.every(t=>t.net&&t.label&&t.at.length===2&&t.end.length===2&&[...t.at,...t.end].every(Number.isFinite)),'需要至少六个独立网络的芯片引脚和线头');
 // Equal-scoring rejected orientations must not depend on the host's row order.
 anchors=anchors.toSorted((a,b)=>a.line===b.line?(a.label<b.label?-1:1):a.line<b.line?-1:1);
 const attempts=[0,90,180,270].map(turn=>{
  const votes=anchors.map(a=>sub(a.end,rot(sub(a.at,from),turn)).map(round));
  let best={turn,count:0,precise:0};
  for(const seed of votes){
   const tight=votes.filter(v=>dist(v,seed)<=.0003);
   const to=[0,1].map(k=>median(tight.map(p=>p[k])));
   const inliers=votes.map((v,i)=>({i,d:dist(v,to)})).filter(t=>t.d<=.08);
   const support=inliers.filter(t=>t.d<=.0003);
   const count=inliers.length,precise=support.length;
   if(count>best.count||count===best.count&&precise>best.precise){
    best={turn,count,precise,to,wide:spread(support.map(t=>anchors[t.i].at)),
     worst:round(Math.max(...inliers.map(t=>t.d)))};
   }
  }
  return {...best,angle:(angle+turn)%360};
 });
 const [best,next]=attempts.toSorted((a,b)=>b.count-a.count||b.precise-a.precise);
 check(best.count>=Math.max(6,Math.ceil(.75*n))&&best.precise>=3&&best.wide&&best.count-next.count>=3,
  '线头位置不集中、精确锚点共线或方向不唯一');
 const {turn,to}=best;
 check(turn||dist(from,to)>.1,'未发现明确平移或旋转');
 return {from,to,angle,turn,target:best.angle,attempts};
}

function owner(status,parts){
 const suspect=parts.filter(c=>{
  const ids=new Set(c.pads.map(p=>p.id));
  return status.rats.every(r=>ids.has(r.startId)||ids.has(r.endId))&&
   status.rows.filter(e=>e.errorType==='Connection Error'&&e.errorObjType==='SMD Pad'&&ids.has(e.objs?.[0])).length>=6;
 });
 check(suspect.length===1,'全部飞线未指向唯一的多引脚器件');
 const [c]=suspect;
 check(!c.locked&&c.layer===1&&c.pads.length<=512&&
  c.pads.every(p=>p.parent===c.id&&p.layer===1&&p.hole===null&&p.pad[0]==='RECT')&&
  new Set(c.pads.map(p=>p.num)).size===c.pads.length,'仅支持未锁定、无孔、独立编号的顶层矩形贴片焊盘');
 return c;
}

function evidence(b,a,c){
 const {geo,status}=a;
 const lands=b.features.filter(p=>p.componentId===c.id);
 const map=new Map(lands.map(p=>[nativeId(p),p]));
 const all=new Map(b.features.filter(p=>p.kind==='PAD').map(p=>[nativeId(p),p]));
 const lines=new Set(geo.lines.map(t=>t[0]));
 const counts=Object.groupBy(lands,p=>p.net);
 const nets=new Set(lands.map(p=>p.net).filter(Boolean));
 check(lands.length===c.pads.length&&lands.every(p=>p.kind==='PAD'&&p.layer===1&&p.mapped&&p.vertices?.length===4)&&
  c.pads.every(t=>map.get(t.id)?.net===t.net&&map.get(t.id).pinNumber===t.num),'芯片与物理引脚映射不符');
 const open=new Set(),conflicts=[];
 for(const e of status.rows){
  const q=e.explanation?.errData;
  if(e.errorType==='Connection Error'){
   const obj=all.get(q?.obj1)??b.items.get(q?.obj1);
   check(q?.errorType==='No Connection'&&obj&&nets.has(e.net)&&obj.net===e.net&&e.net===q.net&&
    (all.has(q.obj1)?(obj.layer===null?'TH Pad':'SMD Pad'):obj.via?'Via':'Track')===q.obj1Type&&
    eq(e.objs,[q.obj1])&&q.obj1Type===e.errorObjType&&!open.has(q.obj1),'断路来源不明或重复');
   open.add(q.obj1);
  }else{
   check(e.errorType==='Clearance Error'&&q?.errorType==='Safe Spacing'&&eq(e.objs,[q.obj1,q.obj2])&&
    [1,2].some(i=>q['obj'+i+'Type']==='SMD Pad'&&map.has(q['obj'+i])),'存在芯片以外的间距错误或未支持的告警');
   conflicts.push({type:e.errorObjType,ids:e.objs});
  }
 }
 const anchors=[],used=new Set();
 for(const r of status.rats){
  const {startId:s,endId:t,net}=r;
  check(nets.has(net)&&!r.locked&&s!==t&&(map.has(s)||map.has(t))&&
   Math.abs(dist(xy(r.start),xy(r.end))-r.length)<.001,'无关飞线、长度或锁定状态异常');
  for(const [id,point] of [[s,r.start],[t,r.end]]){
   const pad=all.get(id),wire=b.items.get(id);
   check(pad?pad.net===net&&dist(pad.center,xy(point))<.0001:
    wire?.net===net&&(wire.via||lines.has(id))&&Math.min(dist(wire.a,xy(point)),dist(wire.b,xy(point)))<.0001,
    '飞线与原生铜图元端点不一致 '+net);
  }
  if(counts[net].length!==1)continue;
  const [land,other,end]=map.has(s)?[map.get(s),t,xy(r.end)]:[map.get(t),s,xy(r.start)];
  if(!lines.has(other)||b.items.get(other).layer!==1)continue;
  check(!used.has(net)&&open.has(nativeId(land)),'重复锚点或缺少断路证据 '+net);
  anchors.push({label:land.label,net,at:land.center.map(round),end:end.map(round),line:other});
  used.add(net);
 }
 anchors.sort((a,b)=>a.line<b.line?-1:1);
 return {anchors,lands,open,conflicts};
}

// Rotate the component and its own positioned attributes about its origin.
// Text on the opposite silk layer remains on that layer. Library records,
// traces, pad nets and all other components are immutable.
export function relocateChip(b,m){
 let found=false,ref=false;
 const edited=[];
 const candidate=b.rows.map(line=>{
  if(!line.trim())return line;
  const sep=line.indexOf('||'),h=JSON.parse(line.slice(0,sep));
  const v=JSON.parse(line.slice(sep+2).trim().replace(/\|$/,'')||'null');
  if(!v)return line;
  const part=h.type==='COMPONENT';
  if((part?h.id:v.parentId)!==m.id)return line;
  check(!v.partitionId&&!v.groupId&&!v.groupID&&v.locked===false&&!b.lockedLayers.has(v.layerId),
   '器件、层或子对象有分区、编组或锁定');
  if(part){
   check(!found&&quarterAngle(v.angle)===m.angle&&v.layerId===1&&dist(xy(v),m.from)<1e-6&&!v.pinSwap&&
    !v.attrs?.['Group ID']&&!v.attrs?.['Reuse Block'],'器件身份、方向、分组或坐标发生变化');
   found=true;
  }else{
   check(h.type==='ATTR'&&[3,4].includes(v.layerId),'器件含未支持子对象');
   if(v.key==='Designator'){
    check(!ref&&v.value===m.ref,'位号不符或重复');ref=true;
   }
   if(v.x===null&&v.y===null&&!v.valueVisible&&!v.keyVisible)return line;
  }
  check([v.x,v.y,v.angle].every(Number.isFinite),'器件或属性坐标和角度不明');
  const [x,y]=move(xy(v),m),angle=quarterAngle(v.angle+m.turn);
  edited.push({id:h.id,layer:v.layerId,field:part?'COMPONENT':v.key,from:xy(v),to:[x,y],angle});
  return line.slice(0,sep+2)+JSON.stringify({...v,x,y,angle})+(line.trimEnd().endsWith('|')?'|':'')+(line.endsWith('\r')?'\r':'');
 }).join('\n');
 check(found&&ref,'器件或位号缺失');
 return {edited,candidate};
}

function checkCopper(b,next,c,fit,open,anchors){
 const old=b.features.filter(p=>p.componentId===c.id);
 const lands=next.features.filter(p=>p.componentId===c.id);
 const fixed=f=>f.componentId!==c.id;
 check(eq(b.shapes,next.shapes)&&eq(b.features.filter(fixed),next.features.filter(fixed))&&
  eq(b.nets,next.nets)&&old.length===lands.length,'移动影响了其他焊盘、网络、走线或过孔');
 const outlines=next.features.filter(f=>f.kind==='OUTLINE');
 check(outlines.length===1&&outlines[0].vertices,'需要单一多边形板框');
 const other=next.features.filter(f=>fixed(f)&&(f.layer===1||f.layer===null||f.kind==='OUTLINE'));
 const shapes=next.shapes.filter(t=>t.layer===1||t.via);
 const ports=lands.map((p,i)=>{
  const q=old[i],id=nativeId(p),anchor=anchors.find(a=>a.label===p.label);
  check(q.id===p.id&&p.net===q.net&&dist(move(q.center,fit),p.center)<1e-6&&
   q.vertices.every(v=>p.vertices.some(w=>dist(move(v,fit),w)<1e-6)),'焊盘几何未同步变换 '+p.label);
  for(const f of other){
   if(f.kind==='OUTLINE'){
    check(p.vertices.every((a,i)=>separation({a,b:p.vertices[(i+1)%4],r:0},f,lineDistance)>0),'候选越过板边');
   }else if(f.kind==='KEEP_OUT'||f.kind==='PAD'||f.kind==='FP_VIA'){
    check(p.right<f.left||p.left>f.right||p.high<f.low||p.low>f.high,'候选接触其他焊盘或禁布区 '+p.label);
   }
  }
  const touching=[],holes=[];
  const land={kind:'RECT',angle:0,xy:p.center,width:p.right-p.left,height:p.high-p.low,label:p.label};
  for(const t of shapes){
   if(t.left>p.right||t.right<p.left||t.low>p.high||t.high<p.low)continue;
   const gap=separation(t,p,lineDistance);
   if(gap>1e-7)continue;
   check(p.net&&t.net===p.net,'候选接触异网铜 '+p.label);
   if(gap<-.001)touching.push(t.id);
   if(t.via){
    const diameter=t.value.holeDiameter,margin=holeMargin(land,t.a,diameter);
    if(margin>=-diameter-.001)holes.push({id:t.id,diameter,marginMil:+margin.toFixed(5)});
   }
  }
  check(!open.has(id)||touching.length,'恢复后仍找不到同网铜接触 '+p.label);
  const residual=anchor?round(dist(p.center,anchor.end)):null;
  if(anchor&&residual<=.08)check(touching.includes(anchor.line),'线头未进入预期焊盘 '+p.label);
  return {label:p.label,net:p.net,at:q.center.map(round),to:p.center.map(round),open:open.has(id),touching,holes,
   residual,oldBox:[q.left,q.low,q.right,q.high].map(round),box:[p.left,p.low,p.right,p.high].map(round)};
 });
 return ports;
}
export function chipPlan(src,data,sch,approval){
 const b=parseBoard(src),status=inspected(data.drc,data.net.value.target);
 check(status.rats.length>=6&&status.rats.length<=512&&!b.arcs.length&&!b.unsupported.length&&
  !b.ignored.length&&!b.guards.length&&!b.guardFailures.length&&!b.lockedLayers.has(1),'缺少完整的芯片断路证据或图元未覆盖');
 const c=owner(status,data.pads.value.components),a=displacedEvidence(src,data,sch,c.id);
 const witness=data.bus?.value?.lengths?.map(t=>t.net);
 check(witness?.length&&witness.every(n=>b.nets.has(n))&&!a.scan.summary.pinErrors,'原生过孔或引脚检查不完整');
 const {board,omitted}=chipLengths(b,a.geo);
 hostVias(board,data,a.details,new Set(witness));
 const {anchors,open,conflicts}=evidence(b,a,c);
 const fit=fitChip(xy(c),quarterAngle(c.angle),anchors);
 const pose={id:c.id,ref:c.ref,...fit};
 const {candidate,edited}=relocateChip(b,pose);
 const next=parseBoard(candidate),ports=checkCopper(b,next,c,fit,open,anchors);
 const request={action:'restore-chip',sha256:b.digest,schematicHash:sch.digest,pose,anchors,edited,
  crossed:a.crossed,contacts:ports.map(t=>[t.label,t.touching]),candidate:next.digest};
 if(approval)check(eq(request,approval),'引脚、角度、位号、位置或铜接触与复核请求不符');
 const boxes=ports.flatMap(t=>[t.oldBox,t.box]);
 const min=i=>Math.min(...boxes.map(p=>p[i]))-55,max=i=>Math.max(...boxes.map(p=>p[i]))+55;
 const box=[min(0),min(1),max(2),max(3)].map(round);
 const copper=b.shapes.filter(t=>(t.via||t.layer===1)&&
  t.right>=box[0]&&t.left<=box[2]&&t.high>=box[1]&&t.low<=box[3]).map(t=>({
   id:t.id,a:t.a,b:t.b,net:t.net,r:t.r,hole:t.via?t.value.holeDiameter:0}));
 const view={ports,copper,box,drc:status.rows.length,ratlines:status.rats.length,clearance:conflicts.length,
  broken:status.rows.length-conflicts.length,formats:a.geo.format,diskOnly:a.geo.diskOnly.length,omitted};
 return {request,view,candidate,a};
}
const strip=({projectId,...rest})=>rest;
// captureGeometry already proves identity and dimensions for every line the
// host enumerates. Keep unmatched tiny records in the PCB and account for
// each one explicitly instead of increasing the native length tolerance.
export function chipLengths(b,geo){
 const shown=new Set(geo.lines.map(t=>t[0])),absent=new Set(geo.diskOnly);
 const listed=[],omitted=[];
 for(const t of b.shapes){
  if(t.via){listed.push(t);continue}
  if(shown.delete(t.id)){listed.push(t);continue}
  const mil=dist(t.a,t.b);
  check(mil<.1&&absent.delete(t.id),'未解释的线长差异 '+t.net);
  omitted.push({id:t.id,net:t.net,mil:round(mil)});
 }
 check(!shown.size&&!absent.size&&omitted.length===geo.diskOnly.length,'原生与文件线段清单不一致');
 return {board:{...b,shapes:listed},omitted};
}
function verifyMotion(a,z,m){
 const adjust=(r,i)=>{
  if(r.ref!==m.ref)return r;
  const pts=z.scan.rows[i]?.points;
  check(r.points.length===1&&pts?.length===1&&dist(move(r.points[0].xy,m),pts[0].xy)<1e-6,
   '重复、缺失或错位的芯片焊盘 '+r.label);
  return {...r,points:[{...r.points[0],xy:pts[0].xy}]};
 };
 check(eq(a.scan.rows.map(adjust),z.scan.rows),'引脚映射、网络或位置发生预期外变化');
 const after=z.geo.components.find(t=>t.id===m.id);
 const expected=a.geo.components.map(t=>{
  if(t.id!==m.id)return t;
  check(after&&quarterAngle(after.angle)===m.target&&after.pads.length===t.pads.length&&dist(xy(after),m.to)<1e-6,'器件位置或焊盘总数不符');
  const pads=t.pads.map((p,i)=>{
   const q=after.pads[i],target=move(xy(p),m);
   check(xy(q).every((n,k)=>Math.abs(n-target[k])<=.101)&&
    quarterAngle(p.angle+m.turn)===quarterAngle(q.angle),'原生焊盘位置或旋转不符 '+p.num);
   return {...p,x:q.x,y:q.y,angle:q.angle};
  });
  return {...t,pads,x:after.x,y:after.y,angle:after.angle};
 });
 check(eq(expected,z.geo.components),'其他器件、芯片属性或焊盘几何变化');
}
export function verifyChip(src,data,sch,request,saved,raw,isolated,last,reopened){
 const {a,candidate,view}=chipPlan(src,data,sch,request),m=request.pose;
 check(eq(reopened?.files,sch.files)&&reopened?.digest===sch.digest,'原理图文件发生变化');
 const cache=isolatePours(candidate,saved,raw,true,true);
 check(cache.candidate===isolated&&cache.report.changed>0,'重铺输出不符');
 const {target,before,after}=raw.value;
 const scan=schematicCheck(isolated,last,sch);
 check(target.uuid===parseBoard(src).uuid,'重铺板图身份不符');
 check(target.parentProjectUuid&&new Set([a.scan.project,scan.project,target.parentProjectUuid]).size===3,
  '需要独立的源板、重铺和重开工程');
 for(const step of [before,after]){
  const s=inspected({ok:true,value:{action:'inspect',target,before:step}},target);
  check(step.passed&&!s.rats.length&&!s.rows.length,'恢复后重铺前后仍有规则错误或飞线');
 }
 for(const k of ['pcb','schematic'])check(eq(strip(data.pair.value[k]),strip(last.pair.value[k])),'恢复改变了网表 '+k);
 const review=reviewCopper(isolated,last,sch),{audit:z,b}=review;
 check(!z.definitions&&last.drc.value.before.passed&&!z.status.rows.length&&!z.status.rats.length,'重开后仍有飞线、规则错误或异常孔');
 verifyMotion(a,{...z,scan},m);
 const old=a.geo,now=z.geo;
 for(const k of ['lines','diskOnly','format','problems'])check(eq(old[k],now[k]),'走线、格式或提示变化 '+k);
 const d=a.details,e=z.details;
 const withoutIC=q=>({...q,exposure:q.exposure.flashes,focus:q.focus.filter(p=>p.component!==m.id),
  onPad:q.onPad.filter(v=>!v.land.startsWith(m.ref+'.'))});
 check(eq(withoutIC(d),withoutIC(e)),'原有钻孔、飞针或其他孔盘接触变化');
 const {board,omitted}=chipLengths(b,now);
 const vias=hostVias(board,last,e,new Set(request.anchors.map(t=>t.net)));
 const changed=Object.keys(now.files).filter(k=>now.files[k]!==old.files[k]);
 const allowed=['Gerber_TopLayer.GTL','Gerber_TopSilkscreenLayer.GTO','Gerber_TopSolderMaskLayer.GTS',
  'Gerber_TopPasteMaskLayer.GTP','Gerber_DocumentLayer.GDL','FlyingProbeTesting.json'];
 if(request.edited.some(t=>t.layer===4))allowed.push('Gerber_BottomSilkscreenLayer.GBO');
 check(eq(Object.keys(now.files).sort(),Object.keys(old.files).sort())&&changed.every(k=>allowed.includes(k))&&
  changed.includes('Gerber_TopLayer.GTL')&&changed.includes('FlyingProbeTesting.json'),'制版变化超出器件移动的预期范围');
 const affected=e.onPad.filter(t=>t.land.startsWith(m.ref+'.'));
 const predicted=view.ports.flatMap(p=>p.holes.map(h=>({...h,land:p.label,net:p.net})));
 check(predicted.length===affected.length&&predicted.every(t=>affected.some(q=>q.id===t.id&&q.land===t.land&&
  q.net===t.net&&q.diameter===t.diameter&&Math.abs(q.marginMil-t.marginMil)<.0001&&
  (q.marginMil<0)===(t.marginMil<0))),'重开后孔盘位置或孔边余量与预测不符');
 const verified={status:'HOLD',source:request.sha256,hash:b.digest,candidate:sha(candidate),ref:m.ref,
  angle:[m.angle,m.target],center:[m.from,m.to],anchors:request.anchors.length,pads:view.ports.length,
  connected:view.ports.filter(t=>t.touching.length).length,rows:request.edited.length,format:now.format,
  vias,drills:e.total,pins:scan.summary.pins,lines:now.lines.length,diskOnly:now.diskOnly.length,omitted,
  ...(e.embedded.length?{retainedFootprintVias:e.embedded.length}:{}),
  drc:[view.drc,0,0,0],ratlines:[view.ratlines,0,0,0],crossed:[a.crossed.length,0],
  sameNetHoles:affected.length,edgeHoles:affected.filter(q=>q.marginMil<0).length,
  files:Object.keys(now.files).length,changed,probeRows:e.probeRows,
  poured:{changed:cache.report.changed,outlines:cache.report.outlines,hash:b.digest,drc:0,ratlines:0},
  warning:'仅核对封装、铜连接与制版几何。请复核芯片方向、装配空间、丝印、孔盘工艺及电气功能。'};
 return {verified,review,scan};
}
export function chipPage({request,view},verified){
 const payload=JSON.stringify({request,view,verified}).replaceAll('<','\\u003c');
 return readFileSync(new URL('./chip-recovery.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
