// Slots are constraints at one transverse cut. Move only the adjacent
// elbows, preserving the two leg directions. A tight pitch is not a
// waiver of the final obstacle, bend, endpoint or length checks.
import {lineDistance} from './copper.mjs'
import {total} from './bus-length.mjs'
import {fixedCopper,innerGap} from './inner-bound.mjs'
import {strokes} from './inner-escape.mjs'

const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const point=p=>p.map(x=>+x.toFixed(4))
const dir=(a,b)=>a.map((x,j)=>Math.sign(b[j]-x))
const same=(a,b)=>a.every((n,j)=>n===b[j])
const horizontal=(a,b)=>a[1]===b[1]

export function alignSlots(tracks,slot,r){
 const {nets,cutX,firstY,pitchMil,startX,riseMil}=slot
 check(nets.length>=2&&nets.length<=16&&new Set(nets).size===nets.length&&
   [cutX,firstY,pitchMil,startX,riseMil].every(Number.isFinite)&&startX>cutX&&
   pitchMil>=r.widthMil+innerGap-1e-9&&(pitchMil+riseMil)*Math.SQRT1_2>=r.widthMil+innerGap-1e-9,
   '并行通道节距或出口尺寸不符')
 const byName=new Map(tracks.map(t=>[t.net,t]))
 let previous=-Infinity
 const changes=nets.map((net,j)=>{
  const t=byName.get(net),p=t?.path
  check(p,'并行通道中缺少网络 '+net)
  const y=firstY+j*pitchMil,x=startX+j*riseMil
  const hits=p.flatMap((q,i)=>i>=2&&i+2<p.length&&p[i-1][0]<cutX&&q[0]>cutX&&
    horizontal(q,p[i-1])&&Math.abs(q[1]-y)<pitchMil/2?[i]:[])
  check(hits.length===1,'并行入口不唯一或偏移过大 '+net)
  const i=hits[0],[a,b,c,d,e]=p.slice(i-2,i+3)
  const u=dir(a,b),v=dir(d,e)
  check(c[1]>previous&&u[0]===1&&u[1]!==0&&same(dir(c,d),[1,-1])&&
    (same(v,[1,0])||same(v,[0,-1])),'并行入口次序或方向不符 '+net)
  previous=c[1]
  const before=point([b[0]+(y-c[1])*u[1],y])
  const corner=point([x,y])
  // Keep the unchanged coordinate bit-for-bit. Rounding a fixed axis
  // can turn a horizontal/vertical leg into a tiny unintended diagonal.
  const after=horizontal(d,e)?[+(x+y-d[1]).toFixed(4),d[1]]:[d[0],+(y+x-d[0]).toFixed(4)]
  check(same(dir(a,before),u)&&before[0]<cutX&&same(dir(corner,after),[1,-1])&&same(dir(after,e),v),
    '并行通道移动超出原折角 '+net)
  const path=p.slice()
  path.splice(i-1,3,before,corner,after)
  return [net,path]
 })
 const paths=new Map(changes)
 return tracks.map(t=>paths.has(t.net)?{...t,path:paths.get(t.net)}:t)
}

// Translate a complete four-corner length-tuning bay as a unit. Do not
// insert extra copper where the checker cannot prove the minimum gap.
function retune(track,tracks,fixed,r,verify){
 const {path,net}=track,target=r.targets.get(net),need=target-total(track)
 if(need<=r.toleranceMil||need>4*r.toleranceMil)return
 const near=fixed.concat(strokes(tracks,r)).filter(v=>v.net!==net)
 for(let i=2;i+4<path.length;i++){
  const d=dir(path[i-1],path[i]),z=dir(path[i+3],path[i+4])
  if(Math.abs(d[0])+Math.abs(d[1])!==1||d[0]!==-z[0]||d[1]!==-z[1])continue
  for(const theta of [Math.round(need/2),1,.5,2,3,4]){
   if(Math.abs(need-theta*2)>r.toleranceMil)continue
   const q=path.map((v,k)=>k<i||k>i+3?v:point(v.map((n,j)=>n+d[j]*theta)))
   const alt={...track,path:q}
   if(Math.abs(total(alt)-target)>r.toleranceMil)continue
   const cuts=strokes([{path:q.slice(i-1,i+5),net}],r)
   if(cuts.some(s=>near.some(v=>lineDistance(s.a,s.b,v.a,v.b)<s.r+v.r+innerGap-1e-7)))continue
   try{verify([alt])}catch{continue}
   track.path=q
   return
  }
 }
}
export function packSlots(tracks,slot,r,scope,checkGeometry){
 const changed=alignSlots(tracks,slot,r),fixed=fixedCopper(scope,r.layer)
 const verify=items=>checkGeometry(items,r.layer,r,scope)
 for(const t of changed)if(slot.nets.includes(t.net))retune(t,changed,fixed,r,verify)
 verify(changed)
 return changed
}
