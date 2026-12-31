// Bounded octilinear routing between two measured tips in millimetres.
// The grid is a search accelerator. Exact capsule checks on rounded
// output segments are separate and also run when a candidate is read back.
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {round,distance,requireValue as check} from './kicad-stack.mjs'

const dirs=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]]
const turn=(i,j)=>Math.min(Math.abs(i-j),8-Math.abs(i-j))
const heading=(a,b)=>(Math.round(Math.atan2(b[1]-a[1],b[0]-a[0])*4/Math.PI)+8)%8
const octile=(x,y)=>Math.max(x,y)+.4142135623730951*Math.min(x,y)
const identical=(a,b)=>a[0]===b[0]&&a[1]===b[1]
const fixed=p=>p.map(round)
const aligned=(a,b)=>{const x=Math.abs(a[0]-b[0]),y=Math.abs(a[1]-b[1])
 return (x===0||y===0||Math.abs(x-y)<.0000011)&&Math.max(x,y)>.00001}
export function links(a,z){
 if(identical(a,z))return [[]]
 if(aligned(a,z))return [[z]]
 const x=z[0]-a[0],y=z[1]-a[1],m=Math.min(Math.abs(x),Math.abs(y)),u=Math.sign(x)*m,v=Math.sign(y)*m
 return [[fixed([a[0]+u,a[1]+v]),z],[fixed([z[0]-u,z[1]-v]),z]]
}

export function clearLine(a,b,objects){
 const x=Math.min(a[0],b[0]),y=Math.min(a[1],b[1]),X=Math.max(a[0],b[0]),Y=Math.max(a[1],b[1])
 for(const s of objects){
   if(s.maxX<x||s.maxY<y||s.minX>X||s.minY>Y)continue
   if(lineDistance(a,b,s.a,s.z)<s.r+0.000001)return false
 }
 return true
}
export function indexed(objects){
 return objects.map(s=>({...s,minX:Math.min(s.a[0],s.z[0])-s.r-.00001,maxX:Math.max(s.a[0],s.z[0])+s.r+.00001,
   minY:Math.min(s.a[1],s.z[1])-s.r-.00001,maxY:Math.max(s.a[1],s.z[1])+s.r+.00001}))
}
export function checkPath(t,path,objects,box){
 check(Array.isArray(path)&&path.length>=2&&path.length<=500&&path.every(p=>Array.isArray(p)&&p.length===2)&&
  identical(path[0],t.a.at)&&identical(path.at(-1),t.z.at),
  '路径端点或长度有误 '+t.net)
 let dir=heading(t.a.prev,t.a.at)
 const filters=indexed(objects)
 for(const [i,p] of path.entries()){
   check(p.length===2&&p.every((v,j)=>Number.isFinite(v)&&v===round(v)&&
    v>=box[j][0]+t.width/2&&v<=box[j][1]-t.width/2),'坐标精度或布线边界有误 '+t.net)
   if(!i)continue
   const a=path[i-1],d=heading(a,p)
   // Absorb sub-grid landing offsets only on long, near-octilinear
   // runs (<0.1 degrees, perpendicular drift <= 0.015 mm).
   const l=distance(a,p),v=dirs[d],offset=Math.abs((p[1]-a[1])*v[0]-(p[0]-a[0])*v[1])/Math.hypot(...v)
   const near=l>.1&&offset<=.015&&offset/l<Math.sin(Math.PI/1800)
   check((aligned(a,p)||near)&&turn(dir,d)<=2&&clearLine(a,p,filters),'走线碰撞或转角非法 '+t.net+' #'+i)
   for(let j=1;j<i-1;j++)check(lineDistance(a,p,path[j-1],path[j])>1e-6,'候选线自相交 '+t.net)
   if(i>1)check(lineDistance(a,p,t.a.prev,t.a.at)>1e-6,'候选线穿过起点引线 '+t.net)
   if(i<path.length-1)check(lineDistance(a,p,t.z.at,t.z.prev)>1e-6,'候选线穿过终点引线 '+t.net)
   dir=d
 }
 check(turn(dir,heading(t.z.at,t.z.prev))<=2,'终点折返 '+t.net)
}

// Rasterize the capsule as two circular ends plus the intervening strip.
// The extra radial budget bounds the closest approach between grid samples.
function paint(grid,w,h,x0,y0,unit,s){
 const [ax,ay]=s.a,[bx,by]=s.z
 const dx=bx-ax,dy=by-ay,mag=Math.hypot(dx,dy),r=Math.hypot(s.r+.000003,unit/Math.SQRT2)
 const low=Math.max(0,Math.ceil((Math.min(ay,by)-r-y0)/unit))
 const high=Math.min(h-1,Math.floor((Math.max(ay,by)+r-y0)/unit))
 const u=mag?dx*r/mag:0,v=mag?dy*r/mag:0
 const corners=[[ax-v,ay+u],[bx-v,by+u],[bx+v,by-u],[ax+v,ay-u]]
 for(let j=low;j<=high;j++){
   const y=y0+j*unit
   let a=Infinity,b=-Infinity
   for(const p of [s.a,s.z]){
     const t=r*r-(p[1]-y)**2
     if(t<0)continue
     const q=Math.sqrt(t)
     a=Math.min(a,p[0]-q);b=Math.max(b,p[0]+q)
   }
   if(mag)for(let k=0;k<4;k++){
     const p=corners[k],q=corners[(k+1)%4]
     if(y<Math.min(p[1],q[1])||y>Math.max(p[1],q[1])||p[1]===q[1])continue
     const x=p[0]+(y-p[1])*(q[0]-p[0])/(q[1]-p[1])
     a=Math.min(a,x);b=Math.max(b,x)
   }
   const left=Math.max(0,Math.ceil((a-x0)/unit)),right=Math.min(w-1,Math.floor((b-x0)/unit))
   if(left<=right)grid.fill(1,j*w+left,j*w+right+1)
 }
}

function heap(){
 const ids=[],scores=[]
 return {
   push(id,score){
     let i=ids.length
     while(i){
       const p=(i-1)>>1
       if(scores[p]<=score)break
       ids[i]=ids[p];scores[i]=scores[p];i=p
     }
     ids[i]=id;scores[i]=score
   },
   pop(){
     const first=ids[0],id=ids.pop(),score=scores.pop()
     if(!ids.length)return first
     let i=0
     while(2*i+1<ids.length){
       let k=2*i+1
       if(k+1<ids.length&&scores[k+1]<scores[k])k++
       if(scores[k]>=score)break
       ids[i]=ids[k];scores[i]=scores[k];i=k
     }
     ids[i]=id;scores[i]=score
     return first
   }
 }
}

function legalTail(start,end,prev,next,tail,obs){
 let last=start,dir=prev
 for(const p of tail){
   const d=heading(last,p)
   if(turn(dir,d)>1||!aligned(last,p)||!clearLine(last,p,obs))return false
   last=p;dir=d
 }
 return identical(last,end)&&turn(dir,next)<=1
}

// Replace staircases by a clear diagonal and a straight section only
// when both junction directions remain within 45 degrees.
function shorten(t,points,obs){
 const path=[points[0]]
 let direction=heading(t.a.prev,t.a.at)
 for(let i=0;i<points.length-1;){
   const from=points[i]
   let found=false
   for(let j=points.length-1;j>i&&!found;j--){
     const to=points[j],next=heading(to,points[j+1]??t.z.prev)
     for(const tail of links(from,to)){
       if(tail.length&&legalTail(from,to,direction,next,tail,obs)){
         path.push(...tail)
         i=j;found=true;break
       }
     }
   }
   if(!found)path.push(points[++i])
   direction=heading(path.at(-2),path.at(-1))
 }
 return path
}

export function search(t,objects,box,{step=.02,margin=2.5,budget=400000,weight=1.14,bend=.08}={}){
 check([step,margin,weight,bend].every(Number.isFinite)&&step>=.003&&step<=.1&&margin>0&&margin<=10&&
   Number.isInteger(budget)&&budget>0&&budget<=2000000&&weight>=1&&weight<=2&&bend>=0&&bend<=1,'搜索参数越界')
 const a=t.a.at,z=t.z.at,face=heading(t.a.prev,a),out=heading(z,t.z.prev)
 const window=box.map(([lo,hi],i)=>[Math.max(lo+t.width/2,Math.min(a[i],z[i])-margin),
   Math.min(hi-t.width/2,Math.max(a[i],z[i])+margin)])
 const [[x,X],[y,Y]]=window
 const obs=indexed(objects).filter(s=>s.minX<=X+step&&s.maxX>=x-step&&s.minY<=Y+step&&s.maxY>=y-step)
 for(const tail of links(a,z))if(legalTail(a,z,face,out,tail,obs)){
   const path=[a,...tail]
   checkPath(t,path,objects,box)
   return {path,states:0}
 }
 const i0=Math.floor((a[0]-x)/step),j0=Math.floor((a[1]-y)/step)
 const x0=a[0]-step*i0,y0=a[1]-step*j0,w=Math.floor((X-x0)/step)+1,h=Math.floor((Y-y0)/step)+1
 const cells=w*h
 if(cells>5000000||w<2||h<2)return {states:0,reason:'grid-limit'}
 const grid=new Uint8Array(cells)
 for(const s of obs)paint(grid,w,h,x0,y0,step,s)
 const start=j0*w+i0
 if(grid[start])return {states:0,reason:'blocked-start'}
 const g=new Float32Array(cells),dir=new Uint8Array(cells),q=heap()
 const jump=dirs.map(([x,y])=>x+y*w)
 const gx=(z[0]-x0)/step,gy=(z[1]-y0)/step
 const point=id=>fixed([x0+id%w*step,y0+Math.floor(id/w)*step])
 dir[start]=face
 q.push(start,0)
 let states=0
 for(;;){
   const id=q.pop()
   if(id===undefined)return {states,reason:'exhausted'}
   if(grid[id])continue
   if(++states>budget)return {states:budget,reason:'state-budget'}
   grid[id]=2
   const i=id%w,j=Math.floor(id/w),d=dir[id]
   if(Math.max(Math.abs(gx-i),Math.abs(gy-j))*step<=.35){
     const p=point(id)
     for(const tail of links(p,z))if(legalTail(p,z,d,out,tail,obs)){
       const path=[p]
       for(let k=id;k!==start;){
         const m=k-jump[dir[k]]
         if(m===start||dir[k]!==dir[m])path.push(point(m))
         k=m
       }
       path.reverse();path.push(...tail)
       const reduced=shorten(t,path,obs)
       checkPath(t,reduced,objects,box)
       return {path:reduced,states}
     }
   }
   for(let delta=-1;delta<=1;delta++){
     const next=(d+delta+8)%8,k=id+jump[next]
     if(k<0||k>=cells||grid[k]||i+dirs[next][0]<0||i+dirs[next][0]>=w)continue
     const cost=g[id]+(next%2?Math.SQRT2:1)+(delta?bend/step:0)
     if(g[k]&&g[k]<=cost+.00001)continue
     dir[k]=next;g[k]=cost
     q.push(k,cost+weight*octile(Math.abs(gx-(i+dirs[next][0])),Math.abs(gy-(j+dirs[next][1]))))
   }
 }
}
