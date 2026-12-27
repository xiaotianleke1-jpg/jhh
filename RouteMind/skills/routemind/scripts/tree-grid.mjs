// Grow a tree by starting each A* search from all previously connected
// grid points. A through via can branch on any of the selected layers.
import {channelGrid} from './bus-grid.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const diagonal=Math.SQRT2-1;
function heap(n){
 const nodes=new Int32Array(n),rank=new Float64Array(n),pos=new Int32Array(n);
 let size=0;
 function add(u,k){
  let i=pos[u]-1;
  if(i<0)i=size++;
  while(i){
   const parent=(i-1)>>1,v=nodes[parent];
   if(rank[v]<=k)break;
   nodes[i]=v;pos[v]=i+1;i=parent;
  }
  rank[u]=k;nodes[i]=u;pos[u]=i+1;
 }
 function pop(){
  if(!size)return -1;
  const first=nodes[0],v=nodes[--size];
  pos[first]=0;
  if(size){
   let i=0;
   while(2*i+1<size){
    let j=2*i+1;
    if(j+1<size&&rank[nodes[j+1]]<rank[nodes[j]])j++;
    if(rank[nodes[j]]>=rank[v])break;
    nodes[i]=nodes[j];pos[nodes[i]]=i+1;i=j;
   }
   nodes[i]=v;pos[v]=i+1;
  }
  return first;
 }
 return {pop,add,reset(){size=0;pos.fill(0)}};
}
export function treeGrid(b,pads,spec,pin,ports){
 const {step,margin,width,diameter,layers}=spec;
 const bottomCost=spec.bottomCost??(pin||spec.reserveBottom?0.45:0.06);
 const viaCost=spec.viaCost??75;
 check(Number.isFinite(bottomCost)&&bottomCost>=0&&Number.isFinite(viaCost)&&viaCost>0,'无效的换层或底层代价');
 const links=pads.map(pad=>({pad,at:pad.center}));
 // Use the anchored grid's four-decimal output on fractional steps as well.
 const params={anchor:pin?.a??spec.gridOrigin??(spec.viaGap?[0,0]:undefined),stepMil:step,marginMil:margin,widthMil:width,clearanceMil:spec.trackGap??8,padGapMil:6,edgeMil:12};
 const span=i=>Math.ceil((Math.max(...pads.map(p=>p.center[i]))+margin)/step)-Math.floor((Math.min(...pads.map(p=>p.center[i]))-margin)/step)+1;
 check(span(0)*span(1)*layers.length<4500000,'局部布线网格超出上限');
 const masks=layers.map(layer=>channelGrid(b,links,{...params,layer,viaGapMil:spec.viaGap},[],true));
 const {W,H,xy,index}=masks[0],N=W*H,n=N*layers.length;
 check(n<4500000,'局部布线网格超出上限');
 const all={...b,shapes:b.shapes.map(s=>({...s,layer:null})),
  features:b.features.filter(f=>!pads.includes(f)&&(f.kind!=='KEEP_OUT'||f.via)).map(f=>({...f,layer:null,track:true}))};
 const drills=channelGrid(all,[],{...params,widthMil:diameter,layer:null,padGapMil:6,clearanceMil:6},pads.map(p=>p.center),true).mask;
 // Same-net via copper still stays outside its terminal. Enforce the
 // exact contour in the continuous check, and reserve a box for search.
 for(const pad of pads){
  const r=diameter/2+2;
  const from=index([pad.left-r,pad.low-r]),to=index([pad.right+r,pad.high+r]);
  for(let j=Math.floor(from/W);j<=Math.floor(to/W);j++)drills.fill(1,j*W+from%W,j*W+to%W+1);
 }
 const steps=[1,W+1,W,W-1,-1,-W-1,-W,1-W],terminals=pads.map(p=>p===pin?.land?index(pin.a)+N:index(p.center));
 // A connected piece of original copper has one exit. A through via
 // can be approached on any allowed routing layer beneath the top.
 const access=ports?.map(t=>{
  const p=index(t.at);
  const delta=Math.hypot(...xy(p).map((v,i)=>v-t.at[i]));
  check(delta<=t.radius-width/2-.05,'连接点未落在有效的出线区域');
  const exits=layers.flatMap((l,i)=>((t.kind==='pad')===(l===1))&&!masks[i].mask[p]?[i*N+p]:[]);
  check(exits.length>0,'原有端点被阻挡');
  return exits;
 });
 if(access)check(!pin&&new Set(access.flat()).size===access.flat().length,'出线端点重合');
 else check(new Set(terminals).size===pads.length&&terminals.every(i=>!masks[Math.floor(i/N)].mask[i%N]),'焊盘中心过密或出线区域被挡');
 const frontier=heap(n),seen=new Uint8Array(n),cost=new Float64Array(n),prev=new Int32Array(n),dir=new Int8Array(n);
 const at=u=>xy(u%N),layer=u=>Math.floor(u/N);
 function solve(first){
  const tree=new Set([terminals[first]]),paths=[],holes=new Set(),left=new Set(terminals);
  left.delete(terminals[first]);
  const group=new Map();
  if(access){
   tree.clear();left.clear();
   for(const [i,exits] of access.entries())for(const u of exits){
    (i===first?tree:left).add(u);group.set(u,exits);
   }
  }
  if(pin&&terminals[first]>=N){
   for(let j=0;j<layers.length;j++){
    check(!masks[j].mask[index(pin.a)],'保留过孔出线受阻');
    tree.add(j*N+index(pin.a));
   }
  }
  let work=0;
  while(left.size){
   frontier.reset();seen.fill(0);cost.fill(Infinity);
   const targets=[...left].map(i=>i%N).map(i=>[i%W,Math.floor(i/W)]);
   function push(u,parent,d,g){
    if(seen[u]||cost[u]<=g)return;
    const p=u%N,x=p%W,y=Math.floor(p/W);
    let score=Infinity;
    for(const [a,b] of targets){
     const dx=Math.abs(x-a),dy=Math.abs(y-b);
     score=Math.min(score,Math.max(dx,dy)+diagonal*Math.min(dx,dy));
    }
    cost[u]=g;prev[u]=parent;dir[u]=d;
    frontier.add(u,g+1.08*score);
   }
   for(const u of tree)push(u,-1,-1,0);
   let found=-1;
   while(work<2400000){
    const u=frontier.pop();
    if(u<0)break;
    if(left.has(u)){found=u;break}
    work++;
    seen[u]=1;
    const z=layer(u),p=u%N,incoming=dir[u];
    for(let k=0;k<(incoming<0?8:3);k++){
     const d=incoming<0?k:(incoming+(k===2?-1:k)+8)&7;
     if(!masks[z].mask[p+steps[d]])push(u+steps[d],u,d,cost[u]+(layers[z]===(spec.costLayer??2)?bottomCost:0)+(d&1?Math.SQRT2:1)+(incoming<0||d===incoming?0:5));
    }
    if(!drills[p]&&incoming>=0){
     for(let i=0;i<layers.length;i++)if(i!==z&&!masks[i].mask[p])push(i*N+p,u,-1,cost[u]+viaCost/step);
    }
   }
   if(found<0)return;
   if(access)for(const u of group.get(found)){left.delete(u);tree.add(u)}
   else left.delete(found);
   const path=[];
   for(let u=found;u!==-1;u=prev[u]){
    tree.add(u);
    if(prev[u]!==-1&&layer(u)!==layer(prev[u])){
     const p=u%N;
     holes.add(p);
     for(let i=0;i<layers.length;i++)tree.add(i*N+p);
    }
    if(u===found||prev[u]===-1||dir[u]!==dir[path.at(-1)])path.push(u);
   }
   paths.push(path);
  }
  const lines=[];
  for(const path of paths)for(let i=1;i<path.length;i++){
   const u=path[i-1],v=path[i];
   if(layer(u)===layer(v))lines.push({a:at(u),b:at(v),layer:layers[layer(u)]});
   else check(u%N===v%N&&holes.has(u%N),'跨层连接不在同一过孔');
  }
  return {lines,vias:[...holes].map(xy),work};
 }
 return {solve};
}
