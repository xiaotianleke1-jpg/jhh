// Synthetic, editor-independent training board. Its snapshots are simulated,
// never evidence of an actual EasyEDA check.
import {board,line} from './fixtures.mjs';
import {sha,parseBoard} from '../skills/routemind/scripts/copper.mjs';
import {pairScan} from '../skills/routemind/scripts/pairs.mjs';
const row=(type,id,v)=>JSON.stringify({type,id:typeof id==='string'?id:JSON.stringify(id)})+'||'+JSON.stringify(v)+'|';
const net='SIG',pair={positiveNet:net,negativeNet:'GND'};
const meta={name:'P',...pair};
const pins=[[0,0],[60,10],[0,-40],[65,-40]].map(([x,y],i)=>{
 const num=String(i+1),slot=i===1,layer=slot?12:1;
 const pad=slot?['OVAL',20,16]:['RECT',8,8];
 return {id:'u'+num,parent:'u',net:i<2?net:'GND',num,x,y,layer,pad,angle:0,plated:slot,
   hole:slot?['SLOT',8,8]:null,holeAngle:0,dx:0,dy:0};
});
const props={Designator:'J1',Device:'device',Footprint:'f','Unique ID':'chip'};
const header=[row('DOCHEAD','f',{uuid:'f',docType:'FOOTPRINT'}),...pins.map(p=>row('PAD',p.num,{
  num:p.num,layerId:p.layer,centerX:p.x,centerY:p.y,defaultPad:{padType:p.pad[0],width:p.pad[1],height:p.pad[2]},
  padType:'NORMAL',locked:false,plated:p.plated,hole:p.plated?{holeType:'SLOT',width:8,height:8}:null
}))].join('\r\n')+'\r\n';
export function example(extra=[],locked=false){
 const select=(type,id)=>row('RULE_SELECTOR',['RULE_SELECTOR',[type,id]],{ruleKeyValue:{},copperValue:{},innerPlaneValue:{}});
 return header+board([
   row('COMPONENT','u',{layerId:1,x:0,y:0,angle:0,locked:false,attrs:{'Unique ID':'chip'}}),
   ...Object.entries(props).map(([key,value])=>row('ATTR','attr'+key,{key,value,parentId:'u'})),
   ...pins.map(p=>row('PAD_NET',['PAD_NET','u',p.num,p.num],{padNet:p.net})),
   row('DIFFERENTIAL_PAIR',['DIFFERENTIAL_PAIR','P'],pair),
   row('RULE',['RULE','DIFFER_ENTAIL','fast'],{ruleState:'DEFAULT',ruleContext:{unit:'mil',differPairLenTolerMax:6,
     stroWidth:{isOpen:true,content:[{layerId:1,stroMin:3,stroMax:6}]},spacing:{isOpen:true,content:[{layerId:1,spacMin:4}]}}}),
   select('NET','SIG'),select('DIFF_PAIR','P'),
   line('lead','SIG',0,0,20,0,{locked}),line('return','GND',0,-40,65,-40),...extra
 ]);
}
export const request=s=>({sha256:sha(s),acceptIgnored:1,acceptDeleted:0,regions:[],jobs:[{net,rule:'fast',label:'J1.2',
  pad:'u2',widthMil:4,clearanceMil:4,maxLengthMil:50,maxSkewMil:2}]});
export function simulated(s,open=true){
 const board=parseBoard(s),projectId=open?'first':'second';
 const target={documentType:3,parentProjectUuid:projectId,uuid:board.uuid,tabId:'tab-'+projectId};
 const response=o=>({ok:true,value:{target:{...target},...o}});
 const result={version:'2.0.0',projectId,netClass:{},equalLengthNetGroup:{},differentialPair:{P:meta},differentialPairGroups:{},
   designRule:{trackPhysics:{d:{isDefault:true,unit:'mil',strokeValue:{1:{min:3,max:8}}}},netRule:{SIG:{ruleMap:{TrackPhysics:''}}}},
   components:{chip:{props,pinInfoMap:Object.fromEntries(pins.map(p=>[p.num,{net:p.net}]))}}};
 const component={id:'u',uid:'chip',ref:'J1',fp:'f',layer:1,x:0,y:0,angle:0,locked:false,pads:pins,
   map:pins.map(p=>({primitiveId:p.num,padNumber:p.num,net:p.net}))};
 const err=(id,type,layer)=>({errorType:'Connection Error',errorObjType:type,net,objs:[id],
   explanation:{param:{type:'ConnectError'},errData:{net,obj1:id,obj1Type:type,layerIds:[layer]}}});
 const details=open?[{name:'Connection Error',count:2,list:[{count:2,list:[err('lead','Track',1),err('u2','TH Pad',12)]}]}]:[];
 const ratlines=open?[{net,startId:'lead',endId:'u2',start:{x:20,y:0},end:{x:60,y:10},locked:false,length:Math.hypot(40,10)}]:[];
 const tracks=board.shapes.filter(x=>!x.via);
 return structuredClone({
  net:response({netlist:result}),pads:response({components:[component]}),
  drc:response({action:'inspect',before:{active:'active',passed:!open,details,ratlines}}),
  fmt:response({input:{bytes:Buffer.byteLength(s),kind:'file',records:board.rows.filter(v=>v.trim()).length},
    docs:[{docType:'PCB',uuid:board.uuid}],problems:[],summary:{error:0,warning:0,info:0}}),
  lines:response({source:board.digest,ids:tracks.map(t=>t.id),absent:[],
    shapes:tracks.map(t=>[t.id,t.net,t.layer,...t.a,...t.b,t.r*2,t.value.locked])}),
  lengths:response({pairs:pairScan(board).pairs})
 });
}
