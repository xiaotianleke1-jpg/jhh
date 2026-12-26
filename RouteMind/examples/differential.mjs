// Four SMD test pads and two fixed copper barriers. No schematic or production stackup.
import {sha} from '../skills/routemind/scripts/copper.mjs';
const rows=[];
const add=(type,id,v)=>rows.push(JSON.stringify({type,id,ticket:rows.length+1})+'||'+JSON.stringify(v)+'|');
const id=n=>n.toString(16).padStart(16,'0');
add('DOCHEAD',undefined,{docType:'PCB',uuid:id(770),client:id(1)});
add('META','META',{title:'Pair coupon',parent:'',source:'',board:id(771),zIndex:null});
add('CANVAS','CANVAS',{originX:0,originY:0,unit:'mil',gridXSize:5,gridYSize:5,snapXSize:5,snapYSize:5,
  gridType:'OUTLETS',multiGridType:'NONE',highlightValue:0.5,layerBrightness:'NORMAL'});
for(const layerId of [1,15,16,2])add('LAYER',JSON.stringify(['LAYER',layerId]),{
  layerId,layerType:layerId===1?'TOP':layerId===2?'BOTTOM':'SIGNAL',layerName:'L'+layerId,
  use:true,show:true,locked:false,activeColor:'#ee3322',activateTransparency:1,inactiveColor:'#662211',inactiveTransparency:0.5});
for(const name of ['DATA_P','DATA_N','GND'])add('NET',JSON.stringify(['NET',name]),{
  netType:null,specialColor:null,retLine:true,differentialName:name==='GND'?null:'DP1',isPositiveNet:name==='DATA_P',equalLengthGroupName:null});
for(const [i,[centerX,centerY]] of [[25,100],[455,100],[25,120],[455,120]].entries()){
  add('PAD',id(i+1),{partitionId:'',groupId:0,netName:i<2?'DATA_P':'DATA_N',layerId:1,num:String(i+1),centerX,centerY,
    padAngle:0,hole:null,defaultPad:{padType:'RECT',width:10,height:10,radius:0},specialPad:[],padOffsetX:0,padOffsetY:0,
    relativeAngle:0,plated:true,padType:'NORMAL',topSolderExpansion:null,bottomSolderExpansion:null,topPasteExpansion:null,
    bottomPasteExpansion:null,locked:false,zIndex:i,connectMode:null,spokeSpace:null,spokeWidth:null,spokeAngle:null,padLen:0});
}
for(const [x,startY,endY] of [[150,0,125],[330,220,95]])add('LINE',id(x),{groupId:0,partitionId:'',netName:'GND',
  layerId:1,startX:x,endX:x,startY,endY,width:8,locked:true,zIndex:-1});
export const source=rows.join('\n')+'\n';
export const request={sha256:sha(source),acceptIgnored:0,acceptDeleted:0,name:'DP1',layer:1,widthMil:6,gapMil:14,clearanceMil:6,
  maxSkewMil:0.01,maxLengthMil:560,gridMil:5,bounds:[0,0,480,220],pads:[['1','2'],['3','4']]};
