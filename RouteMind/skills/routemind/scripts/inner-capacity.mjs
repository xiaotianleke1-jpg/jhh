// Detect a crowded horizontal exit above a round via. The upper edge
// is computed against closed capsules on the same layer. This is a
// section capacity bound, not proof that elbow or full routes will fit.
// Return explicit instructions. Never write the provisional copper.
import {fixedCopper} from './inner-bound.mjs'
import {checkCorridors} from './inner-directions.mjs'
const check=(ok,m)=>{if(!ok)throw Error(m)}
const round=x=>+x.toFixed(6)
const ceil=(x,grid)=>round(Math.ceil(x/grid-1e-9)*grid)
const name=t=>t.net

// The lower extreme is on an end cap or on a parallel offset of AB.
// An oblique segment cannot be approximated by its centre at the cut.
export function capsuleBottom(x,{a,b,r},extra){
 const radius=r+extra,dx=b[0]-a[0],dy=b[1]-a[1]
 if(x<Math.min(a[0],b[0])-radius||x>Math.max(a[0],b[0])+radius)return Infinity
 let y=Infinity
 for(const p of [a,b]){
  const d=x-p[0]
  if(Math.abs(d)<=radius)y=Math.min(y,p[1]-Math.sqrt(Math.max(0,radius*radius-d*d)))
 }
 if(dx!==0){
  const scale=radius*Math.sign(dx)/Math.hypot(dx,dy)
  const t=(x-a[0]-dy*scale)/dx
  if(t>=0&&t<=1)y=Math.min(y,a[1]+t*dy-dx*scale)
 }
 return y
}
function horizontalCuts(tracks){
 const rows=[]
 for(const {net,path:p} of tracks)for(let i=2;i+2<p.length;i++){
  const [a,b,c,d,e]=p.slice(i-2,i+3)
  if(c[0]>b[0]&&c[1]===b[1]&&b[0]>a[0]&&b[1]!==a[1]&&
     d[0]>c[0]&&d[1]<c[1]&&(e[0]>d[0]&&e[1]===d[1]||e[0]===d[0]&&e[1]<d[1]))
   rows.push({net,start:b[0],end:c[0],y:c[1]})
 }
 return rows
}
export function crowdedCuts(tracks,r,scope,limit){
 const fixed=fixedCopper(scope,r.layer),crossings=horizontalCuts(tracks)
 const pitch=r.widthMil+limit,halo=r.widthMil/2+limit,found=[]
 for(const via of fixed){
  if(!via.via||via.r<=0)continue
  const [x,y]=via.a,bottom=y+via.r+halo
  const items=crossings.filter(t=>t.start<x&&x<t.end&&t.y>=bottom-pitch/2&&t.y<bottom+16*pitch)
  if(items.length<3)continue
  let top=Infinity
  for(const f of fixed){
   if(f===via||Math.max(f.a[1],f.b[1])+f.r+halo<=bottom)continue
   top=Math.min(top,capsuleBottom(x,f,halo))
  }
  if(!Number.isFinite(top)||top<=bottom)continue
  const capacity=1+Math.floor((top-bottom+1e-8)/pitch)
  const rows=items.filter(t=>t.y<=top+pitch/2).sort((a,b)=>a.y-b.y)
  if(rows.length<=capacity||capacity<2||new Set(rows.map(name)).size!==rows.length)continue
  found.push({x,y,radius:via.r,bottom:round(bottom),top:round(top),capacity,rows})
 }
 return found
}

// Only an outer track can be peeled away here. An independent bank may
// re-use the old launch search. Linked exits, shared entrances and fixed
// reservations are not silently truncated to make a new path fit.
export function chooseRelief(tracks,r,scope,guide){
 const assigned=checkCorridors(guide,tracks)
 check(guide.autoSlot===true,'缺少自动窄口预览选项')
 const template=guide.steps.find(t=>t.kind==='alternate')
 const min=guide.minimumMil,pitch=guide.widthMil+min
 const primary=tracks.filter(t=>!assigned.has(t.net))
 const cuts=crowdedCuts(primary,r,scope,min)
 const groups=cuts.filter(t=>t.rows.length===t.capacity+1&&t.rows.length<=16)
 check(groups.length===1&&cuts.length===1,'未能确定唯一可分流一条线的过孔窄口，共找到 '+cuts.length+' 处超量截面')
 const {x,y,radius,bottom,top,capacity,rows}=groups[0]
 const options=[]
 for(const side of [rows.at(-1),rows[0]]){
  const bank=guide.steps.find(t=>t.kind==='bank'&&t.nets.includes(side.net))
  if(!bank||bank.nets.length<2||guide.steps.some(t=>t.using?.includes(bank.id)))continue
  const rest=rows.filter(t=>t!==side)
  // Work above the stated minimum whenever there is spare room. Keep
  // the first centre near the limiting via so all original elbows fit.
  const available=(top-bottom)/(capacity-1)
  const pitchMil=Math.min(round(ceil(pitch,.1)+.01),Math.floor(available*1e4)/1e4)
  if(pitchMil<pitch-1e-8)continue
  const slack=top-bottom-pitchMil*(capacity-1)
  const firstY=round(bottom+Math.min(.1,Math.max(0,slack/2)))
  const riseMil=ceil(pitchMil*(Math.SQRT2-1),.05)
  const startX=round(x+ceil((radius+guide.widthMil/2+min)*Math.SQRT2-(firstY-y)+.1,.05))
  if(rest.some((t,i)=>Math.abs(t.y-(firstY+i*pitchMil))>=pitchMil/2))continue
  const shift=Math.max(...rest.map((t,i)=>Math.abs(t.y-(firstY+i*pitchMil))))
  options.push({bank:bank.id,net:side.net,shift,
   slot:{nets:rest.map(name),cutX:x,firstY,pitchMil,startX,riseMil}})
 }
 check(options.length,'窄口两侧均无可独立分流的边线，保留原板')
 const {net,bank,slot}=options.sort((a,b)=>a.shift-b.shift||a.net.localeCompare(b.net,'en'))[0]
 const next=structuredClone(guide)
 delete next.autoSlot
 const source=next.steps.find(t=>t.id===bank)
 source.nets=source.nets.filter(n=>n!==net)
 next.steps.unshift({...structuredClone(template),id:'relief',nets:[net]})
 next.slots.push(slot)
 checkCorridors(next,tracks)
 return {guide:next,decision:{net,layer:template.layer,from:guide.layer,minimumMil:min,
  cutX:x,spanMil:round(top-bottom),pitchMil:round(pitch),capacity,demand:rows.length}}
}
