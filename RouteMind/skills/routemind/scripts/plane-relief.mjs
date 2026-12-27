// Recover a plane corridor cut by an escape. Predict on a raster, then
// require the actual copper-region audit after a native rebuild.
import {topology,lineDistance} from './copper.mjs';
import {separation} from './features.mjs';
import {channelGrid} from './bus-grid.mjs';
import {check,roundPoint,dist,length,gap,near,line,around,segment,relocated,touches,
 active,clears,conflict,planeMembership,guardNet} from './fanout-geometry.mjs';

// Estimate the effective inset of the actual Gerber fill. Discard isolated
// minima due to flattening and ignore boundaries dominated by board edges.
export function plotInset(board,layer,region){
 const obstacles=board.shapes.filter(t=>t.net!==region.net&&(t.via||t.layer===layer));
 const distances=[],stride=Math.max(1,Math.floor(region.path.length/150));
 for(let i=0;i<region.path.length;i+=stride){
  const p=region.path[i],point={a:p,b:p,r:0};
  let closest=Infinity;
  for(const t of obstacles)closest=Math.min(closest,gap(point,t));
  if(closest>0&&closest<=40)distances.push(closest);
 }
 if(distances.length<12)return;
 distances.sort((a,b)=>a-b);
 const value=distances[Math.floor(distances.length*.1)];
 if(distances.filter(d=>Math.abs(d-value)<.05).length<12)return;
 return Math.max(8,Math.round(value*10)/10);
}
export function regionsFor(board,{layer,net,ids,clearance=8},clearanceMil=clearance){
 const vias=board.shapes.filter(t=>t.via&&ids.has(t.id));
 check(vias.length&&vias.length===ids.size&&vias.every(t=>t.net===net),'铜区验证孔不完整');
 const zone={...board,shapes:board.shapes.filter(t=>t.net!==net),features:[],guards:[]};
 const {mask,W,index}=channelGrid(zone,[],{layer,stepMil:1.5,marginMil:60,widthMil:0,clearanceMil},vias.map(t=>t.a),true);
 const pending=new Map(vias.map(t=>[index(t.a),t]));
 check(pending.size===vias.length,'铜区验证点重合');
 const islands=[],queue=new Int32Array(mask.length);
 while(pending.size){
  const start=pending.keys().next().value,group=[];
  islands.push(group);
  if(mask[start]){group.push(pending.get(start));pending.delete(start);continue}
  let i=0,j=1;
  queue[0]=start;mask[start]=1;
  while(i<j&&pending.size){
   const p=queue[i++];
   if(pending.has(p)){group.push(pending.get(p));pending.delete(p)}
   for(const k of [p-1,p+1,p-W,p+W])if(!mask[k]){mask[k]=1;queue[j++]=k}
  }
 }
 return islands.sort((a,b)=>b.length-a.length);
}
export function reachable(board,layer,net,ids,clearance){
 return regionsFor(board,{layer,net,ids,clearance}).length===1;
}

const empty=new Set();
const samePoint=(t,p)=>near(t.a,p)||near(t.b,p);
const opposite=(t,p)=>near(t.a,p)?t.b:t.a;
const junction=(t,p)=>({layer:t.layer,at:p});
const edited=(original,changes)=>{
 const old=new Set(changes.flatMap(t=>t.old));
 return {...original,shapes:original.shapes.filter(t=>!old.has(t)).concat(changes.flatMap(t=>t.copper))};
};
function owner(ctx,ts,plane=false){
 const net=ts[0].net;
 guardNet(ctx,net,plane);
 const g=topology(ctx.b,net);
 check(!g.ends.length&&(plane||g.parts===1)&&ts.every(t=>t.net===net&&ctx.b.items.get(t.id)===t&&
  active(ctx.b,t)&&(t.via?!ctx.review.audit.details.onPad.some(j=>j.id===t.id):ctx.lineIds.has(t.id))),
  '联动对象有锁定、孔盘接触或缺少走线依据 '+net);
 return g;
}
// Only two end nodes may join retained copper. A pad contact is allowed
// solely for a short, direct supply stub with a stationary pad end.
function terminals(ctx,ts,ports,plane=false){
 const g=owner(ctx,ts,plane);
 const pads=new Set();
 for(const t of ts){
  for(const p of g.pads)if((t.via||p.layer===null||t.layer===p.layer)&&separation(t,p,lineDistance)<.001){
   check(plane&&!t.via&&p.kind==='PAD'&&p.mapped&&p.layer===1&&
    ctx.host.some(h=>h.id===p.componentId&&!h.locked)&&separation({a:ports[0].at,b:ports[0].at,r:0},p,lineDistance)<0,
    '原有支线经过其他焊盘');
   pads.add(p);
  }
  for(const q of g.tracks)if(!ts.includes(q)&&touches(t,q)){
   check(!t.via&&ports.some(({at,layer})=>layer===t.layer&&samePoint(t,at)&&
    (q.via?dist(q.a,at)<q.r:samePoint(q,at))),'原有支线存在中途连接');
  }
 }
 check(pads.size===Number(plane),'供电支线缺少唯一焊盘');
 return pads;
}
function enoughSpace(ctx,board,route,allowed=empty,unchanged){
 const rest=board.shapes.filter(t=>!route.old.includes(t));
 return route.copper.every(t=>!ctx.b.features.some(f=>!clears(t,f,allowed))&&rest.every(q=>{
  if(conflict(t,q))return false;
  if(q.net!==t.net||!touches(t,q))return true;
  if(t===unchanged)return true; // A strict subsegment of the original run.
  return !t.via&&route.ports.some(({at,layer})=>t.layer===layer&&
   (q.via?dist(q.a,at)<q.r:samePoint(q,at))&&
   (samePoint(t,at)||gap(t,{a:at,b:at,r:0})<=.001));
 }));
}
const edit=(net,old,copper,ports,extra)=>({net,old,copper,ports,delta:length(copper)-length(old),...extra});
function offsets(radius){
 const list=[];
 for(let x=-radius;x<=radius;x++)for(let y=-radius;y<=radius;y++){
  const d=x*x+y*y;
  if(d>=9&&d<=radius*radius)list.push({x,y,d});
 }
 return list.sort((a,b)=>a.d-b.d);
}
function* nearby(ctx,board,v,old,radius){
 const local=board.shapes.filter(t=>!old.includes(t)&&(!t.id||around(v.a,radius+42)(t)));
 const pads=ctx.b.features.filter(f=>f.kind==='OUTLINE'||around(v.a,radius+42)(f));
 for(const {x,y} of offsets(radius)){
  const q=relocated(v,roundPoint([v.a[0]+x,v.a[1]+y]));
  if(!pads.some(f=>!clears(q,f,empty)))yield {q,hits:local.filter(t=>conflict(t,q))};
 }
}
function* feedMoves(ctx,board,v,guard){
 const {net}=v;
 const old=board.shapes.filter(t=>touches(v,t));
 const trace=old.find(t=>!t.via);
 check(old.length===2&&trace?.layer===1&&samePoint(trace,v.a)&&length(old)<=40,'只支持单焊盘短支线');
 const groups=planeMembership(ctx.review,v.id);
 check(groups.length===1&&groups[0].layer===guard.layer&&groups[0].net===net,'供电孔跨多个铜区');
 const far=opposite(trace,v.a),ports=[junction(trace,far)];
 const allowed=terminals(ctx,old,ports,true),[pad]=allowed;
 for(const {q,hits} of nearby(ctx,board,v,old,64)){
  if(hits.length)continue;
  for(const path of segment(q.a,far,2*trace.r,1,net)){
   const route=edit(net,old,[q,...path],ports,{v,p:q.a,feed:pad.label});
   if(length(path)<=58&&route.delta<=32&&enoughSpace(ctx,board,route,allowed))yield route;
  }
 }
}

// Intersect a via-centre cut with the even-odd Gerber polygon. Return a
// single interior interval only, never the sum of disjoint copper strips.
export function copperSection({path},p,q){
 const dx=q[0]-p[0],dy=q[1]-p[1],len=dist(p,q),edges=[];
 if(!(len>0)||path.length<4||!near(path[0],path.at(-1)))return;
 for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i];
  const sa=(a[0]-p[0])*dy-(a[1]-p[1])*dx,sb=(b[0]-p[0])*dy-(b[1]-p[1])*dx;
  if(Math.abs(sa)<1e-8&&Math.abs(sb)<1e-8)return;
  if((sa>0)===(sb>0))continue;
  const f=sa/(sa-sb);
  edges.push(((a[0]-p[0]+(b[0]-a[0])*f)*dx+(a[1]-p[1]+(b[1]-a[1])*f)*dy)/len);
 }
 if(edges.length%2)return;
 edges.sort((a,b)=>a-b);
 const at=d=>roundPoint([p[0]+dx*d/len,p[1]+dy*d/len]);
 let interval;
 for(let i=0;i<edges.length;i+=2){
  const a=edges[i],b=edges[i+1];
  if(a>=len||b<=0||b-a<.0001)continue;
  if(a<=0||b>=len||interval)return;
  interval={start:at(a),end:at(b),mil:+(b-a).toFixed(4)};
 }
 return interval;
}
export function corridorCuts(before,after,request){
 const cuts=[];
 for(const {id,net,relief:r} of request.detours){
  if(!id||!r||r.net===net)continue;
  const job=request.moves.find(t=>t.land===r.land);
  const sample=review=>{
   const a=review.b.items.get(job?.id),b=review.b.items.get(id);
   const found=review.regions.get(r.layer)?.filter(g=>g.net===r.net&&g.vias.some(v=>v.id===r.via));
   check(a?.via&&a.net===job.net&&b?.via&&b.net===net&&found?.length===1,'供电截线缺少实测孔位或铜区');
   return copperSection(found[0],a.a,b.a)??null;
  };
  cuts.push({land:r.land,net,layer:r.layer,before:sample(before),after:sample(after)});
 }
 return cuts;
}

export function preservedTail(t,start,end,shapes,pads){
 const [dx,dy]=start.map((v,i)=>v-end[i]);
 if(Math.abs(Math.abs(dx)-Math.abs(dy))>.0002||Math.abs(dx)<48)return;
 if(pads.some(p=>(p.layer===null||p.layer===t.layer)&&separation(t,p,lineDistance)<.001))return;
 const span=Math.round(Math.abs(dx)*.38);
 const step=roundPoint([end[0]+Math.sign(dx)*span,end[1]+Math.sign(dy)*span]);
 const keep=line(t.net,t.layer,t.r*2,start,step),tail=line(t.net,t.layer,t.r*2,step,end);
 for(const q of shapes){
  if(q===t||q.net!==t.net||!touches(t,q)||q.via&&near(q.a,end))continue;
  if(touches(tail,q)||!touches(keep,q))return;
 }
 return keep;
}

// Move a diagonal's junction along a neighbouring orthogonal run. The
// inserted orthogonal step preserves both outside anchors and 45° elbows.
export function jogs(axis,diagonal,widen=false){
 if(!axis||axis.via||diagonal.via||axis.r!==diagonal.r||axis.net!==diagonal.net||axis.layer!==diagonal.layer)return [];
 const u=[axis.a,axis.b].find(p=>samePoint(diagonal,p));
 if(!u)return [];
 const a=opposite(axis,u),v=opposite(diagonal,u),dx=u[0]-v[0],dy=u[1]-v[1],span=Math.abs(dx);
 if(Math.abs(span-Math.abs(dy))>.0002||span<24)return [];
 const k=u[0]===a[0]?1:u[1]===a[1]?0:-1;
 if(k<0||dist(u,a)<6)return [];
 const dir=[Math.sign(dx),Math.sign(dy)],res=[];
 for(const side of widen?[10,14,18,22]:[0])
 for(let step=6;step<=Math.min(42,span-12);step++)for(const ratio of [.4,.25,.6]){
  const along=Math.round(span*ratio);
  if(span-step-along<6||along<6)continue;
  const up=[...u],corner=v.map((n,i)=>n+dir[i]*along),turn=[...corner];
  up[k]-=dir[k]*step;turn[1-k]+=dir[1-k]*step;
  if((up[k]-a[k])*(u[k]-a[k])<=0||Math.abs(up[k]-a[k])<6)continue;
  const front=[];
  if(side){
   const sign=Math.sign(u[k]-a[k]),half=Math.round(Math.abs(u[k]-a[k])/2);
   if(sign*dir[k]>=0||half<side+8)continue;
   const start=[...a];start[k]+=sign*half;
   const shift=[...start];shift[k]+=sign*side;shift[1-k]+=dir[1-k]*side;
   up[k]+=dir[k]*side;up[1-k]+=dir[1-k]*side;
   if((up[k]-shift[k])*sign<8)continue;
   front.push(roundPoint(start),roundPoint(shift));
  }
  const points=[a,...front,roundPoint(up),roundPoint(turn),roundPoint(corner),v];
  const path=points.slice(1).map((p,i)=>line(axis.net,axis.layer,2*axis.r,points[i],p));
  res.push(edit(axis.net,[axis,diagonal],path,[junction(axis,a),junction(diagonal,v)],{jog:true}));
 }
 return res;
}
function* clearDiagonal(ctx,board,t,widen=false){
 const peers=board.shapes.filter(q=>q!==t&&q.net===t.net&&!q.via&&q.layer===t.layer&&
  (samePoint(q,t.a)||samePoint(q,t.b)));
 for(const a of peers){
  const routes=jogs(a,t,widen);
  if(!routes.length)continue;
  try{terminals(ctx,routes[0].old,routes[0].ports)}catch{continue}
  for(const route of routes)if(enoughSpace(ctx,board,route))yield route;
 }
}
function* signalMoves(ctx,board,job,v,guard,second){
 const old=board.shapes.filter(t=>touches(v,t)),ts=old.filter(t=>!t.via);
 check(old.length===3&&ts.length===2&&ts[0].layer!==ts[1].layer&&ts.every(t=>samePoint(t,v.a)),'非双侧接线孔');
 const ports=ts.map(t=>junction(t,opposite(t,v.a)));
 terminals(ctx,old,ports);
 const keep=board.shapes.filter(t=>!old.includes(t));
 const inset=guard.clearance*2+9;
 for(const {q,hits} of nearby(ctx,board,v,old,34)){
  if(gap(q,job.copper[0])<inset||hits.length>1)continue;
  const [diag]=hits;
  if(diag&&(diag.via||diag.layer!==guard.layer||[guard.net,job.net,v.net].includes(diag.net)))continue;
  const paths=ts.map((t,i)=>{
   const dest=ports[i].at,dirs=segment(q.a,dest,t.r*2,t.layer,t.net);
   const aligned=path=>{
    const p=path.at(-1).a;
    return Math.abs((p[0]-dest[0])*(v.a[1]-dest[1])-(p[1]-dest[1])*(v.a[0]-dest[0]))<.02;
   };
   return dirs.sort((a,b)=>Number(aligned(b))-Number(aligned(a))).find(path=>
    path.every(w=>!keep.some(s=>conflict(w,s))&&!ctx.b.features.some(f=>!clears(w,f,empty))));
  });
  if(!paths.every(Boolean))continue;
  const route=edit(v.net,old,[q,...paths.flat()],ports,{v,p:q.a});
  const open={...board,shapes:board.shapes.filter(t=>t!==diag)};
  if(!enoughSpace(ctx,open,route))continue;
  if(!second){
   if(!diag)yield [route];
   else for(const slide of clearDiagonal(ctx,edited(board,[route]),diag))yield [route,slide];
   continue;
  }
  if(!diag)continue;
  const push=board.shapes.filter(t=>t!==diag&&t.net===diag.net&&t.layer===diag.layer&&
   (samePoint(t,diag.a)||samePoint(t,diag.b)));
  const zone=edited({...open,shapes:open.shapes.filter(t=>!push.includes(t))},[route]);
  for(const anchor of extendAnchor(ctx,zone,job,second,guard)){
   const bottleneck=edited(board,[route,anchor]);
   for(const slide of clearDiagonal(ctx,bottleneck,diag,true)){
    yield [route,anchor,slide];break;
   }
  }
 }
}
function* repairs(ctx,board,job,guard,stranded){
 const net=job.net;
 const crowded=board.shapes.filter(t=>t.via&&t.net!==guard.net&&t.net!==net&&gap(job.copper[0],t)<2*guard.clearance+2)
  .sort((a,b)=>dist(a.a,job.p)-dist(b.a,job.p));
 if(crowded.length===2)for(const [via,second] of [crowded,crowded.slice().reverse()]){
  try{yield* signalMoves(ctx,board,job,via,guard,second)}catch{ /* fixed anchor */ }
 }
 for(const via of crowded.slice(0,4)){
  try{yield* signalMoves(ctx,board,job,via,guard)}catch{ /* fixed branch */ }
 }
 for(const via of stranded){
  try{for(const r of feedMoves(ctx,board,via,guard))yield [r]}catch{ /* fixed supply */ }
 }
}
// Resolve each independent cut before combining the complete set. Never
// chain arbitrary rip-ups or offer only half of a dependent correction.
export function protectPlanes(ctx,base,guards){
 check(base.jobs.length<=6,'联动范围过大');
 const added=[],assigned=new Set();
 for(const job of base.jobs){
  const own=base.detours.filter(t=>t.net===job.block);
  const trial=edited(ctx.b,[job,...own]);
  for(const guard of guards){
   const regions=regionsFor(trial,guard);
   if(regions.length===1)continue;
   check(regions.length===2&&regions[0].length>1&&regions[1].length===1,'铜区出现多处断开');
   const [isolated]=regions[1];
   let fixed,tried=0;
   for(const routes of repairs(ctx,trial,job,guard,[isolated])){
    if(++tried>32)break;
    if(routes.some(r=>r.old.some(t=>assigned.has(t)||base.old.includes(t))))continue;
    const next=edited(trial,routes);
    if(regionsFor(next,guard).length!==1)continue;
    fixed=routes.map(r=>({...r,relief:{land:job.j.land,layer:guard.layer,net:guard.net,
     via:isolated.id,count:guard.ids.size,inset:guard.clearance,kind:r.feed?'feed':r.jog?'jog':r.anchorPad?'anchor':'shift',
     ...(r.feed||r.anchorPad?{pad:r.feed??r.anchorPad}:{})}}));
    break;
   }
   check(fixed,'有限搜索范围内无法保留供电通路 '+job.j.land);
   for(const r of fixed)for(const t of r.old)assigned.add(t);
   added.push(...fixed);
  }
 }
 check(added.length&&added.length<=6,'未找到独立的铜区修正方案');
 const detours=[...base.detours,...added],all=[...base.jobs,...detours];
 const old=all.flatMap(t=>t.old),original=new Set(old);
 check(original.size===old.length&&old.every(t=>ctx.b.items.get(t.id)===t),'联动方案重复修改图元');
 const next=edited(ctx.b,all);
 for(const t of all.flatMap(g=>g.copper))
  check(!next.shapes.some(q=>q!==t&&conflict(q,t)),'联动方案相互冲突');
 return {jobs:base.jobs,detours,old};
}

// A second via can still close the passage after the first one moves.
// Preserve the incoming section including all its taps. A short step
// before the final diagonal keeps the plane open right up to the via.
// The top pad entry is fixed too.
function* extendAnchor(ctx,board,job,v,guard){
 const {net}=v;
 const all=board.shapes.filter(t=>touches(v,t));
 const stub=all.find(t=>t.layer===1),anchor=all.find(t=>t.layer===guard.layer);
 if(!stub||!anchor||all.length!==3||!samePoint(stub,v.a)||!samePoint(anchor,v.a)||length([stub])>40)return;
 const old=[v,stub,anchor],g=owner(ctx,old);
 const end=opposite(stub,v.a),dir=opposite(anchor,v.a),ports=[junction(stub,end),junction(anchor,dir)];
 const land=g.pads.filter(f=>f.kind==='PAD'&&f.layer===1&&separation({a:end,b:end,r:0},f,lineDistance)<0);
 if(land.length!==1||!land[0].mapped||!ctx.host.some(t=>t.id===land[0].componentId&&!t.locked))return;
 const allowed=new Set(land),distance=2*guard.clearance+9;
 const carry=preservedTail(anchor,dir,v.a,board.shapes,g.pads);
 if(!carry)return;
 for(let n=6;n<=22;n++)for(const [dx,dy] of [[n,0],[-n,0],[0,n],[0,-n]]){
  if((dir[0]-v.a[0])*dx+(dir[1]-v.a[1])*dy>=0)continue;
  const p=roundPoint([v.a[0]+dx,v.a[1]+dy]),q=relocated(v,p);
  if(gap(q,job.copper[0])<distance)continue;
  const entry=segment(p,end,stub.r*2,1,net);
  for(const path of entry){
   const corner=roundPoint([carry.b[0]+dx,carry.b[1]+dy]);
   const extra=[carry,line(net,guard.layer,anchor.r*2,carry.b,corner),line(net,guard.layer,anchor.r*2,corner,p)];
   const route=edit(net,old,[q,...path,...extra],ports,{v,p,anchorPad:land[0].label});
   if(enoughSpace(ctx,board,route,allowed,carry)){
    yield route;break;
   }
  }
 }
}
