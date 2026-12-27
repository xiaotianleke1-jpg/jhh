import {isDeepStrictEqual as eq} from 'node:util';
import {parseBoard,sha} from './copper.mjs';
import {camFiles,plotStream} from './cam-files.mjs';
import {matchHoles} from './cam.mjs';
import {drawnTracks,matchTracks} from './terminal-plots.mjs';
import {schematicCheck,captureGeometry,checkLink} from './schematic.mjs';
import {drillAudit} from './drill-audit.mjs';
import {inspected} from './legacy.mjs';
import {isolatePours} from './pair-pours.mjs';
import {planMoves} from './via-move.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const withoutProject=({projectId,...v})=>v;
const body=l=>JSON.parse(l.slice(l.indexOf('||')+2).trim().replace(/\|$/,''));
const disk=b=>b.rows.filter(l=>l.startsWith('{"type":"CANVAS"')).at(-1);
const circle=(id,xy,d)=>({id,xy,diameter:d,length:d,slot:false});
export function viaFlashes(text){
 const stream=plotStream(text).commands;
 check(!stream.includes('%LP')&&stream.includes('G04 Scale: 100 percent, Rotated: No, Reflected: No*'),'不支持的铜层极性、缩放或旋转');
 const lines=stream.split('G04 Via Start*'),section=lines[1]?.split('G04 Via End*');
 check(lines.length===2&&section?.length===2,'过孔曝光段不唯一');
 let tool;
 const result=[];
 for(const l of section[0].trim().split('\n')){
  const a=/^SELECT C,(\d+(?:\.\d+)?)$/.exec(l);
  if(a){tool=+a[1]/.0254;continue}
  const m=/^G01X(-?\d+)Y(-?\d+)D03\*$/.exec(l);
  check(m&&tool>0,'过孔曝光数据不完整');
  result.push(circle('',[+m[1]/2540,+m[2]/2540],tool));
 }
 return result;
}
export function plotCheck(b,data,geo,audit){
 const files=camFiles(data.cam,data.net.value.target);
 const {originX:x,originY:y}=body(disk(b));
 const rel=([a,c])=>[a-x,c-y];
 const layers=[['Gerber_TopLayer.GTL',1],['Gerber_BottomLayer.GBL',2]];
 for(const [id,type] of b.layers){
  check(type!=='PLANE','未验证负片内电层');
  if(type==='SIGNAL')layers.push(['Gerber_InnerLayer'+(id-14)+'.G'+(id-14),id]);
 }
 const via=b.shapes.filter(t=>t.via).map(t=>circle(t.id,rel(t.a),t.r*2));
 for(const v of audit.embedded)via.push(circle(v.component+v.local,v.xy,v.width));
 let tracks=0;
 for(const [name,id] of layers){
  const text=files.get(name);
  check(text,'缺少铜层光绘 '+name);
  matchHoles(viaFlashes(text),via,'过孔曝光 '+name);
  const expected=geo.lines.filter(t=>t[2]===id).map(t=>({a:rel(t.slice(3,5)),b:rel(t.slice(5,7)),width:t[7]}));
  tracks+=matchTracks([],drawnTracks(text),expected);
 }
 check(tracks===geo.lines.length,'走线曝光数量不符');
 return {layers:layers.length,tracks,viaFlashes:via.length*layers.length};
}
// The tested host reports some via diameters on a 0.2 mil grid. Never
// use the rounded API values to write a hole. Full precision is checked
// separately against plated/via drill output and each copper flash.
export const sameDiameter=(d,read)=>Number.isFinite(d)&&Number.isFinite(read)&&d>0&&read>0&&
 (Math.abs(read-d)<1e-6||Math.abs(read-Math.round(d*5)/5)<1e-6);
function hostVias(b,last,audit,nets){
 const {target}=last.net.value,v=last.bus?.value;
 check(last.bus?.ok===true&&['documentType','uuid','parentProjectUuid','tabId'].every(k=>target[k]&&target[k]===v?.target?.[k]),'原生过孔报告图页不符');
 const map=new Map(b.shapes.filter(t=>t.via).map(t=>[t.id,[t.net,...t.a,2*t.r,t.value.holeDiameter,t.value.locked]]));
 const {originX:x,originY:y}=body(disk(b));
 for(const q of audit.embedded){
  const id=q.component+q.local;
  check(!map.has(id),'封装过孔编号冲突');
  map.set(id,[q.net,x+q.xy[0],y+q.xy[1],q.width,q.diameter,false]);
 }
 check(v.vias.length===map.size,'原生过孔数量不符');
 for(const [id,net,x,y,d,h,locked,type] of v.vias){
  const r=map.get(id);
  check(r&&type===0&&r[0]===net&&r[5]===locked&&Math.hypot(r[1]-x,r[2]-y)<1e-6&&sameDiameter(r[3],d)&&sameDiameter(r[4],h),
   '过孔身份、孔径或坐标不符 '+id);
  map.delete(id);
 }
 check(v.lengths.length===nets.size,'缺少移孔网络长度');
 for(const {net,length} of v.lengths){
  const expected=b.shapes.filter(t=>t.net===net&&!t.via).reduce((n,t)=>n+Math.hypot(t.a[0]-t.b[0],t.a[1]-t.b[1]),0);
  check(nets.delete(net)&&Number.isFinite(length)&&Math.abs(length-expected)<.001,'平面长度与原生结果不符 '+net);
 }
 return v.vias.length;
}
export function verifyMoves(src,data,sch,request,candidate,saved,raw,isolated,last){
 const plan=planMoves(src,data,sch,request);
 check(candidate===plan.candidate,'移孔候选和复核请求不符');
 const cache=isolatePours(candidate,saved,raw,true,true);
 check(cache.candidate===isolated&&cache.report.changed,'重铺隔离结果不符');
 const before=schematicCheck(src,data,sch),after=checkLink(isolated,last,sch,before,data);
 const {target,before:first,after:second}=raw.value;
 const board=parseBoard(src),b=parseBoard(isolated);
 check(target.uuid===board.uuid&&target.parentProjectUuid&&
  new Set([before.project,after.project,target.parentProjectUuid]).size===3,'需要三个独立工程');
 check(eq(withoutProject(data.pair.value.pcb),withoutProject(last.pair.value.pcb)),'PCB 网表变化');
 const stage=before=>inspected({ok:true,value:{action:'inspect',target,before}},target);
 const pre=stage(first),post=stage(second),final=inspected(last.drc,last.net.value.target);
 const edited=new Set([...plan.changed,...plan.created]);
 const fills=new Set(board.rows.filter(l=>l.startsWith('{"type":"POURED"')).flatMap(l=>body(l).pourFill.map(f=>f.id).filter(Boolean)));
 check(pre.rows.every(e=>{
  const o=e.explanation.errData,t=b.items.get(o?.obj2);
  return e.errorType==='Clearance Error'&&o?.obj1Type==='Copper Region(Filled)'&&fills.has(o.obj1)&&
   t&&edited.has(t.id)&&(t.via?['Via','Hole'].includes(o.obj2Type):o.obj2Type==='Track')&&eq(e.objs,[o.obj1,t.id])&&o.obj2Suffix?.startsWith('('+t.net+'):');
 }),'存在旧铺铜之外的冲突');
 check(!pre.rats.length&&!post.rows.length&&!post.rats.length&&!final.rows.length&&!final.rats.length,
  '仍有飞线或重铺后 DRC 未通过');
 const old=captureGeometry(src,data,before.summary),next=captureGeometry(isolated,last,after.summary);
 for(const k of ['format','problems','diskOnly','components'])check(eq(old[k],next[k]),'意外变化 '+k);
 check(next.lines.length===old.lines.length+plan.created.length&&
  [...edited].every(id=>b.items.get(id)?.via||next.lines.some(t=>t[0]===id)),'新增或移动走线缺失');
 const a=plan.a,z=drillAudit(isolated,last,sch);
 for(const k of ['groups','embedded','offsets','aliases','boardVias','mounts','through','total','pads','probeRows','viaFindings'])
  check(eq(a[k],z[k]),'钻孔或飞针有意外差异 '+k);
 const selected=new Set(request.moves.map(m=>m.id));
 check(eq(a.onPad.filter(t=>!selected.has(t.id)),z.onPad)&&a.onPad.length===z.onPad.length+selected.size,'移孔未消除指定交叠或其他孔边关系变化');
 const viaCount=hostVias(b,last,z,new Set(request.moves.map(m=>m.net)));
 const start=plotCheck(board,data,old,a),end=plotCheck(b,last,next,z);
 check(start.layers===end.layers&&start.viaFlashes===end.viaFlashes,'铜层或过孔曝光数变化');
 const changedFiles=Object.keys(old.files).filter(k=>old.files[k]!==next.files[k]);
 const allowed=/^(?:Gerber_(?:TopLayer\.GTL|BottomLayer\.GBL|InnerLayer\d+\.G\d+|DrillDrawingLayer\.GDD)|Drill_PTH_Through(?:_Via)?\.DRL)$/;
 check(eq(Object.keys(old.files).sort(),Object.keys(next.files).sort())&&changedFiles.every(k=>allowed.test(k))&&
  ['Drill_PTH_Through.DRL','Drill_PTH_Through_Via.DRL'].every(k=>changedFiles.includes(k)),'制版变更范围不符');
 const negatives=o=>o.onPad.filter(t=>t.marginMil<0).length;
 const verified={status:'HOLD',source:board.digest,candidate:sha(candidate),hash:b.digest,items:request.moves.map(t=>t.land),
  moved:selected.size,added:plan.created.length,drills:z.total,vias:viaCount,flashes:end.viaFlashes,layers:end.layers,
  tracks:[start.tracks,end.tracks],overlaps:[a.onPad.length,z.onPad.length],edges:[negatives(a),negatives(z)],
  drc:[0,pre.rows.length,0,0],ratlines:[0,0,0,0],repoured:cache.report.changed,outlines:cache.report.outlines,
  diskOnly:next.diskOnly.length,format:z.format,changedFiles,pins:after.summary.pins,probeRows:z.probeRows,
  warning:'仅验证局部移孔、平面线长和制版几何。仍须审查铺铜、回流、阻抗、时序、焊接工艺及原有格式问题。'};
 return {verified,after,audit:z};
}
