// Move internal supporting lines of an existing 0/45/90 degree path.
// A corner is the intersection of two supports. Both endpoints and the
// first/last supports stay fixed. No arbitrary XY path input is accepted.
import {lineDistance} from './copper.mjs'
import {fixedCopper,innerGap} from './inner-bound.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]]
const norm=p=>Math.hypot(...p)
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x))
const sign=(p,q)=>sub(q,p).map(Math.sign)
function projection(p,a,b){
 const d=sub(b,a),v=dot(d,d),t=v?clamp(dot(sub(p,a),d)/v,0,1):0
 return [t,[a[0]+t*d[0],a[1]+t*d[1]]]
}
// Endpoint projections suffice for disjoint closed segments. An overlap
// is never an input to this pass; the board is checked before and after.
function closest(a,b,c,d){
 const choices=[]
 for(const [i,p] of [a,b].entries()){
  const [u,z]=projection(p,c,d)
  choices.push({t:i,u,delta:sub(p,z)})
 }
 for(const [u,p] of [c,d].entries()){
  const [t,z]=projection(p,a,b)
  choices.push({t,u,delta:sub(z,p)})
 }
 for(const e of choices)e.size=norm(e.delta)
 return choices.reduce((x,y)=>x.size<=y.size?x:y)
}
function extent(a,b,r){
 return [Math.min(a[0],b[0])-r,Math.min(a[1],b[1])-r,Math.max(a[0],b[0])+r,Math.max(a[1],b[1])+r]
}
function near(x,y,dist){
 return x[0]-y[2]<dist&&x[1]-y[3]<dist&&y[0]-x[2]<dist&&y[1]-x[3]<dist
}
function consider(rows,fixed,width,threshold){
 const found=[],previous=[]
 const obstacles=fixed.map(t=>({...t,bounds:extent(t.a,t.b,t.r)}))
 for(const row of rows.toSorted((a,b)=>a.net.localeCompare(b.net,'en'))){
  const {net,path}=row
  for(let i=0;i+1<path.length;i++){
   const a=path[i],b=path[i+1],r=width/2,bounds=extent(a,b,r)
   const item={row,i,net,a,b,r,bounds}
   for(const list of [obstacles,previous])for(const q of list){
    if(net===q.net||!near(bounds,q.bounds,threshold))continue
    const gap=lineDistance(a,b,q.a,q.b)-r-q.r
    check(gap>=innerGap-1e-6,'不能用余量优化绕过原始净距检查')
    if(gap<threshold)found.push({x:item,y:q,gap})
   }
   previous.push(item)
  }
 }
 return found
}
// At a joint P, two offset normals n0,n1 define the displacement by
// n0·d=h0, n1·d=h1. Adjacent active segments share exactly one point.
function corners(row){
 const {path,free}=row
 const dir=path.slice(1).map((p,i)=>sign(path[i],p))
 const slots=dir.map((d,i)=>free.has(i)?{d:0}:null)
 const matrix=path.map((p,k)=>{
  if(!k||k===dir.length)return []
  const [a,b]=dir[k-1],[c,d]=dir[k],det=a*d-b*c
  if(!det){slots[k-1]=slots[k]=null;return []}
  return [[k-1,[c/det,d/det]],[k,[-a/det,-b/det]]]
 })
 row.dir=dir
 row.matrix=matrix.map(items=>items.filter(([i])=>!!slots[i]).map(([i,u])=>[slots[i],u]))
 return slots.filter(Boolean)
}
function position(t,k){
 if(!t.row)return k?t.b:t.a
 const index=t.i+k,p=t.row.path[index]
 let [x,y]=p
 for(const [slot,u] of t.row.matrix[index]){x+=slot.d*u[0];y+=slot.d*u[1]}
 return [x,y]
}
function coefficients(t,k,direction,mult,terms){
 if(!t.row||!mult)return
 for(const [slot,u] of t.row.matrix[t.i+k]){
  const term=mult*dot(u,direction)
  terms.set(slot,(terms.get(slot)??0)+term)
 }
}
function adjust(terms,deficit){
 if(deficit<=0)return
 let squared=0
 for(const v of terms.values())squared+=v*v
 if(squared<1e-12)return
 for(const [key,v] of terms)key.d=clamp(key.d+deficit*v/squared,-.8,.8)
}
function improve({x,y},limit){
 const {t,u,delta,size}=closest(position(x,0),position(x,1),position(y,0),position(y,1))
 const need=limit+x.r+y.r-size
 if(need<=0||size<1e-6)return
 const terms=new Map(),n=delta.map(v=>v/size)
 coefficients(x,0,n,1-t,terms);coefficients(x,1,n,t,terms)
 coefficients(y,0,n,u-1,terms);coefficients(y,1,n,-u,terms)
 adjust(terms,need)
}
// This pass is optional. Raise a verified clearance floor at a small
// number of bottlenecks. Failure must not fall back to a weaker target.
export function spreadTracks(tracks,r,scope,limit,verify){
 check(Number.isFinite(limit)&&limit>innerGap&&limit<=4.3,'额外净距目标超出局部调整范围')
 const checkBoard=list=>verify(list,r.layer,r,scope)
 const passed=g=>g.toExistingMil>=limit&&(g.betweenMil===null||g.betweenMil>=limit)
 if(passed(checkBoard(tracks)))return tracks
 const rows=tracks.map(t=>({...t,free:new Set()}))
 const contacts=consider(rows,fixedCopper(scope,r.layer),r.widthMil,limit+4)
 const close=contacts.filter(t=>t.gap<limit+1e-5)
 check(close.length>0&&close.length<=2048,'局部净距约束过多或不可定位')
 for(const {x,y} of close)for(const t of [x,y])if(t.row){
  for(let i=Math.max(1,t.i-2);i<=Math.min(t.i+2,t.row.path.length-3);i++)t.row.free.add(i)
 }
 const vars=rows.flatMap(corners)
 let achieved=-Infinity
 const pairs=contacts.filter(({x,y})=>[x,y].some(t=>t.row&&(t.row.matrix[t.i].length||t.row.matrix[t.i+1].length)))
 check(vars.length>0&&vars.length<=512&&pairs.length<=4096,'局部调整区域超出范围或没有可移动折角')
 const edges=rows.flatMap(row=>row.dir.flatMap((d,i)=>{
  if(!row.matrix[i].length&&!row.matrix[i+1].length)return []
  const n=d.map(v=>v/norm(d)),t={row,i},terms=new Map()
  coefficients(t,0,n,-1,terms);coefficients(t,1,n,1,terms)
  return [{t,n,terms}]
 }))
 const eps=.00055
 let last='目标不可达'
 for(let k=0;k<192;k++){
  for(let m=0;m<pairs.length;m++)improve(pairs[k%2?pairs.length-1-m:m],limit+eps)
  for(const {t,n,terms} of edges)adjust(terms,.102-dot(sub(position(t,1),position(t,0)),n))
  if(k%8!==7)continue
  const saved=vars.map(v=>v.d)
  for(const slot of vars)slot.d=Math.round(slot.d*5000)/5000
  // Guard against rounding at a diagonal or a corner. The full board
  // verifier also checks anchor equality, bend angle, self-touch, length,
  // mounted parts, copper, holes and keepouts, including outside the cut.
  const measured=pairs.map(({x,y})=>lineDistance(position(x,0),position(x,1),position(y,0),position(y,1))-x.r-y.r)
  const gap=Math.min(...measured)
  if(gap>achieved){
   const {x,y}=pairs[measured.indexOf(gap)]
   achieved=gap
   last=x.net+' 与 '+(y.net||'固定障碍')+' 之间的局部净距 '+gap.toFixed(6)+' mil'
  }
  if(gap>=limit-1e-7){
   const changed=tracks.map((t,i)=>!rows[i].free.size?t:{...t,path:t.path.map((p,j)=>
    !rows[i].matrix[j].length?p:position({row:rows[i],i:j},0).map(x=>+x.toFixed(6)))})
   try{
    if(passed(checkBoard(changed)))return changed
   }catch(e){last=e.message}
  }
  vars.forEach((v,i)=>{v.d=saved[i]})
 }
 throw Error('不能证明所有新线均有 '+limit+' mil 的净距，'+last)
}
