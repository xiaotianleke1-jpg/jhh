// Joint escape routing for protruding via drills and obstructing signal runs.
import {isDeepStrictEqual as eq} from 'node:util';
import {parseBoard,topology,lineDistance,protectedRoute,sha} from './copper.mjs';
import {hit,separation} from './features.mjs';
import {treeGrid} from './tree-grid.mjs';
import {channelGrid} from './bus-grid.mjs';
import {reviewCopper} from './plane.mjs';
import {verifyCopper} from './via-verify.mjs';
import {readFileSync} from 'node:fs';
import {doglegs} from './via-move.mjs';
import {boardRules} from './terminals.mjs';

const check=(ok,m)=>{if(!ok)throw Error(m)};
const round=x=>+x.toFixed(4),roundPoint=p=>p.map(round);
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const length=ts=>ts.reduce((s,t)=>s+dist(t.a,t.b),0);
const gap=(p,q)=>lineDistance(p.a,p.b,q.a,q.b)-p.r-q.r;
const sameLayer=(p,q)=>p.via||q.via||p.layer===q.layer;
const near=(a,b)=>dist(a,b)<.0002;
const line=(net,layer,width,a,b)=>({net,layer,a,b,r:width/2,via:false});
const limits={clearanceMil:6,edgeMarginMil:12,keepoutMarginMil:12,protectNets:[]};
const head=l=>JSON.parse(l.slice(0,l.indexOf('||')));
const body=l=>JSON.parse(l.slice(l.indexOf('||')+2).trim().replace(/\|$/,'')||'null');
const drill=t=>t.value.holeDiameter;
const around=(a,r)=>t=>t.left<=a[0]+r&&t.right>=a[0]-r&&t.low<=a[1]+r&&t.high>=a[1]-r;
const segment=(a,q,w,layer,net)=>doglegs(a,q).map(p=>p.slice(1).map((v,i)=>line(net,layer,w,p[i],v)));
const relocated=(v,p)=>({...v,a:p,b:p,left:p[0]-v.r,right:p[0]+v.r,low:p[1]-v.r,high:p[1]+v.r});
const touches=(a,b)=>sameLayer(a,b)&&gap(a,b)<.001;
function active(b,t){
 return t&&t.value.locked===false&&!t.value.groupId&&!t.value.partitionId&&!t.value.ruleName&&
  !protectedRoute(b,t,limits)&&(t.via?t.value.viaType==='NORMAL'&&!t.value.unusedInnerLayers?.length&&
  t.value.topSolderExpansion===null&&t.value.bottomSolderExpansion===null&&!t.value.propagationDelay:
  t.type==='LINE'&&t.r*2>=5&&t.r*2<=16);
}
function clears(a,p,allowed){
 if(p.kind==='PAD'&&p.net===a.net){
  if(!a.via&&allowed.has(p))return true;
  return !a.via&&p.layer!==null&&p.layer!==a.layer||separation(a,p,lineDistance)>=2;
 }
 return hit(a,p,limits,lineDistance,true)===undefined;
}
export function conflict(a,t){
 if(!sameLayer(a,t))return false;
 if(a.via&&t.via&&dist(a.a,t.a)-(drill(a)+drill(t))/2<11.811-1e-7)return true;
 if(a.net===t.net)return a.via&&t.via&&gap(a,t)<6-1e-7;
 return gap(a,t)<(a.via||t.via?6:8)-1e-7;
}
function planeMembership(review,id){
 const result=[];
 for(const [layer,regions] of review.regions)for(const r of regions){
  if(r.vias.some(v=>v.id===id))result.push({layer,net:r.net,ids:r.vias.map(t=>t.id).sort()});
 }
 return result;
}
function guardNet(ctx,net,planeOK=false){
 const {b,planes,selectors,design}=ctx,n=b.nets.get(net);
 const sel=selectors.get(JSON.stringify(['RULE_SELECTOR',['NET',net]]));
 // Via dimensions never change. Only a size selector and direct copper
 // connections can coexist with the default track/clearance rules here.
 const known=Object.entries(sel?.ruleKeyValue??{}).every(([k,name])=>{
  const value=ctx.rules.get(JSON.stringify(['RULE',k,name]))?.ruleContext;
  if(!value)return false;
  if(k==='RADIUS')return b.shapes.filter(t=>t.via&&t.net===net).every(t=>
   t.r>=value.minRadius&&t.r<=value.maxRadius&&drill(t)/2>=value.minInner&&drill(t)/2<=value.maxInner);
  return k==='COPPER'&&planeOK&&['sglPad','mulPad','track'].every(p=>value[p]?.isOpen&&
   value[p].content.length&&value[p].content.every(c=>c.connType==='DIRECT'));
 });
 check(net&&n&&!n.differentialName&&!n.equalLengthGroupName&&!b.specialNets.has(net)&&
  (planeOK||!planes.has(net))&&(!sel||!sel.parent&&known&&eq(sel.copperValue,{})&&eq(sel.innerPlaneValue,{}))&&
  eq(design.netRule[net]?.ruleMap,{TrackPhysics:''}),'专用规则、铺铜或受保护网络 '+net);
}
function context(src,data,sch){
 const review=reviewCopper(src,data,sch),{b,audit}=review;
 check(!audit.status.rows.length&&!audit.status.rats.length&&data.drc.value.before.passed&&!audit.definitions&&
  !b.arcs.length&&!b.unsupported.length&&!b.guards.length&&!b.ignored.length&&!b.guardFailures.length&&
  !b.lockedLayers.has(12)&&!b.lockedLayers.has(1),'需先处理飞线、规则错误、未支持图元和锁定层');
 const {selectors,rules,regions}=boardRules(b);
 const safe=[...rules].filter(([k,r])=>JSON.parse(k)[1]==='SAFE'&&r.ruleState==='DEFAULT');
 const rule=safe[0]?.[1].ruleContext,matrix=rule?.safeSpacing?.[0]?.content;
 check([...regions.values()].every(r=>r.regionType==='PROHIBIT')&&safe.length===1&&rule.isForAll==='ALL'&&
  rule.safeSpacing.length===1&&rule.safeSpacing[0].isOpen&&matrix?.length===13&&
  matrix.every((r,i)=>r.length===(i<11?i+1:i)&&r.every(x=>Number.isFinite(x)&&x>=0&&x<=12))&&
  matrix[0][0]<=8&&matrix.slice(1,7).flat().every(x=>x<=6),'暂不支持这些间距规则');
 const empty=b.rows.filter(l=>l.trimEnd().endsWith('|||')).map(head);
 check(empty.length===b.deleted&&empty.every(h=>['VIA','LINE'].includes(h.type)&&!b.items.has(h.id)),'历史图元存在歧义');
 const planes=new Set(b.rows.filter(l=>l.startsWith('{"type":"POUR"')&&!l.trimEnd().endsWith('|||')).map(l=>body(l).netName));
 const choices=audit.details.onPad.filter(t=>t.marginMil<0);
 check(choices.length&&choices.length<=24&&new Set(choices.map(j=>j.id)).size===choices.length,'未找到可批量处理的孔边交叠');
 return {review,b,choices,selectors,planes,rules,host:data.pads.value.components,design:data.net.value.netlist.designRule,
  lineIds:new Set(audit.geo.lines.map(t=>t[0]))};
}
export function projection(p,a,b){
 const dx=b[0]-a[0],dy=b[1]-a[1],s=dx*dx+dy*dy;
 check(s>0&&(!dx||!dy||Math.abs(Math.abs(dx)-Math.abs(dy))<.0002),'原线非正交或 45 度');
 const k=Math.min(1,Math.max(0,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/s));
 return roundPoint([a[0]+k*dx,a[1]+k*dy]);
}
function job(ctx,j){
 const {b,review,host,planes}=ctx,v=b.items.get(j.id),net=j.net;
 guardNet(ctx,net,true);
 const pad=b.features.find(f=>f.label===j.land);
 check(pad?.kind==='PAD'&&pad.mapped&&pad.layer===1&&pad.net===net&&host.some(t=>t.id===pad.componentId&&!t.locked)&&
  v?.via&&v.net===net&&active(b,v)&&review.audit.details.onPad.filter(t=>t.id===j.id).length===1,
  '孔或焊盘不可移动 '+j.land);
 const group=topology(b,net),witnesses=planeMembership(review,j.id);
 check(!group.ends.length&&(planes.has(net)?witnesses.length>0&&witnesses.every(t=>t.net===net&&t.ids.length>=2):group.parts===1),
  '缺少完整连通或同网铜区依据 '+net);
 const touching=b.shapes.filter(t=>t!==v&&touches(t,v));
 check(touching.length&&touching.every(t=>!t.via&&t.net===net&&active(b,t)&&ctx.lineIds.has(t.id)),
  '孔接入了锁定、特殊或未知走线 '+net);
 const top=touching.filter(t=>t.layer===1),lower=touching.filter(t=>t.layer!==1);
 check(lower.length<=1&&(lower.length||witnesses.length)&&new Set(top.map(t=>t.r)).size<=1,'孔有多个非顶层接点 '+net);
 const width=(top[0]??lower[0]).r*2;
 // Remove only short pad-to-hole stubs whose other end terminates inside this pad.
 const short=top.filter(t=>dist(t.a,t.b)<36&&[t.a,t.b].some(p=>dist(p,v.a)<.01)&&
  [t.a,t.b].every(p=>separation({a:p,b:p,r:0},pad,lineDistance)<t.r)&&
  !b.shapes.some(q=>q!==t&&q!==v&&touches(t,q)));
 const back=lower[0],old=[v,...short];
 let far,tap=false;
 if(back){
  const [p,q]=[back.a,back.b].sort((p,q)=>dist(v.a,p)-dist(v.a,q));
  check(dist(v.a,q)>v.r+back.r,'内层走线太短 '+net);
  if(dist(v.a,p)<=v.r+.001){
   check(!b.shapes.some(t=>t!==back&&t!==v&&touches(back,t)&&
    ![t.a,t.b].some(r=>near(r,q)||t.via&&dist(r,q)<t.r)),'原有接线存在中途分支 '+net);
   old.push(back);far=q;
  }else{
   check(dist(projection(v.a,p,q),v.a)<v.r,'原孔偏离内层线段 '+net);
   tap=true;
  }
 }
 return {j,v,pad,net,old,width,back,far,tap,witnesses};
}
function buildChoices(ctx,g){
 const {v,pad,net,old,width,back,far,tap}=g,{b}=ctx;
 const radius=84,base=roundPoint(pad.center),allowed=new Set([pad]);
 const local=b.shapes.filter(around(base,radius+35)).filter(t=>!old.includes(t));
 const pads=b.features.filter(t=>t.kind==='OUTLINE'||around(base,radius+35)(t));
 const results=new Map();
 const filts=local.filter(t=>t.via||t.net!==net);
 const checkOne=(q,block,ps=pads,ts=filts)=>{
  for(const f of ps)if(!clears(q,f,allowed))return false;
  for(const t of ts)if(conflict(q,t)){
   if(t.net===net||ctx.planes.has(t.net)||!active(b,t)||block.net&&block.net!==t.net)return false;
   block.net=t.net;block.ids.add(t.id);
  }
  return true;
 };
 const farZone=back&&!tap&&dist(far,base)>radius?{
  pads:b.features.filter(t=>t.kind==='OUTLINE'||around(base,dist(far,base)+radius)(t)),
  shapes:b.shapes.filter(around(base,dist(far,base)+radius)).filter(t=>!old.includes(t))
 }:null;
 for(let dx=-radius;dx<=radius;dx++)for(let dy=-radius;dy<=radius;dy++){
  const p=roundPoint([base[0]+dx,base[1]+dy]);
  // Snap near-collinear exits to the original far junction's diagonal.
  // This avoids inserting a sub-grid length jog inside an annulus.
  if(far&&Math.abs(Math.abs(far[0]-p[0])-Math.abs(far[1]-p[1]))<1)
   p[1]=round(far[1]+Math.sign(p[1]-far[1])*Math.abs(p[0]-far[0]));
  const travel=dist(p,v.a);
  if(travel>radius||travel<2)continue;
  const moved=relocated(v,p),block={ids:new Set()};
  if(!checkOne(moved,block))continue;
  const fronts=segment(base,p,width,1,net);
  const end=tap?projection(p,back.a,back.b):far;
  const backs=back?segment(p,end,back.r*2,back.layer,net):[[]];
  for(const front of fronts)for(const rear of backs){
   const hit={net:block.net,ids:new Set(block.ids)};
   if(!front.every(t=>checkOne(t,hit))||!rear.every(t=>checkOne(t,hit,farZone?.pads,farZone?.shapes)))continue;
   const copper=[moved,...front,...rear],delta=length(copper)-length(old);
   const score=round(travel+Math.abs(delta)*.45+3*(front.length+rear.length));
   if(delta>135)continue;
   const key=hit.net??'';
   if(!results.has(key))results.set(key,[]);
   const bucket=results.get(key);
   bucket.push({p,copper,delta,score,travel,block:key,hits:[...hit.ids]});
  }
 }
 return [...results.values()].map(bucket=>{
  bucket.sort((a,b)=>a.score-b.score);
  return {...g,...bucket[0],variants:bucket};
 }).sort((a,b)=>a.score-b.score);
}
export function escapeChoices(src,data,sch){
 const ctx=context(src,data,sch),choices=[],blocked=[];
 for(const j of ctx.choices){
  try{
   const options=buildChoices(ctx,job(ctx,j));
   check(options.length,'有限搜索范围内无可用位置');
   choices.push({j,options});
  }catch(e){blocked.push({land:j.land,reason:e.message})}
 }
 return {ctx,choices,blocked};
}

// Follow a single replaceable chain. A via is an anchor unless the new
// escape actually needs its site. Neither pad entries nor tees may move.
export function blockingRun(ctx,net,ids){
 const {b}=ctx,group=topology(b,net),nodes=new Map(),vertices=new Map();
 guardNet(ctx,net);
 check(group.parts===1&&!group.ends.length&&group.pads.length>1,'邻线不完整 '+net);
 const vias=group.tracks.filter(t=>t.via),moved=vias.filter(v=>ids.has(v.id));
 check(moved.length<=1&&!moved.some(t=>ctx.review.audit.details.onPad.some(j=>j.id===t.id)),'邻线跨越多个孔或焊盘孔');
 function endpoint(t,p){
  const via=vias.find(q=>dist(q.a,p)<=q.r+.0001);
  const key=via?.id??[t.layer,...p].join('/');
  if(!nodes.has(key))nodes.set(key,{via,at:via?.a??p,edges:[]});
  const node=nodes.get(key);
  node.edges.push(t);
  return node;
 }
 for(const t of group.tracks)if(!t.via)vertices.set(t,[endpoint(t,t.a),endpoint(t,t.b)]);
 const seed=group.tracks.find(t=>!t.via&&ids.has(t.id))??nodes.get(moved[0]?.id)?.edges[0];
 check(seed,'没有可辨认的邻线');
 const pending=[seed],chain=new Set(moved),ports=[];
 while(pending.length){
  const t=pending.pop();
  if(chain.has(t))continue;
  chain.add(t);
  for(const node of vertices.get(t)){
   if(node.via&&!ids.has(node.via.id)||node.edges.length!==2){
    check(node.via?!ids.has(node.via.id):node.edges.length>=3,'邻线端点不是固定接点');
    ports.push({node,at:node.at,layer:t.layer,radius:node.via?.r??t.r+1});
   }else pending.push(...node.edges);
  }
 }
 const old=[...chain],width=seed.r*2,v=moved[0];
 check(ports.length===2&&ports[0].node!==ports[1].node&&[...ids].every(id=>chain.has(b.items.get(id)))&&
  old.length<=64&&old.every(t=>active(b,t)&&(t.via||t.r===seed.r&&ctx.lineIds.has(t.id))),'邻线不连续、锁定或线宽不一致 '+net);
 for(const t of old){
  check(!group.pads.some(p=>(t.via||p.layer===null||p.layer===t.layer)&&separation(t,p,lineDistance)<.001),'邻线穿过焊盘 '+net);
  for(const q of group.tracks)if(!chain.has(q)&&touches(t,q)){
   check(ports.some(p=>p.node.via===q||p.node.edges.includes(q)&&p.node.edges.includes(t)),'邻线存在中途分支 '+net);
  }
 }
 ports.sort((a,b)=>a.layer-b.layer||a.radius-b.radius);
 const layers=[...new Set(ports.map(p=>p.layer))];
 check(layers.length===1+Number(!!v)&&(!v||layers[0]===1)&&old.every(t=>t.via||layers.includes(t.layer)),'邻线换层不明确');
 return {ports,layers,old,width,v,net};
}
function rejoin(ctx,run,shapes){
 const {ports,layers,width,v,net,old}=run;
 const zone={...ctx.b,shapes:shapes.filter(t=>t.net!==net)};
 const pads=ports.map(({at:[x,y]})=>({center:[x,y],left:x,right:x,low:y,high:y}));
 const exits=ports.map(({layer,at,radius})=>({kind:layer===1?'pad':'via',at,radius}));
 let reason='无可用路径';
 for(const step of [1.5,1.25,1,2,.8]){
  const spec={width,diameter:v?v.r*2:20,layers,step,margin:120,viaGap:6,bottomCost:v?1:0,costLayer:layers[1],viaCost:200,gridOrigin:ports[0].at};
  let grid;
  try{grid=treeGrid(zone,pads,spec,undefined,exits)}catch(e){reason=e.message;continue}
  const options=[];
  for(const i of [0,1]){
   const route=grid.solve(i);
   if(!route||route.vias.length!==Number(!!v))continue;
   const p=route.vias[0],copper=route.lines.map(t=>line(net,t.layer,width,t.a,t.b));
   if(v)copper.push(relocated(v,p));
   if(copper.some(q=>shapes.some(t=>conflict(q,t))||zone.features.some(f=>!clears(q,f,new Set()))))continue;
   const delta=length(copper)-length(old);
   if(delta>Math.min(180,length(old)*.35))continue;
   options.push({...run,p,copper,delta,step});
  }
  if(options.length)return options.sort((a,b)=>a.delta-b.delta)[0];
 }
 throw Error('邻线重布失败 '+net+' '+reason);
}
function solveGroup(ctx,jobs){
 const blocks=new Map();
 for(const t of jobs)if(t.block){
  if(!blocks.has(t.block))blocks.set(t.block,new Set());
  for(const id of t.hits)blocks.get(t.block).add(id);
 }
 check(!jobs.some(t=>blocks.has(t.net))&&blocks.size<=4,'移孔与邻线范围冲突');
 const runs=[...blocks].map(([net,ids])=>blockingRun(ctx,net,ids));
 const old=[...jobs,...runs].flatMap(t=>t.old),removed=new Set(old);
 check(removed.size===old.length,'多个孔位修改同一走线');
 const shapes=ctx.b.shapes.filter(t=>!removed.has(t));
 for(const g of jobs)for(const q of g.copper){
  check(!shapes.some(t=>conflict(q,t))&&!ctx.b.features.some(p=>!clears(q,p,new Set([g.pad]))),'孔位或接线互相冲突 '+g.j.land);
  shapes.push(q);
 }
 const detours=[];
 for(const run of runs){
  const route=rejoin(ctx,run,shapes);
  detours.push(route);
  shapes.push(...route.copper);
 }
 return {jobs,detours,old};
}
export function escapeGroup(opts){
 const {ctx,choices}=opts;
 const usage=new Map();
 for(const c of choices)for(const o of c.options)usage.set(o.block,(usage.get(o.block)??0)+1);
 // Prefer no detour, then reuse a single corridor across multiple escapes.
 const cost=o=>o.score+(o.block?180/usage.get(o.block):0);
 const jobs=choices.map(c=>c.options.slice().sort((a,b)=>cost(a)-cost(b))[0]);
 check(jobs.length,'无可移动的孔');
 return solveGroup(ctx,jobs);
}

const routeInfo=({old,copper,net,delta,v,p})=>({
 net,delta:round(delta),oldMil:round(length(old)),newMil:round(length(copper)),
 before:old.filter(t=>!t.via).map(t=>[t.layer,t.a,t.b,t.r*2,t.id]),
 after:copper.filter(t=>!t.via).map(t=>[t.layer,t.a,t.b,t.r*2]),
 ...(v?{id:v.id,from:v.a,to:p,diameter:2*v.r,hole:drill(v),travel:round(dist(v.a,p))}:{})
});
function requestFor(ctx,{jobs,detours},sch){
 return {action:'escape-vias',sha256:ctx.b.digest,schematicHash:sch.digest,
  moves:jobs.map(g=>({...routeInfo(g),land:g.j.land,block:g.block,
   clearance:round(separation(g.copper[0],g.pad,lineDistance)),planes:g.witnesses.map(t=>[t.layer,t.ids.length])})),
  detours:detours.map(g=>({...routeInfo(g),anchors:g.ports.map(t=>[t.layer,t.at])}))};
}
// Compare the partition of the original lands and all board vias. For
// pours this is the trace-only partition, before adding the copper fills.
export function partition(b,net){
 const g=topology(b,net);
 check(!g.ends.length,'移孔出现悬空端点 '+net);
 const terminals=[...g.pads,...g.tracks.filter(q=>q.via)];
 const groups=[];
 for(const p of terminals){
  const own=groups.find(t=>g.connected(t[0],p));
  if(own)own.push(p);else groups.push([p]);
 }
 return {parts:g.parts,groups:groups.map(a=>a.map(t=>t.via?t.id:t.label??t.id).sort()).sort()};
}
function applyGroup(ctx,group,src){
 const {b}=ctx,{old,jobs,detours}=group,all=[...jobs,...detours];
 const changed=[],created=[],added=[],rows=b.rows.slice();
 const removed=old.filter(t=>!t.via).map(t=>t.id);
 const cr=rows[b.routeIndex].endsWith('\r')?'\r':'';
 let ticket=0;
 for(const l of rows)if(l.trim())ticket=Math.max(ticket,head(l).ticket||0);
 check(Number.isSafeInteger(ticket)&&ticket<2**31-4096,'图元序号超出范围');
 for(const g of all)for(const q of g.copper){
  if(q.via){
   const l=rows[q.index];
   changed.push(q.id);
   rows[q.index]=l.slice(0,l.indexOf('||')+2)+JSON.stringify({...q.value,centerX:q.a[0],centerY:q.a[1]})+
    (l.trimEnd().endsWith('|')?'|':'')+(l.endsWith('\r')?'\r':'');
  }else{
   const id=sha([b.digest,q.net,q.layer,...q.a,...q.b].join('/')).slice(0,16);
   check(!src.includes(id)&&!created.includes(id)&&created.length<4096,'新走线编号冲突或过多');
   const h={type:'LINE',ticket:++ticket,id};
   const value={partitionId:'',groupId:0,locked:false,zIndex:-1,netName:q.net,layerId:q.layer,
    startX:q.a[0],startY:q.a[1],endX:q.b[0],endY:q.b[1],width:2*q.r};
   created.push(id);added.push(JSON.stringify(h)+'||'+JSON.stringify(value)+'|'+cr);
  }
 }
 for(const id of removed)rows[b.items.get(id).index]=null;
 rows.splice(b.routeIndex,0,...added);
 const candidate=rows.filter(l=>l!==null).join('\n'),next=parseBoard(candidate);
 check(eq(b.features,next.features)&&eq(b.layers,next.layers)&&eq(b.nets,next.nets)&&b.deleted===next.deleted&&
  next.shapes.length===b.shapes.length+created.length-removed.length&&created.every(id=>next.items.get(id)?.type==='LINE')&&
  removed.every(id=>!next.items.has(id))&&all.filter(g=>g.v).every(g=>eq(next.items.get(g.v.id)?.a,g.p)),
  '移孔后图元完整性不符');
 for(const net of new Set(all.map(g=>g.net)))check(eq(partition(b,net),partition(next,net)),'走线连通分组变化 '+net);
 return {candidate,changed,removed,created,a:{...ctx.review.audit.details,groups:[]}};
}
function chooseGroup(opts){
 const {ctx,choices}=opts,guards=planeGuards(ctx),tried=new Set();
 let why='有限搜索范围内没有可复核的组合',tries=0;
 const layers=new Set(guards.map(t=>t.layer));
 const rows=choices.map(c=>c.options.find(o=>!o.block)??c.options[0]);
 const direct=o=>!o.block;
 const subsets=[
  choices,
  choices.filter((c,i)=>direct(rows[i])||!rows[i].far||!layers.has(rows[i].back.layer)),
  choices.filter((c,i)=>direct(rows[i])||!rows[i].far&&rows[i].travel<=42),
  choices.filter((c,i)=>direct(rows[i]))
 ];
 for(const selected of subsets){
  const key=JSON.stringify(selected.map(c=>c.j.id));
  if(!selected.length||tried.has(key))continue;
  tried.add(key);
  let group;
  const test=g=>{
   tries++;
   predict(ctx,g,guards);
   return {group:g,tries,guards:guards.length,why};
  };
  try{
   group=escapeGroup({...opts,choices:selected});
   return test(group);
  }catch(e){why=e.message}
  if(!group)continue;
  // Test several distinct sites for the longest plane breakouts first.
  // Bound the work independently of the order of the host's objects.
  let left=12;
  for(const job of group.jobs.filter(t=>t.witnesses.length&&t.block).sort((a,b)=>b.travel-a.travel)){
   const samples=[job.p];
   for(const v of job.variants){
    if(left<=0)break;
    if(samples.some(p=>dist(v.p,p)<=5))continue;
    left--;samples.push(v.p);
    try{return test(solveGroup(ctx,group.jobs.map(t=>job===t?{...t,...v}:t)))}catch{}
   }
  }
 }
 throw Error(why);
}
export function escapeOptions(src,data,sch){
 const opts=escapeChoices(src,data,sch),{ctx,blocked}=opts;
 const {group,guards,tries,why}=chooseGroup(opts),request=requestFor(ctx,group,sch);
 for(const {j} of opts.choices)if(!group.jobs.some(t=>t.j.id===j.id))
  blocked.push({land:j.land,reason:'本轮保留原位。较大组合被拦截，原因包括 '+why});
 const plan=applyGroup(ctx,group,src);
 return {ctx,blocked,group,request,plan,guards,tries};
}
export function escapePlan(src,data,sch,request){
 const opts=escapeOptions(src,data,sch);
 check(eq(opts.request,request),'联合移孔、邻线或工程已变化，请重新复核');
 return {...opts.plan,review:opts.ctx.review};
}

export function checkPlanes(before,after){
 let groups=0;
 for(const [layer,regions] of before)for(const old of regions)if(old.vias.length>1){
  const preserved=after.get(layer)?.some(r=>r.net===old.net&&old.vias.every(v=>r.vias.some(t=>t.id===v.id)));
  check(preserved,'重铺后同网过孔被分隔 '+old.net+' L'+layer);
  groups++;
 }
 return groups;
}
export function verifyEscapes(src,data,sch,request,candidate,saved,raw,isolated,last){
 const plan=escapePlan(src,data,sch,request);
 const {verified,after,audit}=verifyCopper({...plan,detours:request.detours},false,...arguments);
 const review=reviewCopper(isolated,last,sch);
 const protectedGroups=checkPlanes(plan.review.regions,review.regions);
 return {verified:{...verified,protectedGroups,relocated:plan.changed.length,linesRemoved:plan.removed.length,
  linesCreated:plan.created.length,detours:request.detours.map(({net,oldMil,newMil,travel})=>({net,oldMil,newMil,...(travel?{travel}:{})})),
  warning:'联合移孔只核对连接、规则和制版几何。需复核改道信号的回流路径、串扰、时序、电流和焊接工艺。'},
  after,audit,review};
}

// A prefilter, never evidence for approval. Model the space between
// foreign wires/vias on an inner layer. If even the unobstructed plane
// loses a path between original witnesses, do not offer that variant.
export function reachable(board,layer,net,ids){
 const vias=board.shapes.filter(t=>t.via&&ids.has(t.id));
 check(vias.length===ids.size&&vias.every(t=>t.net===net),'铜区验证孔不完整');
 const zone={...board,shapes:board.shapes.filter(t=>t.net!==net),features:[],guards:[]};
 const {mask,W,index}=channelGrid(zone,[],{layer,stepMil:1.5,marginMil:60,widthMil:0,clearanceMil:8},vias.map(t=>t.a),true);
 const seeds=new Set(vias.map(t=>index(t.a)));
 const queue=new Int32Array(mask.length),start=index(vias[0].a);
 if(mask[start])return false;
 let a=0,b=1;
 queue[0]=start;mask[start]=1;
 while(a<b){
  const p=queue[a++];
  if(seeds.delete(p)&&!seeds.size)return true;
  for(const k of [p-1,p+1,p-W,p+W])if(!mask[k]){mask[k]=1;queue[b++]=k}
 }
 return false;
}
function planeGuards(ctx){
 const guards=[];
 for(const [layer,regions] of ctx.review.regions)if(ctx.b.layers.get(layer)==='SIGNAL')
  for(const r of regions)if(r.vias.length>1){
   const ids=new Set(r.vias.filter(t=>t.via).map(t=>t.id));
   if(ids.size>1&&reachable(ctx.b,layer,r.net,ids))guards.push({layer,net:r.net,ids});
  }
 return guards;
}
function predict(ctx,group,guards){
 const removed=new Set(group.old),edited=[...group.jobs,...group.detours].flatMap(g=>g.copper);
 const board={...ctx.b,shapes:ctx.b.shapes.filter(t=>!removed.has(t)).concat(edited)};
 for(const {layer,net,ids} of guards){
  if(![...group.old,...edited].some(q=>q.via||q.layer===layer))continue;
  check(reachable(board,layer,net,ids),'内层铜区可能断开 '+net+' L'+layer);
 }
}

export function escapePage({ctx,blocked,group,request,guards,tries}){
 const {b}=ctx;
 const removed=new Set(group.old);
 const active=[...group.jobs,...group.detours].flatMap(g=>[...g.old,...g.copper]);
 const x=active.flatMap(t=>[t.a[0],t.b[0]]),y=active.flatMap(t=>[t.a[1],t.b[1]]);
 const box={left:Math.min(...x)-200,right:Math.max(...x)+200,low:Math.min(...y)-200,high:Math.max(...y)+200};
 const visible=t=>t.left<box.right&&t.right>box.left&&t.high>box.low&&t.low<box.high;
 const tracks=b.shapes.filter(t=>!removed.has(t)&&visible(t)).map(t=>[t.via?0:t.layer,t.a,t.b,2*t.r,t.via?drill(t):0]);
 const pads=b.features.filter(f=>f.kind==='PAD'&&visible(f)).map(({label,layer,vertices,a,b,r})=>({label,layer,vertices,a,b,r}));
 const payload=JSON.stringify({request,pads,tracks,blocked,guards,tries}).replaceAll('<','\\u003c');
 return readFileSync(new URL('./fanout.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
