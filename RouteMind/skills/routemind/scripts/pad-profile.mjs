// Keep the original exclusion disk unless a mounted solid SMD polygon
// also matches a single dark flash in the board's native top copper plot.
import {plotStream} from './cam-files.mjs'
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
function hull(points){
 const p=points.toSorted((a,b)=>a[0]-b[0]||a[1]-b[1])
 const cross=([x,y],[u,v],[i,j])=>(u-x)*(j-y)-(v-y)*(i-x)
 function half(input){
  const out=[]
  for(const q of input){
   while(out.length>=2&&cross(out.at(-2),out.at(-1),q)<=0)out.pop()
   out.push(q)
  }
  return out.slice(0,-1)
 }
 return [...half(p),...half(p.toReversed())]
}
function near(a,poly){
 return a.every(([x,y])=>poly.some(([u,v],i)=>{
  const [m,n]=poly[(i+1)%poly.length],dx=m-u,dy=n-v
  const t=Math.max(0,Math.min(1,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy||1)))
  return Math.hypot(x-u-t*dx,y-v-t*dy)<=.30
 }))
}
export function polygonFlashes(top,origin){
 const macros=new Map(),all=[]
 let name,dark=true
 for(const row of plotStream(top).commands.split('\n')){
  if(row.startsWith('SELECT '))name=row.slice(7)
  if(row.startsWith('%LP'))dark=row==='%LPD*%'
  const def=/^%AM(PolygonMacro\d+)\*4,1,(\d+),([0-9.,-]+),0\*%$/.exec(row)
  if(def){
   const n=Number(def[2]),v=def[3].split(',')
   if(macros.has(def[1]))return []
   if(n<3||n>256||v.length!==2*n+2||!v.every(x=>/^-?\d+(?:\.\d+)?$/.test(x)))continue
   const xy=Array.from({length:n+1},(_,i)=>v.slice(i*2,i*2+2).map(x=>Number(x)/.0254))
   if(!dist(xy[0],xy[n])&&xy.flat().every(Number.isFinite))macros.set(def[1],xy.slice(0,n))
  }
  const hit=dark&&macros.has(name)&&/^G01X(-?\d+)Y(-?\d+)D03\*$/.exec(row)
  if(hit){
   const at=origin.map((o,i)=>o+Number(hit[i+1])/2540)
   all.push({at,vertices:macros.get(name).map(([x,y])=>[x+at[0],y+at[1]])})
  }
 }
 return all
}
export function profiledPads(guards,rows,top,origin){
 const shapes=polygonFlashes(top,origin)
 const pads=new Map(rows.filter(p=>p.layer===1&&p.kind==='POLYGON'&&!p.hole&&!p.plated).map(p=>[p.id,p]))
 return guards.map(f=>{
  const pad=pads.get(f.id)
  if(!f.profile||f.layer!==1||!pad||!Array.isArray(pad.actual)||!(dist(f.a,pad.actual)<=.001))return f
  const src=hull(f.profile.vertices)
  if(src.length<3)return f
  const matches=shapes.filter(p=>dist(p.at,f.a)<=f.r&&near(src,p.vertices)&&near(p.vertices,src))
  if(matches.length!==1)return f
  // Enclose both native and analytic outlines, including chord error
  // and 0.001 mil for the plot's coordinate and aperture quantisation.
  const vertices=hull([...src,...matches[0].vertices]),padding=f.profile.padding+.001
  const xs=vertices.map(p=>p[0]),ys=vertices.map(p=>p[1])
  return {...f,guard:false,kind:'PAD',profiled:true,vertices,padding,r:0,
   left:Math.min(...xs)-padding,right:Math.max(...xs)+padding,
   low:Math.min(...ys)-padding,high:Math.max(...ys)+padding}
 })
}
