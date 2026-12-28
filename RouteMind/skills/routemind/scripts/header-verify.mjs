import {isDeepStrictEqual as equal} from 'node:util';
import {sha} from './copper.mjs';
import {inspected} from './legacy.mjs';
import {isolatePours} from './pair-pours.mjs';
import {camInspection} from './cam.mjs';
import {matchSheets} from './sense-link.mjs';
import {headerPlan} from './header-plan.mjs';
import {headerPlots} from './header-plots.mjs';
import {compareElectrical,compareFormats,checkMirrorDisk} from './footprint-pages.mjs';
import {nativeBus} from './bus.mjs';
import {laneMap,laneNets} from './lanes.mjs';

const check=(ok,m)=>{if(!ok)throw Error(m)};
const withoutId=({projectId,...rest})=>rest;
const sort=rows=>[...rows].sort((a,b)=>a.id.localeCompare(b.id));
function canonical(rows){
 return rows.map(e=>{
  // The Import Changes summary references its own dynamic error ID.
  const summary=e.errorType==='Netlist Error'&&e.ruleName==='Import Changes'&&
   /^err\d+$/.test(e.globalIndex)&&equal(e.objs,[e.globalIndex]);
  return JSON.stringify(summary?{...e,objs:['SELF']}:e,(k,v)=>k==='globalIndex'?undefined:v);
 }).sort();
}
function projected(host,preview){
 const result=structuredClone(host);
 for(const t of preview.items){
  const c=result.find(c=>c.id===t.id);
  const a=c.pads.find(p=>p.id===t.id+preview.local);
  const m=c.map.find(r=>r.primitiveId===preview.local);
  check(a?.num==='9'&&m?.padNumber==='9'&&a.net===''&&m.net===''&&a.plated===true,'宿主原孔与网络映射不符');
  Object.assign(a,{num:'2',x:a.x-400,y:a.y+100,net:t.net});
  Object.assign(m,{padNumber:'2',net:t.net});
 }
 return sort(result);
}
// A moved plated hole can intersect stale fills. Never waive a clash with
// a track, another component or a persistent fill, even if counts agree.
export function checkStale(rows,prior,preview,board){
 const outlines=new Map(board.filter(e=>e.h.type==='POUR').map(e=>[e.h.id,e.v]));
 const objects=new Map();
 for(const e of board.filter(e=>e.h.type==='POURED')){
  const pour=outlines.get(JSON.parse(e.h.id)[1]);
  for(const s of e.v.pourFill)if(s.id)objects.set(s.id,objects.has(s.id)?null:pour);
 }
 const keep=[],stale=[];
 for(const e of rows){
  const q=e.explanation?.errData,region=objects.get(q?.obj1);
  if(e.errorType==='Clearance Error'&&region&&q.obj1Type==='Copper Region(Filled)'&&
   ['TH Pad','Hole'].includes(q.obj2Type)&&e.errorObjType===q.obj1Type+' to '+q.obj2Type&&
   [15,16].includes(region.layerId)&&q.layerIds?.[0]===region.layerId&&
   preview.items.some(t=>q.obj2===t.id+preview.local&&t.net!==region.netName)){
   stale.push(e);continue;
  }
  keep.push(e);
 }
 check(equal(canonical(keep),canonical(prior)),'除目标旧铺铜外出现其他原生违规变化');
 return stale.length;
}
export function verifyHeaders(src,data,sch,req,candidate,trial,saved,raw,board,last,local){
 check(req,'缺少排针试验请求');
 const plan=headerPlan(src,data,sch,req);
 check(plan.candidate===candidate,'候选文件与移孔试算不符');
 const isolated=isolatePours(candidate,saved,raw,true,true);
 check(isolated.candidate===board,'重铺文件含额外变化');
 const {preview,inspection:input,sheets,expected}=plan,old=input.proof;
 const middle=camInspection(candidate,trial),final=camInspection(board,last);
 const ids=[old.projectId,middle.proof.projectId,raw.value.target.parentProjectUuid,final.proof.projectId];
 check(ids.every(Boolean)&&new Set(ids).size===ids.length,'需四个独立工程复核排针');
 let localLibrary;
 if(plan.mirror){
  const {next,pages}=plan.mirror;
  check(local,'缺少原理图封装修订的独立副本记录');
  for(const disk of [local.trial,local.rebuild,local.poured])checkMirrorDisk(next,disk);
  const format=compareFormats(local.before,local.after,sch,next,pages);
  const electrical=compareElectrical(data.pair.value.schDrc,last.pair.value.schDrc,1);
  check(equal(electrical,compareElectrical(data.pair.value.schDrc,trial.pair.value.schDrc,1)),'移孔试验与重铺结果的原理图检查不同');
  const nets=[...old.state.b.nets.keys()].some(n=>/^M_(DATA_|DQS_)/.test(n))?laneNets(laneMap(src)):[];
  if(nets.length){
   const lengths=(p,d)=>nativeBus(p.state.b,p.state.target,d.bus,nets);
   const ref=lengths(old,data);
   check(equal(ref,lengths(middle.proof,trial))&&equal(ref,lengths(final.proof,last)),'移孔影响了内存网络长度');
  }
  localLibrary={format,electrical,schematic:next.digest,bus:nets.length};
 }
 const initial=canonical(old.errors),shape=projected(old.state.host,preview);
 const stale=checkStale(middle.proof.errors,old.errors,preview,plan.board);
 for(const before of [raw.value.before,raw.value.after]){
  const {rows,rats}=inspected({ok:raw.ok,value:{action:'inspect',target:raw.value.target,before}},raw.value.target);
  check(!rats.length&&equal(canonical(rows),before===raw.value.before?canonical(middle.proof.errors):initial),
   '铺铜重建过程的原生违规或飞线不符');
 }
 check(equal(initial,canonical(final.proof.errors)),'重开后仍有额外违规或原违规内容变化');
 let plots,after;
 for(const [current,report] of [[middle,trial],[final,last]]){
  const q=current.proof;
  check(!q.rats.length&&equal(old.counts,q.counts)&&equal(shape,sort(q.state.host))&&equal(expected,q.netlist)&&
   equal(input.report.holes,current.report.holes)&&equal(input.report.cases,current.report.cases)&&
   !current.report.unresolved,'焊盘、网表、规则、孔形或其余封装发生变化');
  const s=matchSheets(report,plan.mirror?.next??sch,[],current);
  check(equal(withoutId(data.pair.value.schematic),withoutId(report.pair.value.schematic))&&
   equal(s.differences,plan.comparison.differences)&&equal(s.aliases,plan.comparison.aliases)&&
   equal(s.channelRefs,sheets.channelRefs)&&!s.headers.length,'原理图、通道或引脚差异未按预期变化');
  after=s.differences.length;
  plots=headerPlots(input.files,current.files,preview.items,current===final);
 }
 const drc=initial.length;
 return {type:'rekey-headers',status:'HOLD',source:sha(src),hash:sha(candidate),schematicHash:sch.digest,
  items:preview.items.map(t=>t.ref),moved:preview.items.length,drills:input.report.holes.total,files:plots.files,
  pins:plots.pins,innerClearanceMil:plots.gaps,transient:stale,drc,ratlines:0,
  pinDifferences:[sheets.differences.length,after],aliases:[sheets.aliases.length,plan.comparison.aliases.length],
  poured:{hash:sha(board),outlines:isolated.report.outlines,changed:isolated.report.changed,drc,ratlines:0},
  ...(localLibrary?{localLibrary}:{}),
  warning:localLibrary?'本地原理图封装和 PCB 已同步试修。须确认实物缺 9 脚、方向、孔径及阻焊，物料、云端库与 3D 模型未改。禁止直接投产。':
   '仅供核对缺 9 脚的装配假设。未更换符号、物料、3D 模型和原理图库中的封装，重新同步可能还原旧孔。1 脚孔径和阻焊仍须核查。禁止直接投产。'};
}
