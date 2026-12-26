// Minimal records for testing the offline checker only, not a complete EDA project.
const row=(type,id,value)=>JSON.stringify({type,id,ticket:1})+'||'+JSON.stringify(value)+'|';
export const line=(id,netName,startX,startY,endX,endY,props={})=>row('LINE',id,
  {groupId:0,partitionId:'',layerId:1,netName,startX,startY,endX,endY,width:4,locked:false,...props});
export const via=(id,netName,centerX,centerY,props={})=>row('VIA',id,
  {groupId:0,partitionId:'',locked:false,viaType:'NORMAL',netName,centerX,centerY,holeDiameter:4,viaDiameter:8,...props});
export const board=(pieces,meta={})=>[
  row('DOCHEAD','a',{docType:'PCB',uuid:'fixture',editVersion:'fixture'}),
  row('LAYER','L1',{layerId:1,layerType:'TOP',use:true}),
  row('LAYER','L2',{layerId:2,layerType:'BOTTOM',use:true}),
  row('NET','["NET","SIG"]',{differentialName:null,equalLengthGroupName:null,...meta}),
  row('NET','["NET","GND"]',{}),...pieces].join('\r\n')+'\r\n';
export const narrow=board([line('n','SIG',0,0,60,0,{width:2}),line('fixed','GND',0,15,60,15,{locked:true})]);
export const gap=board([line('l','SIG',0,0,20,0),line('r','SIG',48,0,28,0)]);
export const chain=[line('a','SIG',0,0,20,20),line('b','SIG',20,20,80,20),line('c','SIG',100,0,80,20)];
export const obstacle=via('v','GND',50,20,{locked:true});
export const jam=board([...chain,obstacle]);
export const rules={clearanceMil:3,maxGapMil:10,minWidthMil:{SIG:4},minRingMil:1};

