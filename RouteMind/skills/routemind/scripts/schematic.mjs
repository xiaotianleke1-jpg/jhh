import {isDeepStrictEqual as equal} from 'node:util';
import {readFileSync} from 'node:fs';
import {parseBoard,sha} from './copper.mjs';
import {nativeAudit,channelRepair} from './native.mjs';
import {inspected,formatData,netData} from './legacy.mjs';
import {camFiles,fileDigests} from './cam-files.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const sameTab=(a,b)=>['parentProjectUuid','uuid','documentType','tabId'].every(k=>a?.[k]&&a[k]===b?.[k]);
const withoutProject=({projectId,...rest})=>rest;
const numberSort=(a,b)=>a.localeCompare(b,'en',{numeric:true});
export function schematicCheck(src,data,sch){
 return scanSchematic(src,data,sch)
}
export function pinlessCheck(src,data,sch){
 check(data.pads?.ok&&sameTab(data.pads.value.target,data.net?.value?.target)&&
  Array.isArray(data.pads.value.components),'缺少同页原生器件清单')
 return scanSchematic(src,data,sch,data.pads.value.components)
}
function scanSchematic(src,data,sch,pinlessReview){
 const b=parseBoard(src),pair=data.pair?.value,target=data.net?.value?.target;
 check(sch&&sameTab(target,pair?.target)&&sameTab(target,data.drc?.value?.target),'缺少同一工程和图页的原理图与 PCB 双网表');
 const pcb=netData(b.uuid,data.net);
 inspected(data.drc,target);
 check(equal(pcb,pair.pcb),'切换图页前后 PCB 网表不一致');
 const active=sch.pages.filter(p=>!p.deleted);
 check(Array.isArray(pair.pages)&&pair.pages.length===active.length&&pair.pageCount===active.length&&
  pair.pages.every(p=>p.parent===sch.uuid)&&pair.pages.some(p=>p.uuid===pair.pageUuid)&&
  equal(pair.pages.map(p=>p.uuid).sort(),active.map(p=>p.uuid).sort()),'原理图页清单或父级不匹配');
 const audit=nativeAudit(src,data.pair,data.drc,pinlessReview),issues=[...audit.issues];
 const locations=new Map();
 for(const page of active)for(const p of page.parts){
  const part=pair.schematic.components[p.uid];
  if(!part||part.props.Designator!==p.ref)issues.push({kind:'SHEET_REF',ref:p.ref,uid:p.uid,page:page.name});
  if(!locations.has(p.uid))locations.set(p.uid,new Set());
  locations.get(p.uid).add(page.name);
 }
 const pads=Object.groupBy(b.features.filter(f=>f.kind==='PAD'&&f.componentId),p=>p.label);
 const rows=[],changed=new Set(audit.channels.map(c=>c.uid));
 for(const [uid,item] of Object.entries(pair.schematic.components)){
  const ref=item.props?.Designator,other=pcb.components[uid];
  if(!locations.has(uid))issues.push({kind:'MISSING_SHEET',uid,ref});
  const pages=[...(locations.get(uid)??[])].sort(numberSort);
  for(const num of new Set([...Object.keys(item.pinInfoMap??{}),...Object.keys(other?.pinInfoMap??{})])){
   const pin=item.pinInfoMap?.[num],end=other?.pinInfoMap?.[num];
   const label=ref+'.'+num;
   const points=(pads[label]??[]).map(p=>({xy:p.center,layer:p.layer,net:p.net,mapped:p.mapped}));
   const ok=pin&&end&&pin.number===num&&end.number===num&&typeof pin.net==='string'&&pin.net===end.net&&points.length&&
    points.every(p=>p.mapped&&p.net===pin.net);
   rows.push({ref,label,pages,name:pin?.name,schematic:pin?.net,pcb:end?.net,points,channel:changed.has(uid),ok:!!ok});
  }
 }
 rows.sort((a,b)=>numberSort(a.label,b.label));
 const summary={sha256:sch.digest,pages:audit.pageCount,components:audit.components,pins:audit.pins,
  pads:audit.physicalPads,nc:audit.nc,shared:audit.sharedNumbers,channels:audit.channels.length,issues:issues.length,
  pinErrors:rows.filter(r=>!r.ok).length};
 check(issues.length||rows.length===audit.pins&&rows.every(r=>r.ok),'图页索引与磁盘焊盘不一致');
 return {summary,rows,channels:audit.channels,issues,project:pair.project};
}
export function channelPlan(src,data,sch){
 const scan=schematicCheck(src,data,sch);
 check(!scan.issues.length&&!scan.summary.pinErrors,'器件、引脚或图页不一致，停止通道修正');
 const digest=sha(src);
 const {candidate,report}=channelRepair(src,data.pair,data.drc,digest);
 const request={action:'channels',sha256:digest,schematicHash:sch.digest};
 return {candidate,request,report};
}
export function checkLink(src,data,sch,before,original){
 const scan=schematicCheck(src,data,sch);
 check(scan.project!==before.project&&!scan.issues.length&&!scan.summary.pinErrors&&!scan.channels.length&&
  equal(withoutProject(data.pair.value.schematic),withoutProject(original.pair.value.schematic))&&
  equal(scan.rows,before.rows.map(r=>({...r,channel:false}))),'原理图、逻辑引脚、焊盘位置或工程身份复检失败');
 return scan;
}
// A missing geometric model is not evidence of a wrong net. Keep native
// coordinates separate from all geometry and authorization used by solvers.
export function pinReview(scan,data){
 const pads=new Map(),target=data?.net?.value?.target;
 if(scan.project&&target?.parentProjectUuid===scan.project&&data.pads?.ok&&
   sameTab(target,data.pads.value?.target)&&Array.isArray(data.pads.value.components)){
  for(const c of data.pads.value.components){
   const props=data.net.value.netlist?.components?.[c.uid]?.props;
   if(!c.uid||!c.ref||!c.id||props?.Designator!==c.ref||props?.['Unique ID']!==c.uid||!Array.isArray(c.pads))continue;
   for(const p of c.pads){
    if(!p.id||p.parent!==c.id||![1,2,12].includes(p.layer)||![p.x,p.y].every(Number.isFinite))continue;
    const label=c.ref+'.'+p.num;
    if(!pads.has(label))pads.set(label,[]);
    pads.get(label).push({xy:[p.x,p.y],layer:p.layer,net:p.net});
   }
  }
 }
 const counts={net:0,missing:0,model:0,copper:0,native:0};
 const rows=scan.rows.map(r=>{
  if(r.ok)return r;
  const kind=typeof r.schematic!=='string'||typeof r.pcb!=='string'?'missing':
   r.schematic!==r.pcb?'net':!r.points.length?'model':'copper';
  counts[kind]++;
  const evidence=pads.get(r.label);
  if(kind==='model'&&evidence?.length&&evidence.every(p=>p.net===r.pcb)){
   counts.native++;return {...r,kind,native:evidence};
  }
  return {...r,kind};
 });
 return {counts,rows};
}
export function schematicPage(scan,request,review=pinReview(scan)){
 const payload=JSON.stringify({...scan,request,review:review.counts,rows:review.rows}).replaceAll('<','\\u003c');
 return readFileSync(new URL('./schematic.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
// Only the existing Channel ID tokens may differ. Require a fresh native
// comparison and match every exported CAM stream after resolving apertures.
export function verifyChannels(src,data,sch,candidate,last){
 const before=schematicCheck(src,data,sch),plan=channelPlan(src,data,sch);
 check(plan.candidate===candidate,'候选与通道标识重算结果不同');
 const after=checkLink(candidate,last,sch,before,data);
 const target=last.net.value.target;
 const native=inspected(last.drc,target);
 check(!native.rows.length&&!native.rats.length&&last.drc.value.before.passed,'仍有 DRC 错误或飞线');
 const expected=structuredClone(withoutProject(data.pair.value.pcb));
 for(const c of before.channels)expected.components[c.uid].props['Channel ID']=c.to;
 check(equal(expected,withoutProject(last.pair.value.pcb)),'存在通道标识之外的网表变化');
 const x=captureGeometry(src,data,before.summary),y=captureGeometry(candidate,last,after.summary);
 for(const k of Object.keys(x))check(equal(x[k],y[k]),'通道修正后复核出现差异 '+k);
 return {after,verified:{status:'HOLD',source:sha(src),candidateSha256:sha(candidate),before:before.summary,after:after.summary,
  drc:[1,0],ratlines:[0,0],lines:x.lines.length,diskOnly:x.diskOnly,format:x.format,matchedFiles:Object.keys(x.files).length,
  warning:'仅修正通道标识。已核对原理图与 PCB 网表、焊盘、走线及制版文件，仍需确认格式提示和电气设计。'}};
}
export function captureGeometry(s,d,summary){
  const t=d.net.value.target;
  const get=key=>{
   check(d[key]?.ok===true&&sameTab(t,d[key].value?.target),'缺少同一图页的原生数据 '+key);
   return d[key].value;
  };
  const b=parseBoard(s),fmt=formatData(s,b,d.fmt);
  const lines=get('lines'),parts=get('pads').components;
  check(lines.source===b.digest&&Array.isArray(lines.shapes)&&lines.shapes.length===lines.ids.length&&
   new Set(lines.ids).size===lines.ids.length&&equal(lines.ids.toSorted(),lines.shapes.map(t=>t[0]).sort())&&
   lines.shapes.every(([id,n,l,x,y,X,Y,w,k])=>{
    const s=b.items.get(id);
    return s&&!s.via&&s.net===n&&l===s.layer&&s.r*2===w&&s.value.locked===k&&
     Math.hypot(x-s.a[0],y-s.a[1],X-s.b[0],Y-s.b[1])<1e-5;
   }),'原生走线记录不符');
  const ids=new Set(lines.ids),missing=b.shapes.filter(t=>!t.via&&!ids.has(t.id));
  check(missing.every(t=>Math.hypot(t.a[0]-t.b[0],t.a[1]-t.b[1])<.1),'存在未回读的非短线');
  check(parts.length===summary.components&&new Set(parts.map(t=>t.uid)).size===parts.length&&
   parts.reduce((n,c)=>n+c.pads.length,0)===summary.pads,'原生焊盘记录不完整');
  return {components:parts.toSorted((a,b)=>numberSort(a.id,b.id)),lines:lines.shapes.toSorted((a,b)=>numberSort(a[0],b[0])),
   diskOnly:missing.map(t=>t.id),format:fmt.counts,problems:fmt.problems.map(({offset,...v})=>v),files:fileDigests(camFiles(d.cam,t),true)};
}
