// Synthetic placement fixture. Two misplaced series parts and two fixed headers.
import {board} from './fixtures.mjs';
import {sha} from '../skills/routemind/scripts/copper.mjs';
const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|';
const library=(id,dx,dy)=>[row('DOCHEAD',id,{docType:'FOOTPRINT',uuid:id}),
  ...[-1,1].map((s,i)=>row('PAD','p'+i,{layerId:1,num:String(i+1),centerX:dx*s,centerY:dy*s,
    defaultPad:{padType:'RECT',width:12,height:10}}))].join('\n')+'\n';
const nets=['SIG','FB','AUX','CTRL'],components={};
function part(ref,x,y,footprint,pins){
  const attrs={'Unique ID':ref,'Channel ID':'$'+ref};
  const props={Device:'demo',Designator:ref,Footprint:footprint};
  const movable=footprint==='passive';
  components[ref]={props:{...attrs,...props},pinInfoMap:Object.fromEntries(pins.map((net,i)=>[i+1,{number:String(i+1),net}]))};
  return [row('COMPONENT',ref,{layerId:1,x,y,attrs,locked:!movable,angle:0}),
    ...Object.entries(props).map(([key,value])=>row('ATTR',ref+key,{parentId:ref,key,value,
      ...key==='Designator'&&movable?{x,y:y+13,origin:'CENTER_MIDDLE',layerId:3,valueVisible:true,locked:false}:{}})),
    ...pins.map((padNet,i)=>row('PAD_NET',JSON.stringify(['PAD_NET',ref,String(i+1),'p'+i]),{padNet}))];
}
export const source=library('passive',15,0)+library('header',0,44)+board([
  row('LAYER','L3',{layerId:3,layerType:'TOP_SILK',use:true}),
  row('POLY','edge',{layerId:11,polyType:'BOARD_OUTLINE',path:['R',0,180,320,180,0,0]}),
  ...nets.slice(1).map(n=>row('NET',JSON.stringify(['NET',n]),{})),
  ...part('J1',26,90,'header',['SIG','AUX']),...part('J2',294,90,'header',['FB','CTRL']),
  ...part('R1',150,95,'passive',['SIG','FB']),...part('R2',162,85,'passive',['AUX','CTRL'])]);
const doc={version:'2.0.0',projectId:'demo',components};
export const pair={ok:true,value:{project:'demo',pageUuid:'page',pageCount:1,pcbUuid:'fixture',
  schematic:doc,pcb:structuredClone(doc)}};
export const rules={clearanceMil:4};
export const request={sha256:sha(source),reviewedWindow:true,bounds:[0,0,320,180],stepsMil:[4,2],
  jobs:nets.map(net=>({net,widthMil:4})),placement:{reviewedAreas:true,areas:[[80,20,240,160]],stepMil:10,gapMil:6,
  trials:3,parts:['R1','R2'].map(ref=>({ref,envelope:[-24,-8,24,18]}))}};
