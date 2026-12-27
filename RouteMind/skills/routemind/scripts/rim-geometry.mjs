// Restricted to a concentric annular sector with two arcs per rim and
// two straight sides. Coordinates are in mil relative to the NPTH centre.
const check=(ok,m)=>{if(!ok)throw Error(m)};
const close=(a,b,t=.001)=>Math.abs(a-b)<t;
const norm=a=>Math.hypot(...a);
const cross=([x,y],[X,Y])=>x*Y-X*y;
const dot=([x,y],[X,Y])=>x*X+y*Y;
const round=(n,p=4)=>+n.toFixed(p);
const rad=Math.PI/180;
export function sector(path,inner){
 check(Array.isArray(path)&&path.length===24&&path.every(v=>Number.isFinite(v)||v==='L'||v==='ARC')&&
  path[0]===path.at(-2)&&path[1]===path.at(-1)&&Number.isFinite(inner)&&inner>0,'需要闭合的六段圆环焊盘');
 const edges=[];
 let start=path.slice(0,2);
 for(let i=2;i<path.length;){
  const op=path[i++],sweep=op==='ARC'?path[i++]:0,end=path.slice(i,i+2);
  check((op==='L'||op==='ARC'&&Number.isFinite(sweep)&&Math.abs(sweep)>10&&Math.abs(sweep)<60)&&
   [start,end].every(v=>v.length===2&&v.every(Number.isFinite)),'不支持的焊盘圆弧或直边');
  edges.push({start,end,sweep,i});start=end;i+=2;
 }
 const outer=Math.max(...edges.map(e=>norm(e.end)));
 check(edges.length===6&&outer>inner&&edges.filter(e=>e.sweep).length===4,'圆环内外径或弧段数不符');
 let area=0,minimum=Infinity;
 for(const e of edges){
  const {start:a,end:b,sweep}=e,ra=norm(a),rb=norm(b);
  const near=close(ra,inner),other=close(rb,inner);
  check((near||close(ra,outer))&&(other||close(rb,outer)),'顶点不在指定圆环上');
  e.inner=near;
  area+=cross(a,b)/2;
  if(!sweep){
   const [x,y]=near?[a,b]:[b,a];
   check(near!==other&&dot(x,y)>dot(x,x)&&dot(x,y)>.96*ra*rb,'直边穿过内圆或偏转过大');
   minimum=Math.min(minimum,norm(x));
   continue;
  }
  const theta=sweep*rad,k=2*Math.tan(theta/2);
  const center=[(a[0]+b[0])/2-(b[1]-a[1])/k,(a[1]+b[1])/2+(b[0]-a[0])/k];
  const radius=Math.hypot(a[0]-center[0],a[1]-center[1]);
  check(near===other&&near===(sweep>0)&&norm(center)<.002,'圆弧方向或圆心不符');
  minimum=Math.min(minimum,radius-norm(center));
  area+=radius**2*(theta-Math.sin(theta))/2;
 }
 const turns=edges.filter(e=>e.sweep>0),outside=edges.filter(e=>e.sweep<0);
 check(turns.length===2&&outside.length===2&&area<0,'内外圆弧不成对');
 const mid=turns.find(e=>turns.some(q=>q.start===e.end||q.start[0]===e.end[0]&&q.start[1]===e.end[1]))?.end;
 const far=outside.find(e=>outside.some(q=>q.start[0]===e.end[0]&&q.start[1]===e.end[1]))?.end;
 check(mid&&far&&dot(mid,far)>0&&Math.abs(cross(mid,far))<.001*outer&&
  turns.every(e=>close(e.sweep,turns[0].sweep))&&outside.every(e=>close(e.sweep,outside[0].sweep))&&
  turns[0].sweep<=-outside[0].sweep&&-outside[0].sweep<45,'需要同轴、对称且小于四分之一圆的接地焊盘');
 return {edges,outer,mid,area:-area,minimum};
}
export function recess(path,radius,gap){
 const s=sector(path,radius),to=radius+gap;
 check(Number.isFinite(gap)&&gap>0&&gap<=(s.outer-radius)*.15,'退让量超过支持的焊盘宽度比例');
 const next=path.slice();
 for(const e of s.edges)if(close(norm(e.end),radius)){
  for(const k of [0,1])next[e.i+k]=round(e.end[k]*to/norm(e.end));
 }
 next[0]=next.at(-2);next[1]=next.at(-1);
 const t=sector(next,to);
 check(close(t.outer,s.outer)&&t.minimum>to-.005&&t.area<s.area&&t.area>.90*s.area,'退让后外径、内缘或铜面积异常');
 return {path:next,axis:s.mid,outer:round(t.outer),beforeMil2:round(s.area),afterMil2:round(t.area),
  reductionPct:round(100*(1-t.area/s.area)),lowerMil:Math.floor((t.minimum-radius)*1000)/1000};
}
