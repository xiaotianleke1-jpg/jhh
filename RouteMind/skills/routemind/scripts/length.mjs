// Centreline length outside the union of same-net pad footprints. This is a
// planar geometry comparison only; never use it as electrical length.
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
function rectangle(out,p,d,origin,x,y){
  let lo=0,hi=1;
  for(const side of [x,y]){
    const a=dot(sub(p,origin),side),step=dot(d,side),extent=dot(side,side);
    if(Math.abs(step)<1e-10){if(a<0||a>extent)return;continue;}
    const t=-a/step,u=(extent-a)/step;
    lo=Math.max(lo,Math.min(t,u));hi=Math.min(hi,Math.max(t,u));
  }
  if(hi>lo)out.push([lo,hi]);
}
function circle(out,p,d,c,r){
  const q=sub(c,p),s=dot(d,d),t=dot(q,d)/s;
  const half2=(r*r-dot(q,q))/s+t*t;
  if(half2<=0)return;
  const delta=Math.sqrt(half2),lo=Math.max(0,t-delta),hi=Math.min(1,t+delta);
  if(hi>lo)out.push([lo,hi]);
}
export function lengths(board){
  const byNet=new Map(),segments=new Map();
  for(const pad of board.features){
    if(pad.kind!=='PAD'||!pad.net||pad.mapped===false)continue;
    if(!byNet.has(pad.net))byNet.set(pad.net,[]);
    byNet.get(pad.net).push(pad);
  }
  for(const s of board.shapes){
    if(s.via)continue;
    const d=sub(s.b,s.a),length=Math.hypot(...d),intervals=[];
    if(length>0)for(const f of byNet.get(s.net)??[]){
      if((f.layer!==null&&f.layer!==s.layer)||s.right<f.left||s.left>f.right||s.high<f.low||s.low>f.high)continue;
      if(f.vertices){
        const [o,a,,b]=f.vertices;
        rectangle(intervals,s.a,d,o,sub(a,o),sub(b,o));
      }else{
        circle(intervals,s.a,d,f.a,f.r);
        const x=sub(f.b,f.a),l=Math.hypot(...x);
        if(!l)continue;
        circle(intervals,s.a,d,f.b,f.r);
        const normal=[-x[1]*f.r/l,x[0]*f.r/l];
        rectangle(intervals,s.a,d,sub(f.a,normal),x,normal.map(n=>n*2));
      }
    }
    let inside=0,last=0;
    for(const [a,b] of intervals.sort((x,y)=>x[0]-y[0])){
      inside+=Math.max(0,b-Math.max(last,a));last=Math.max(last,b);
    }
    segments.set(s.id,{length,outside:length*Math.max(0,1-inside)});
  }
  return segments;
}
export function metrics(board,nets){
  const selected=new Set(nets),data=lengths(board);
  let lengthMil=0,outsideMil=0,lines=0,vias=0;
  for(const s of board.shapes)if(selected.has(s.net)){
    if(s.via){vias++;continue;}
    const {length,outside}=data.get(s.id);
    lines++;lengthMil+=length;outsideMil+=outside;
  }
  const mm=n=>+(n*0.0254).toFixed(3);
  return {lines,vias,lengthMm:mm(lengthMil),outsidePadsMm:mm(outsideMil),insidePadsMm:mm(lengthMil-outsideMil)};
}
