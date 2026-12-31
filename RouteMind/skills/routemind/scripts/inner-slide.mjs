// The offline page and the solver use the same finite-segment test.
// Return points in board coordinates, without rounding for display. Test
// for intersection first: a line can cut two edges with both ends outside.
export function nearestBoxPoint(a,b,box){
 const [x,y,X,Y]=box,u=b[0]-a[0],v=b[1]-a[1]
 let start=0,end=1
 for(const [p,d,low,high] of [[a[0],u,x,X],[a[1],v,y,Y]]){
  if(d===0){if(p<low||p>high)end=-1;continue}
  const s=(low-p)/d,t=(high-p)/d
  start=Math.max(start,Math.min(s,t))
  end=Math.min(end,Math.max(s,t))
 }
 const at=t=>[a[0]+u*t,a[1]+v*t]
 if(start<=end)return {center:at((start+end)/2),distance:0}
 // Disjoint convex segments attain the minimum at an endpoint of at
 // least one side. Project the two ends and all four corners.
 const size=u*u+v*v
 let distance=Infinity,center
 const consider=t=>{
  const [p,q]=at(t),d=Math.hypot(Math.max(x-p,p-X,0),Math.max(y-q,q-Y,0))
  if(d<distance){distance=d;center=[p,q]}
 }
 consider(0);consider(1)
 if(size)for(const [p,q] of [[x,y],[x,Y],[X,y],[X,Y]]){
  const t=((p-a[0])*u+(q-a[1])*v)/size
  if(t>0&&t<1)consider(t)
 }
 return {center,distance}
}

// Keep the affected segment indices for the solver and one nearest
// location per net for the human. Fixed copper is informational only.
// Unnamed shapes in the visual context cannot be attributed to a net.
export function zoneImpact(jobs,context,zones,widthMil){
 return zones.map((box,index)=>{
  const routed=new Map(),retained=new Map()
  const measure=(bucket,net,part,a,b,width)=>{
   const radius=width/2,limit=12+radius
   if(Math.max(a[0],b[0])<box[0]-limit||Math.min(a[0],b[0])>box[2]+limit||
      Math.max(a[1],b[1])<box[1]-limit||Math.min(a[1],b[1])>box[3]+limit)return
   const {center,distance}=nearestBoxPoint(a,b,box),gap=distance-radius
   if(gap>=12-1e-6)return
   const row=bucket.get(net)??{net,parts:[],gapMil:Infinity}
   row.parts.push(part)
   if(gap<row.gapMil)Object.assign(row,{part,gapMil:gap,center})
   bucket.set(net,row)
  }
  for(const job of jobs)for(let i=0;i+1<job.path.length;i++)
   measure(routed,job.net,i,job.path[i],job.path[i+1],widthMil)
  for(const [i,[x,y,X,Y,width,,net]] of context.entries())
   if(net)measure(retained,net,i,[x,y],[X,Y],width)
  return {index,routed:[...routed.values()],retained:[...retained.values()]}
 })
}

const direction=(a,b)=>[Math.sign(b[0]-a[0]),Math.sign(b[1]-a[1])]
const extent=(a,b)=>Math.max(Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1]))
const equal=(a,b)=>a[0]===b[0]&&a[1]===b[1]
const shift=(p,v,s)=>[p[0]+v[0]*s,p[1]+v[1]*s]
const span=([a,b,c,d])=>Math.hypot(a[0]-b[0],a[1]-b[1])+Math.hypot(b[0]-c[0],b[1]-c[1])+Math.hypot(c[0]-d[0],c[1]-d[1])

// In P-A-B-Q slide A and B together along the common outer direction.
// One outside segment gains exactly what the other gives up. Both
// endpoints and the vector A-B stay fixed. All touched segments must
// fit into this pattern and the new positions must clear every box.
export function* slideChoices(path,parts,zones,widthMil){
 if(!parts.length||parts.length>3||path.length<4)return
 const first=Math.max(1,Math.max(...parts)-1),last=Math.min(path.length-3,Math.min(...parts)+1)
 for(let amount=1;amount<=96;amount++)for(let i=first;i<=last;i++){
  const [p,a,b,q]=path.slice(i-1,i+3),axis=direction(p,a)
  if(!equal(axis,direction(b,q))||equal(axis,direction(a,b)))continue
  for(const delta of [amount,-amount]){
   if(extent(p,a)+delta<1||extent(b,q)-delta<1)continue
   const left=shift(a,axis,delta),right=shift(b,axis,delta)
   const moved=[p,left,right,q]
   if(Math.abs(span(moved)-span([p,a,b,q]))>1e-8)continue
   let spare=Infinity
   for(const zone of zones)for(let j=0;j<3;j++)
    spare=Math.min(spare,nearestBoxPoint(moved[j],moved[j+1],zone).distance-widthMil/2-12)
   if(spare>=-1e-6)yield {index:i,amount,spare,moved}
  }
 }
}
