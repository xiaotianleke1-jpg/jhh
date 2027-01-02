// D10 is a point-to-point DDR3L signal routing study. See DDR-TEN.md.
// Integer lattice: x right, y down, 0.4 mm per step, viewed from above.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdirSync} from 'node:fs'
import {write,workspace} from './agent-host.mjs'
import {stack,layers} from './kelvin-ten.mjs'
import {sha,lineDistance} from './copper.mjs'

export const pairs=[['CK','CKn'],['DQS0','DQSn0'],['DQS1','DQSn1']]
const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i))
const words=s=>s.split(' ')
const signals=(prefix,u,m)=>words(u).map((a,i)=>[prefix+i,a,words(m)[i]])
// TI SPRS717L table 4-2, second (ZCZ) column. Micron Rev Q, figure 7.
// No swap of byte lanes or bits. Controller A15 is unused by this density.
export const pinout=[
 ...signals('D','M3 M4 N1 N2 N3 N4 P3 P4 J1 K1 K2 K3 K4 L3 L4 M1','E3 F7 F2 F8 H3 H8 G2 H7 D7 C3 C8 C2 A7 A2 B8 A3'),
 ...signals('DQM','M2 J2','E7 D3'),
 ...signals('DQS','P1 L1','F3 C7'),...signals('DQSn','P2 L2','G3 B7'),
 ...signals('A','F3 H1 E4 C3 C2 B1 D5 E2 D4 C1 F4 F2 E3 H3 H4','N3 P7 P3 N2 P8 P2 R8 R2 T8 R3 L7 R7 N7 T3 T7'),
 ...signals('BA','C4 E1 B3','M2 N8 M3'),
 ['CK','D2','J7'],['CKn','D1','K7'],['CKE','G3','K9'],['CSn0','H2','L2'],
 ['RASn','G4','J3'],['CASn','F1','K3'],['WEn','B2','L3'],['ODT','G1','K1'],['RESETn','G2','T2']
]
export const mil=n=>+(n*0.4/0.0254).toFixed(6)
export const pos=([x,y])=>[mil(x),-mil(y)]
const W=114,H=68
const index=([x,y])=>x+y*W
const xy=i=>[i%W,Math.floor(i/W)]
const steps=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]]
const offsets=steps.map(index)
export function parts(memoryY=36){
 return [
  ['U1','AM3358 ZCZ','ABCDEFGHJKLMNPRTUV',seq(18,i=>i+1),[82,34],1],
  ['U2','MT41K256M16TW','ABCDEFGHJKLMNPRT',[1,2,3,7,8,9],[23,memoryY],-1]
 ].map(([ref,model,rows,cols,center,dir],i)=>{
  const pads=[...rows].flatMap((row,r)=>cols.map(c=>{
   const num=row+c,name=pinout.find(p=>p[i+1]===num)?.[0]
   const local=[dir*(2*c-1-cols.at(-1)),dir*(2*r+1-rows.length)]
   const at=local.map((n,j)=>n+center[j])
   return {num,local,at,net:name?'DDR_'+name:'',via:name?[at[0]-dir,at[1]+1]:null}
  }))
  assert.equal(new Set(pads.filter(p=>p.net).map(p=>p.net)).size,49)
  return {ref,model,center,pads}
 })
}

// A* with octile lower bound. A diagonal may not cut a via corner or
// cross another diagonal. No layer changes in the middle of a trace.
class Queue{
 a=[]
 push(t){
  let i=this.a.length
  while(i>0){
   const j=(i-1)>>1
   if(this.a[j].f<=t.f)break
   this.a[i]=this.a[j];i=j
  }
  this.a[i]=t
 }
 pop(){
  const a=this.a,first=a[0],t=a.pop()
  if(a.length){
   let i=0
   while(2*i+1<a.length){
    let j=2*i+1
    if(j+1<a.length&&a[j+1].f<a[j].f)j++
    if(a[j].f>=t.f)break
    a[i]=a[j];i=j
   }
   a[i]=t
  }
  return first
 }
}
function search(layer,holes,from,to){
 const start=index(from),end=index(to),q=new Queue()
 const cost=new Float64Array(W*H).fill(Infinity)
 cost[start]=0
 q.push({i:start,g:0,f:0})
 while(q.a.length){
  const t=q.pop()
  if(t.g!==cost[t.i])continue
  if(t.i===end){
   const path=[]
   for(let p=t;p;p=p.prev)path.push(p.i)
   return {path:path.reverse(),cost:t.g}
  }
  const [x,y]=xy(t.i)
  for(let d=0;d<8;d++){
   const [dx,dy]=steps[d],n=t.i+offsets[d],a=x+dx,b=y+dy
   if(a<5||b<6||a>W-5||b>H-6||layer.busy.has(n)||n!==end&&holes.has(n))continue
   if(dx&&dy&&(holes.has(t.i+dx)||holes.has(t.i+dy*W)||layer.cross.has(n+t.i)))continue
   const turn=t.prev&&d!==t.d
   if(turn&&![1,7].includes((d-t.d+8)%8))continue
   const g=t.g+(dx&&dy?1414:1000)+(turn?1200:0)
   if(g>=cost[n])continue
   const rx=Math.abs(a-to[0]),ry=Math.abs(b-to[1])
   cost[n]=g
   q.push({g,i:n,d,prev:t,f:g+Math.max(rx,ry)*1000+Math.min(rx,ry)*414})
  }
 }
}
function reserve(layer,path){
 path.forEach((p,i)=>{
  layer.busy.add(p)
  if(i&&[W-1,W+1].includes(Math.abs(p-path[i-1])))layer.cross.add(p+path[i-1])
 })
 layer.count++
}
function simplify(path){
 return path.filter((p,i)=>!i||i===path.length-1||path[i-1]+path[i+1]!==2*p).map(xy)
}
export const length=points=>points.slice(1).reduce((s,[x,y],i)=>s+.4*Math.hypot(x-points[i][0],y-points[i][1]),0)
function equalize(routes,holes,groups=pairs){
 // Add a 45 degree trapezoid to the shorter trace in the open channel.
 // Test the continuous geometry, including the portions between grid nodes.
 const segments=p=>p.slice(1).map((b,i)=>[p[i],b])
 for(const names of groups){
  const [short,long]=routes.filter(t=>names.includes(t.name)).sort((a,b)=>a.mm-b.mm)
  assert.equal(short.physical,long.physical)
  const delta=long.mm-short.mm
  if(delta<1e-6)continue
  const height=delta/(.8*(Math.SQRT2-1))
  const others=routes.filter(t=>t!==short&&t.physical===short.physical).flatMap(t=>segments(t.points))
  const original=segments(short.points)
  let best
  for(let count=1;count<=4&&!best;count++){
   const rise=height/count,span=count*(2*rise+4)-2
   for(const [i,[[x,y],[x2,y2]]] of original.entries()){
    if(y!==y2||x2-x<span+2)continue
    for(let left=Math.max(34,x+1);left+span<Math.min(62,x2-1);left++){
     for(const sign of [-1,1]){
      const z=y+sign*rise
      const bend=seq(count,j=>{
       const a=left+j*(2*rise+4),b=a+2*rise+2
       return [[a,y],[a+rise,z],[b-rise,z],[b,y]]
      }).flat()
      let margin=Infinity
      for(const [a,b] of segments(bend)){
       for(const [c,d] of others.concat(original.filter((_,j)=>i!==j)))
        margin=Math.min(margin,lineDistance(a,b,c,d)*mil(1)-5)
       for(const h of holes)margin=Math.min(margin,lineDistance(a,b,xy(h),xy(h))*mil(1)-10.5)
      }
      if(margin>=5&&(!best||margin>best.margin))best={i,bend,margin}
     }
    }
   }
  }
  assert.ok(best,'不能补偿 '+short.net)
  short.points.splice(best.i+1,0,...best.bend)
  short.mm=length(short.points)+.8*Math.SQRT2
  assert.ok(Math.abs(short.mm-long.mm)<1e-6)
 }
}
export function route(tune=true,supply){
 const devices=parts(supply?38:36),holes=new Set(devices.flatMap(d=>d.pads.filter(p=>p.net).map(p=>index(p.via))))
 assert.equal(holes.size,98)
 const feeds=supply?supply(devices):[]
 for(const p of feeds){
  assert.ok(!holes.has(index(p.via)))
  holes.add(index(p.via))
 }
 const pool=[3,5,6,8,10].map(physical=>({physical,busy:new Set(),cross:new Set(),count:0}))
 const tasks=pinout.map(([name,u,m])=>{
  const [left,right]=[devices[1].pads.find(p=>p.num===m),devices[0].pads.find(p=>p.num===u)]
  return {name,net:'DDR_'+name,u,m,from:left.via,to:right.via,ends:[left.at,right.at]}
 })
 const order=pairs.flatMap((p,i)=>i===2?[...p].reverse():p).map(n=>tasks.find(t=>t.name===n))
 order.push(...tasks.filter(t=>!order.includes(t)).sort((a,b)=>(b.to[0]-b.from[0])-(a.to[0]-a.from[0])))
 if(supply){
  // Frozen reproducible search ordering (trial 253). No cached routes.
  let seed=12598
  const rank=new Map(order.map(t=>[t,t.to[0]-t.from[0]+(/^D/.test(t.name)?13:0)+(seed=seed*16807%2147483647)%17]))
  order.splice(6,order.length-6,...order.slice(6).sort((a,b)=>rank.get(b)-rank.get(a)))
 }
 const routes=[]
 for(const t of order){
  const pair=pairs.find(p=>p.includes(t.name))
  const mate=pair&&routes.find(r=>pair.includes(r.name))
  let best
  for(const L of pool){
   const result=search(L,holes,t.from,t.to)
   if(!result)continue
   const score=result.cost+L.count*(supply?120:780)+(mate&&mate.physical!==L.physical?50000:0)
   if(!best||score<best.score)best={score,L,path:result.path}
  }
  assert.ok(best,'无法布线 '+t.name)
  const {L,path}=best
  reserve(L,path)
  const points=simplify(path)
  routes.push({...t,physical:L.physical,points,mm:length(points)+.8*Math.SQRT2})
 }
 for(const t of routes)t.before=t.mm
 if(tune)equalize(routes,holes,supply?[pairs[0]]:pairs)
 return {W,H,devices,routes,...(supply?{feeds}:{})}
}

export function render(plan,stage='routed',profile='bga'){
 assert.ok(['bga','default'].includes(profile))
 assert.ok(['blank','placed','routed'].includes(stage))
 const variant=plan.variant??''
 assert.ok(['','B','P','Q'].includes(variant))
 const id=x=>sha('jhh/D10/'+(variant||'a')+'/'+x).slice(0,16)
 const pcb=id('pcb'),board=id('board'),W=mil(plan.W),H=mil(plan.H)
 const rows=[]
 let serial=0,order=0
 function put(type,key,value){
  const h={type,ticket:++serial,...(key?{id:typeof key==='string'?key:JSON.stringify(key)}:{})}
  rows.push(JSON.stringify(h)+'||'+JSON.stringify(value)+'|')
 }
 const now=Date.UTC(2027,0,1),version=String(now)
 const doc=(docType,uuid,meta)=>{
  put('DOCHEAD',null,{docType,client:id('local'),uuid,updateTime:now,version,editVersion:'3.2.135'})
  put('META','META',meta)
 }
 const canvas={originX:0,originY:0,unit:'mil',gridXSize:10,gridYSize:10,snapXSize:1,snapYSize:1,
  altSnapXSize:1,altSnapYSize:1,gridType:'OUTLETS',multiGridType:'NONE',multiGridRatio:5,highlightValue:.5,layerBrightness:'NORMAL'}
 const common=(layerId)=>({partitionId:'',groupId:0,layerId,locked:false,zIndex:++order})
 const ink=(x,y,text,fontSize=32)=>({...common(3),x,y,text,fontFamily:'default',fontSize,strokeWidth:6,
  bold:false,italic:false,origin:'CENTER_MIDDLE',angle:0,reverse:false,expansion:0,mirror:false})
 function silk(x,y,t,size){put('STRING',id('silk'+order),ink(x,y,t,size))}

 if(stage!=='blank')for(const d of plan.devices){
  const fp=id(d.ref+'fp'),device=id(d.ref+'dev')
  doc('FOOTPRINT',fp,{title:'D10-'+d.ref,description:d.model+' experimental lands',source:'',tags:[]})
  put('CANVAS','CANVAS',canvas)
  for(const {local,num} of d.pads){
   const [centerX,centerY]=pos(local)
   put('PAD','e'+num,{...common(1),netName:'',num,centerX,centerY,padAngle:0,
   hole:null,defaultPad:d.size?{padType:'RECT',width:d.size[0],height:d.size[1],radius:0}:{padType:'ELLIPSE',width:16,height:16},specialPad:[],padOffsetX:0,padOffsetY:0,
   relativeAngle:null,plated:true,padType:'NORMAL',topSolderExpansion:1.5,bottomSolderExpansion:null,
   topPasteExpansion:null,bottomPasteExpansion:null,connectMode:null,spokeSpace:null,spokeWidth:null,
   spokeAngle:null,unusedInnerLayers:[],padLen:0,propagationDelay:0,attrsMap:{},refs:[]})
  }
  doc('DEVICE',device,{title:d.model+' signal study',source:'',tags:[],images:[],attributes:{
   Footprint:fp,Designator:d.ref[0]+'?','Add into BOM':'no','Convert to PCB':'yes'}})
 }
 doc('PCB',pcb,{title:'JHH-D10'+variant,parent:'',source:'',board,zIndex:1})
 put('CANVAS','CANVAS',canvas)
 layers(put,n=>plan.planes?.[n]??([2,4,7,9].includes(n)?'RESERVED':n===1?'ESCAPE':'DDR'))
 put('POLY',id('outline'),{...common(11),netName:'',width:8,path:['R',0,0,W,H,0,0],polyType:'BOARD_OUTLINE'})
 if(profile==='bga'){
  // 13-object triangular spacing matrix. Only trace-to-via (5,0)
  // needs 5 mil. Preserve 6 mil or more for all other object pairs.
  const content=seq(13,i=>seq(i+1,j=>i===5&&j===0?5:
   i===7||j===7?10:i===11||j===11?12:6))
  put('RULE',['RULE','SAFE','D10Space'],{ruleState:'DEFAULT',ruleContext:{
   unit:'mil',isForAll:'ALL',safeSpacing:[{layerId:1,isOpen:true,content}]}})
  put('RULE',['RULE','RADIUS','D10Via'],{ruleState:'DEFAULT',ruleContext:{
   unit:'mil',minRadius:8,defRadius:8,maxRadius:30,minInner:4,defInner:4,maxInner:16}})
 }
 const net={netType:null,specialColor:null,retLine:true,differentialName:null,isPositiveNet:false,equalLengthGroupName:null}
 put('NET',['NET',''],net)

 if(stage!=='blank'){
  if(plan.planes)for(const name of ['VDDS_DDR','GND'])put('NET',['NET',name],net)
  silk(W/2,-56,'jhh   /   D10'+variant+'      DDR3L     SIGNAL STUDY',42)
  silk(plan.planes?mil(85):W/2,-H+46,'NO POWER   /   NOT FOR FAB',32)
  for(const d of plan.devices){
   const {ref,model}=d,key=id(ref),[x,y]=pos(d.center)
   const [ax,ay]=pos(d.pads[0].at)
   if(!d.size){
    if(!plan.planes||ref==='U2')silk(x,-161,ref+'   '+model,30)
    else silk(mil(99),-134,ref,32)
    silk(ax+(ref==='U1'?-66:66),ay,'A1',26)
   }
   put('COMPONENT',key,{...common(1),x,y,angle:0,attrs:{'Unique ID':id('logical-'+ref)},footprintPrimitives:true})
   for(const p of d.pads)put('PAD_NET',['PAD_NET',key,p.num,'e'+p.num],
     {partitionId:'',padNet:p.net,padLen:0,propagationDelay:0,attrsMap:{}})
   for(const [k,value] of Object.entries({Footprint:id(ref+'fp'),Device:id(ref+'dev'),Designator:ref})){
    const {text,...attr}=ink(x,y,ref,32)
    put('ATTR',id(ref+k),{...attr,key:k,value,parentId:key,keyVisible:false,valueVisible:false})
   }
  }
  for(const {net:netName,physical,ends,points,from,to} of plan.routes){
   put('NET',['NET',netName],net)
   if(stage!=='routed')continue
   const segment=(layer,a,b)=>put('LINE',id(netName+'-'+order),{...common(layer),netName,
    startX:pos(a)[0],startY:pos(a)[1],endX:pos(b)[0],endY:pos(b)[1],width:5})
   for(const [i,v] of [from,to].entries()){
    const [centerX,centerY]=pos(v)
    segment(1,ends[i],v)
    put('VIA',id(netName+'via'+order),{partitionId:'',groupId:0,locked:false,zIndex:++order,
     netName,ruleName:'',centerX,centerY,holeDiameter:8,viaDiameter:16,viaType:'NORMAL',
     topSolderExpansion:null,bottomSolderExpansion:null,unusedInnerLayers:[],propagationDelay:0})
   }
   for(let j=1;j<points.length;j++)segment(stack[physical-1],points[j-1],points[j])
  }
 }
 if(plan.planes&&stage==='routed'){
  for(const {ref,pin,at,via,net:netName} of plan.feeds){
   const [startX,startY]=pos(at),[centerX,centerY]=pos(via),key=ref+'-'+pin
   put('LINE',id('feed'+key),{...common(1),netName,startX,startY,endX:centerX,endY:centerY,width:8})
   put('VIA',id('supply'+key),{partitionId:'',groupId:0,locked:false,zIndex:++order,
    netName,ruleName:'',centerX,centerY,holeDiameter:8,viaDiameter:16,viaType:'NORMAL',
    topSolderExpansion:null,bottomSolderExpansion:null,unusedInnerLayers:[],propagationDelay:0})
  }
  for(const [n,netName] of Object.entries(plan.planes)){
   put('POUR',id('plane'+n),{...common(stack[+n-1]),netName,width:5,name:'L'+n+' '+netName,order:+n,
    path:[['R',25,-25,+(W-50).toFixed(6),+(H-50).toFixed(6),0,0]],
    pourType:{pourType:'SOLID',fineness:plan.fineness??5},keepIsland:false})
  }
 }
 const title='jhh-D10'+variant
 const manifest={name:title,format:'folder',ticket:serial,g_ticket:serial,boards:[],config:{settings:{}},
  profile:{boards:{[board]:{uuid:board,title,zIndex:1}},schematics:{},sheets:{},pcbs:{
   [pcb]:{uuid:pcb,title:'JHH-D10'+variant,board,parent_uuid:'',source:'',version,updateTime:now}},
   panels:{},blockSymbols:{},simSchematics:{},simulations:{}}}
 return {manifest,src:rows.join('\n')+'\n'}
}


export function create(out,plan=route()){
 const root=workspace(out)
 write(join(root,'intent.json'),plan)
 for(const stage of ['blank','placed','routed']){
  const folder=join(root,stage),{manifest,src}=render(plan,stage)
  mkdirSync(folder);mkdirSync(join(folder,'pcb'))
  write(join(folder,manifest.name+'.eprj3'),manifest)
  write(join(folder,'pcb',manifest.name.toUpperCase()+'.epcb2'),src)
 }
 return root
}
