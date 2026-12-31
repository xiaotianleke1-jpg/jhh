// Test oracle: no A*, no ring, no scanline clipping. Visit both FIFO
// streams of Dijkstra in increasing distance order (each edge class
// contributes a sorted stream). The input is never modified or written.
import assert from 'node:assert/strict'

export function referenceLength([x,y,X,Y],a,b,items,width,step=.5){
 const cols=1+Math.ceil((X-x)/step),rows=1+Math.ceil((Y-y)/step),n=rows*cols
 const nodes=new Uint32Array(n).fill(0xffffffff)
 for(const {a:[u,v],b:[s,t],r} of items){
  const radius=r+width/2+4-Math.hypot(step,step)-.0001
  if(radius<=0)continue
  const dx=s-u,dy=t-v,d=Math.hypot(dx,dy)
  const l=Math.max(0,Math.floor((Math.min(u,s)-radius-x)/step))
  const h=Math.min(cols-1,Math.ceil((Math.max(u,s)+radius-x)/step))
  const first=Math.max(0,Math.floor((Math.min(v,t)-radius-y)/step))
  const last=Math.min(rows-1,Math.ceil((Math.max(v,t)+radius-y)/step))
  for(let j=first;j<=last;j++)for(let i=l;i<=h;i++){
   const p=x+step*i,q=y+step*j
   let gap
   if((p-u)*dx+(q-v)*dy<=0)gap=Math.hypot(p-u,q-v)
   else if((p-s)*dx+(q-t)*dy>=0)gap=Math.hypot(p-s,q-t)
   else gap=Math.abs((p-u)*dy-(q-v)*dx)/d
   if(gap<radius)nodes[j*cols+i]=0
  }
 }
 const index=([u,v])=>Math.round((v-y)/step)*cols+Math.round((u-x)/step)
 const start=index(a),end=index(b)
 if(!nodes[start]||!nodes[end])return
 let axial=[start],diag=[],i=0,j=0
 nodes[start]=0
 while(i<axial.length||j<diag.length){
  const next=(axial[i]??Infinity)<(diag[j]??Infinity)?axial[i++]:diag[j++]
  const key=next%n,cost=Math.floor(next/n)
  if(cost!==nodes[key])continue
  if(key===end)return cost*step/1e4
  const col=key%cols,row=Math.floor(key/cols)
  for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++){
   const p=col+di,q=row+dj
   if(p<0||q<0||p>=cols||q>=rows||!di&&!dj)continue
   const v=p+cols*q,straight=!di||!dj,length=cost+(straight?10000:14142)
   if(nodes[v]<=length)continue
   nodes[v]=length
   const encoded=length*n+v
   assert.ok(Number.isSafeInteger(encoded))
   if(straight)axial.push(encoded)
   else diag.push(encoded)
  }
  if(i>=65536){axial=axial.slice(i);i=0}
  if(j>=65536){diag=diag.slice(j);j=0}
 }
}
