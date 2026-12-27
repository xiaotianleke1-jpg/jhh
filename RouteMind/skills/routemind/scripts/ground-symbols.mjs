// Compare the native sheet inspection and PCB independently. PIN2PAD
// records may be aggregated by device and carry no primitive identifiers.
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as eq} from 'node:util';
import {sha} from './copper.mjs';
import {groundSource,groundPage} from './ground-source.mjs';
import {camInspection} from './cam.mjs';
import {matchSheets} from './sense-link.mjs';
import {captureGeometry} from './schematic.mjs';
import {stableFindings} from './legacy.mjs';
import {nativeBus} from './bus.mjs';
import {laneMap,laneNets} from './lanes.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const sorted=a=>a.map(t=>JSON.stringify(t)).sort();
const noProject=({projectId,...v})=>v;
const anonymous=t=>t.type==='error'&&t.rule==='PIN2PAD'&&eq(t.primitives,[]);
const formatKey=({docIndex,recordIndex,fileLine,offset,...t})=>t;
const warning='仅校正本地原理图副本。PCB 未修改，仍需核实实物接地、安装孔编号、装配和其他网表差异。请勿直接向 PCB 导入更改。';
const dangling=(t,page)=>t.code==='REF_DANGLING'&&t.docUuid===page&&t.field==='partId'&&
 t.type==='COMPONENT'&&t.value==='GND_POWER.1'&&t.severity==='error';

export function checkSheetChanges(before,after,resolved,devices){
 const remaining=before.problems.filter(t=>!(dangling(t,before.page)&&resolved.includes(t.id)));
 check(remaining.length+resolved.length===before.problems.length&&
  eq(sorted(remaining.map(formatKey)),sorted(after.problems.map(formatKey))),
  '图页出现新的格式问题，或其他记录发生变化');
 const left=before.errors.filter(anonymous).length,right=after.errors.filter(anonymous).length;
 check(left>=right&&left-right<=devices&&eq(sorted(before.errors.filter(t=>!anonymous(t))),
  sorted(after.errors.filter(t=>!anonymous(t)))),'原理图产生新告警或其他检查项变化');
}
function sheetData(sch,data,page){
 const pair=data.pair.value,{sheet}=data,err=pair.schDrc;
 const f=sch.files.find(t=>t.name===sch.pages.find(p=>p.uuid===page&&!p.deleted)?.name);
 check(f&&sheet?.project===pair.project&&pair.pageUuid===page&&sheet.pageUuid===page&&sheet.hash===sha(f.text),
  '需要当前安装孔图页的原生格式检查和原理图检查');
 const {summary,problems,input,docs}=sheet.format;
 check(input.bytes===Buffer.byteLength(f.text)&&docs.filter(t=>t.uuid===page&&t.docType==='SCH_PAGE').length===1&&
  problems.length===summary.error+summary.warning+summary.info&&['error','warning','info'].every(k=>
   problems.filter(t=>t.severity===k).length===summary[k])&&problems.every(t=>t.severity!=='error'||
   dangling(t,page)||t.code==='LINE_GROUP_DANGLING'&&t.docUuid===page&&t.type==='LINE'||
   t.code==='SCHEMA_REQUIRED'&&t.docType==='FOOTPRINT'&&['layerBrightness','row','column','rowSpacing','columnSpacing'].includes(t.field)),
  '本地图页检查不完整或有其他格式错误');
 check(Array.isArray(err)&&err.every(t=>t.type==='warn'||anonymous(t)),'原理图存在其他错误或检查不完整');
 const orphan=problems.filter(t=>t.code==='LINE_GROUP_DANGLING');
 return {page,errors:err,problems,summary:{drc:err.filter(anonymous).length,warnings:err.filter(t=>t.type==='warn').length,
  format:summary.error,orphan:orphan.length,groups:[...new Set(orphan.map(t=>t.value))],legacy:summary.byCode.SCHEMA_REQUIRED??0,
  ground:problems.filter(t=>dangling(t,page)).length}};
}
function inspect(src,data,sch,page){
 const cam=camInspection(src,data),{proof:p}=cam;
 check(!p.rats.length&&p.lengths.matched===p.lengths.legs&&p.errors.some(t=>t.errorType==='Netlist Error')&&
  p.errors.every(t=>t.errorType==='Netlist Error'&&t.ruleName==='Import Changes'||t.errorType==='Clearance Error in the same footprint'),
  '需要带网表导入告警、无飞线且无其他板级故障的工程');
 const sheets=matchSheets(data,sch,[],cam),sheet=sheetData(sch,data,page);
 const {b}=p.state;
 const bus=[...b.nets.keys()].some(n=>/^M_(DATA_|DQS_)/.test(n))?
  nativeBus(b,p.state.target,data.bus,laneNets(laneMap(src))):new Map();
 const geometry=captureGeometry(src,data,{components:sheets.components,pads:p.state.rows.length});
 const summary={...sheet.summary,pinDiff:sheets.differences.length,channels:sheets.channels,pcb:p.errors.length};
 return {cam,sheets,sheet,bus,geometry,summary};
}
export function groundPlan(src,data,sch,request){
 const page=groundPage(sch),a=inspect(src,data,sch,page);
 const model=groundSource(sch,data.pair.value,a.cam),{template,items}=model;
 const groundIds=a.sheet.problems.filter(t=>dangling(t,page)).map(t=>t.id).sort();
 check(eq(groundIds,template.groundMarks)&&items.every(t=>{
  const hits=a.sheets.differences.filter(d=>d.ref===t.ref);
  return hits.length===12&&hits.every(d=>d.pcb===null&&d.sch==='GND');
 }),'图页地符或预期的十二个多余接地引脚与主机证据不符');
 check(eq([...a.sheet.summary.groups].sort(),model.orphans.map(t=>t.group).sort())&&
  a.summary.orphan===model.orphans.reduce((n,t)=>n+t.count,0),'图页线段与主机分组不一致');
 const view={template,items,orphans:model.orphans,before:a.summary,page:sch.pages.find(t=>t.uuid===page).name,warning};
 if(!request)return {view};
 const {candidate,selected,resolved,correctedMarks}=model.apply(request);
 const verify=(board,opened,last)=>{
  check(board===src&&opened.digest===candidate.digest&&eq(opened.files,candidate.files)&&
   eq(opened.pages,sch.pages)&&opened.uuid===sch.uuid,'PCB、图页清单或修订内容偏离候选');
  const z=inspect(board,last,opened,page),p=a.cam.proof,q=z.cam.proof;
  check(p.projectId!==q.projectId&&eq(p.netlist,q.netlist)&&eq(a.geometry,z.geometry)&&eq(a.bus,z.bus)&&
   eq(stableFindings(p.errors),stableFindings(q.errors)),'未独立重开，或板图网表、DRC、走线、长度或制版文件变化');
  const untouched=new Set(items.filter(t=>!selected.some(k=>k.uid===t.uid)).map(t=>t.device));
  const covered=new Set(items.map(t=>t.device).filter(id=>!untouched.has(id)));
  checkSheetChanges(a.sheet,z.sheet,resolved,covered.size);
  const expected=structuredClone(noProject(data.pair.value.schematic));
  for(const {uid,symbol,order} of selected){
   const part=expected.components[uid];
   part.props.Symbol=symbol;
   part.pinInfoMap=Object.fromEntries([...order].map(n=>[n,part.pinInfoMap[n]]));
  }
  check(eq(expected,noProject(last.pair.value.schematic)),'有未授权的电气、属性或器件变化');
  const refs=selected.map(t=>t.ref);
  const left=a.sheets.differences.filter(t=>!refs.includes(t.ref));
  const mismatch=a.sheets.mismatch.filter(net=>net!=='GND'||left.some(t=>t.pcb==='GND'||t.sch==='GND'));
  check(eq({...a.sheets,source:candidate.digest,differences:left,mismatch},z.sheets),'其他网络端点、别名、图页或通道差异变化');
  return {status:'HOLD',hash:sha(board),schematic:opened.digest,before:a.summary,after:z.summary,refs,
   removedFlags:refs.length*2,correctedMarks,
   components:z.sheets.components,pads:z.cam.report.pads,drills:z.cam.report.holes.total,
   files:z.cam.report.files,bus:z.bus.size,lines:z.geometry.lines.length,diskOnly:z.geometry.diskOnly.length,
   ratlines:0,warning};
 };
 return {view,candidate,verify};
}
export function groundReview(view,verified){
 const raw=JSON.stringify({view,verified}).replaceAll('<','\\u003c');
 return readFileSync(new URL('ground-symbols.html',import.meta.url),'utf8').replace('/*DATA*/',()=>raw);
}
