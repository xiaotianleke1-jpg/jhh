// Octilinear routing on an inner signal layer. Raster masks are for search
// only. The resulting copper is checked again against continuous geometry.
const sq=x=>x*x;
const check=(v,msg)=>{if(!v)throw Error(msg)};
export function channelGrid(b,links,r,existing=[],rasterOnly=false){
  const step=r.stepMil,rad=r.widthMil/2,margin=r.marginMil;
  const points=links.flatMap(t=>[t.at,t.pad.center]).concat(existing);
  const min=i=>Math.floor((Math.min(...points.map(p=>p[i]))-margin)/step);
  const max=i=>Math.ceil((Math.max(...points.map(p=>p[i]))+margin)/step);
  // A retained through via must be an exact grid point on every layer.
  const anchor=rasterOnly&&r.anchor;
  const offset=i=>anchor?anchor[i]/step-Math.round(anchor[i]/step):0;
  const x0=min(0)+offset(0),y0=min(1)+offset(1),W=max(0)-min(0)+1,H=max(1)-min(1)+1,N=W*H;
  check(Number.isSafeInteger(N)&&N>0&&N<=12000000,'网格超出上限');
  const index=p=>(Math.round(p[1]/step-y0))*W+Math.round(p[0]/step-x0);
  const xy=u=>{
    const p=[(u%W+x0)*step,(Math.floor(u/W)+y0)*step];
    return anchor?p.map(n=>+n.toFixed(4)):p;
  };
  const mask=new Uint8Array(N);
  const moves=[1,1+W,W,W-1,-1,-1-W,-W,1-W];
  const radius=(r0,c)=>Math.sqrt(sq((rad+r0+c)/step)+.50001);
  function stroke(map,a,q,R,val=1){
    const x=a[0]/step-x0,y=a[1]/step-y0,dx=(q[0]-a[0])/step,dy=(q[1]-a[1])/step;
    if(Math.min(x,x+dx)>W+R||Math.max(x,x+dx)<-R||Math.min(y,y+dy)>H+R||Math.max(y,y+dy)<-R)return;
    const dd=dx*dx+dy*dy;
    for(let j=Math.max(0,Math.ceil(Math.min(y,y+dy)-R));j<=Math.min(H-1,Math.floor(Math.max(y,y+dy)+R));j++){
      const t=dy?(j-y)/dy:0,s=dy?R/Math.abs(dy):1;
      const left=x+dx*Math.max(0,t-s),right=x+dx*Math.min(1,t+s);
      const l=Math.max(0,Math.ceil(Math.min(left,right)-R)),h=Math.min(W-1,Math.floor(Math.max(left,right)+R));
      for(let i=l;i<=h;i++){
        const p=dd?Math.max(0,Math.min(1,((i-x)*dx+(j-y)*dy)/dd)):0;
        if(sq(i-x-p*dx)+sq(j-y-p*dy)<=R*R)map[j*W+i]=val;
      }
    }
  }
  function feature(f){
    if(f.kind==='OUTLINE'||f.layer!==null&&f.layer!==r.layer||f.kind==='KEEP_OUT'&&!f.track)return;
    if(f.vertices){
      if(f.contour){
        // Draw every edge including the chord error and guard setback.
        // Fill the interior separately, including concave scanlines.
        const v=f.vertices,R=radius(f.padding,Math.max(r.edgeMil,r.padGapMil));
        for(let k=1;k<v.length;k++)stroke(mask,v[k-1],v[k],R);
        const start=Math.max(0,Math.ceil(f.low/step-y0)),end=Math.min(H,Math.ceil(f.high/step-y0));
        for(let j=start;j<end;j++){
          const y=(y0+j)*step,hits=[];
          for(let k=1;k<v.length;k++){
            const [a,b]=v[k-1],[x,z]=v[k];
            if((b>y)!==(z>y))hits.push((a+(y-b)*(x-a)/(z-b))/step-x0);
          }
          hits.sort((a,b)=>a-b);
          check(hits.length%2===0,'禁布区轮廓无法闭合');
          for(let k=1;k<hits.length;k+=2){
            const l=Math.max(0,Math.floor(hits[k-1])),h=Math.min(W,Math.ceil(hits[k])+1);
            if(l<h)mask.fill(1,j*W+l,j*W+h);
          }
        }
        return;
      }
      // Reject the entire box of an unmodeled area. A boxed rectangle is exact.
      const padGap=f.manual?Math.max(12,r.padGapMil):r.padGapMil;
      const l=Math.max(0,Math.floor((f.left-rad-padGap)/step-x0));
      const h=Math.min(W,Math.ceil((f.right+rad+padGap)/step-x0)+1);
      if(l>=h)return;
      for(let j=Math.max(0,Math.floor((f.low-rad-padGap)/step-y0));j<=Math.min(H-1,Math.ceil((f.high+rad+padGap)/step-y0));j++)
        mask.fill(1,j*W+l,j*W+h);
    }else stroke(mask,f.a,f.b,radius(f.r,f.guard?Math.max(r.edgeMil,r.padGapMil):r.padGapMil));
  }
  const targets=new Set(links.map(l=>l.pad));
  for(const o of b.shapes)if(o.via||o.layer===r.layer)stroke(mask,o.a,o.b,radius(o.r,o.via?(r.viaGapMil??r.clearanceMil):r.clearanceMil));
  for(const f of [...b.features,...b.guards])if(!targets.has(f))feature(f);
  for(const arc of b.arcs)if(arc.layer===r.layer)
    for(let i=1;i<arc.points.length;i++)stroke(mask,arc.points[i-1],arc.points[i],radius(arc.r,r.clearanceMil+arc.error));
  for(let j=0;j<H;j++)mask[j*W]=mask[j*W+W-1]=1;
  mask.fill(1,0,W);mask.fill(1,N-W);
  if(rasterOnly)return {mask,W,H,index,xy};
  const closed=new Uint8Array(N),way=new Int8Array(N),cost=new Float32Array(N);
  const wall=new Uint8Array(N);
  let crowd,field;
  const heap=new Int32Array(N),position=new Int32Array(N),rank=new Float64Array(N);
  let size=0;
  function enqueue(u,k){
    let i=position[u]-1;
    if(i<0)i=size++;
    while(i>0){
      const j=(i-1)>>1,v=heap[j];
      if(rank[v]<=k)break;
      heap[i]=v;position[v]=i+1;i=j;
    }
    rank[u]=k;heap[i]=u;position[u]=i+1;
  }
  function pop(){
    const u=heap[0],v=heap[--size];position[u]=0;
    if(!size)return u;
    let i=0;
    while(2*i+1<size){
      let j=i*2+1;
      if(j+1<size&&rank[heap[j+1]]<rank[heap[j]])j++;
      if(rank[heap[j]]>=rank[v])break;
      heap[i]=heap[j];position[heap[i]]=i+1;i=j;
    }
    heap[i]=v;position[v]=i+1;return u;
  }
  function paint(map,path,R,val=1){
    for(let i=1;i<path.length;i++)stroke(map,path[i-1],path[i],R,val);
  }
  function prepare(link,others){
    wall.set(mask);
    for(const l of links)if(l!==link){
      stroke(wall,l.at,l.at,radius(l.drill.r,r.clearanceMil));
      stroke(wall,l.pad.a,l.pad.b,radius(l.pad.r,r.padGapMil));
    }
    for(const route of others)paint(wall,route.path,radius(rad,r.clearanceMil));
    return wall;
  }
  function solve(link,others,options={}){
    const {bias=1.15,bend=2.5,side=0}=options;
    prepare(link,others);
    // A soft cost reserves tuning room between newly routed lines while
    // preserving the hard clearance mask through a narrow escape.
    const room=options.roomMil;
    if(room&&others.length){
      if(!crowd)crowd=new Uint8Array(N);
      crowd.fill(0);
      for(let i=4;i>=1;i--)for(const route of others)
        paint(crowd,route.path,radius(rad,r.clearanceMil+room*i/4),5-i);
    }
    // A guide is a preference for an existing, already checked channel.
    // Keep it separate from the wall so no cost can unblock a grid cell.
    const {pull,gain=.3}=options;
    if(pull){
      if(!field)field=new Uint8Array(N);
      field.fill(3);
      const bands=[0,2,10,24];
      for(let i=3;i>=1;i--)for(const q of pull)
        stroke(field,q.a,q.b,radius(q.r,r.clearanceMil+bands[i]),i-1);
    }
    const start=index(options.reverse?link.pad.center:link.at),goal=index(options.reverse?link.at:link.pad.center),gx=goal%W,gy=Math.floor(goal/W);
    const dx=link.pad.center[0]-link.at[0],dy=link.pad.center[1]-link.at[1],scale=side/Math.hypot(dx,dy);
    const score=u=>{
      const x=Math.abs(u%W-gx),y=Math.abs(Math.floor(u/W)-gy);
      return (Math.max(x,y)+.41421356237*Math.min(x,y))*bias;
    };
    if(wall[start]||wall[goal])return {expanded:0,blocked:wall[start]?'via':'pad'};
    closed.fill(0);position.fill(0);size=0;
    cost[start]=0;way[start]=-1;enqueue(start,score(start));
    let expanded=0,closest=start;
    while(size&&expanded<2500000){
      const u=pop();closed[u]=1;expanded++;
      if(score(u)<score(closest))closest=u;
      if(u===goal){
        const path=[xy(goal)];
        for(let v=goal;v!==start;){
          const dir=way[v];v-=moves[dir];
          if(way[v]!==dir)path.push(xy(v));
        }
        return {net:link.net,path:options.reverse?path:path.reverse(),expanded};
      }
      const dir=way[u],n=dir===-1?8:3;
      const offset=scale*(dx*((Math.floor(u/W)+y0)*step-link.at[1])-dy*((u%W+x0)*step-link.at[0]));
      const price=1+(pull?field[u]*gain:0)+Math.max(-.48,Math.min(.48,offset));
      for(let k=0;k<n;k++){
        const d=dir===-1?k:(dir+(k===2?-1:k)+8)&7,v=u+moves[d];
        if(wall[v]||closed[v])continue;
        const penalty=room&&others.length?crowd[v]*(options.repulsion??.22):0;
        const c=cost[u]+(price+penalty)*(d%2?1.41421356:1)+(dir===d||dir<0?0:bend);
        if(position[v]&&cost[v]<=c+.0002)continue;
        cost[v]=c;way[v]=d;enqueue(v,c+score(v));
      }
    }
    return {expanded,closest:xy(closest)};
  }
  return {solve,xy,index,W,H,paint,radius,prepare};
}
