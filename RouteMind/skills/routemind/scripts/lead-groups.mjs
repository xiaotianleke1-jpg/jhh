// Treat a hand-routed top-side fanout as an indivisible terminal.
// A ratline may point to any member. Validate the native tree on the
// contracted copper graph before considering a new connection.
import {isDeepStrictEqual as eq} from 'node:util';
const check=(ok,m)=>{if(!ok)throw Error(m)};
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export function leadGroup(g,rows,rats,net,memberTips=false){
 const {tracks,pads,connected,parts,ends}=g;
 check(tracks.length&&tracks.length<=200&&parts>=2&&parts<=pads.length&&tracks.every(t=>
  t.net===net&&!t.value.groupId&&!t.value.partitionId&&!t.value.ruleName&&
  (t.via?t.value.viaType==='NORMAL'&&!t.value.unusedInnerLayers?.length: t.type==='LINE'&&t.layer===1)),
  '仅能保留顶层出线和普通通孔 '+net);
 const owners=new Map(),ports=[];
 function put(key,group,at,type){
  check(!owners.has(key),'重复的原生端点编号');
  owners.set(key,{group,at,type});
 }
 for(const p of pads){
  if(owners.has(p.id.replace('/','')))continue;
  const members=pads.filter(t=>connected(p,t)),lines=tracks.filter(t=>connected(p,t)),i=ports.length;
  const holes=lines.filter(t=>t.via),open=ends.filter(([id])=>lines.some(t=>t.id===id));
  check(members.length&&(!lines.length?members.length===1:holes.length+open.length===1),
   '每个保留分支需要一个明确的出口 '+p.label);
  for(const pad of members)put(pad.id.replace('/',''),i,pad.center,'SMD Pad');
  for(const t of lines){
   const end=open.find(([id])=>t.id===id);
   // Native ratlines sometimes name the end of a short branch beside
   // the via, rather than the via itself. Only accept a measured end
   // of that exact track on a component with a unique through exit.
   put(t.id,i,t.via?t.a:end?t[end[1]]:null,t.via?'Via':'Track');
   if(memberTips&&!t.via&&holes.length===1)owners.get(t.id).tips=[t.a,t.b];
  }
  const labels=members.map(t=>t.label);
  if(!lines.length)ports.push({kind:'pad',at:p.center,labels});
  else if(holes.length)ports.push({kind:'via',id:holes[0].id,at:holes[0].a,radius:holes[0].r,labels});
  else{
   const [id,side]=open[0],line=lines.find(t=>t.id===id);
   ports.push({kind:'end',id,at:line[side],labels});
  }
 }
 check(owners.size===pads.length+tracks.length&&ports.length===parts,'存在未接入焊盘的原线或过孔 '+net);
 const links=rats.filter(r=>r.net===net),errors=rows.filter(e=>e.net===net);
 const remaining=new Set(links.flatMap(t=>[t.startId,t.endId])),groups=ports.map((_,i)=>i);
 check(links.length===parts-1&&errors.length===remaining.size,'原有分支与飞线计数不符 '+net);
 for(const e of errors){
  const q=e.explanation?.errData,t=owners.get(q?.obj1);
  check((t?.at||t?.tips)&&e.errorType==='Connection Error'&&e.explanation.param?.type==='ConnectError'&&
   q.net===net&&t.type===q.obj1Type&&t.type===e.errorObjType&&eq(e.objs,[q.obj1])&&
   eq(q.layerIds,[t.type==='Via'?12:1])&&remaining.delete(q.obj1),'断路对象与原有分支不符 '+net);
 }
 function tip(t,point){
  if(!t)return;
  const at=[point.x,point.y];
  const matches=(t.tips??(t.at?[t.at]:[])).filter(p=>distance(p,at)<.0001);
  if(matches.length===1)return matches[0];
 }
 const air=links.map(r=>{
  const a=owners.get(r.startId),b=owners.get(r.endId);
  const from=tip(a,r.start),to=tip(b,r.end);
  check(!remaining.size&&from&&to&&groups[a.group]!==groups[b.group]&&r.locked===false&&
   Math.abs(distance(from,to)-r.length)<.001,'飞线未覆盖独立分支或位置不符 '+net);
  const old=groups[b.group],target=groups[a.group];
  for(let i=0;i<groups.length;i++)if(groups[i]===old)groups[i]=target;
  return [from,to];
 });
 check(new Set(groups).size===1,'原有出线未被飞线完整覆盖');
 return {seed:tracks,ports,air,span:links.reduce((s,t)=>s+t.length,0)};
}
