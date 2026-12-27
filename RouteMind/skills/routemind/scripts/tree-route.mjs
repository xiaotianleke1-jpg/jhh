// Replace the selected signal networks. An optional existing via inside
// a pad can remain as a fixed escape through congested package pins.
import {isDeepStrictEqual as eq} from 'node:util';
import {readFileSync} from 'node:fs';
import {parseBoard,sha,topology,protectedRoute,lineDistance} from './copper.mjs';
import {hit,separation} from './features.mjs';
import {treeGrid} from './tree-grid.mjs';
import {drillAudit} from './drill-audit.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const head=l=>JSON.parse(l.slice(0,l.indexOf('||')));
const body=l=>JSON.parse(l.slice(l.indexOf('||')+2).trim().replace(/\|$/,'')||'null');
const length=ts=>ts.reduce((n,t)=>n+Math.hypot(t.a[0]-t.b[0],t.a[1]-t.b[1]),0);
const round=n=>+n.toFixed(4);
const gap=(a,b)=>lineDistance(a.a,a.b,b.a,b.b)-a.r-b.r;
const active=t=>!t.value.partitionId&&!t.value.groupId&&t.value.locked===false&&!t.value.ruleName;
const connected=(b,net)=>{
 const t=topology(b,net);
 check(!t.ends.length&&t.parts===1,'网络存在断路或悬空线 '+net);
 return t;
};
function inputs(src,data,sch){
 const b=parseBoard(src),audit=drillAudit(src,data,sch);
 check(!audit.groups.length&&!b.arcs.length&&!b.guards.length&&!b.unsupported.length&&!b.guardFailures.length&&
  !b.lockedLayers.has(1)&&!b.lockedLayers.has(12),'请先核实贴片孔、锁定层和未支持图元');
 const empty=b.rows.filter(l=>l.trim().endsWith('|||')).map(head);
 check(empty.length===b.deleted&&empty.every(h=>['LINE','VIA'].includes(h.type)&&!b.items.has(h.id)),'无法确认历史空记录');
 const planes=new Set(),assigned=new Map();
 for(const row of b.rows){
  if(!row.trim())continue;
  const h=head(row);
  if(h.type==='POUR')planes.add(body(row).netName);
  if(h.type==='RULE_SELECTOR'&&body(row)){
   const [,target]=JSON.parse(h.id);
   if(target?.[0]==='NET')assigned.set(target[1],body(row).ruleKeyValue);
  }
 }
 const host=new Map(data.pads.value.components.map(c=>[c.id,c]));
 function describe(net){
  const n=b.nets.get(net);
  check(n&&!n.differentialName&&!n.equalLengthGroupName&&!planes.has(net)&&!b.specialNets.has(net),'不处理铺铜或特殊网络 '+net);
  const overrides=assigned.get(net)??{};
  check(!Object.keys(overrides).length,'暂不支持网络专用规则 '+net);
  const {pads,tracks:old}=connected(b,net);
  const wires=old.filter(t=>!t.via),holes=old.filter(t=>t.via);
  check(pads.length>=2&&pads.length<=8&&pads.every(p=>p.kind==='PAD'&&p.mapped&&p.layer===1&&
    host.get(p.componentId)?.locked===false)&&new Set(pads.map(p=>p.label)).size===pads.length,'需要唯一且未锁定的顶层贴片焊盘 '+net);
  check(wires.length&&holes.length&&old.every(t=>active(t)&&!protectedRoute(b,t,{protectNets:[]})&&
    (t.via?t.value.viaType==='NORMAL'&&!t.value.unusedInnerLayers?.length&&t.value.topSolderExpansion===null&&
      t.value.bottomSolderExpansion===null&&!t.value.propagationDelay:t.type==='LINE')),'原网络有特殊或受保护的铜图元 '+net);
  const layers=[...new Set(wires.map(t=>t.layer))].sort((a,b)=>a-b);
  const width=Math.max(...wires.map(t=>t.r*2));
  const standard=holes.toSorted((a,b)=>a.r-b.r)[0],diameter=standard.r*2,hole=standard.value.holeDiameter;
  check(layers[0]===1&&layers.length>=2&&layers.length<=4&&layers.every(i=>['TOP','BOTTOM','SIGNAL'].includes(b.layers.get(i)))&&
   width>=5&&width<=16&&diameter>hole&&diameter<=40&&diameter>=width+4&&hole>=6,'走线或孔径超出搜索范围 '+net);
  const spec={width,diameter,hole,layers,step:1.5,margin:140};
  return {net,pads,old,wires,holes,spec};
 }
 return {b,audit,describe,sch};
}
export function checkTree(fixed,job,copper){
 const {net,pads,spec}=job;
 const holes=copper.filter(t=>t.via);
 for(const [i,v] of holes.entries())for(const h of holes.slice(i+1))
  check(gap(v,h)>=6&&gap(v,h)+spec.diameter-spec.hole>=11.811,'新孔间距不足 '+net);
 for(const q of copper){
  if(q===job.pin)continue; // existing via, already checked on the input board
  for(const v of fixed.shapes){
   if(!q.via&&!v.via&&v.layer!==q.layer)continue;
   const clearance=(q.via||v.via)?6:8;
   check(gap(q,v)>=clearance-1e-7,'固定走线或相邻网络间距不足 '+net);
   if(q.via&&v.via)check(gap(q,v)+q.r+v.r-(spec.hole+v.value.holeDiameter)/2>=11.811,'邻近孔间距不足 '+net);
  }
  for(const v of job.seed??[])if(q.via&&v.via){
   check(gap(q,v)>=6&&gap(q,v)+q.r+v.r-(spec.hole+v.value.holeDiameter)/2>=11.811,'与保留孔间距不足 '+net);
  }
  for(const f of fixed.features){
   if(!q.via&&pads.includes(f))continue;
   const margin=q.via&&pads.includes(f)?2:6;
   check(hit(q,f,{clearanceMil:margin,keepoutMarginMil:12,edgeMarginMil:12},lineDistance,true)===undefined,'焊盘或区域间距不足 '+net);
  }
 }
 const complete=copper.concat(job.seed??[]);
 // An unchanged, native-witnessed fanout may enter a pad by less than
 // a full trace radius. Still require its centerline tip strictly inside.
 for(const p of pads)if(p!==job.pin?.land)check(job.retainedPads?.has(p)||complete.some(t=>!t.via&&t.layer===1&&[t.a,t.b].some(a=>
   separation({a,b:a,r:0},p,lineDistance)<(job.witnessedLeads&&job.seed?.includes(t)?-1e-4:-t.r))),
   '走线端点没有进入焊盘 '+p.label);
 connected({...fixed,shapes:fixed.shapes.concat(complete)},net);
}
function materialize(r,job){
 const {spec,net}=job;
 return [...r.lines.map(t=>({...t,net,via:false,r:spec.width/2})),
  ...r.vias.map(p=>({a:p,b:p,layer:null,net,via:true,r:spec.diameter/2,value:{holeDiameter:spec.hole}}))];
}
function routeOne(fixed,job){
 const {pads,spec,net,old,holes}=job;
 const ports=job.ports?.map(t=>({...t,radius:t.radius??(t.kind==='end'?spec.diameter/2:spec.width/2+1.5)}));
 const stubs=ports?.filter(t=>t.kind==='end').map(t=>t.at)??[];
 // Keep current top fanouts off limits. Existing via exits are accessible
 // below the top. Their footprints are still blocked on the drill mask.
 const fence=job.seed?.map(t=>({...t,layer:1,via:false}))??[];
 for(const point of stubs)fence.push({a:point,b:point,r:spec.diameter/2,layer:1,via:false});
 const search=fence.length?{...fixed,shapes:fixed.shapes.concat(fence)}:fixed;
 const grid=treeGrid(search,pads,{...spec,reserveBottom:job.reserveBottom},job.pin,ports);
 const score=s=>length(s.lines)+60*s.vias.length;
 const choices=(ports??pads).map((p,i)=>grid.solve(i)).filter(Boolean).sort((a,b)=>score(a)-score(b));
 let reason='现有空间未找到完整出线 '+net;
 for(const choice of choices){
  const copper=materialize({...choice,vias:choice.vias.concat(stubs)},job);
  if(job.pin)copper.push(job.pin);
  try{
   if(job.unwired)check(length(copper)<=job.span*2.5&&choice.vias.length<=pads.length*2,'绕行或换层过多 '+net);
   else check(length(copper)<=length(old)*1.28&&choice.vias.length+(job.pin?1:0)<=holes.length,'新增线长或孔数超过限制 '+net);
   if(ports)for(const p of ports)if(p.kind!=='pad')check(copper.some(t=>!t.via&&t.layer!==1&&
    [t.a,t.b].some(x=>Math.hypot(x[0]-p.at[0],x[1]-p.at[1])+t.r<p.radius)),'未可靠接入保留孔 '+net);
   checkTree(fixed,job,copper);
   return {...job,copper};
  }catch(e){reason=e.message}
 }
 throw Error(reason);
}
function anchoredJob(job,land,audit){
 const pad=job.pads.find(p=>p.label===land);
 const sites=audit.onPad.filter(t=>t.net===job.net&&t.land===land);
 const via=job.holes.find(t=>t.id===sites[0]?.id);
 check(pad&&sites.length===1&&sites[0].marginMil>=0&&via&&
  audit.onPad.filter(t=>t.id===via.id).length===1&&via.r*2===job.spec.diameter&&
  via.value.holeDiameter===job.spec.hole&&job.spec.layers[1]===2&&
  via.a.every(x=>x===round(x)),'只能保留焊盘内已核实的同规格通孔');
 return {...job,pin:{...via,land:pad}};
}
export function solveTrees(context,order,anchors=[]){
 const {b,sch}=context;
 check(Array.isArray(order)&&order.length>=1&&order.length<=6&&new Set(order).size===order.length,'需要一至六个不同网络');
 check(Array.isArray(anchors)&&anchors.length<=order.length&&new Set(anchors).size===anchors.length,'保留孔选择重复或超限');
 const jobs=order.map(context.describe).map(j=>{
  const pins=j.pads.filter(p=>anchors.includes(p.label));
  check(pins.length<=1,'每网最多保留一个孔');
  return pins.length?anchoredJob(j,pins[0].label,context.audit):j;
 });
 const retained=jobs.flatMap(j=>j.pin?[j.pin]:[]);
 check(retained.length===anchors.length,'保留孔与网络不符');
 const fixed={...b,shapes:b.shapes.filter(t=>context.unwired||!order.includes(t.net)).concat(retained)};
 const routes=[];
 for(const job of jobs){
  if(job.seed)fixed.shapes=fixed.shapes.filter(t=>t.net!==job.net);
  if(job.pin)fixed.shapes=fixed.shapes.filter(t=>t!==job.pin);
  // Only freeze copper after a complete tree has passed checkTree. A failed
  // width must never leave temporary traces in the next search.
  const run=spec=>routeOne(fixed,{...job,spec,reserveBottom:retained.length>0});
  const result=context.chooseSpec?context.chooseSpec(job,run):run(job.spec);
  routes.push(result);
  fixed.shapes.push(...(job.seed??[]),...result.copper);
 }
 const pack=t=>t.via?['via',t.a,t.r*2,t.value.holeDiameter]:[t.layer,t.a,t.b,t.r*2];
 const request={action:context.unwired?'wire-signals':'route-trees',sha256:b.digest,schematicHash:sch.digest,
  routes:routes.map(({net,spec,pads,old,copper,pin,seed,ports})=>({net,spec,
   ...(seed?{preserved:seed.map(t=>({id:t.id,locked:t.value.locked,shape:pack(t)})),ports,keptMil:round(length(seed))}:{}),
   ...(pin?{anchor:{land:pin.land.label,id:pin.id,at:pin.a}}:{}),pads:pads.map(p=>({label:p.label,center:p.center})),
   before:old.map(pack),after:copper.map(pack),oldMil:round(length(old)),newMil:round(length(copper))}))};
 return {routes,request};
}
export function treePlan(src,data,sch,order,approval,anchors=approval?.routes.flatMap(t=>t.anchor?[t.anchor.land]:[])){
 const context=inputs(src,data,sch);
 const {b,audit}=context,{routes,request}=solveTrees(context,order,anchors);
 if(!approval)return {request};
 check(eq(approval,request),'原理图、板图或整网布线方案与复核请求不符');
 return writeTrees(b,routes,request,audit);
}
export function writeTrees(b,routes,request,audit){
 const src=b.rows.join('\n');
 const order=routes.map(r=>r.net);
 const removed=new Set(routes.flatMap(j=>j.old.filter(t=>t.id!==j.pin?.id).map(t=>t.index))),rows=[],ids=[],newLines=[];
 let ticket=0;
 for(const l of b.rows)if(l.trim())ticket=Math.max(ticket,head(l).ticket||0);
 check(Number.isSafeInteger(ticket)&&ticket<2**31-5000,'无法分配新记录号');
 const cr=b.rows[b.routeIndex].endsWith('\r')?'\r':'';
 for(const {net,copper,spec,pin} of routes)for(const t of copper){
  if(t===pin)continue;
  const id=sha(JSON.stringify(['tree',b.digest,net,t.layer,t.a,t.b])).slice(0,16);
  check(!src.includes(id)&&!ids.includes(id),'新图元编号冲突');
  ids.push(id);
  const h={type:t.via?'VIA':'LINE',ticket:++ticket,id},base={partitionId:'',groupId:0,netName:net};
  const v=t.via?{...base,ruleName:'',centerX:t.a[0],centerY:t.a[1],holeDiameter:spec.hole,viaDiameter:spec.diameter,
   viaType:'NORMAL',topSolderExpansion:null,bottomSolderExpansion:null,locked:false,unusedInnerLayers:[],propagationDelay:0}:
   {...base,layerId:t.layer,startX:t.a[0],startY:t.a[1],endX:t.b[0],endY:t.b[1],width:request.engine==='jhh-multi-v2'?2*t.r:spec.width,locked:false,zIndex:-1};
  newLines.push(JSON.stringify(h)+'||'+JSON.stringify(v)+'|'+cr);
 }
 const insert=removed.size?Math.min(...removed):b.routeIndex;
 check(insert>=0&&(removed.size?insert<b.routeIndex:routes.every(r=>r.unwired&&!r.old.length)),'缺少写入位置');
 for(const [i,l] of b.rows.entries()){
  if(i===insert)rows.push(...newLines);
  if(!removed.has(i))rows.push(l);
 }
 if(removed.has(b.routeIndex)&&!b.rows[b.routeIndex].trimEnd().endsWith('|')){
  const i=rows.findLastIndex(l=>l.trim());
  rows[i]=rows[i].replace(/\|(\r?)$/,'$1');
 }
 const candidate=rows.join('\n'),board=parseBoard(candidate);
 check(eq(board.features,b.features)&&eq(board.layers,b.layers)&&eq(board.nets,b.nets)&&board.deleted===b.deleted&&
  board.shapes.length===b.shapes.length-removed.size+ids.length&&ids.every(id=>board.items.has(id)),'整网重写影响了预期之外的记录');
 for(const net of order)connected(board,net);
 return {candidate,request,ids,audit};
}
// Pick comparable multi-drop nets sharing two components. The most regular
// row of source pins determines edge-first passes, independent of net names.
export function treeGroups(b,describe){
 const pairs=new Map();
 for(const net of b.nets.keys()){
  if(!b.shapes.some(t=>t.net===net&&t.via))continue;
  let job;
  try{job=describe(net)}catch{continue}
  if(job.pads.length<3)continue;
  const names=job.pads.map(p=>p.componentId);
  if(new Set(names).size!==names.length)continue;
  for(const i of names)for(const j of names)if(i<j){
   const key=JSON.stringify([i,j]);
   if(!pairs.has(key))pairs.set(key,{parts:[i,j],jobs:[]});
   pairs.get(key).jobs.push(job);
  }
 }
 const groups=[];
 for(const {parts,jobs} of pairs.values()){
  if(jobs.length<3||jobs.length>6)continue;
  const pick=(id,j)=>j.pads.find(t=>t.componentId===id);
  const axes=parts.flatMap(id=>[0,1].map(axis=>{
   const coords=jobs.map(j=>pick(id,j).center[axis]);
   return {id,axis,span:Math.max(...coords)-Math.min(...coords)};
  }));
  const near=axes.toSorted((a,b)=>a.span-b.span)[0],axis=1-near.axis;
  const ordered=jobs.toSorted((a,b)=>pick(near.id,a).center[axis]-pick(near.id,b).center[axis]||a.net.localeCompare(b.net,'en'));
  groups.push({parts:parts.map(id=>pick(id,jobs[0]).label.split('.')[0]),jobs:ordered});
 }
 return groups.sort((a,b)=>b.jobs.length-a.jobs.length);
}
export function permutations(nets){
 const n=nets.length,orders=[],seen=new Set();
 function put(items){
  const key=JSON.stringify(items);
  if(items.length&&!seen.has(key)){orders.push(items);seen.add(key)}
 }
 put(nets);put(nets.toReversed());
 const edge=nets.toSorted((a,b)=>{
  const d=v=>Math.min(nets.indexOf(v),n-1-nets.indexOf(v));
  return d(a)-d(b);
 });
 put(edge);
 if(n>4)put(edge.slice(0,n-1));
 // Interleave from opposite ends to keep neighbouring breakouts open.
 const four=edge.slice(0,4);
 if(four.length===4){
  put([four[0],four[3],four[1],four[2]]);
  put([four[1],four[2],four[0],four[3]]);
  put([four[1],four[2],four[3],four[0]]);
  put(four);
  put(four.toReversed());
  put([four[3],four[1],four[2]]);
 }
 put(edge.slice(0,3));put(edge.slice(0,2));
 return orders;
}
// Keep the intact via-in-pad connections of one package. Escape their
// intervening pins first, then visit the pins outside this span.
export function escapeOrders(group,audit){
 const nets=group.jobs.map(j=>j.net),choices=[];
 for(const packageName of group.parts){
  const pins=[];
  for(const [i,j] of group.jobs.entries()){
   for(const p of j.pads){
    if(p.label.split('.')[0]!==packageName)continue;
    const v=audit.onPad.find(t=>t.net===j.net&&t.land===p.label);
    if(v&&v.marginMil>=0)pins.push({i,land:p.label});
   }
  }
  if(!pins.length||pins.length>=nets.length)continue;
  const first=pins[0].i,last=pins.at(-1).i;
  const held=pins.map(p=>nets[p.i]),anchors=pins.map(p=>p.land);
  const mid=nets.slice(first,last+1).filter(n=>!held.includes(n));
  const right=nets.slice(last+1),left=nets.slice(0,first).toReversed();
  // Alternate around the centre of the pin row to keep both edge
  // channels open. Try the preserved vias first as an alternative.
  const pivot=Math.floor(nets.length/2),centre=[];
  for(let i=0;i<nets.length;i++){
   const j=pivot+(i%2?-(i+1)/2:i/2);
   centre.push(nets[j]);
  }
  const orders=[centre,[...held,...mid,...right,...left],[...held.toReversed(),...mid.toReversed(),...left,...right]];
  for(const order of orders)if(!choices.some(c=>eq(c,{order,anchors})))choices.push({order,anchors});
 }
 return choices;
}
const viaCount=tracks=>tracks.filter(t=>t[0]==='via').length;
export function treeOptions(src,data,sch,{retain=true}={}){
 const c=inputs(src,data,sch),groups=treeGroups(c.b,c.describe),plans=[],attempts=[];
 for(const group of groups.slice(0,2)){
  const all=group.jobs.map(t=>t.net),ranked=new Map();
  const trials=permutations(all).map(order=>({order,anchors:[]}));
  if(retain)trials.push(...escapeOrders(group,c.audit));
  for(const {order,anchors} of trials){
   try{
    const {request}=solveTrees(c,order,anchors);
    const r=request.routes,stats={oldMil:0,newMil:0,oldVias:0,newVias:0};
    for(const t of r){
     stats.oldMil+=t.oldMil;stats.newMil+=t.newMil;
     stats.oldVias+=viaCount(t.before);stats.newVias+=viaCount(t.after);
    }
    const removed=c.audit.onPad.filter(t=>order.includes(t.net)&&!anchors.includes(t.land)).length;
    check(stats.newMil<=stats.oldMil*1.06&&removed>0,'总线长增长过多或未消除交叠');
    const bottom=k=>r.flatMap(t=>t[k]).filter(l=>l[0]===2)
     .reduce((s,[,p,q])=>s+Math.hypot(p[0]-q[0],p[1]-q[1]),0);
    check(bottom('after')<=bottom('before'),'底层线长增长，需复核铜区连通性');
    const score=stats.newMil-stats.oldMil+60*(stats.newVias-stats.oldVias)+(anchors.length ? 0.2*bottom('after') : 0);
    const key=JSON.stringify([order.toSorted(),anchors]);
    if(!ranked.has(key)||ranked.get(key).score>score)ranked.set(key,{request,score,stats,removed,parts:group.parts,unchanged:all.filter(n=>!order.includes(n))});
    attempts.push({order,anchors,ok:true});
   }catch(e){attempts.push({order,anchors,reason:e.message})}
  }
  // Prefer the plan with fewer edits unless a superset removes at least
  // the same overlaps with both a larger length saving and no extra vias.
  const saved=p=>p.stats.oldMil-p.stats.newMil;
  const holes=p=>p.stats.oldVias-p.stats.newVias;
  for(const p of ranked.values()){
   const names=p.request.routes.map(r=>r.net);
   const better=[...ranked.values()].some(q=>q!==p&&!q.request.routes.some(t=>t.anchor)&&q.removed>=p.removed&&saved(q)>saved(p)&&holes(q)>=holes(p)&&
    names.every(n=>q.request.routes.some(r=>r.net===n)));
   if(better)attempts.find(t=>t.ok&&eq(t.order,names)).reason='同组有覆盖更多网络且节省更多线长的方案';
   else plans.push(p);
  }
 }
 return {plans:plans.sort((a,b)=>b.removed-a.removed||b.request.routes.length-a.request.routes.length||a.score-b.score),attempts};
}
export function treePage(options){
 const payload=JSON.stringify(options).replaceAll('<','\\u003c');
 return readFileSync(new URL('./tree-route.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
