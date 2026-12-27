// Sample the even-odd fill of a Gerber region. The raster spans this entire
// polygon, so cropping the display cannot close an alternate path. No use
// of track widths as a proxy for poured copper or current capacity.
const check=(ok,m)=>{if(!ok)throw Error(m)};
const round=x=>+x.toFixed(3);
export function fillGrid(path,step=1){
 check(Number.isFinite(step)&&step>=.25&&step<=4&&path.length>=4&&path.length<=120000,'光绘采样范围不支持');
 let left=Infinity,right=-Infinity,low=Infinity,high=-Infinity;
 for(const [x,y] of path){
  check(Number.isFinite(x)&&Number.isFinite(y),'光绘坐标无效');
  left=Math.min(left,x);right=Math.max(right,x);
  low=Math.min(low,y);high=Math.max(high,y);
 }
 check(path[0][0]===path.at(-1)[0]&&path[0][1]===path.at(-1)[1],'光绘轮廓未闭合');
 const x0=(Math.floor(left/step)-1.5)*step,y0=(Math.floor(low/step)-1.5)*step;
 const w=Math.ceil((right-x0)/step)+3,h=Math.ceil((high-y0)/step)+3;
 check(w*h<=9200000&&Math.max(w,h)<=24000,'光绘采样网格过大');
 const index=([x,y])=>{
  const a=Math.round((x-x0)/step),b=Math.round((y-y0)/step);
  check(a>=1&&a<w-1&&b>=1&&b<h-1,'供电孔超出光绘范围');
  return b*w+a;
 };
 const xy=i=>[round(x0+(i%w)*step),round(y0+Math.floor(i/w)*step)];
 const crossings=Array.from({length:h},()=>[]);
 let count=0;
 for(let i=1;i<path.length;i++){
  let a=path[i-1],b=path[i];
  if(a[1]===b[1])continue;
  if(a[1]>b[1])[a,b]=[b,a];
  for(let row=Math.ceil((a[1]-y0)/step);row<Math.ceil((b[1]-y0)/step);row++){
   check(++count<=2500000,'光绘扫描线过多');
   const x=a[0]+(b[0]-a[0])*(y0+row*step-a[1])/(b[1]-a[1]);
   crossings[row].push(Math.ceil((x-x0)/step));
  }
 }
 const cells=new Int32Array(w*h);
 for(const [i,edges] of crossings.entries()){
  check(edges.length%2===0,'光绘奇偶填充失败');
  edges.sort((a,b)=>a-b);
  for(let j=0;j<edges.length;j+=2)cells.fill(1,i*w+edges[j],i*w+edges[j+1]);
 }
 return {cells,w,h,step,xy,index};
}

// Exact squared distance to the nearest outside sample. First measure the
// horizontal runs, then take the lower envelope of parabolas in each column.
export function boundaryDistance({cells,w,h}){
 for(let row=0;row<h;row++){
  const start=row*w,end=start+w;
  let dx=0;
  for(let i=start;i<end;i++)cells[i]=cells[i]?++dx:(dx=0);
  dx=0;
  for(let i=end-1;i>=start;i--){
   dx=cells[i]?dx+1:0;
   cells[i]=Math.min(dx,cells[i])**2;
  }
 }
 const sites=new Int32Array(h),cost=new Int32Array(h),cuts=new Float64Array(h);
 for(let x=0;x<w;x++){
  let top=0;
  sites[0]=0;cuts[0]=-Infinity;
  for(let y=0;y<h;y++)cost[y]=cells[y*w+x];
  for(let y=1;y<h;y++){
   let t;
   for(;;){
    const k=sites[top];
    t=(cost[y]+y*y-cost[k]-k*k)/(2*(y-k));
    if(t>cuts[top])break;
    top--;
   }
   sites[++top]=y;cuts[top]=t;
  }
  for(let y=0,j=0;y<h;y++){
   while(j<top&&cuts[j+1]<=y)j++;
   const k=sites[j];
   cells[y*w+x]=cost[k]+(y-k)*(y-k);
  }
 }
 return cells;
}

// Widest path over four-neighbour cells. Enqueue from the highest available
// level first. A cell's own clearance caps all incoming paths, hence its first
// insertion is optimal. FIFO within each level keeps the witness reproducible.
export function traceBands(grid,start,targets){
 const {cells,w,index,xy,step}=grid;
 const src=index(start),left=new Set(targets.map(index));
 check(cells[src]&&left.size===targets.length&&!left.has(src)&&[...left].every(i=>cells[i]),'光绘采样孔位重合或落在边界外');
 const first=new Map(),last=new Map(),parent=new Int32Array(cells.length),next=new Int32Array(cells.length);
 let level=cells[src],reached=0;
 function put(i,p){
  if(!cells[i]||parent[i])return;
  const d=Math.min(cells[i],level);
  parent[i]=p;
  if(first.get(d))next[last.get(d)]=i;else first.set(d,i);
  last.set(d,i);reached++;
 }
 put(src,src);
 while(reached&&left.size){
  while(!first.get(level))level--;
  const i=first.get(level);
  first.set(level,next[i]);reached--;
  left.delete(i);
  put(i-1,i);put(i+1,i);put(i-w,i);put(i+w,i);
 }
 return targets.map(point=>{
  let k=index(point);
  if(!parent[k])return null;
  let min=cells[k],pinch=k,previous,steps=0;
  const path=[];
  for(;;){
   if(cells[k]<min){min=cells[k];pinch=k}
   const direction=parent[k]-k;
   if(previous!==direction)path.push(xy(k));
   previous=direction;
   if(k===src)break;
   k=parent[k];steps++;
  }
  // Half a sample per side places the boundary between cell centres.
  return {mil:round((2*Math.sqrt(min)-1)*step),at:xy(pinch),path:path.reverse(),steps};
 });
}

// Sweep cells in descending order of squared clearance. Two terminals first
// meet exactly at the largest threshold that still connects them. Buckets
// avoid sorting millions of cells and one pass measures all terminal pairs.
export function allPairs(grid,points){
 const {cells,w,index,step}=grid,sites=points.map(index),n=sites.length;
 check(n>=2&&n<=96&&new Set(sites).size===n&&sites.every(i=>cells[i]>0),'供电孔过多、重合或位于光绘边界外');
 const cap=Math.max(...sites.map(i=>cells[i])),bins=new Int32Array(cap+1);
 const next=new Int32Array(cells.length),parent=new Int32Array(cells.length);
 for(let i=0;i<cells.length;i++)if(cells[i]){
  const d=Math.min(cells[i],cap);
  next[i]=bins[d];bins[d]=i;
 }
 const groups=new Map(sites.map((p,i)=>[p,[i]]));
 const matrix=Array.from({length:n},()=>Array(n).fill(null));
 let pending=n*(n-1)/2;
 function root(a){
  while(parent[a]>0){
   if(parent[parent[a]]>0)parent[a]=parent[parent[a]];
   a=parent[a];
  }
  return a;
 }
 function merge(a,b,d){
  if(!parent[b])return;
  a=root(a);b=root(b);
  if(a===b)return;
  // Keep terminal lists at roots. With two equal types, merge by size.
  const ga=groups.get(a),gb=groups.get(b);
  if(ga&&gb){
   const mil=round((2*Math.sqrt(d)-1)*step);
   for(const i of ga)for(const j of gb){
    matrix[i][j]=matrix[j][i]=mil;
    pending--;
   }
   ga.push(...gb);groups.delete(b);
  }
  if(!ga&&(gb||parent[b]<parent[a]))[a,b]=[b,a];
  parent[a]+=parent[b];parent[b]=a;
 }
 for(let d=cap;d>0&&pending;d--)for(let i=bins[d];i&&pending;i=next[i]){
  parent[i]=-1;
  merge(i,i-1,d);merge(i,i+1,d);merge(i,i-w,d);merge(i,i+w,d);
 }
 return matrix;
}

export function pairStats(a,b){
 check(a.length===b.length&&a.length>=2,'原始孔组数量变化');
 let decreased=0,increased=0,missing=0,count=0,loss=0;
 for(let i=0;i<a.length;i++)for(let j=i+1;j<a.length;j++){
  count++;
  const x=a[i][j],y=b[i][j];
  if(!Number.isFinite(x)||!Number.isFinite(y))missing++;
  else if(y>x)increased++;
  else if(y<x){decreased++;loss=Math.max(loss,round(x-y))}
 }
 return {count,decreased,increased,missing,loss};
}

// Each relief operation has a fixed witness via. Compare it to the same
// destinations in the same original region; never substitute a closer via.
function sample(region,work,step){
 const grid=fillGrid(region.path,step);
 boundaryDistance(grid);
 const points=new Map(region.vias.map(t=>[t.id,t.a]));
 const ids=[work[0].via,...work[0].targets],sites=ids.map(k=>points.get(k));
 check(sites.every(Boolean),'重开后供电孔不在同一块铜区');
 const matrix=allPairs(grid,sites);
 const routes=work.map(({via,targets})=>{
  const start=points.get(via),other=targets.map(k=>points.get(k));
  check(start&&other.every(Boolean),'重开后供电孔不在同一块铜区');
  return traceBands(grid,start,other).map((t,i)=>{
   check(t,'栅格上未找到连续供电通路');
   check(t.mil===matrix[ids.indexOf(via)][ids.indexOf(targets[i])],'两种通路搜索的估算不一致');
   return {...t,from:start,to:other[i]};
  });
 });
 return {routes,matrix};
}
export function compareBands(before,after,detours){
 const groups=new Map(),reports=[];
 for(const {relief:r} of detours){
  if(!r)continue;
  const find=review=>{
   const a=review.regions.get(r.layer)?.filter(g=>g.net===r.net&&g.vias.some(p=>p.id===r.via));
   check(a?.length===1,'通路分析缺少唯一同网铜区');
   return a[0];
  };
  const old=find(before),next=find(after);
  if(!groups.has(old))groups.set(old,{next,work:[]});
  const group=groups.get(old);
  check(next===group.next,'原供电孔跨多个铜区');
  if(group.work.some(t=>t.via===r.via))continue;
  const targets=old.vias.map(t=>t.id).filter(id=>id!==r.via).sort();
  check(targets.length>0&&targets.length<=96&&new Set(targets).size===targets.length,'供电孔组过大或重复');
  group.work.push({...r,targets});
 }
 for(const [old,{next,work}] of groups){
  const runs=[1,.8].map(step=>{
   const b=sample(old,work,step),a=sample(next,work,step);
   return {step,b:b.routes,a:a.routes,pairs:{step,...pairStats(b.matrix,a.matrix)}};
  });
  for(const [i,w] of work.entries()){
   const slices=runs.map(({step,b,a})=>{
    const deltas=w.targets.map((_,k)=>round(a[i][k].mil-b[i][k].mil));
    return {step,deltas,loss:Math.max(0,-Math.min(...deltas)),gain:Math.max(0,...deltas)};
   });
   const chosen=runs[1],b=chosen.b[i],a=chosen.a[i];
   const best=w.targets.map((_,k)=>{
    const d=slices.map(r=>r.deltas[k]);
    const drop=-Math.min(...d),increase=Math.max(...d);
    return {k,drop,increase,steps:b[k].steps+a[k].steps};
   }).sort((x,y)=>y.drop-x.drop||y.increase-x.increase||x.steps-y.steps);
   const worst=best[0].drop>0?best[0]:best.sort((x,y)=>y.increase-x.increase||x.steps-y.steps)[0];
   const k=worst.k;
   const stats=slices.map((t,j)=>({step:t.step,loss:t.loss,gain:t.gain,
    mil:[runs[j].b[i][k].mil,runs[j].a[i][k].mil]}));
   reports.push({land:w.land,layer:w.layer,net:w.net,count:w.targets.length,stats,
    pairs:runs.map(t=>t.pairs),before:b[k],after:a[k]});
  }
 }
 return reports;
}
export function requireBands(paths){
 check(paths.length>0,'缺少原生光绘通路复核');
 for(const t of paths){
  check(t.count>0&&t.stats.length===2&&t.stats.every((s,i)=>s.step===[1,.8][i]&&s.loss===0&&
   s.mil[0]>0&&s.mil[1]>=s.mil[0]),
   '供电通路栅格估算变窄，请人工复核 '+t.land+' / '+t.net);
  check(t.pairs?.length===2&&t.pairs.every((p,i)=>p.step===t.stats[i].step&&p.count===t.count*(t.count+1)/2&&
   p.decreased===0&&p.loss===0&&p.missing===0),'供电孔对存在未判定或变窄的通路 '+t.land);
 }
}
