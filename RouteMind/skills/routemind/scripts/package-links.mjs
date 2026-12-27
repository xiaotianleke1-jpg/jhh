// A footprint VIA can have a PAD_NET entry even when the format checker
// cannot resolve its composite ID. Never delete such a record or turn it
// into a pin. A physical short requires separate geometry and native proof.
import {isDeepStrictEqual as eq} from 'node:util';
import {readFileSync} from 'node:fs';
import {parseBoard,sha} from './copper.mjs';
import {packageEvidence} from './drill-audit.mjs';
import {hostVias,plotCheck} from './via-verify.mjs';
import {reviewCopper} from './plane.mjs';
import {camFiles} from './cam-files.mjs';
import {compareProbe} from './terminal-plots.mjs';
import {checkLink} from './schematic.mjs';
import {inspected} from './legacy.mjs';
import {isolatePours} from './pair-pours.mjs';
const check=(x,m)=>{if(!x)throw Error(m)};
const id=(...a)=>JSON.stringify(a);
const same=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.0001;
const noProject=({projectId,...v})=>v;
export function viaProbeNets(b){
 const names=b.features.filter(t=>t.kind==='FP_VIA'&&b.nets.has(t.net)&&t.net).map(t=>t.net);
 if(names.length)return [names.includes('GND')?'GND':names[0]];
}
export function records(b){
 const index=new Map(),fills=new Map();
 let pcb=false;
 for(const [i,l] of b.rows.entries()){
  if(!l.trim())continue;
  const sep=l.indexOf('||'),h=JSON.parse(l.slice(0,sep)),raw=l.slice(sep+2).trim().replace(/\|$/,'');
  if(!raw)continue;
  if(h.type==='DOCHEAD'){
   const doc=JSON.parse(raw);
   pcb=doc.docType==='PCB'&&doc.uuid===b.uuid;continue;
  }
  if(!pcb||!['PRIMITIVE','PREFERENCE','PAD_NET','POUR','POURED','META'].includes(h.type))continue;
  const k=id(h.type,h.id),v=JSON.parse(raw);
  check(!index.has(k),'板图存在重复记录 '+h.type);
  index.set(k,{line:i+1,v,raw});
  if(h.type==='POURED')for(const f of v.pourFill)if(f.id){
   check(!fills.has(f.id),'重复的填充标识');fills.set(f.id,JSON.parse(h.id)[1]);
  }
 }
 return {index,fills};
}
export function displayFields(uuid,index,problems){
 const fields=[],refs=new Map(),seen=new Set();
 for(const q of problems){
  const key=id(q.type,q.id),rec=index.get(key);
  check(q.docUuid===uuid&&q.docType==='PCB'&&rec?.line===q.fileLine&&q.recordIndex===q.fileLine-1&&
   !seen.has(key),'格式报告指向不同的对象或重复条目');
  seen.add(key);
  if(q.code==='REF_UNVERIFIABLE'&&q.type==='META'&&q.field==='board'&&q.severity==='info')continue;
  check(q.severity==='error','无法解释的格式提示');
  if(q.code==='REF_DANGLING'&&q.type==='PAD_NET'&&q.field==='id[3]'){
   refs.set(q.id,q.value);continue;
  }
  check(q.code==='SCHEMA_REQUIRED'&&!Object.hasOwn(rec.v,q.field),'原有属性不允许覆盖');
  let value,label;
  if(q.id==='PREFERENCE'&&q.type==='PREFERENCE'&&q.field==='preferenceConfig'){
   value='';label='布线偏好配置';
  }else{
   const kind=['DRC','PROHIBITEDREGION','PARTITION'].find(k=>q.id===id('PRIMITIVE',k,0));
   check(kind&&q.type==='PRIMITIVE'&&q.field==='display','未支持的显示字段');
   const base=index.get(id('PRIMITIVE',id('PRIMITIVE',kind)));
   value=kind==='DRC'?true:base?.v.display;
   check(typeof value==='boolean','缺少同类图元的显示设置');
   label={DRC:'DRC 标记',PROHIBITEDREGION:'禁止区域',PARTITION:'分区'}[kind];
  }
  fields.push({line:rec.line,field:q.field,value,label});
 }
 return {fields,refs};
}
export function proveShort(t,status,records){
 const {rows,rats}=status,net=t.from,via=t.component+t.local;
 const links=rats.filter(r=>r.startId===via||r.endId===via);
 check(links.length===1,'需要唯一的过孔飞线 '+t.label);
 const r=links[0],start=r.startId===via,point=start?r.start:r.end,other=start?r.endId:r.startId;
 check(r.locked===false&&r.net===net&&other!==via&&same(t.xy,[point.x,point.y])&&
  Math.abs(Math.hypot(r.start.x-r.end.x,r.start.y-r.end.y)-r.length)<.001,'过孔飞线身份不符 '+t.label);
 const used=new Set();
 for(const endpoint of [via,other]){
  const matches=rows.filter(e=>e.errorType==='Connection Error'&&e.net===net&&eq(e.objs,[endpoint])&&
   e.explanation?.param?.type==='ConnectError'&&e.explanation.errData?.obj1===endpoint&&e.explanation.errData.net===net&&
   (endpoint!==via||e.explanation.errData.obj1Type==='Via'));
  check(matches.length===1,'飞线端点的原生错误不符 '+t.label);
  used.add(matches[0]);
 }
 let contact=0;
 for(const e of rows){
  const q=e.explanation?.errData;
  if(q?.obj2!==via)continue;
  check(q.minDistance===0&&eq(e.objs,[q.obj1,via])&&q.obj1Suffix?.startsWith('('+t.to+'):')&&
   q.obj2Suffix?.startsWith('('+net+'):')&&e.explanation.param.type==='ClearanceError','过孔冲突网络不符 '+t.label);
  if(e.errorType==='Clearance Error in the same footprint'){
   check(q.obj1===t.padId&&q.obj1Type==='SMD Pad'&&q.obj2Type==='Via'&&q.isInSameComponent===true&&
    eq(q.layerIds,[1]),'封装内焊盘接触证据不符');
   contact++;
  }else{
   const parent=records.fills.get(q.obj1),pour=records.index.get(id('POUR',parent))?.v;
   check(e.errorType==='Clearance Error'&&q.obj1Type==='Copper Region(Filled)'&&['Hole','Via'].includes(q.obj2Type)&&
    pour?.netName===t.to&&q.layerIds.includes(pour.layerId),'铺铜冲突未对应到目标网络');
  }
  used.add(e);
 }
 check(contact===1,'缺少唯一的同封装异网接触证据 '+t.label);
 return {used,rat:r};
}
function inspect(src,data,sch){
 const b=parseBoard(src),audit=packageEvidence(src,data,sch),{details:d,geo,status,scan,origin}=audit;
 const plots=plotCheck(b,data,geo,d),probes=viaProbeNets(b);
 check(probes&&d.embedded.length===b.features.filter(t=>t.kind==='FP_VIA').length,'封装过孔数量不符');
 const vias=hostVias(b,data,d,new Set(probes));
 const rec=records(b),{fields,refs}=displayFields(b.uuid,rec.index,geo.problems);
 const groups=[],changes=[],used=new Set(),air=new Set();
 const abs=p=>p.map((x,i)=>x+origin[i]);
 for(const v of d.embedded){
  const c=geo.components.find(c=>c.id===v.component);
  const site=d.focus.find(f=>f.label===v.land),pad=c.pads.find(t=>c.ref+'.'+t.num===v.land);
  const logical=scan.rows.find(t=>t.label===v.land);
  const fid=id('PAD_NET',v.component,v.local,v.local),record=rec.index.get(id('PAD_NET',fid));
  const at=abs(v.xy),feature=b.features.find(t=>t.kind==='FP_VIA'&&t.id===v.component+'/'+v.local);
  check(site&&site.component===c.id&&site.net&&b.nets.has(site.net)&&pad?.net===site.net&&logical?.ok&&
   logical.points.length===1&&logical.points[0].mapped&&same(logical.points[0].xy,abs(site.xy))&&
   logical.schematic===site.net&&logical.pcb===site.net&&logical.pages.length,'焊盘与原理图身份不符 '+v.land);
  check(feature&&feature.net===v.net&&b.nets.has(v.net)&&same(feature.a,at)&&feature.r*2===v.width&&
   record?.v.padNet===v.net&&(!refs.has(fid)||refs.get(fid)===c.id+v.local),'过孔复合标识或映射不符');
  let g=groups.find(t=>t.land===site.label);
  if(!g){
   g={ref:c.ref,land:site.label,net:site.net,pages:logical.pages,center:abs(site.xy),
    size:site.angle%180?[site.height,site.width]:[site.width,site.height],holes:[]};groups.push(g);
  }
  const t={component:c.id,local:v.local,label:c.ref+'.'+v.local,land:site.label,padId:pad.id,xy:at,
   from:v.net,to:site.net,hole:v.diameter,width:v.width,line:record.line,flagged:refs.delete(fid)};
  g.holes.push(t);
  if(t.from!==t.to){
   check(c.locked===false&&![1,12].some(k=>b.lockedLayers.has(k))&&!record.v.partitionId&&!record.v.attrsMap&&
    !record.v.padLen&&!record.v.propagationDelay,'过孔所在器件、层或属性受保护');
   const proof=proveShort(t,status,rec);
   for(const e of proof.used)used.add(e);
   air.add(proof.rat);changes.push(t);
  }
 }
 check(!refs.size,'未定位的封装引用');
 for(const g of groups)if(g.holes.some(t=>t.from!==t.to)){
  check(g.holes.filter(t=>t.from!==t.to).length===1&&g.holes.length>=3,'需要两个同焊盘同网过孔作证');
 }
 check(used.size===status.rows.length&&air.size===status.rats.length,'另有未解释的规则问题或飞线');
 const summary={format:geo.format.error,fields:fields.length,references:d.viaFindings,changes:changes.length,
  vias,embedded:d.embedded.length,drills:d.total,tracks:plots.tracks,flashes:plots.viaFlashes,pins:scan.summary.pins,
  pads:d.pads,ratlines:status.rats.length,drc:status.rows.length,probeRows:d.probeRows};
 return {b,audit,groups,changes,fields,summary};
}

// Insert a missing scalar before the final brace. For a mapping only
// replace the existing JSON token. No source row is removed or reordered.
export function packagePlan(src,data,sch,approval){
 const view=inspect(src,data,sch),{b,changes,fields}=view;
 const request={action:'package-links',sha256:b.digest,schematicHash:sch.digest,changes,fields};
 if(!approval)return {view,request};
 const chosen=approval.fields?.length?fields:[];
 check(eq(approval,{...request,fields:chosen})&&changes.length+chosen.length>0,'封装过孔或显示字段请求不符');
 const rows=b.rows.slice();
 for(const t of changes){
  const i=t.line-1,raw=rows[i],find='"padNet":'+JSON.stringify(t.from);
  check(raw.split(find).length===2,'过孔网络字段不唯一');
  rows[i]=raw.replace(find,()=>'"padNet":'+JSON.stringify(t.to));
 }
 for(const t of chosen){
  const i=t.line-1,l=rows[i],tail=l.lastIndexOf('}');
  check(tail>l.indexOf('||')&&l.slice(tail+1).trim()==='|','目标字段记录边界异常');
  rows[i]=l.slice(0,tail)+','+JSON.stringify(t.field)+':'+JSON.stringify(t.value)+l.slice(tail);
 }
 const candidate=rows.join('\n'),next=parseBoard(candidate);
 const expected=b.features.map(f=>{
  const t=changes.find(t=>f.kind==='FP_VIA'&&f.id===t.component+'/'+t.local);
  return t?{...f,net:t.to}:f;
 });
 check(eq(next.features,expected)&&eq(b.shapes,next.shapes)&&eq(b.nets,next.nets)&&eq(b.layers,next.layers)&&
  b.deleted===next.deleted,'意外修改了孔位、图元或网络');
 return {candidate,view,request:approval};
}
export function verifyPackage(src,data,sch,request,candidate,last,rebuilt){
 const plan=packagePlan(src,data,sch,request),old=plan.view.audit;
 check(plan.candidate===candidate,'过孔修正候选与请求不符');
 let final=candidate,poured;
 if(rebuilt){
  const {saved,raw,isolated}=rebuilt;
  const cache=isolatePours(candidate,saved,raw,true,true);
  check(cache.candidate===isolated,'重铺隔离结果不符');
  const {target,before,after}=raw.value;
  check(target.uuid===plan.view.b.uuid&&target.parentProjectUuid&&
   ![old.scan.project,last.pair.value.project].includes(target.parentProjectUuid),'重铺副本不独立');
  for(const state of [before,after]){
   const report=inspected({ok:true,value:{action:'inspect',target,before:state}},target);
   check(state.passed&&!report.rows.length&&!report.rats.length,'过孔修正后重铺检查未通过');
  }
  final=isolated;
  poured={changed:cache.report.changed,outlines:cache.report.outlines,hash:sha(final),drc:0,ratlines:0};
 }
 const after=checkLink(final,last,sch,old.scan,data);
 check(eq(noProject(data.pair.value.pcb),noProject(last.pair.value.pcb))&&
  eq(noProject(data.net.value.netlist),noProject(last.net.value.netlist)),'器件、引脚或规则变动');
 const review=reviewCopper(final,last,sch),{audit,b}=review;
 const {geo:a,details:d}=old,{geo:z,details:t}=audit;
 check(last.drc.value.before.passed&&!audit.status.rows.length&&!audit.status.rats.length,'仍有原生错误或飞线');
 const change=(component,local,net)=>request.changes.find(v=>v.component===component&&v.local===local)?.to??net;
 const expected=a.components.map(c=>({...c,map:c.map.map(m=>({...m,net:change(c.id,m.primitiveId,m.net)}))}));
 check(eq(expected,z.components)&&eq(a.lines,z.lines)&&eq(a.diskOnly,z.diskOnly),'过孔映射、焊盘或原有走线发生意外变化');
 const problems=a.problems.filter(q=>!request.fields.some(t=>t.line===q.fileLine&&q.field===t.field));
 check(eq(problems,z.problems)&&z.format.error===a.format.error-request.fields.length&&
  z.format.info===a.format.info&&z.format.warning===a.format.warning,'格式报告未按预期变化');
 check(eq({...d,format:z.format,embedded:d.embedded.map(v=>({...v,net:change(v.component,v.local,v.net)}))},t),
  '钻孔、曝光或焊盘接触关系有额外变化');
 const vias=hostVias(b,last,t,new Set(viaProbeNets(b)));
 const probe=q=>camFiles(q.cam,q.net.value.target).get('FlyingProbeTesting.json');
 compareProbe(probe(data),probe(last),[old.status.rats.length,0]);
 const files=Object.keys(a.files),changed=files.filter(k=>a.files[k]!==z.files[k]);
 check(eq(files.sort(),Object.keys(z.files).sort())&&eq(changed,request.changes.length?['FlyingProbeTesting.json']:[]),
  '制版文件出现飞线标记以外的变化');
 const verified={status:'HOLD',source:sha(src),candidate:sha(candidate),hash:b.digest,
  corrected:request.changes.map(t=>t.label),settings:request.fields.length,format:[a.format.error,z.format.error],
  references:t.viaFindings,embedded:t.embedded.length,drills:t.total,vias,layers:review.plots.layers,flashes:review.plots.viaFlashes,
  tracks:review.plots.tracks,diskOnly:z.diskOnly.length,pads:t.pads,pins:after.summary.pins,probeRows:t.probeRows,
  files:files.length,unchanged:files.length-changed.length,drc:[old.status.rows.length,0],ratlines:[old.status.rats.length,0],
  ...(poured?{poured}:{}),
  warning:'保留封装内过孔与原生引用提示。仍需复核封装库、孔盘工艺、回流和电气性能。'};
 return {verified,after,review};
}
export function packagePage(plan,verified){
 const {view:{summary,groups},request}=plan;
 const payload=JSON.stringify({summary,groups,request,verified}).replaceAll('<','\\u003c');
 return readFileSync(new URL('./package-links.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
