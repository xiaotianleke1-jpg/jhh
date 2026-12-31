// Tune grid paths by adding chamfered jogs. Work in whole grid steps;
// the same construction applies to cardinal and 45-degree diagonals.
import {lineDistance} from './copper.mjs';
// An already tuned trace may fold back into an apparently empty bay. Check
// the proposed offset against every original span except the one it replaces.
function freeOnTrace(points,path,skip,r){
 for(let i=1;i<points.length;i++){
  for(let j=1;j<path.length;j++){
   if(j!==skip&&lineDistance(points[i-1],points[i],path[j-1],path[j])<r.widthMil+r.clearanceMil-1e-7)return false;
  }
 }
 return true;
}
const dist=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
export const length=p=>p.slice(1).reduce((s,v,i)=>s+dist(p[i],v),0);
const cost=p=>length(p)+4*p.length+5*p.slice(1).filter((v,i)=>dist(p[i],v)<3.5).length;
export function simplify(routes,grid){
  for(const order of [routes,[...routes].reverse()])for(const t of order){
    const others=routes.filter(v=>v!==t);
    for(const reverse of [false,true]){
      const alt=grid.solve(t.link,others,{reverse,bias:1,bend:4});
      if(alt.path&&cost(alt.path)<cost(t.path))t.path=alt.path;
    }
  }
}
function polish(t,grid,routes,r){
  const wall=grid.prepare(t.link,routes.filter(o=>o!==t));
  const path=t.path;
  const end=path.at(-1),prev=path.at(-2),p=path.at(-3),q=path.at(-4);
  if(q&&dist(p,prev)<r.widthMil){
    const alternative=p.map((v,i)=>v===q[i]?v:end[i]);
    const off=dist(alternative,t.link.pad.center);
    if(dist(alternative,end)<=r.widthMil/2&&off<3&&
       (alternative[0]===p[0]||alternative[1]===p[1])&&
       (prev[0]===end[0]||prev[1]===end[1])){
      const dir=Math.sign(alternative[0]-p[0])+Math.sign(alternative[1]-p[1])*grid.W;
      let ok=true;
      for(let k=0;k<=dist(p,alternative)/r.stepMil;k++)if(wall[grid.index(p)+k*dir])ok=false;
      if(ok)path.splice(-2,2,alternative);
    }
  }
  // Replace short stair-steps by an equivalent one- or two-line path.
  for(let i=1;i<path.length;i++){
    if(dist(path[i-1],path[i])>=r.widthMil)continue;
    const from=Math.max(0,i-2),to=Math.min(path.length-1,i+1);
    const a=path[from],b=path[to],dx=b[0]-a[0],dy=b[1]-a[1],d=Math.min(Math.abs(dx),Math.abs(dy));
    const X=Math.sign(dx)*d,Y=Math.sign(dy)*d;
    const alternatives=[[a,[a[0]+X,a[1]+Y],b],[a,[b[0]-X,b[1]-Y],b]];
    if(path[to+1]&&path[from+1][1]===a[1]&&path[to][1]===path[to-1][1]){
      const c=path[to+1],corner=[c[0]-Math.sign(c[0]-a[0])*Math.abs(c[1]-a[1]),a[1]];
      if(dist(b,corner)<r.widthMil){
        const u=grid.index(a),dir=Math.sign(corner[0]-a[0]);
        let ok=true;
        for(let k=0;k<=dist(a,corner)/r.stepMil;k++)if(wall[u+k*dir])ok=false;
        const v=grid.index(corner),diagonal=dir+Math.sign(c[1]-corner[1])*grid.W;
        for(let k=0;k<=Math.abs(c[1]-corner[1])/r.stepMil;k++)if(wall[v+k*diagonal])ok=false;
        if(ok){path.splice(from+1,to-from,corner);continue;}
      }
    }
    const good=(p,q)=>{
      const x=(q[0]-p[0])/r.stepMil,y=(q[1]-p[1])/r.stepMil;
      const n=Math.max(Math.abs(x),Math.abs(y)),dir=Math.sign(x)+Math.sign(y)*grid.W;
      if(dist(p,q)<r.widthMil)return false;
      for(let k=0;k<=n;k++)if(wall[grid.index(p)+k*dir])return false;
      return true;
    };
    for(const alt of alternatives){
      if(!alt.slice(1).every((p,k)=>good(alt[k],p)))continue;
      const joined=[...path.slice(Math.max(0,from-1),from),...alt,...path.slice(to+1,to+2)];
      if(joined.some((p,j)=>{
        if(j<2)return false;
        const u=joined[j-2],v=joined[j-1];
        return (v[0]-u[0])*(p[0]-v[0])+(v[1]-u[1])*(p[1]-v[1])<dist(u,v)*dist(v,p)*Math.SQRT1_2-1e-6;
      }))continue;
      path.splice(from,to-from+1,...alt);break;
    }
  }
}
function intervals(t,grid,wall,r){
  const segments=[];
  for(let i=1;i<t.path.length;i++){
    const a=t.path[i-1],b=t.path[i],dx=Math.sign(b[0]-a[0]),dy=Math.sign(b[1]-a[1]);
    const u=r.stepMil*Math.hypot(dx,dy);
    const n=Math.round(dist(a,b)/u),start=grid.index(a);
    const f=dx+dy*grid.W,g=dx*grid.W-dy;
    if(n*u<(r.shortBays?40:80))continue;
    const advance=Math.ceil((r.clearanceMil+r.widthMil+3)/u);
    const point=(x,y)=>grid.xy(start+x*f+y*g);
    const empty=(x,y)=>!wall[start+x*f+y*g];
    const clear=ps=>{
      for(let k=1;k<ps.length;k++){
        let [x,y]=ps[k-1];const [X,Y]=ps[k];
        const dx=Math.sign(X-x),dy=Math.sign(Y-y),m=Math.max(Math.abs(X-x),Math.abs(Y-y));
        for(let j=1;j<=m;j++)if(!empty(x+j*dx,y+j*dy))return false;
      }
      return true;
    };
    segments.push({i,n,u,advance,point,clear,empty});
  }
  return segments;
}
// Prefer a wide offset when it opens a channel alongside a tightly packed lane.
const goal=(r,t)=>t.limit?.targetMil??r.targetMil;
function spread(t,routes,grid,r){
  const room=goal(r,t)-total(t),pitch=r.widthMil+r.clearanceMil;
  if(room<32)return;
  const wall=grid.prepare(null,routes.filter(v=>v!==t));
  let best=null;
  for(const s of intervals(t,grid,wall,r)){
    const {i,n,u,advance:m,clear,point}=s;
    const height=Math.floor(Math.min(r.shortBays?40:70,(room-1)/(2*(Math.SQRT2-1)))/u);
    if(height*u<(r.shortBays?15:30)||n<2*m+2*height+100/u)continue;
    for(const sign of [-1,1]){
      const y=sign*height;
      const path=[[m,0],[m+height,y],[n-m-height,y],[n-m,0]];
      if(!clear(path)||!freeOnTrace(path.map(p=>point(...p)),t.path,i,r))continue;
      const score=routes.filter(v=>v!==t).reduce((acc,v)=>{
        for(let j=1;j<v.path.length;j++){
          const a=v.path[j-1],b=v.path[j];
          const center=point(Math.floor(n/2),0);
          const d=point(Math.floor(n/2),-sign*Math.round(pitch/u));
          const len=dist(a,b),on=p=>Math.abs(dist(p,a)+dist(p,b)-len);
          if(len>150&&on(d)<.2&&on(center)>on(d)&&goal(r,v)-total(v)>(r.shortBays?30:120))
            acc=Math.max(acc,Math.min(len,n*u)*Math.min(400,goal(r,v)-total(v)));
        }
        return acc;
      },0);
      if(score>0&&(!best||score>best.score))best={score,i,path:path.map(p=>point(...p))};
    }
  }
  if(best)t.path.splice(best.i,0,...best.path);
}
export const leadLength=link=>length(link.path)+(link.fork?.lengthMil??0);
export const total=t=>length(t.path)+leadLength(t.link);
// A tightly packed bundle can trap the middle conductors between its outer
// tracks. Move only newly generated straight spans, leaving a tapered bay.
function openBays(routes,grid,r,ratio){
 const pitch=r.widthMil+r.clearanceMil;
 const spans=[];
 for(const t of routes)for(let i=1;i<t.path.length;i++){
  const a=t.path[i-1],b=t.path[i],axis=a[0]===b[0]?1:a[1]===b[1]?0:null;
  if(axis===null||dist(a,b)<260)continue;
  spans.push({t,a,b,i,axis,low:Math.min(a[axis],b[axis]),high:Math.max(a[axis],b[axis]),pos:a[1-axis]});
 }
 const candidates=[];
 for(const s of spans)for(const dir of [1,-1]){
  const adjacent=spans.filter(v=>v.axis===s.axis&&v.t!==s.t&&Math.min(v.high,s.high)-Math.max(v.low,s.low)>220);
  const offset=v=>dir*(v.pos-s.pos);
  if(!adjacent.some(v=>offset(v)<0&&offset(v)>=-pitch*2.5)||adjacent.some(v=>offset(v)>0&&offset(v)<pitch*2.5))continue;
  const next=adjacent.filter(v=>offset(v)<0&&offset(v)>=-pitch*2.5).sort((a,b)=>offset(b)-offset(a))[0];
  candidates.push({s,next,dir});
 }
 const moved=new Set();
 function shift(s,dir,cap){
  const {t,a,axis}=s;
  if(moved.has(s)||goal(r,t)-total(t)<40)return 0;
  const wall=grid.prepare(null,routes.filter(v=>v!==t));
  const seg=intervals(t,grid,wall,r).find(v=>t.path[v.i-1]===a&&t.path[v.i]===s.b);
  if(!seg)return 0;
  const {i,point,clear,u,n,empty,advance:m}=seg;
  const sign=dir*Math.sign(point(0,1)[1-axis]-s.pos);
  const max=Math.floor(Math.min(cap,(goal(r,t)-total(t)-1)/.83)/u);
  let best;
  for(let h=max;h*u>=16;h-=Math.max(1,Math.round(2/u))){
   const y=h*sign;
   let start=m+h;
   for(let x=start;x<=n-m-h+1;x++){
    if(x<=n-m-h&&empty(x,y))continue;
    if((x-start)*u>=100){
     let left=start,right=x-1;
     while(left<right&&!clear([[left-h,0],[left,y]]))left++;
     while(left<right&&!clear([[right,y],[right+h,0]]))right--;
     const score=(right-left)*h;
     if((right-left)*u>=100&&score>(best?.score??0)){
      const path=[[left-h,0],[left,y],[right,y],[right+h,0]].map(p=>point(...p));
      if(freeOnTrace(path,t.path,i,r))best={score,path,height:h*u};
     }
    }
    start=x+1;
   }
  }
  if(!best)return 0;
  t.path.splice(i,0,...best.path);moved.add(s);
  return best.height;
 }
 for(const {s,next,dir} of candidates){
  const height=shift(s,dir,84);
  if(height>=45)shift(next,dir,Math.floor(height*ratio));
 }
}
function tune(t,routes,grid,r,dense=false){
  if(t.limit)r={...r,...t.limit};
  const wall=grid.prepare(null,routes.filter(v=>v!==t));
  const edits=[];
  const spans=intervals(t,grid,wall,r);
  for(const s of spans){
    const {point,n,u,advance:m,clear,i,empty}=s;
    const chamfer=Math.ceil((dense?4:6)/u),flat=Math.ceil((dense?Math.max(8,r.widthMil+r.clearanceMil):9)/u);
    const width=4*chamfer+flat;
    const spacing=Math.ceil((r.clearanceMil+r.widthMil+4)/u);
    if(n<2*m+width)continue;
    for(const sign of [-1,1]){
      for(let x=m;x+width<=n-m;x+=Math.max(1,Math.floor((dense?2:4)/u))){
        const teeth=(h)=>[[x,0],[x+chamfer,sign*chamfer],[x+chamfer,sign*(h-chamfer)],
          [x+2*chamfer,sign*h],[x+2*chamfer+flat,sign*h],[x+3*chamfer+flat,sign*(h-chamfer)],
          [x+3*chamfer+flat,sign*chamfer],[x+width,0]];
        let max=0;
        for(let h=2*chamfer+Math.ceil(4/u);h<=Math.floor(92/u);h++){
          if(!empty(x+chamfer,sign*(h-chamfer))||!empty(x+width-chamfer,sign*(h-chamfer)))break;
          if(clear(teeth(h)))max=h;
        }
        if(max)edits.push({x,i,u,point,width,spacing,teeth,chamfer,max,clear});
      }
    }
  }
  let remaining=goal(r,t)-total(t);
  const chosen=[];
  edits.sort((a,b)=>b.max*b.u-a.max*a.u);
  for(const e of edits){
    if(remaining<=r.toleranceMil)break;
    if(chosen.some(c=>c.i===e.i&&Math.abs(c.x-e.x)<e.width+e.spacing))continue;
    const fit=2*e.chamfer*(2-Math.SQRT2);
    let h=Math.min(e.max,Math.round(remaining/(2*e.u)+fit));
    const leftover=remaining-2*e.u*(h-fit);
    if(leftover>r.toleranceMil&&leftover<26)h-=Math.ceil((26-leftover)/(2*e.u));
    if(h<2*e.chamfer+Math.ceil(4/e.u)||!e.clear(e.teeth(h)))continue;
    const path=e.teeth(h).map(p=>e.point(...p));
    if(!freeOnTrace(path,t.path,e.i,r))continue;
    const gain=length(path)-dist(path[0],path.at(-1));
    if(gain>remaining+r.toleranceMil)continue;
    chosen.push({...e,path});
    grid.paint(wall,path,grid.radius(r.widthMil/2,r.clearanceMil));
    remaining-=gain;
  }
  for(const edit of chosen.sort((a,b)=>b.i-a.i||b.x-a.x))t.path.splice(edit.i,0,...edit.path);
  t.jogs=chosen.length;
}
export function matchLengths(routes,grid,r,compact=0){
  for(const t of [...routes].reverse())polish(t,grid,routes,r);
  if(compact){
    const ascending=[...routes].sort((a,b)=>total(a)-total(b));
    for(const t of ascending)t.untuned=total(t);
    openBays(routes,grid,r,compact);
    for(const t of ascending)tune(t,routes,grid,r,true);
  }else extendRoutes(routes,grid,r);
}
export function extendRoutes(routes,grid,r){
  for(const t of routes)for(const p of t.path){
    const idx=grid.index(p);
    if(idx<0||idx>=grid.W*grid.H||dist(grid.xy(idx),p)>1e-6)throw Error('补长路径在网格之外或未对齐');
  }
  const ascending=[...routes].sort((a,b)=>total(a)-total(b));
  for(const t of ascending)t.untuned=total(t);
  for(const t of [...ascending].reverse())spread(t,routes,grid,r);
  for(const t of ascending)tune(t,routes,grid,r,!!r.shortBays);
}
