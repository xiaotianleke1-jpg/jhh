import {readFileSync} from 'node:fs';
// Relocate an isolated via at a pad. Preserve the far junction and original
// dimensions, try 45-degree breakouts on both layers, and reject branch edits.
import {isDeepStrictEqual as eq} from 'node:util';
import {parseBoard,sha,topology,lineDistance,protectedRoute} from './copper.mjs';
import {hit,separation} from './features.mjs';
import {drillAudit} from './drill-audit.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const dist=(p,q)=>Math.hypot(...sub(p,q));
const sub=([x,y],[u,v])=>[x-u,y-v];
const dot=([x,y],[u,v])=>x*u+y*v;
const round=n=>+n.toFixed(4);
const near=(p,q)=>dist(p,q)<.0002;
const free=t=>!t.value.partitionId&&!t.value.groupId&&t.value.locked===false;
const segment=(a,b,w,layer,net)=>({a,b,r:w/2,layer,net,via:false});
const gap=(a,b)=>lineDistance(a.a,a.b,b.a,b.b)-a.r-b.r;
const sum=ts=>ts.reduce((n,t)=>n+dist(t.a,t.b),0);
const rules={clearanceMil:8,keepoutMarginMil:12,edgeMarginMil:12,protectNets:[]};
const head=l=>JSON.parse(l.slice(0,l.indexOf('||')));
const body=l=>JSON.parse(l.slice(l.indexOf('||')+2).trim().replace(/\|$/,'')||'null');
const connected=(b,n)=>{
 const t=topology(b,n);
 return t.parts===1&&!t.ends.length&&t.pads.length>=2;
};
export function doglegs(p,q){
 const [x,y]=sub(q,p),m=Math.min(Math.abs(x),Math.abs(y)),d=[Math.sign(x)*m,Math.sign(y)*m];
 const lines=m<.0001||Math.abs(Math.abs(x)-Math.abs(y))<.0002?[[p,q]]:
  [[p,p.map((v,i)=>round(v+d[i])),q],[p,q.map((v,i)=>round(v-d[i])),q]];
 return lines.filter(l=>l.every((v,i)=>!i||dist(v,l[i-1])>=3));
}
const copper=(t,f)=>hit(t,f,rules,lineDistance,true);
function safe(t,zone,exempt,land){
 for(const f of zone.features){
  if(f===land){
   if(t.via&&separation(t,f,lineDistance)<2) return false;
   continue;
  }
  if(copper(t,f)!==undefined)return false;
 }
 for(const l of zone.shapes){
  if(!t.via&&!l.via&&t.layer!==l.layer)continue;
  if(exempt===l)continue;
  if(gap(t,l)<rules.clearanceMil)return false;
 }
 return true;
}
function positions(center,old,far){
 const points=new Map();
 const add=p=>{const q=p.map(round);if(dist(q,old)<=62&&dist(q,old)>2)points.set(q.join(','),q)};
 for(const pivot of [center,old,far]){
  for(const x of [-1,0,1])for(const y of [-1,0,1])if(x||y){
   const offset=pivot===far?Math.max(0,Math.max(...sub(old,pivot).map(Math.abs))-64):0;
   for(let i=2;i<=(pivot===far?130:68);i+=2)add([pivot[0]+x*(offset+i),pivot[1]+y*(offset+i)]);
  }
 }
 return [...points.values()].sort((p,q)=>dist(p,old)-dist(q,old));
}
function identify(b,j,host,planes){
 const v=b.items.get(j.id),pad=b.features.find(f=>f.label===j.land),net=j.net;
 check(!planes.has(net),'涉及铺铜网络，保留原位');
 const n=b.nets.get(net);
 check(n&&!n.differentialName&&!n.equalLengthGroupName&&!b.specialNets.has(net)&&
  v?.via&&free(v)&&v.net===net&&!v.value.ruleName&&!v.value.unusedInnerLayers?.length&&
  v.value.viaType==='NORMAL'&&!protectedRoute(b,v,rules)&&!b.lockedLayers.has(1),'受保护的过孔、层或网络');
 check(pad?.kind==='PAD'&&pad.mapped&&pad.net===net&&pad.layer===1&&pad.componentId&&
  host.some(c=>c.id===pad.componentId&&!c.locked)&&connected(b,net),'焊盘或原有连通性不明确');
 const touching=b.shapes.filter(l=>l!==v&&gap(v,l)<.001);
 const bottom=touching.filter(l=>l.layer!==1),top=touching.filter(l=>l.layer===1);
 check(bottom.length===1&&top.length<=1&&touching.every(t=>!t.via&&free(t)&&!protectedRoute(b,t,rules)&&
  t.net===net&&t.type==='LINE'&&2*t.r>=5&&!t.value.ruleName),'存在分支、锁定或特殊走线');
 const l=bottom[0],w=l.r*2;
 const [end,far]=[l.a,l.b].sort((p,q)=>dist(p,v.a)-dist(q,v.a));
 check(dist(end,v.a)<=v.r+.0002&&dist(far,v.a)>v.r+l.r&&dist(far,v.a)<280,'过孔落在线中或固定端太近');
 const next=b.shapes.filter(t=>t!==l&&t!==v&&(t.via||t.layer===l.layer)&&gap(l,t)<.001);
 const joint=next[0];
 check(next.length===1&&!joint.via&&joint.net===net&&(near(joint.a,far)||near(joint.b,far)),'固定端不唯一或涉及分支');
 const tail=near(joint.a,far)?joint.b:joint.a;
 check(!b.features.some(f=>f!==pad&&(separation(v,f,lineDistance)<=0||
  (f.layer===null||f.layer===l.layer)&&separation(l,f,lineDistance)<=0)&&['PAD','FP_VIA'].includes(f.kind)),'接触其他焊盘');
 let start=pad.center.map(round);
 if(top.length){
  const t=top[0];
  check(t.r===l.r&&(near(t.a,v.a)||near(t.b,v.a))&&dist(t.a,t.b)<30,'顶层接线不明确');
  start=near(t.a,v.a)?t.b:t.a;
  check(separation(segment(start,start,0,1,net),pad,lineDistance)<-.1&&
   !b.shapes.some(o=>o!==v&&o!==t&&(o.via||o.layer===1)&&gap(t,o)<.001),'顶层接线有其他连接');
 }
 return {j,v,pad,l,top:top[0],w,far,joint,tail,start,net};
}
function solve(b,g){
 const {v,pad,l,top,w,far,joint,tail,start,net}=g;
 const size=dist(far,v.a)+110;
 const zone={shapes:b.shapes.filter(t=>t!==l&&t!==v&&t!==top&&
   Math.min(t.a[0],t.b[0])-t.r<=v.a[0]+size&&Math.max(t.a[0],t.b[0])+t.r>=v.a[0]-size&&
   Math.min(t.a[1],t.b[1])-t.r<=v.a[1]+size&&Math.max(t.a[1],t.b[1])+t.r>=v.a[1]-size),
  features:b.features.filter(f=>f.kind==='OUTLINE'||f.left<=v.a[0]+size&&f.right>=v.a[0]-size&&f.low<=v.a[1]+size&&f.high>=v.a[1]-size)};
 let best;
 const before=sum([l,...(top?[top]:[])]);
 for(const p of positions(start,v.a,far)){
  const travel=dist(p,v.a);
  if(best&&travel>=best.score)break;
  const moved={...v,a:p,b:p};
  if(!safe(moved,zone,null,pad))continue;
  const paths=(a,q,layer)=>doglegs(a,q).map(path=>path.slice(1).map((u,i)=>segment(path[i],u,w,layer,net)));
  const fronts=paths(start,p,1).filter(path=>path.every(t=>safe(t,zone,null,pad)));
  if(!fronts.length)continue;
  for(const back of paths(p,far,l.layer)){
   const dir=sub(back.at(-1).a,far),other=sub(tail,far);
   if(dot(dir,other)>.0001*dist(dir,[0,0])*dist(other,[0,0])||
    !back.every(t=>safe(t,zone,t===back.at(-1)?joint:null,null)))continue;
   for(const front of fronts){
    const length=sum(front)+sum(back),delta=length-before;
    if(delta>95)continue;
    const score=travel+Math.abs(delta)*.35+(front.length+back.length-2)*6;
    if(!best||score<best.score)best={score,p,front,back,delta,travel};
   }
  }
 }
 check(best,'局部空间或折角不满足试布条件');
 return best;
}
export function viaOptions(src,data,sch){
 const a=drillAudit(src,data,sch),b=parseBoard(src);
 check(!a.groups.length&&!b.arcs.length&&!b.guards.length&&!b.unsupported.length&&!b.guardFailures.length&&
  a.onPad.length,'需先核实孔形，且只支持完整直线板图');
 const blank=b.rows.filter(l=>l.trim()&&l.trimEnd().endsWith('|||')).map(head);
 check(blank.length===b.deleted&&blank.every(h=>['VIA','LINE'].includes(h.type)&&!b.items.has(h.id)),'存在未确认的历史图元');
 const planes=new Set(b.rows.filter(l=>l.startsWith('{"type":"POUR"')).map(l=>body(l).netName));
 const jobs=[],blocked=[];
 for(const j of a.onPad){
  try{
   const g=identify(b,j,data.pads.value.components,planes),choice=solve(b,g);
   jobs.push({...g,...choice});
  }catch(e){blocked.push({land:j.land,net:j.net,reason:e.message})}
 }
 return {jobs,blocked,a,b};
}
function view(g){
 const {v,pad,j,top,l,p,front,back,delta,travel}=g;
 return {land:j.land,net:j.net,id:v.id,from:v.a,to:p,diameter:2*v.r,hole:v.value.holeDiameter,
  clearance:round(separation({...v,a:p,b:p,r:j.diameter/2},pad,lineDistance)),
  before:[l,...(top?[top]:[])].map(t=>[t.id,t.layer,t.a,t.b]),
  after:[...front,...back].map(t=>[t.layer,t.a,t.b]),width:2*l.r,delta:round(delta),travel:round(travel)};
}
export function moveRequest(opts,sch){
 return {action:'move-vias',sha256:opts.b.digest,schematicHash:sch.digest,moves:opts.jobs.map(view)};
}
export function pickMoves(expected,request){
 check(Array.isArray(request?.moves)&&request.moves.length>=1&&request.moves.length<=24,'请选择一至二十四个孔位');
 const ids=new Set(request.moves.map(g=>g.id));
 const subset=expected.moves.filter(m=>ids.has(m.id));
 check(eq(request,{...expected,moves:subset}),'孔位、路径、顺序或工程有变化，请重新复核');
 return ids;
}
const patchLine=(t,old)=>({...old,netName:t.net,layerId:t.layer,startX:t.a[0],startY:t.a[1],
 endX:t.b[0],endY:t.b[1],width:2*t.r});
export function planMoves(src,data,sch,request){
 const opts=viaOptions(src,data,sch),{b,a}=opts;
 const ids=pickMoves(moveRequest(opts,sch),request);
 const jobs=opts.jobs.filter(g=>ids.has(g.v.id));
 const changed=new Set(),added=[],rows=b.rows.slice(),created=[],newCopper=[];
 let ticket=0;
 const cr=rows[b.routeIndex].endsWith('\r')?'\r':'';
 for(const l of rows)if(l.trim())ticket=Math.max(ticket,head(l).ticket||0);
 check(Number.isSafeInteger(ticket)&&ticket<2**31-100,'无法分配图元序号');
 const replace=(t,v)=>{
  check(!changed.has(t.id),'走线被重复选中');
  const l=rows[t.index];changed.add(t.id);
  rows[t.index]=l.slice(0,l.indexOf('||')+2)+JSON.stringify(v)+(l.trimEnd().endsWith('|')?'|':'')+(l.endsWith('\r')?'\r':'');
 };
 for(const g of jobs){
  const {p,v,l,top,front,back}=g;
  const now=[{...v,a:p,b:p},...front,...back];
  for(const q of now)for(const t of newCopper)if(q.via||t.via||q.layer===t.layer)
   check(gap(q,t)>=rules.clearanceMil,'所选方案之间存在冲突，请分批处理');
  newCopper.push(...now);
  replace(v,{...v.value,centerX:p[0],centerY:p[1]});
  replace(l,patchLine(back.at(-1),l.value));
  if(top)replace(top,patchLine(front[0],top.value));
  for(const t of [...front.slice(top?1:0),...back.slice(0,-1)]){
   const id=sha([b.digest,v.id,t.layer,...t.a,...t.b].join('/')).slice(0,16);
   check(!src.includes(id)&&!created.includes(id),'新走线编号冲突');
   const h={type:'LINE',ticket:++ticket,id};
   created.push(id);
   added.push(JSON.stringify(h)+'||'+JSON.stringify(patchLine(t,{partitionId:'',groupId:0,locked:false,zIndex:-1}))+'|'+cr);
  }
 }
 // The last record can have no trailing pipe. Preserve the host's EOF
 // convention or the editor can silently discard a newly appended trace.
 rows.splice(b.routeIndex,0,...added);
 const candidate=rows.join('\n'),next=parseBoard(candidate);
 check(eq(b.features,next.features)&&eq(b.layers,next.layers)&&eq(b.nets,next.nets)&&b.deleted===next.deleted&&
  next.shapes.length===b.shapes.length+created.length&&created.every(k=>next.items.get(k)?.type==='LINE')&&
  jobs.every(g=>connected(next,g.net)),'移孔后网络、焊盘或图元完整性不符');
 return {candidate,jobs,a,created,changed:[...changed]};
}
export function movePage(opts,sch){
 const request=moveRequest(opts,sch),{b,a}=opts;
 const diagrams=opts.jobs.map(g=>{
  const {v,l,p,pad,top,far}=g,center=v.a;
  const around=(a,c,r=0)=>Math.min(a[0],c[0])-r<center[0]+115&&Math.max(a[0],c[0])+r>center[0]-115&&
   Math.min(a[1],c[1])-r<center[1]+115&&Math.max(a[1],c[1])+r>center[1]-115;
  const pads=b.features.filter(f=>f.kind==='PAD'&&around(f.center,f.center,80)).map(f=>({
   label:f.label,vertices:f.vertices,a:f.a,b:f.b,r:f.r,center:f.center,active:f===pad}));
  const tracks=b.shapes.filter(t=>t!==v&&t!==l&&t!==top&&(t.via||[1,l.layer].includes(t.layer))&&around(t.a,t.b,t.r))
   .map(t=>[t.via?'via':t.layer,t.a,t.b,t.r*2]);
  return {pads,tracks,anchor:far,center,layer:l.layer};
 });
 const payload=JSON.stringify({request,diagrams,blocked:opts.blocked,original:a.onPad.length}).replaceAll('<','\\u003c');
 return readFileSync(new URL('./via-move.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
