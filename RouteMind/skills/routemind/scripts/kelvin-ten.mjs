// Original, parameterized four-terminal coupon. There is no input board.
// All coordinates are mil. One pair of independent sense/force contacts
// terminates at each end of each measured strip on the chosen copper layer.
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {sha,parseBoard} from './copper.mjs'
import {routingStack} from './layer-stack.mjs'
import {write,workspace} from './agent-host.mjs'

export const stack=[1,15,16,17,18,19,20,21,22,2]
const id=name=>sha('jhh/K10/1/'+name).slice(0,16)
const pair=n=>String(n).padStart(2,'0')
export function design({length=2000,widths=[8,16],pitch=180}={}){
 assert.ok(Number.isSafeInteger(length)&&length>=1000&&length<=4000)
 assert.ok(Number.isSafeInteger(pitch)&&pitch>=175&&pitch<=260)
 assert.ok(Array.isArray(widths)&&widths.length===2&&widths[0]<widths[1]&&widths.every(n=>Number.isInteger(n)&&n>=8&&n<=24))
 const width=length+1440,height=pitch*20+680
 const lanes=stack.flatMap((layer,i)=>widths.map((w,j)=>{
  const row=i*2+j,n=pair(i+1),y=-(460+pitch*row+Math.floor(row/2)*18)
  const net='K'+n+'_W'+pair(w)
  const line={layer,w,a:[720,y],b:[width-720,y]}
  const ends=[1,-1].map((d,k)=>{
   const point=(x,delta)=>[d===1?x:width-x,y+delta]
   const ref='TP'+(row*2+k+1)
   const probes=[45,-45].map((dy,p)=>{
    const pad=point(420,dy),via=layer===1?null:point(542,dy)
    const corner=point(675,dy),end=point(720,0)
    const legs=[...(via?[{layer:1,w:12,a:pad,b:via}]:[]),
     {layer,w:12,a:via??pad,b:corner},{layer,w:12,a:corner,b:end}]
    return {pin:p+1,pad,via,legs}
   })
   return {ref,at:point(420,0),probes}
  })
  return {row,layer,physical:i+1,y,net,line,ends}
 }))
 return {length,width,height,pitch,widths,lanes}
}

export function layers(put,label=()=> 'TEST'){
 const types='TOP BOTTOM TOP_SILK BOT_SILK TOP_SOLDER_MASK BOT_SOLDER_MASK TOP_PASTE_MASK BOT_PASTE_MASK TOP_ASSEMBLY BOT_ASSEMBLY OUTLINE MULTI DOCUMENT MECHANICAL'.split(' ')
 const colors=['#de3f41','#f48239','#50ac7a','#4980cf','#9a73d0','#b66d99','#47bfbf','#c6ae38','#989ca4','#2268ce']
 for(const layerId of [...Array.from({length:46},(_,i)=>i+1),...stack.slice(1,-1).map((_,i)=>361+i),369]){
  const n=stack.indexOf(layerId)
  const layerType=types[layerId-1]??(layerId>360?'SUBSTRATE':'SIGNAL')
  const use=layerId<=14||n>=0||layerId>360
  const layerName=n>=0?'L'+pair(n+1)+' '+label(n+1):(types[layerId-1]??layerType+' '+layerId)
  put('LAYER',['LAYER',layerId],{layerId,layerType,layerName,use,show:use,locked:false,
   activeColor:colors[n]??(layerId===11?'#fa56ec':'#dbdbdb'),activateTransparency:1,
   inactiveColor:'#62656d',inactiveTransparency:.5})
 }
 function material(n,zIndex,thickness,dielectric=false){
  put('LAYER_PHYS',['LAYER_PHYS',n],{material:dielectric?'FR4':null,thickness,
   permittivity:dielectric?4.2:null,lossTangent:dielectric?.02:null,isKeepIsland:true,zIndex})
 }
 material(3,1,0);material(7,2,0);material(5,3,.394)
 for(const [i,n] of stack.entries()){
  material(n,i===9?9000:1000+2*i,i===0||i===9?1.378:.689)
  if(i<9)material(361+i,1001+2*i,[4,8,4,8,6,8,4,8,4][i],true)
 }
 material(6,10000,.394);material(8,10001,0);material(4,10002,0)
 put('ACTIVE_LAYER','ACTIVE_LAYER',{layerId:1})
}

export function render(plan,stage='routed'){
 assert.ok(['blank','placed','routed'].includes(stage))
 const {width:W,height:H,lanes}=plan
 const pcb=id('pcb'+JSON.stringify(plan.widths)+'/'+plan.length+'/'+plan.pitch),board=id('board'+pcb),fp=id('fp'),device=id('device')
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
 if(stage!=='blank'){
  doc('FOOTPRINT',fp,{title:'JHH-K2-90',description:'Two separate round contacts on 90 mil pitch',source:'',tags:[]})
  put('CANVAS','CANVAS',canvas)
  for(const [p,y] of [45,-45].entries())put('PAD','e'+(p+1),{...common(1),netName:'',num:String(p+1),centerX:0,centerY:y,padAngle:0,
   hole:null,defaultPad:{padType:'ELLIPSE',width:56,height:56},specialPad:[],padOffsetX:0,padOffsetY:0,
   relativeAngle:null,plated:true,padType:'TEST',topSolderExpansion:2,bottomSolderExpansion:null,
   topPasteExpansion:null,bottomPasteExpansion:null,connectMode:null,spokeSpace:null,spokeWidth:null,
   spokeAngle:null,unusedInnerLayers:[],padLen:0,propagationDelay:0,attrsMap:{},refs:[]})
  doc('DEVICE',device,{title:'JHH Kelvin test pair',source:'',tags:[],images:[],attributes:{
   Footprint:fp,Designator:'TP?','Add into BOM':'no','Convert to PCB':'yes'}})
 }
 doc('PCB',pcb,{title:'JHH-K10',parent:'',source:'',board,zIndex:1})
 put('CANVAS','CANVAS',canvas)
 layers(put)
 put('POLY',id('outline'),{...common(11),netName:'',width:8,path:['R',0,0,W,H,0,0],polyType:'BOARD_OUTLINE'})
 const net={netType:null,specialColor:null,retLine:true,differentialName:null,isPositiveNet:false,equalLengthGroupName:null}
 put('NET',['NET',''],net)
 if(stage!=='blank'){
  silk(W/2,-109,'jhh  /  K10     KELVIN     10 LAYERS',74)
  silk(W/2,-232,'4-WIRE     /     '+plan.length+' mil     /     '+plan.widths.join(' + ')+' mil',43)
  silk(420,-301,'I+  /  V+',32);silk(W-420,-301,'I-  /  V-',32)
  silk(W/2,-H+76,'PASSIVE TEST COUPON     /     REV 1',32)
  for(const {net:netName,line,y,ends,physical} of lanes){
   put('NET',['NET',netName],net)
   const label='L'+pair(physical)+'-'+pair(line.w)
   silk(185,y,label,39);silk(W-185,y,label,39)
   for(const [i,{ref,at:[x,y]}] of ends.entries()){
    const key=id(ref)
    silk(x+(i?-1:1)*210,y,ref,28)
    put('COMPONENT',key,{...common(1),x,y,angle:0,attrs:{'Unique ID':id('logical-'+ref)},
     footprintPrimitives:true})
    for(const p of ['1','2'])put('PAD_NET',['PAD_NET',key,p,'e'+p],
     {partitionId:'',padNet:netName,padLen:null,propagationDelay:0,attrsMap:{}})
    for(const [k,value] of Object.entries({Footprint:fp,Device:device,Designator:ref})){
     const {text,...attr}=ink(x,y,ref,32)
     put('ATTR',id(ref+k),{...attr,key:k,value,parentId:key,keyVisible:false,valueVisible:false})
    }
    for(const [p,dy] of [45,-45].entries())silk(x+(i?1:-1)*68,y+dy,p?'V':'I',26)
   }
   if(stage!=='routed')continue
   const segment=({a,b,w,layer})=>put('LINE',id(netName+'-'+order),{...common(layer),netName,
    startX:a[0],startY:a[1],endX:b[0],endY:b[1],width:w})
   segment(line)
   for(const {probes} of ends)for(const {via,legs} of probes){
    if(via)put('VIA',id(netName+'via'+order),{partitionId:'',groupId:0,locked:false,zIndex:++order,
     netName,ruleName:'',centerX:via[0],centerY:via[1],holeDiameter:12,viaDiameter:26,viaType:'NORMAL',
     topSolderExpansion:null,bottomSolderExpansion:null,unusedInnerLayers:[],propagationDelay:0})
    legs.forEach(segment)
   }
  }
 }
 const title='jhh-K10'
 const manifest={name:title,format:'folder',ticket:serial,g_ticket:serial,boards:[],config:{settings:{}},
  profile:{boards:{[board]:{uuid:board,title,zIndex:1}},schematics:{},sheets:{},pcbs:{
   [pcb]:{uuid:pcb,title:'JHH-K10',board,parent_uuid:'',source:'',version,updateTime:now}},
   panels:{},blockSymbols:{},simSchematics:{},simulations:{}}}
 return {manifest,src:rows.join('\n')+'\n'}
}

export function createK10(out,options){
 const plan=design(options),root=workspace(out)
 write(join(root,'intent.json'),plan)
 for(const stage of ['blank','placed','routed']){
  const folder=join(root,stage),{manifest,src}=render(plan,stage)
  if(stage!=='blank')assert.deepEqual(routingStack(parseBoard(src)).order,stack)
  mkdirSync(folder);mkdirSync(join(folder,'pcb'))
  write(join(folder,'jhh-K10.eprj3'),manifest)
  write(join(folder,'pcb','JHH-K10.epcb2'),src)
 }
 return root
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [dest]=process.argv.slice(2)
 assert.ok(dest&&process.argv.length===3,'node kelvin-ten.mjs 新目录')
 console.log(createK10(dest))
}
