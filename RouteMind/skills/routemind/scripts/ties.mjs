// Restricted conversion of verified inductor-sense links to EasyEDA
// bridging copper. A clean DRC cannot establish the designer's intent.
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as equal} from 'node:util';
import {sha} from './copper.mjs';
import {camInspection} from './cam.mjs';
import {senseAudit} from './sense.mjs';
import {matchSheets} from './sense-link.mjs';
import {stableFindings} from './legacy.mjs';
import {compareLinkFiles} from './tie-plots.mjs';
import {nativeBus} from './bus.mjs';
import {laneMap,laneNets} from './lanes.mjs';

const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const close=(a,b)=>Math.abs(a-b)<.001;
const warning='仅供复核。桥接铜、阻焊和钢网补片是板级图元，移动器件或更新封装后须重查。需核实跨网意图、飞针测试点、贴装和采样性能，不能据此投产。';
const action='convert-sense-ties';
const layers=[1,5,7];

export function records(b){
 const links=new Map(),used=new Set();
 let ticket=0,board=false;
 for(const [i,line] of b.rows.entries()){
  const cut=line.indexOf('||');
  if(cut<0)continue;
  const h=JSON.parse(line.slice(0,cut)),payload=line.slice(cut+2).trim().replace(/\|$/,'');
  if(h.type==='DOCHEAD'&&payload){
   check(!board,'需要单块 PCB 位于文档末尾');
   board=JSON.parse(payload).docType==='PCB';
  }
  if(!board)continue;
  used.add(h.id);
  ticket=Math.max(ticket,h.ticket??0);
  if(h.type==='PAD_NET'&&payload){
   check(!links.has(h.id),'重复焊盘网络');
   links.set(h.id,{i,v:JSON.parse(payload)});
  }
 }
 check(board&&Number.isSafeInteger(ticket)&&b.rows.at(-1).includes('||'),'PCB 记录不完整');
 return {links,used,ticket};
}
export function checkTiePad(v){
 const p=v.defaultPad,rot=v.padAngle%180!==0;
 check(['1','2',''].includes(v.num)&&v.layerId===1&&v.groupId===0&&!v.locked&&!v.netName&&
  !v.hole&&!v.plated&&v.padType==='NORMAL'&&v.specialPad.length===0&&v.padOffsetX===0&&v.padOffsetY===0&&
  v.topSolderExpansion===null&&v.topPasteExpansion===null&&v.relativeAngle===null&&v.padLen===0&&
  v.centerY===0&&v.centerX===({'1':-10,'2':10,'':0})[v.num]&&v.padAngle%90===0&&
  p.padType==='RECT'&&p.radius===0&&p[rot?'width':'height']===5&&p[rot?'height':'width']===(v.num?17:5),
  '仅支持无偏移、未锁定的 5 × 37 mil 三焊盘铜桥');
 if(v.num)return {...v,centerX:Math.sign(v.centerX)*11,defaultPad:{...p,[rot?'height':'width']:15}};
}
function fills(x,y,layerId,nets){
 const w=layerId===5?3.5:2.5,h=7.5;
 const path=[x-w,y-h,'L',x+w,y-h,x+w,y+h,x-w,y+h,x-w,y-h].map(v=>typeof v==='number'?+v.toFixed(4):v);
 return {partitionId:'',groupId:0,netName:'',layerId,width:0,fillStyle:'SOLID',path:[path],locked:false,zIndex:-1,
  isBridgingCopper:layerId===1,networkList:layerId===1?nets:[],refs:null};
}
export function requireTieConsent(preview,request){
 check(preview.items.length&&equal(request,{action,sha256:preview.sha256,schematic:preview.schematic,
  confirmIntent:true,acceptBoardFills:true,ties:preview.items.map(({ref,nets})=>({ref,nets}))}),
  '须对照当前工程逐处确认全部共享铜桥和板级补片，不能增删或交换网络');
}
function scope(inspection,sense){
 const {proof:{state,errors},report}=inspection,{b,host}=state;
 check(!report.ratlines&&!b.guardFailures.length&&!layers.some(k=>b.lockedLayers.has(k))&&
  equal(layers.map(k=>b.layers.get(k)),['TOP','TOP_SOLDER_MASK','TOP_PASTE_MASK']),'存在飞线、未建模障碍或图层不可修改');
 check(sense.groups.length&&!sense.pending.length&&sense.sheets?.source&&sense.groups.every(g=>g.complete&&
  sense.sheets.groups.some(t=>t.ok&&t.inductor===g.inductor)),'采样回路或原理图未核实');
 const legs=new Map(sense.groups.flatMap(g=>g.legs.map(t=>[t.bridge.ref,{inductor:g.inductor,leg:t}])));
 check(legs.size===sense.groups.length*2&&report.cases.length===legs.size&&report.unresolved===0,'存在其他封装间距问题');
 const parts=host.filter(t=>legs.has(t.ref)),fps=[...new Set(parts.map(t=>t.fp))];
 check(parts.length===legs.size&&host.filter(t=>fps.includes(t.fp)).length===parts.length,'共享封装存在未确认实例');
 const remaining=new Set(errors);
 const items=parts.map(c=>{
  const {ref,uid,id,fp}=c,{inductor,leg}=legs.get(ref),g=report.cases.find(t=>t.ref===ref);
  const nets=['1','2'].map(n=>g?.pads?.find(p=>p.num===n)?.net);
  const center=g?.pads?.find(p=>!p.num)?.xy;
  const part=state.idx.parts.get(id).v;
  check(leg.bridge.value==='ISEN_SHORT /NI'&&g?.kind==='BRIDGE_REVIEW'&&g.count===3&&g.limit===5&&
   c.layer===1&&!c.locked&&Math.abs(part.angle%180)===90&&part.groupId===0&&!part.locked&&
   c.map.length===3&&c.pads.length===3&&nets.every(Boolean)&&nets[0]!==nets[1]&&
   close(c.x-report.origin[0],center[0])&&close(c.y-report.origin[1],center[1]),'采样铜桥类型、位置或间距不支持 '+ref);
  const ids=c.pads.map(p=>p.id);
  for(const [i,j] of [[0,1],[0,2],[1,2]]){
   const hits=[...remaining].filter(e=>e.errorType==='Clearance Error in the same footprint'&&
    e.errorObjType==='SMD Pad to SMD Pad'&&e.objs.length===2&&e.objs.includes(ids[i])&&e.objs.includes(ids[j]));
   check(hits.length===1,'三对间距记录不完整 '+ref);remaining.delete(hits[0]);
  }
  return {ref,uid,id,fp,center,nets,inductor,series:leg.series,controller:leg.chip+'.'+leg.pin,
   sense:leg.sense.net,terminal:leg.terminal.net,signal:leg.net};
 });
 check([...remaining].every(e=>e.errorType==='Netlist Error'&&e.ruleName==='Import Changes'),'存在未处理的其他错误');
 return {items,fps,remaining:[...remaining]};
}
function prepare(inspection,scope){
 const {state}=inspection.proof,{b}=state,{items,fps}=scope;
 const edits=new Map(),add=[],rec=records(b);
 for(const fp of fps){
  const pads=state.idx.footprints.get(fp).filter(t=>t.h.type==='PAD');
  check(pads.length===3&&new Set(pads.map(t=>t.v.num)).size===3,'共享焊盘不唯一');
  for(const pad of pads){
   const {index,v}=inspection.index.pads.get(JSON.stringify([fp,pad.h.id]));
   edits.set(index,checkTiePad(v));
  }
  const mid=pads.find(t=>!t.v.num).h.id;
  for(const t of items.filter(t=>t.fp===fp)){
   const key=JSON.stringify(['PAD_NET',t.id,'',mid]),link=rec.links.get(key);
   check(link&&[null,0].some(padLen=>equal(link.v,{partitionId:'',padNet:'',padLen})),'中间焊盘存在网络或附加信息');
   edits.set(link.i,undefined);
   const {x,y}=state.idx.parts.get(t.id).v;
   for(const layer of layers){
    const id=sha(b.digest+'/tie/'+t.id+'/'+layer).slice(0,16);
    check(!rec.used.has(id)&&Number.isSafeInteger(++rec.ticket),'补片 ID 或序号冲突');
    rec.used.add(id);
    add.push(JSON.stringify({type:'FILL',ticket:rec.ticket,id})+'||'+JSON.stringify(fills(x,y,layer,t.nets))+'|');
   }
  }
 }
 return ()=>{
  const rows=b.rows.slice();
  for(const [i,v] of edits){
   const line=rows[i];
   rows[i]=line.slice(0,line.indexOf('||')+2)+(v?JSON.stringify(v):'')+'|'+(line.endsWith('\r')?'\r':'');
  }
  rows.splice(-1,0,...add);
  return rows.join('\n');
 };
}
export function tiePlan(src,data,sch,request){
 const input=camInspection(src,data),sense=senseAudit(src,data,sch),group=scope(input,sense);
 const {items,fps,remaining}=group,build=prepare(input,group);
 const preview={sha256:input.report.source,schematic:sch.digest,items,footprints:fps.length,drc:input.report.drc,
  groups:sense.groups.length,unrelated:remaining.length,differences:sense.sheets.differences.length,warning};
 if(request===undefined)return {preview};
 requireTieConsent(preview,request);
 const candidate=build();
 return {preview,candidate,verify:(board,last)=>verify(input,sense,group,src,data,sch,board,last)};
}

const sansId=({projectId,...v})=>v;
function verify(input,sense,group,src,data,sch,board,last){
 const {items,remaining}=group,out=camInspection(board,last);
 const {proof:a,report:x}=input,{proof:b,report:y}=out;
 check(a.projectId!==b.projectId&&!y.ratlines&&equal(stableFindings(remaining),stableFindings(b.errors)),
  '重开副本必须只消除已确认的间距项，不能新增或隐藏其他告警');
 check(y.pads===x.pads-items.length&&equal(x.holes,y.holes)&&equal(x.origin,y.origin)&&!b.state.b.guardFailures.length,
  '焊盘、钻孔、原点或障碍变化');
 const expect=structuredClone(sansId(a.netlist));
 for(const {uid} of items){
  const pins=expect.components[uid].pinInfoMap;
  check(pins['']?.number===''&&pins[''].net==='','原中点存在有效引脚');
  delete pins[''];
 }
 check(equal(expect,sansId(b.netlist))&&equal(sansId(data.pair.value.schematic),sansId(last.pair.value.schematic)),
  '有效引脚、网络、规则、器件或原理图变化');
 const sheets=matchSheets(last,sch,sense.groups,out);
 const anonymous=sense.sheets.anonymous.filter(ref=>!items.some(t=>t.ref===ref));
 check(equal({...sense.sheets,anonymous},sheets),'双网表差异或采样通道发生变化');
 check(equal({...a.lengths,sha256:b.lengths.sha256},b.lengths),'差分对长度变化');
 const nets=[...a.state.b.nets.keys()].some(n=>/^M_(DATA_|DQS_)/.test(n))?laneNets(laneMap(src)):[];
 if(nets.length){
  const lengths=(p,d)=>nativeBus(p.state.b,p.state.target,d.bus,nets);
  check(equal(lengths(a,data),lengths(b,last)),'原生内存网络长度变化');
 }
 const plots=compareLinkFiles(input.files,out.files,items);
 return {hash:y.source,drc:y.drc,ratlines:y.ratlines,holes:y.holes.total,
  pads:y.pads,bus:nets.length,pairLegs:b.lengths.matched,differences:sheets.differences.length,
  channels:sheets.channels,components:sheets.components,plots};
}
export function checkTieRebuild(source,first,raw,report,final){
 const {target,before,after}=raw.value;
 const projectIds=[source.net.value.target.parentProjectUuid,first.net.value.target.parentProjectUuid,
  target.parentProjectUuid,final.net.value.target.parentProjectUuid];
 check(projectIds.every(Boolean)&&new Set(projectIds).size===4&&report.changed>0,'需要真正重铺并在四个独立工程检查');
 const original=first.drc.value.before;
 for(const p of [before,after]){
  const findings=t=>stableFindings(t.details.flatMap(g=>g.list.flatMap(v=>v.list)));
  check(!p.ratlines.length&&p.passed===original.passed&&equal(p.details.map(t=>t.count),original.details.map(t=>t.count))&&
   equal(findings(p),findings(original)),'重铺过程中出现飞线或新的 DRC 变化');
 }
}
export function tiePage(preview,verified){
 const raw=JSON.stringify({preview,verified}).replaceAll('<','\\u003c');
 return readFileSync(new URL('ties.html',import.meta.url),'utf8').replace('/*DATA*/',()=>raw);
}
