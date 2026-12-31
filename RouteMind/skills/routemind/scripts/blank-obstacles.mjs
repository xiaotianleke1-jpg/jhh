// Import verified non-plated drill obstacles in the router's disposable
// workspace. The delivered board starts over from the exact original text.
import {parseBoard,sha,lineDistance} from './copper.mjs'
import {drillFile,readArchive} from './cam-files.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
function readPCB(b){
 let active=false,ticket=0
 const rules=[],ids=new Set(),origins=[]
 for(const row of b.rows)if(row.trim()){
  const i=row.indexOf('||'),{type,id,ticket:n}=JSON.parse(row.slice(0,i))
  const body=()=>JSON.parse(row.slice(i+2).trim().replace(/\|$/,''))
  if(type==='DOCHEAD')active=body().docType==='PCB'
  if(!active)continue
  if(Number.isSafeInteger(n))ticket=Math.max(ticket,n)
  ids.add(id)
  if(type==='CANVAS'){
   const {originX,originY}=body()
   origins.push([originX,originY])
  }
  if(type==='RULE'){
   const v=body(),kind=JSON.parse(id)[1]
   if(v?.ruleState==='DEFAULT'&&kind==='SAFE')
    for(const item of v.ruleContext?.safeSpacing??[])if(item.isOpen)rules.push(...item.content.flat())
   if(v?.ruleState==='DEFAULT'&&kind==='OTHER')rules.push(v.ruleContext.holeClearance)
  }
 }
 check(origins.length===1&&origins[0].every(Number.isFinite),'无法核实孔位原点')
 return {ticket,ids,rules,origin:origins[0]}
}
export function machineHoles(b,data){
 const files=readArchive(data.cam,data.net.value.target)
 const text=files.get('Drill_NPTH_Through.DRL')
 if(!text)return []
 const raw=drillFile(text,'NPTH_Through')
 if(!raw.length)return []
 const {origin,rules}=readPCB(b)
 check(rules.length&&rules.every(x=>Number.isFinite(x)&&x>=0)&&Math.max(...rules)>0,'无法取得非金属化孔避让规则')
 const clearance=Math.ceil(Math.max(...rules)+.1)
 return raw.map(h=>{
  const center=h.xy.map((n,i)=>+(n+origin[i]).toFixed(4))
  // Bound the whole G85 slot, not only the pilot drill.
  const r=(h.length-h.diameter)/2,a=h.angle*Math.PI/180
  const half=[Math.abs(Math.cos(a))*r,Math.abs(Math.sin(a))*r].map(d=>Math.ceil(d+h.diameter/2+clearance))
  return {center,half,diameter:h.diameter,length:h.length,angle:h.angle,clearance}
 })
}
export function guardedInput(src,obstacles,allocation){
 if(!obstacles.length&&!allocation)return src
 const b=parseBoard(src),{ticket,ids}=readPCB(b),extra=[]
 const layers=[...b.layers].filter(([,t])=>['TOP','BOTTOM','SIGNAL','INTERNAL'].includes(t)).map(([id])=>id)
 check(layers.length>=2&&obstacles.length*layers.length<10000,'避让区域数量或图层异常')
 for(const {center:[x,y],half:[w,h]} of obstacles)for(const layerId of layers){
  check([x,y,w,h].every(Number.isFinite)&&w>0&&h>0,'非金属化孔边界异常')
  const i=extra.length+1,id=sha(b.digest+'/keepout/'+i).slice(0,16)
  check(!ids.has(id),'临时避让区编号重复')
  ids.add(id)
  const v={partitionId:'',groupId:0,layerId,width:.2,prohibitType:['TRACK','VIA'],
   path:[['R',x-w,y+h,2*w,2*h,0,0]],locked:true,zIndex:ticket+i,name:'PROHIBIT',regionType:'PROHIBIT'}
  extra.push(JSON.stringify({type:'REGION',id,ticket:ticket+i})+'||'+JSON.stringify(v)+'|')
 }
 if(allocation){
  const {x,y,width,height}=allocation.outline
  check([x,y,width,height].every(Number.isFinite)&&width>0&&height>0,'缺少保留铺铜层边界')
  for(const layerId of allocation.reserved){
   check(layers.includes(layerId)&&layerId>=15&&!allocation.channels.includes(layerId),'保留层与通道冲突')
   const i=extra.length+1,id=sha(b.digest+'/reserve/'+layerId).slice(0,16)
   check(!ids.has(id),'临时保留层编号重复')
   ids.add(id)
   const v={partitionId:'',groupId:0,layerId,width:.2,prohibitType:['TRACK'],
    path:[['R',x,y,width,height,0,0]],locked:true,zIndex:ticket+i,name:'PROHIBIT',regionType:'PROHIBIT'}
   extra.push(JSON.stringify({type:'REGION',id,ticket:ticket+i})+'||'+JSON.stringify(v)+'|')
  }
 }
 const rows=b.rows.slice()
 rows.splice(b.routeIndex,0,...extra)
 const text=rows.join('\n'),c=parseBoard(text)
 check(c.inventory.REGION===(b.inventory.REGION??0)+extra.length&&c.uuid===b.uuid,'临时避让区未完整生成')
 return text
}
export function nearestDrill(b,obstacles){
 let minimum=Infinity
 for(const t of b.shapes)for(const h of obstacles){
  const r=(h.length-h.diameter)/2,a=h.angle*Math.PI/180
  const [x,y]=h.center,dx=r*Math.cos(a),dy=r*Math.sin(a)
  const gap=lineDistance(t.a,t.b,[x-dx,y-dy],[x+dx,y+dy])-t.r-h.diameter/2
  minimum=Math.min(minimum,gap)
 }
 return Number.isFinite(minimum)?+minimum.toFixed(4):null
}
