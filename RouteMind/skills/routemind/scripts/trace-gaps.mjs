// Contract the surviving copper before pairing the measured open tips.
// An island may have no pad at all. No native link or exposed end can be lost.
import {isDeepStrictEqual as eq} from 'node:util';
import {lineDistance} from './copper.mjs';
import {separation} from './features.mjs';
const check=(ok,m)=>{if(!ok)throw Error(m)};
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);

export function traceGaps(g,rows,rats,net){
 const {tracks,pads,connected,parts,ends}=g;
 const links=rats.filter(r=>r.net===net),errors=rows.filter(e=>e.net===net);
 const copper=[...tracks,...pads],roots=[];
 const group=t=>roots.findIndex(p=>connected(t,p));
 for(const t of copper)if(group(t)<0)roots.push(t);
 check(roots.length===parts&&parts>=2&&links.length===parts-1&&links.length<=16&&
  errors.length===ends.length&&ends.length===2*links.length,'线头、铜段与原生飞线数量不符 '+net);
 check(tracks.length<=600&&tracks.every(t=>t.net===net&&t.id&&!t.value.partitionId&&
  !t.value.groupId&&!t.value.ruleName&&(t.via?t.value.viaType==='NORMAL'&&!t.value.unusedInnerLayers?.length:
   t.type==='LINE'&&t.r>0&&dist(t.a,t.b)>0)),'断路包含未知或复合图元 '+net);
 const byId=new Map(tracks.map(t=>[t.id,t]));
 check(byId.size===tracks.length,'原线编号重复 '+net);
 const tips=new Map();
 for(const [id,side] of ends){
  const t=byId.get(id);
  check(t&&!t.via&&['a','b'].includes(side)&&!tips.has(id),'线头缺失或同一原线有两个游离端 '+net);
  tips.set(id,{id,side,at:t[side],layer:t.layer,width:2*t.r,group:group(t),locked:t.value.locked});
 }
 const pending=new Set(tips.keys());
 for(const e of errors){
  const q=e.explanation?.errData,p=tips.get(q?.obj1);
  check(p&&pending.delete(p.id)&&e.errorType==='Connection Error'&&e.errorObjType==='Track'&&
   q.obj1Type==='Track'&&e.explanation.param?.type==='ConnectError'&&q.net===net&&
   eq(q.layerIds,[p.layer])&&eq(e.objs,[p.id]),'原生错误与线头身份不符 '+net);
 }
 const used=new Set(),groups=roots.map((_,i)=>i);
 const take=(id,p)=>{
  const t=tips.get(id);
  check(t&&!used.has(id)&&dist(t.at,[p?.x,p?.y])<.0001,'飞线无法定位到唯一线头 '+net);
  used.add(id);
  return t;
 };
 const breaks=links.map(r=>{
  const a=take(r.startId,r.start),z=take(r.endId,r.end);
  check(r.locked===false&&Math.abs(dist(a.at,z.at)-r.length)<.001&&a.layer===z.layer&&a.width===z.width,
   '缺口两侧线宽或层号不一致，或飞线锁定 '+net);
  const left=groups[a.group],right=groups[z.group];
  check(left!==right,'飞线重复连接同一铜段 '+net);
  for(let i=0;i<groups.length;i++)if(groups[i]===right)groups[i]=left;
  return {from:a,to:z,layer:a.layer,width:a.width};
 });
 check(!pending.size&&used.size===tips.size&&new Set(groups).size===1,'飞线未覆盖所有分支 '+net);
 const islands=roots.filter(t=>!pads.some(p=>connected(t,p))).length;
 return {seed:tracks,breaks,islands,air:breaks.map(r=>[r.from.at,r.to.at]),span:links.reduce((s,r)=>s+r.length,0)};
}

export function checkInterval(j,cut,lines,previous){
 const {from,to,layer,width}=cut;
 const source=id=>j.seed.find(t=>t.id===id);
 const before=source(from.id),after=source(to.id);
 const fail='补线没有沿用原有线头、层或线宽 '+j.net;
 check(before&&after&&lines.length&&eq(before[from.side],from.at)&&eq(after[to.side],to.at)&&
   eq(lines[0].a,from.at)&&eq(lines.at(-1).b,to.at)&&[before,after,...lines].every(t=>
    !t.via&&t.net===j.net&&t.layer===layer&&2*t.r===width),fail);
 const points=[before[from.side==='a'?'b':'a'],from.at,...lines.map(t=>t.b),after[to.side==='a'?'b':'a']];
 const turn=Math.cos(45.05*Math.PI/180);
 for(let i=1;i<points.length-1;i++){
  const [p,q,r]=points.slice(i-1,i+2);
  const dot=(q[0]-p[0])*(r[0]-q[0])+(q[1]-p[1])*(r[1]-q[1]);
  check(dot>=turn*dist(p,q)*dist(q,r)-1e-7,'补线转角过大 '+j.net);
 }
 for(const [i,t] of lines.entries()){
  const dx=Math.abs(t.a[0]-t.b[0]),dy=Math.abs(t.a[1]-t.b[1]);
  check(dist(t.a,t.b)>=1&&eq(t.a,points[i+1])&&(dx===0||dy===0||Math.abs(dx-dy)<.00011||
    lines.length===1&&Math.abs(dx-dy)<=.01&&Math.abs(Math.atan2(dy,dx)-Math.PI/4)<=.05*Math.PI/180),fail);
  for(const pad of j.pads??[])if(pad.layer===layer)
   check(separation(t,pad,lineDistance)>0,'补线与原有同网焊盘额外相交 '+j.net);
  for(const other of [...j.seed,...previous,...lines.slice(0,Math.max(0,i-1))]){
   if(other===before&&!i||other===after&&i===lines.length-1||!other.via&&other.layer!==layer)continue;
   const d=lineDistance(t.a,t.b,other.a,other.b);
   check(d>t.r+other.r,'补线与原有同网分支或其他补线额外相交 '+j.net);
  }
 }
}
