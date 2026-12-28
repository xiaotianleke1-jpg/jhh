// Measure between two physical contacts on the actual exported route.
// Only explicit common centerline vertices on the same layer are joined.
// A via or through-hole supplies a layer transition. Do not infer junctions
// from coincident projections, a net label or a nearby unrelated vertex.
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const key=p=>p[0]+','+p[1]
const eps=.08 // host may snap a pad center to a 0.1 mil grid
export function pathsForNet(shapes,pads){
 if(pads.length<2||!shapes.length)return {reason:'未布线或缺少两个端点'}
 if(shapes.length>2000||pads.length>100)return {reason:'大型网络暂不展开全部路径'}
 const nodes=new Map(),byXY=new Map(),edges=[]
 const centers=new Map()
 function vertex(p,layer){
  const id=key(p)+'@'+layer
  if(!nodes.has(id)){
   const node={xy:p,layer,neighbors:[]}
   centers.set(key(p),p)
   nodes.set(id,node)
   if(!byXY.has(key(p)))byXY.set(key(p),[])
   byXY.get(key(p)).push(node)
  }
  return nodes.get(id)
 }
 function link(a,b,edge,length,via=false){
  a.neighbors.push({node:b,edge,length,via})
  b.neighbors.push({node:a,edge,length,via})
 }
 const wires=shapes.filter(t=>!t.via),vias=shapes.filter(t=>t.via)
 const viaSites=new Set(vias.map(t=>key(t.a)))
 for(const t of vias)centers.set(key(t.a),t.a)
 for(const t of wires){
  vertex(t.a,t.layer);vertex(t.b,t.layer)
 }
 // Split a trunk at exact T-junctions, including vias landing on it.
 for(const t of wires){
  const dx=t.b[0]-t.a[0],dy=t.b[1]-t.a[1],length=dist(t.a,t.b)
  if(!length)return {reason:'存在零长度走线'}
  const list=[]
  for(const q of centers.values()){
   const x=q[0]-t.a[0],y=q[1]-t.a[1]
   const s=(x*dx+y*dy)/length
   if(s<0||s>length+1e-7||Math.abs(x*dy-y*dx)>length*1e-7)continue
   const n=nodes.get(key(q)+'@'+t.layer)
   if(n)list.push({s,n})
   else if(viaSites.has(key(q)))list.push({s,n:vertex(q,t.layer)})
  }
  list.sort((a,b)=>a.s-b.s)
  for(let i=1;i<list.length;i++){
   const a=list[i-1].n,b=list[i].n
   const id=edges.push([t.layer,...a.xy,...b.xy,t.r*2])-1
   link(a,b,id,dist(a.xy,b.xy))
  }
 }
 for(const t of vias){
  const all=byXY.get(key(t.a))??[]
  const id=edges.push([0,...t.a,...t.a,t.r*2])-1
  for(const [i,m] of all.entries())for(const n of all.slice(i+1))link(m,n,id,0,true)
 }
 const terminals=pads.map(p=>{
  const matches=[...nodes.values()].filter(t=>(p.layer===12||p.layer===t.layer)&&dist(t.xy,p.contact?.center??[p.x,p.y])<=eps)
  const coord=new Set(matches.map(q=>key(q.xy)))
  if(coord.size!==1)return
  if(p.layer===12)for(const [i,m] of matches.entries())for(const n of matches.slice(i+1))link(m,n,null,0)
  return matches[0]
 })
 const labels=pads.map(t=>t.label+(t.contact?.barrel?.slot?' ['+t.contact.local+']':''))
 const paths=[]
 // A shortest centerline length is geometric information only.
 for(const [i,source] of terminals.entries()){
  if(!source)continue
  const best=new Map([[source,{length:0,vias:0}]]),todo=new Set([source])
  while(todo.size){
   let u
   for(const v of todo)if(!u||best.get(v).length<best.get(u).length)u=v
   todo.delete(u)
   const prev=best.get(u)
   for(const {node,edge,length,via} of u.neighbors){
    const d=prev.length+length,k=prev.vias+Number(via),old=best.get(node)
    if(old&&(d>old.length+1e-8||Math.abs(d-old.length)<=1e-8&&k>=old.vias))continue
    best.set(node,{length:d,vias:k,edge,prev});todo.add(node)
   }
  }
  for(let j=i+1;j<terminals.length;j++){
   const end=best.get(terminals[j])
   if(!end||!end.length)continue
   const use=[]
   for(let t=end;t.prev;t=t.prev)if(t.edge!==null)use.push(t.edge)
   paths.push({from:labels[i],to:labels[j],mil:+end.length.toFixed(6),vias:end.vias,edges:use.reverse()})
  }
 }
 return {paths,edges,labels}
}
export function routedPaths(board,plan,done){
 const chosen=new Set(done)
 return plan.jobs.filter(t=>chosen.has(t.net)).map(t=>({net:t.net,...pathsForNet(
  board.shapes.filter(q=>q.net===t.net),plan.pads.filter(p=>p.net===t.net)
 )}))
}
