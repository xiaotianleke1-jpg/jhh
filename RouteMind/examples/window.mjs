// Synthetic, four-layer copper routing coupon. No parts, planes or board outline.
import {sha} from '../skills/routemind/scripts/copper.mjs';
const rows=[];
const add=(type,id,payload)=>rows.push(JSON.stringify({type,id,ticket:rows.length+1})+'||'+JSON.stringify(payload)+'|');
const id=i=>i.toString(16).padStart(16,'0');
add('DOCHEAD',undefined,{docType:'PCB',uuid:id(210),client:id(22)});
add('META','META',{title:'RouteMind routing coupon',parent:'',source:'',board:id(221),zIndex:null});
add('CANVAS','CANVAS',{originX:0,originY:0,unit:'mil',gridXSize:5,gridYSize:5,
  snapXSize:5,snapYSize:5,gridType:'OUTLETS',multiGridType:'NONE',highlightValue:0.5,layerBrightness:'NORMAL'});
const connections=[];
for(const [i,layerId] of [1,15,16,2].entries()){
  add('LAYER',JSON.stringify(['LAYER',layerId]),{layerId,layerType:layerId===1?'TOP':layerId===2?'BOTTOM':'SIGNAL',
    layerName:'L'+layerId,use:true,show:true,locked:false,activeColor:'#ee3322',activateTransparency:1,
    inactiveColor:'#662211',inactiveTransparency:0.5});
  const sig='SIG'+i,barrier='BLOCK'+i;
  for(const net of [sig,barrier])add('NET',JSON.stringify(['NET',net]),{
    netType:null,specialColor:null,retLine:true,differentialName:null,isPositiveNet:false,equalLengthGroupName:null});
  const trace=(n,netName,startX,startY,endX,endY)=>add('LINE',id(n+i*10),{
    groupId:0,partitionId:'',netName,layerId,startX,startY,endX,endY,width:4,locked:netName===barrier,zIndex:-1});
  trace(1,sig,0,50,20,50);
  trace(2,sig,180,50,200,50);
  trace(3,barrier,75,15,75,58+i*2);
  trace(4,barrier,125,42-i*2,125,90);
  connections.push({from:[id(1+i*10),'b'],to:[id(2+i*10),'a'],bounds:[0,0,200,100],stepMil:5});
}
export const source=rows.join('\n')+'\n';
export const request={sha256:sha(source),reviewedWindow:true,connections};
export const rules={clearanceMil:4};
