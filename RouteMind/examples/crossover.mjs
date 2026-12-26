// Deliberately block the entire top-layer window. Let SIG0 use the bottom layer.
import {source as original,request as single} from './window.mjs';
import {sha} from '../skills/routemind/scripts/copper.mjs';
const rows=original.trimEnd().split('\n');
export const source=rows.map(row=>{
  if(!row.includes('"netName":"BLOCK0"'))return row;
  return row.replace('"endY":58,','"endY":100,').replace('"startY":15,','"startY":0,');
}).join('\n')+'\n';
export const rules={clearanceMil:4,minRingMil:3,checkNets:['SIG0']};
export const request={sha256:sha(source),reviewedWindow:true,connections:[
  {...single.connections[0],via:{layers:[1,2],diameterMil:14,holeMil:6,maxVias:2,penaltyMil:30}}
]};
