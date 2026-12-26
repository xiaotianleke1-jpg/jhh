// Synthetic paired netlists to exercise approval without any user project.
import {board,line,via} from './fixtures.mjs';
import {sha} from '../skills/routemind/scripts/copper.mjs';
const row=(type,id,v)=>JSON.stringify({type,id})+'||'+JSON.stringify(v)+'|';
const pins=['SIG','SIG','CTRL','CTRL'];
const fp=[row('DOCHEAD','fp',{docType:'FOOTPRINT',uuid:'fp'}),
  ...pins.map((_,i)=>row('PAD','p'+i,{num:String(i+1),centerX:20+120*(i%2),centerY:i<2?40:100,
    layerId:1,defaultPad:{padType:'RECT',width:12,height:12}}))].join('\n')+'\n';
const fields={Device:'DemoIC',Designator:'U1',Footprint:'fp'};
const attrs={'Unique ID':'demo','Channel ID':'$1'};
export const source=fp+board([row('NET','["NET","CTRL"]',{}),
  row('COMPONENT','chip',{layerId:1,x:0,y:0,attrs}),
  ...Object.entries(fields).map(([key,value])=>row('ATTR',key,{key,value,parentId:'chip'})),
  ...pins.map((padNet,i)=>row('PAD_NET',JSON.stringify(['PAD_NET','chip',String(i+1),'p'+i]),{padNet})),
  line('a','SIG',20,40,40,40),via('v','SIG',40,40),via('w','SIG',120,40),line('b','SIG',120,40,140,40),
  line('c','CTRL',20,100,40,100),line('fixed','GND',80,80,80,115,{locked:true})]);
const netlist={projectId:'demoProject',version:'2.0.0',components:{demo:{props:{...fields,...attrs},
  pinInfoMap:Object.fromEntries(pins.map((net,i)=>[i+1,{number:String(i+1),net}]))}}};
export const pair={ok:true,value:{project:'demoProject',pageUuid:'page',pageCount:1,pcbUuid:'fixture',
  schematic:netlist,pcb:structuredClone(netlist)}};
export const rules={clearanceMil:3};
export const request={sha256:sha(source),reviewedWindow:true,bounds:[0,0,160,140],stepsMil:[4,2],jobs:
  ['SIG','CTRL'].map(net=>({net,widthMil:4,via:{layers:[1,2],diameterMil:10,holeMil:4,minRingMil:2,maxVias:2,penaltyMil:30}}))};
