// Reuse the exact intervals from the routing metric. Keep graphics out
// of the JSON requests. Longest run follows the polyline through corners.
import {overlap} from './pairs.mjs'
import {segment} from './chain-search.mjs'
import {nominalRange} from './spine.mjs'

function regions(a,b,range){
 const spans=[]
 let offset=0
 for(const s of a){
  const dx=s.b[0]-s.a[0],dy=s.b[1]-s.a[1],len=Math.hypot(dx,dy)
  const point=t=>[s.a[0]+dx*t/len,s.a[1]+dy*t/len]
  overlap([s],b,range,(_,x,y)=>spans.push({from:offset+x,to:offset+y,line:[point(x),point(y)]}))
  offset+=len
 }
 return {spans,total:offset}
}

function longest(sides,spans,total){
 const gaps=[]
 let last=0
 for(const t of spans){
  if(t.from-last>1e-6)gaps.push([last,t.from])
  last=t.to
 }
 if(total-last>1e-6)gaps.push([last,total])
 if(!gaps.length)return
 const [start,end]=gaps.sort(([a,b],[c,d])=>(d-c)-(b-a))[0]
 let offset=0
 const path=[]
 for(const {a,b} of sides){
  const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)
  const at=t=>[a[0]+dx*t/len,a[1]+dy*t/len]
  const x=Math.max(0,start-offset),y=Math.min(len,end-offset)
  if(y>x+1e-7){
   if(!path.length)path.push(at(x))
   path.push(at(y))
  }
  offset+=len
 }
 return {length:end-start,path}
}

export function guideBands(option,rule){
 const lines=option.routes.map(r=>r.path.slice(1).map((b,i)=>segment(r.path[i],b,rule.width)))
 return lines.map((a,i)=>{
  const b=lines[1-i],{spans,total}=regions(a,b,option.coverage)
  const target=regions(a,b,nominalRange(rule.gap))
  return {paired:spans.map(t=>t.line),nominal:target.spans.map(t=>t.line),gap:longest(a,spans,total)}
 })
}

// Shared by both standalone review pages. Intervals have already been
// merged by the same projection routine used for scoring the routes.
function pitchInspector(read,nominalGap,toggle,zoom){
 const btn=document.getElementById('bands'),jump=document.getElementById('jump')
 const legend=document.getElementById('legend'),metric=document.getElementById('nominal')
 let active=false
 function worst(){
  const {bands,routes}=read()
  return bands.flatMap(({gap},i)=>gap?[{...gap,net:routes[i].net}]:[]).sort((a,b)=>b.length-a.length)[0]
 }
 function sync(){
  const longest=worst()
  btn.setAttribute('aria-pressed',String(active))
  jump.disabled=!longest
  legend.hidden=!active
  metric.textContent=nominalGap+' ± 0.01 mil 净距内的平行占比 '+read().nominal.toFixed(2)+'%。'+
   (longest?'最长未并排段 '+longest.length.toFixed(2)+' mil · '+longest.net:'')
 }
 btn.onclick=()=>{active=!active;toggle();sync()}
 jump.onclick=()=>{
  const gap=worst()
  if(!gap)return
  active=true;toggle();zoom(gap.path);sync()
 }
 function draw(trace,width,k,side=-1){
  sync()
  if(!active)return
  const {bands,routes}=read()
  bands.forEach((b,i)=>{
   if(side>=0&&side!==i)return
   trace(routes[i].path,'#ff8056',width,1)
   for(const z of b.paired)trace(z,'#37d8c1',width,1)
   for(const z of b.nominal)trace(z,'#fff',Math.min(1.6/k,width*.52),1)
  })
 }
 return {draw,sync,off:()=>{active=false}}
}

export const inspectorScript=pitchInspector.toString()
