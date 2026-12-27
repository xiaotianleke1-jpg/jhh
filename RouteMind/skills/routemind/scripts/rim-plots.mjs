import {isDeepStrictEqual as equal} from 'node:util';
import {plotStream,fileDigests} from './cam-files.mjs';
import {sector} from './rim-geometry.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const probe='FlyingProbeTesting.json';
const layers=['Gerber_TopLayer.GTL','Gerber_TopPasteMaskLayer.GTP','Gerber_TopSolderMaskLayer.GTS'];
const norm=a=>Math.hypot(...a),sub=(a,b)=>a.map((v,i)=>v-b[i]);
const near=(a,b)=>norm(sub(a,b))<.003;
const move=/^G0([123])X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D0([12])\*$/;
const point=(m,xy)=>sub([m[2]/2540,m[3]/2540],xy);

// Offset the six authored edges by 1 mil for the supported top mask.
// Four convex corners get a clockwise join about the original vertex.
function contour(edges,mask){
 if(!mask)return edges;
 const extended=edges.map(({start,end,sweep})=>{
  const [dx,dy]=sub(end,start),len=Math.hypot(dx,dy);
  const offset=p=>p.map((v,i)=>v+(sweep?-Math.sign(sweep)*v/norm(p):[-dy,dx][i]/len));
  return {start:offset(start),end:offset(end),sweep};
 });
 return extended.flatMap((e,i)=>{
  const next=extended[(i+1)%extended.length];
  return near(e.end,next.start)?[e]:[e,{start:e.end,end:next.start,sweep:-1,corner:edges[i].end}];
 });
}
function verifyRegion(rows,xy,edges,r){
 let prev,first,i=0,min=Infinity;
 for(const row of rows){
  const m=move.exec(row);
  check(m&&((m[1]==='1')===(m[4]===undefined))&&m[6]===(prev?'1':'2'),'扇形光绘路径指令有误');
  const p=point(m,xy);
  if(!prev){check(m[1]==='1'&&near(p,edges[0].start),'扇形起点异常');first=prev=p;continue}
  if(m[1]==='1'&&equal(prev,p))continue;
  const e=edges[i++],dir=m[1]==='1'?0:m[1]==='2'?-1:1;
  check(e&&near(prev,e.start)&&near(p,e.end)&&dir===Math.sign(e.sweep),'光绘区域偏离预计边界');
  const v=sub(p,prev);
  if(dir){
   const center=[prev[0]+m[4]/2540,prev[1]+m[5]/2540],a=sub(prev,center),b=sub(p,center);
   check(near(center,e.corner??[0,0])&&Math.abs(norm(a)-norm(b))<.003&&dir*(a[0]*b[1]-a[1]*b[0])>0,
    '光绘圆心或弧向不符');
   min=Math.min(min,Math.abs(norm(center)-norm(a)),Math.abs(norm(center)-norm(b)));
  }else{
   const t=Math.max(0,Math.min(1,-(prev[0]*v[0]+prev[1]*v[1])/norm(v)**2));
   min=Math.min(min,norm(prev.map((x,k)=>x+t*v[k])));
  }
  prev=p;
 }
 check(i===edges.length&&equal(first,prev),'光绘区域未闭合');
 return min-r;
}
function layer(text,targets,mask){
 const rows=plotStream(text).commands.split('\n'),seen=new Set(),result=[];
 let dark=true,min=Infinity;
 check(rows.includes('%FSLAX45Y45*%')&&rows.includes('%MOMM*%'),'无法确定光绘坐标单位');
 for(let i=0;i<rows.length;i++){
  const row=rows[i];
  if(row==='%LPD*%')dark=true;
  if(row==='%LPC*%')dark=false;
  if(row!=='G36*'){result.push(row);continue}
  const m=move.exec(rows[i+1]);
  const hits=m?targets.flatMap(t=>{
   const pts=contour(t.edges,mask),p=point(m,t.g.xy);
   return pts.flatMap((e,k)=>near(p,e.start)?[{t,pts:pts.slice(k).concat(pts.slice(0,k))}]:[]);
  }):[];
  if(!hits.length){result.push(row);continue}
  const [{t,pts}]=hits,j=rows.indexOf('G37*',i+1);
  check(hits.length===1&&dark&&!seen.has(t.id)&&j>i&&j-i<40,'扇形光绘区域极性或数量异常');
  const gap=verifyRegion(rows.slice(i+1,j),t.g.xy,pts,t.g.diameter/2);
  check(Math.abs(gap-(t.gap-(mask?1:0)))<.01,'实际曝光退让距离不符');
  min=Math.min(min,gap);
  seen.add(t.id);result.push('CHECKED '+t.id);i=j;
 }
 check(seen.size===targets.length,'光绘未覆盖全部目标焊盘');
 return {commands:result.join('\n'),min:Math.floor(min*1000)/1000};
}
function audit(files,groups,after){
 const targets=groups.flatMap(g=>g.pads.map(p=>{
  const gap=after?g.gapMil:0;
  const {edges}=sector(after?p.after:p.before,g.diameter/2+gap);
  return {g,gap,edges,id:g.ref+'_'+p.num};
 }));
 const table=JSON.parse(files.get(probe)),base=new Map(files),margin=[];
 for(const {id,edges} of targets){
  const pins=table.pins.rows.filter(row=>row[1]===id);
  check(pins.length===1&&pins[0][8]==='P'&&pins[0][11]===0&&pins[0][12]===0&&pins[0][13]===0,'飞针标识或孔径异常');
  for(const k of [0,1]){
   const vals=edges.map(e=>e.start[k]);
   check(Math.abs(pins[0][9+k]-Math.max(...vals)+Math.min(...vals))<.001,'飞针焊盘尺寸未对应扇形边界');
   pins[0][9+k]=null;
  }
 }
 base.set(probe,JSON.stringify(table));
 for(const name of layers){
  const {commands,min}=layer(files.get(name),targets,name.endsWith('.GTS'));
  margin.push(min);base.set(name,commands);
 }
 for(const [k,v] of files)if(k.startsWith('Gerber_')&&!layers.includes(k))base.set(k,plotStream(v).commands);
 return {digests:fileDigests(base),margin};
}
export function compareRims(before,after,groups){
 const a=audit(before,groups,false),b=audit(after,groups,true);
 check(equal(a.digests,b.digests),'非目标光绘、钻孔或飞针内容发生变化');
 return {regions:groups.length*12,pins:groups.length*4,copperMil:b.margin[0],pasteMil:b.margin[1],maskMil:b.margin[2]};
}
