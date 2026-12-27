// An eprj3 folder may repeat a FOOTPRINT library document in several
// schematic sheets. Never edit the electrical SCH_PAGE or external libraries.
import {isDeepStrictEqual as eq} from 'node:util';
import {readFileSync} from 'node:fs';
import {parseBoard,sha} from './copper.mjs';
import {packagePlan,viaProbeNets} from './package-links.mjs';
import {reviewCopper} from './plane.mjs';
import {checkLink} from './schematic.mjs';
import {hostVias} from './via-verify.mjs';
import {inspected} from './legacy.mjs';
import {isolatePours} from './pair-pours.mjs';
const check=(ok,m)=>{if(!ok)throw Error(m)};
const decode=l=>{
 const i=l.indexOf('||');
 check(i>0,'记录分隔符不完整');
 const h=JSON.parse(l.slice(0,i)),raw=l.slice(i+2).trim().replace(/\|$/,'');
 return {h,v:raw?JSON.parse(raw):null};
};
function section(text,fp){
 const rows=text.split('\n');
 let start=-1,end=rows.length;
 for(let i=0;i<rows.length;i++){
  const line=rows[i].replace(/^\uFEFF/,'');
  if(!line.includes('DOCHEAD')||!line.trim())continue;
  const {h,v}=decode(line);
  if(h.type!=='DOCHEAD')continue;
  if(start>=0&&end===rows.length)end=i;
  if(v.uuid!==fp)continue;
  check(v.docType==='FOOTPRINT'&&start<0,'封装文档标识冲突');
  start=i;
 }
 return start<0?null:{rows,start,end,block:rows.slice(start,end).join('\n')};
}
export function syncLibrary(sch,fp,oldBlock,newBlock,expected){
 const copies=[];
 const files=sch.files.map(f=>{
  const part=section(f.text,fp);
  if(!part)return f;
  check(part.block===oldBlock&&expected.includes(f.name),'存在内容不同或未关联的同名封装 '+f.name);
  copies.push(f.name);
  const {rows,start,end}=part;
  return {name:f.name,text:[...rows.slice(0,start),newBlock,...rows.slice(end)].join('\n')};
 });
 check(copies.length&&eq(copies.toSorted(),[...new Set(expected)].sort()),'封装未覆盖全部关联图页');
 const digest=sha(JSON.stringify([sch.folder,files.map(f=>[f.name,sha(f.text)])]));
 return {...sch,files,digest};
}

const keyed=(...a)=>JSON.stringify(a);
const line=(h,v)=>JSON.stringify(h)+'||'+JSON.stringify(v)+'|';
export function lockRow(raw,t,sha256){
 const {h,v}=decode(raw);
 check(h.type==='PAD_NET'&&h.id===keyed('PAD_NET',t.component,t.local,t.local)&&
  Number.isSafeInteger(h.ticket)&&h.ticket>0&&eq(h,{type:h.type,id:h.id,ticket:h.ticket})&&
  raw.trimEnd()===line(h,v)&&eq(v,{partitionId:'',padNet:t.to,padLen:null,propagationDelay:null,attrsMap:null})&&
  t.flagged&&t.from===t.to&&t.to&&t.xy.length===2&&t.xy.every(n=>Number.isFinite(n)&&Math.abs(n-+n.toFixed(4))<1e-7),
  '映射不是普通同网过孔或坐标精度不符 '+t.label);
 const id=sha(keyed('board-via',sha256,t.component,t.local)).slice(0,16);
 const [centerX,centerY]=t.xy.map(n=>+n.toFixed(4));
 const value={partitionId:'',groupId:0,netName:t.to,ruleName:'',centerX,centerY,
  holeDiameter:t.hole,viaDiameter:t.width,viaType:'NORMAL',topSolderExpansion:null,bottomSolderExpansion:null,
  locked:true,unusedInnerLayers:[],propagationDelay:0};
 return {id,row:line({type:'VIA',ticket:h.ticket,id},value)+(raw.endsWith('\r')?'\r':'')};
}

// Only an entire, shared, embedded library definition can be flattened.
// The page list comes from the independently verified pin-to-sheet mapping.
export function lockPlan(src,data,sch,approval){
 const {view,request:q}=packagePlan(src,data,sch);
 const {b,groups,summary:s,audit}=view,holes=groups.flatMap(g=>g.holes);
 check(!s.changes&&!s.drc&&!s.ratlines&&data.drc.value.before.passed&&holes.length&&holes.length<=96&&
  s.references===holes.length&&s.embedded===holes.length&&s.format===s.fields+holes.length&&
  !b.lockedLayers.has(1)&&!b.lockedLayers.has(12)&&!b.ignored.length&&!b.guardFailures.length,
  '需全部过孔同网、可定位且无其他错误');
 const rows=(q.fields.length?packagePlan(src,data,sch,q).candidate:src).split('\n');
 const comps=audit.geo.components.filter(c=>holes.some(t=>c.id===t.component));
 const fp=comps[0].fp,users=audit.geo.components.filter(c=>c.fp===fp);
 check(fp&&eq(comps,users)&&users.every(c=>c.layer===1&&c.locked===false)&&
  groups.every(g=>g.pages.length===1),'须覆盖同一封装的全部未锁定顶层实例和图页');
 const target=section(src,fp),defs=new Map();
 check(target,'找不到封装定义');
 let pcb=false,ticket=0;
 const parts=new Map();
 for(const [i,l] of b.rows.entries()){
  if(!l.trim())continue;
  const {h,v}=decode(l.replace(/^\uFEFF/,''));
  if(h.type==='DOCHEAD')pcb=v.docType==='PCB'&&v.uuid===b.uuid;
  if(pcb)ticket=Math.max(ticket,h.ticket??0);
  if(pcb&&h.type==='COMPONENT'&&users.some(c=>c.id===h.id)){
   check(v?.locked===false&&!v.groupId&&!v.partitionId&&!parts.has(h.id),'器件受保护或身份不唯一');
   parts.set(h.id,v);
  }
  if(i<=target.start||i>=target.end||h.type!=='VIA')continue;
  check(v&&h.id&&!defs.has(h.id)&&l.trimEnd()===line(h,v)&&v.locked===false&&v.groupId===0&&
   !v.partitionId&&!v.netName&&!v.ruleName&&v.viaType==='NORMAL'&&v.topSolderExpansion===null&&
   v.bottomSolderExpansion===null&&Number.isFinite(v.centerX)&&Number.isFinite(v.centerY)&&
   Object.keys(v).every(k=>['groupId','netName','ruleName','centerX','centerY','holeDiameter','viaDiameter',
    'viaType','topSolderExpansion','bottomSolderExpansion','locked','zIndex'].includes(k)),
   '封装含特殊或锁定的孔');
  defs.set(h.id,v);rows[i]=null;
 }
 check(defs.size*users.length===holes.length&&parts.size===users.length,'封装使用范围不完整');
 const ids=new Set(),links=[],byKey=new Map();
 for(const t of holes){
  const def=defs.get(t.local),i=t.line-1;
  check(def&&def.holeDiameter===t.hole&&def.viaDiameter===t.width&&parts.has(t.component),
   '封装孔与实钻不匹配');
  const {id,row}=lockRow(rows[i],t,b.digest);
  check(!ids.has(id)&&!src.includes(id),'板级过孔标识冲突');
  ids.add(id);rows[i]=null;
  byKey.set(t.component+t.local,row);
  links.push({...t,id});
 }
 // The editor plots board vias first, followed by footprint vias. Preserve
 // the exact aperture/coordinate sequence, including non-sorted local IDs.
 const order=data.bus.value.vias.slice(-links.length).map(v=>v[0]);
 check(byKey.size===links.length&&order.every(id=>byKey.has(id))&&
  b.routeIndex>0&&b.shapes.every(t=>!t.via||t.index<b.routeIndex),'缺少可靠的过孔输出顺序或写入位置');
 check(Number.isSafeInteger(ticket)&&ticket+order.length<2**31,'无法分配锁孔记录号');
 rows.splice(b.routeIndex,0,...order.map(id=>{
  const raw=byKey.get(id),{h,v}=decode(raw);
  return line({...h,ticket:++ticket},v)+(raw.endsWith('\r')?'\r':'');
 }));
 const candidate=rows.filter(l=>l!==null).join('\n'),next=parseBoard(candidate);
 const pages=[...new Set(groups.flatMap(g=>g.pages))].sort();
 const schematic=syncLibrary(sch,fp,target.block,section(candidate,fp).block,pages);
 const request={action:'lock-board-vias',sha256:b.digest,schematicHash:sch.digest,fp,pages,
  links,fields:q.fields,candidate:next.digest,sheetResult:schematic.digest,acceptDetached:true};
 if(approval!==undefined)check(eq(approval,request),'锁孔请求与原始工程或图页不符');
 check(eq(b.features.filter(t=>t.kind!=='FP_VIA'),next.features)&&!next.ignored.length&&
  next.shapes.length===b.shapes.length+ids.size&&eq(next.nets,b.nets)&&eq(next.layers,b.layers)&&
  b.shapes.every(t=>next.items.has(t.id)&&b.rows[t.index]===next.rows[next.items.get(t.id).index])&&
  links.every(t=>next.items.get(t.id)?.value.locked===true),'原线、焊盘或网络变化，或存在未锁定过孔');
 return {request,view,candidate,schematic};
}
const strip=({projectId,...q})=>q;
export function verifyLocked(src,data,sch,request,saved,raw,isolated,last,readback){
 const {view,schematic,candidate}=lockPlan(src,data,sch,request);
 check(readback?.digest===schematic.digest&&eq(readback.files,schematic.files)&&eq(readback.pages,sch.pages),
  '独立重开图页与预期封装副本不符');
 const cache=isolatePours(candidate,saved,raw,true,true),old=view.audit;
 check(cache.report.changed>0&&cache.candidate===isolated,'重铺结果不符');
 const {target,before,after}=raw.value;
 check(target.uuid===view.b.uuid&&target.parentProjectUuid&&
  new Set([old.scan.project,target.parentProjectUuid,last.pair.value.project]).size===3,'需要三个独立工程');
 for(const state of [before,after]){
  const stage=inspected({ok:true,value:{action:'inspect',target,before:state}},target);
  check(state.passed&&!stage.rats.length&&!stage.rows.length,'重铺前后出现飞线或规则错误');
 }
 const scan=checkLink(isolated,last,schematic,old.scan,data);
 check(eq(strip(data.pair.value.pcb),strip(last.pair.value.pcb))&&
  eq(strip(data.net.value.netlist),strip(last.net.value.netlist)),'PCB 网表或板规改变');
 const review=reviewCopper(isolated,last,schematic),{b,audit}=review;
 const a=old.geo,z=audit.geo,d=old.details,m=audit.details;
 check(!audit.definitions&&last.drc.value.before.passed&&!audit.status.rats.length&&!audit.status.rows.length,
  '重开后仍有断路、规则错误或异常孔');
 const links=request.links,ids=new Set(links.map(t=>t.id));
 const components=a.components.map(c=>({...c,map:c.map.filter(v=>
  !links.some(t=>t.component===c.id&&t.local===v.primitiveId))}));
 check(eq(components,z.components)&&eq(a.lines,z.lines)&&eq(a.diskOnly,z.diskOnly),'原线、器件或焊盘映射变化');
 const info=({recordIndex,fileLine,...item})=>item;
 check(z.format.error===0&&z.format.warning===0&&z.format.info===a.format.info&&
  eq(a.problems.filter(t=>t.severity==='info').map(info),z.problems.map(info)),'格式仍有错误或提示不符');
 const vias=hostVias(b,last,m,new Set(viaProbeNets(view.b)));
 check(vias===view.summary.vias&&m.onPad.length===d.onPad.length+links.length&&
  eq({...m,onPad:m.onPad.filter(t=>!ids.has(t.id))},
   {...d,format:z.format,boardVias:d.boardVias+links.length,viaFindings:0,embedded:[]}),
  '过孔总数、曝光、孔盘接触或飞针变化');
 for(const t of links){
  const v=b.items.get(t.id),pad=m.onPad.find(q=>q.id===t.id);
  check(v?.via&&v.value.locked===true&&v.net===t.to&&pad?.land===t.land&&pad.net===t.to&&pad.marginMil>0&&
   v.value.holeDiameter===t.hole&&v.r*2===t.width&&Math.hypot(...t.xy.map((n,i)=>n-v.a[i]))<1e-6,
   '锁定位置、接地或对应焊盘异常 '+t.label);
 }
 check(eq(a.files,z.files),'制版文件输出不一致 '+Object.keys(a.files).filter(k=>a.files[k]!==z.files[k]).join('、'));
 const verified={status:'HOLD',source:view.b.digest,candidate:sha(candidate),hash:b.digest,
  sheetSource:sch.digest,sheetResult:schematic.digest,locked:links.length,settings:request.fields.length,
  pages:request.pages.length,embedded:[d.embedded.length,m.embedded.length],boardVias:[d.boardVias,m.boardVias],
  format:[a.format.error,z.format.error],info:z.format.info,drills:m.total,vias,layers:review.plots.layers,
  flashes:review.plots.viaFlashes,tracks:z.lines.length,diskOnly:z.diskOnly.length,pads:m.pads,
  pins:scan.summary.pins,probeRows:m.probeRows,files:Object.keys(z.files).length,
  drc:[old.status.rows.length,0,0,0],ratlines:[old.status.rats.length,0,0,0],
  poured:{changed:cache.report.changed,outlines:cache.report.outlines,hash:b.digest,drc:0,ratlines:0},
  warning:'仅供固定布局复核。板级孔已锁定，不随器件移动。请保留原工程，勿直接更新封装或投产。'};
 return {verified,review,scan};
}
export function lockPage(plan,verified){
 const {request,view:{groups,summary}}=plan;
 const payload=JSON.stringify({request,groups,summary,verified}).replaceAll('<','\\u003c');
 return readFileSync(new URL('./lock-vias.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
