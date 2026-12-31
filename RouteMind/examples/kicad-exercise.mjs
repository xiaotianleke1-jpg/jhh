import {readKiCad,prop,get,children,distance,round,digest,requireValue as check} from '../solver/kicad-stack.mjs'

// Only the generator sees the solved board. No route hint, intermediate
// vertex or target path from the removed sections is handed to the router.
export const tauVersion='769210b477d05ccbee607356cd48cd81ab11d1c7'
export const tauBoard='f6256acec01611a23ae3b611c1eca4c71a8b9cf4539a9a1fda754378e448e1d3'
export const tauRules='7e244c3efbdec81d59ade957282688d353ccf88e298f3bd42559d55b8c80359b'
export const dataNames=Object.freeze(Array.from({length:32},(_,i)=>'DDR_DQ'+i))
const key=p=>p.join(',')
function paths(lines){
 const links=new Map(),remaining=new Set(lines),out=[]
 for(const t of lines)for(const p of [t.a,t.z]){
   if(!links.has(key(p)))links.set(key(p),[])
   links.get(key(p)).push(t)
 }
 check([...links.values()].every(a=>a.length<=2),'包含分叉的数据线')
 for(const [k,edges] of links){
   if(edges.length!==1||!remaining.has(edges[0]))continue
   const pieces=[]
   let at=k,total=0
   for(;;){
     const t=links.get(at).find(t=>remaining.has(t))
     if(!t)break
     remaining.delete(t)
     const [a,z]=key(t.a)===at?[t.a,t.z]:[t.z,t.a]
     const length=distance(a,z)
     pieces.push({t,a,z,start:total,end:total+length})
     total+=length
     at=key(z)
   }
   out.push({pieces,total})
 }
 check(!remaining.size,'不支持环路')
 return out
}
function shorten(src,piece,interval){
 const {t,a,z,start,end}=piece
 const [lo,hi]=interval
 if(end<=lo||start>=hi)return
 if(start>=lo&&end<=hi)return ''
 const clip=start<lo?lo:hi
 const at=a.map((x,i)=>round(x+(z[i]-x)*(clip-start)/(end-start)))
 const reached=start<lo?z:a
 const field=get(t.node,reached===t.a?'start':'end')
 check(distance(at,start<lo?a:z)>.025,'保留残段过短')
 return src.slice(t.node.start,field.start)+'('+field[0]+' '+at.join(' ')+')'+src.slice(field.end,t.node.end)
}
function cutAt(pieces,len){
 const s=pieces.find(t=>t.start<=len&&t.end>=len)
 return Math.abs(s.start-len)<.06?s.start:Math.abs(s.end-len)<.06?s.end:len
}
export function damageTau(src,rules){
 check(digest(src)===tauBoard&&digest(rules)===tauRules,'仅可用指定版本的公开 Tau Zero 板和规则创建练习')
 const m=readKiCad(src),edits=[],stats=[]
 // Discard the old fill cache as well. Voids can reveal deleted tracks.
 for(const z of m.zones)for(const item of children(z,'filled_polygon'))
   edits.push({start:item.start,end:item.end,body:''})
 for(const n of dataNames){
  const lines=m.segments.filter(t=>t.net===n&&t.layer!=='F.Cu')
  const runs=Object.values(Object.groupBy(lines,t=>t.layer)).flatMap(paths)
  const {pieces,total}=runs.sort((x,y)=>y.total-x.total)[0]
  check(total>2&&pieces.every(t=>!prop(t.t.node,'locked',true)),'练习所选线段范围不符')
  const reserve=Math.min(1.6,Math.max(.45,total*.105))
  const lo=cutAt(pieces,reserve),hi=cutAt(pieces,total-reserve)
  check(hi>lo,'练习长度无效')
  for(const p of pieces){
   const {start,end}=p.t.node
   if(p.start<lo&&p.end>hi){
    const first=shorten(src,p,[lo,total]),last=shorten(src,p,[0,hi])
    const alt=digest('jhh-tail-'+p.t.id)
    const id=[alt.slice(0,8),alt.slice(8,12),'4'+alt.slice(13,16),'9'+alt.slice(17,20),alt.slice(20,32)].join('-')
    edits.push({start,end,body:first+'\n\t'+last.replace(p.t.id,id)})
   }else{
    const body=shorten(src,p,[lo,hi])
    if(body!==undefined)edits.push({start,end,body})
   }
  }
  stats.push({net:n,layer:pieces[0].t.layer,missingMm:round(hi-lo)})
 }
 let head=0
 const fragments=[]
 for(const {start,end,body} of edits.sort((a,b)=>a.start-b.start)){
  check(head<=start,'重复操作')
  fragments.push(src.slice(head,start),body)
  head=end
 }
 const text=fragments.join('')+src.slice(head)
 return {text,stats}
}
