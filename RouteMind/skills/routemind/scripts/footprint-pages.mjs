// Keep edited pad definitions consistent in every local schematic copy.
// Do not touch the cloud library, device bindings or symbol drawings.
import {isDeepStrictEqual as eq} from 'node:util';
import {sha} from './copper.mjs';

const check=(v,m)=>{if(!v)throw Error(m)};
const key=(...a)=>JSON.stringify(a);
const sorted=rows=>rows.map(r=>JSON.stringify(r)).sort();
export function libraryRows(lines,ids){
 const result=new Map();
 let doc;
 for(const [i,line] of lines.entries()){
  const j=line.indexOf('||');
  if(j<0)continue;
  const type=JSON.parse(line.slice(0,j));
  if(type.type!=='DOCHEAD'&&(!doc||!['PAD','FILL','PAD_NET'].includes(type.type)))continue;
  const body=line.slice(j+2).trim().replace(/\|$/,'');
  if(!body)continue;
  const v=JSON.parse(body);
  if(type.type==='DOCHEAD'){
   doc=undefined;
   if(!ids.has(v.uuid))continue;
   check(!result.has(v.uuid)&&['PCB','FOOTPRINT'].includes(v.docType),'封装文档重复或类型异常');
   doc=new Map();result.set(v.uuid,doc);continue;
  }
  const id=key(type.type,type.id);
  check(!doc.has(id),'封装记录重复');
  doc.set(id,{h:type,v,i});
 }
 return result;
}
export const row=(index,type,id)=>index?.get(key(type,id));
export function put(lines,t,h,v){
 check(!lines[t.i].endsWith('\r')&&lines[t.i].endsWith('|'),'该封装记录的行尾不支持');
 lines[t.i]=JSON.stringify(h)+'||'+JSON.stringify(v)+'|';
}
export function mirrorDefinitions(sch,edits){
 const ids=new Set(edits.map(t=>t.fp)),pages=[],used=new Set();
 check(ids.size&&ids.size===edits.length,'共用封装修订范围无效');
 const files=sch.files.map(file=>{
  if(![...ids].some(id=>file.text.includes(id)))return file;
  const lines=file.text.split('\n'),local=libraryRows(lines,ids);
  const page=sch.pages.find(p=>p.name===file.name);
  for(const {fp,refs,changes} of edits){
   const doc=local.get(fp);
   if(!doc){
    check(!page?.parts.some(p=>refs.includes(p.ref)),'图页缺少器件对应封装');
    continue;
   }
   check(page&&!page.deleted&&page.parts.some(p=>refs.includes(p.ref)),'图页存在其他未确认的封装副本');
   used.add(fp);
   for(const {old,next} of changes){
    const t=row(doc,old.h.type,old.h.id);
    check(t&&!t.v.locked&&eq(t.v,old.v),'图页与 PCB 原始封装不一致或被锁定');
    put(lines,t,t.h,next);
   }
  }
  if(!local.size)return file;
  pages.push(page.uuid);
  return {...file,text:lines.join('\n')};
 });
 for(const {fp,refs} of edits){
  check(used.has(fp)&&refs.every(ref=>{
   const locations=sch.pages.filter(p=>!p.deleted&&p.parts.some(t=>t.ref===ref));
   return locations.length&&locations.every(p=>pages.includes(p.uuid)&&
    sch.files.find(t=>t.name===p.name).text.includes(fp));
  }),'并非所有共用图页都能同步同一封装');
 }
 const digest=sha(JSON.stringify([sch.folder,files.map(f=>[f.name,sha(f.text)])]));
 return {next:{...sch,files,digest,checkPins:true},pages};
}
export function headerMirror(sch,plan){
 const {preview:{fp,items,local},inspection:{proof:{state:{b}}},candidate}=plan;
 const defs=rows=>libraryRows(rows,new Set([fp])).get(fp);
 const old=defs(b.rows),after=defs(candidate.split('\n')),changes=[];
 check(old.size===after.size,'排针封装图元数量变化');
 for(const [id,t] of old){
  const n=after.get(id);
  check(n&&eq(t.h,n.h),'排针封装图元标识变化');
  if(!eq(t.v,n.v))changes.push({old:t,next:n.v});
 }
 check(changes.length===2&&changes.some(({old:t,next})=>t.h.type==='PAD'&&t.h.id===local&&t.v.num==='9'&&next.num==='2')&&
  changes.some(({old:t})=>t.h.type==='FILL'&&t.v.layerId===50),'须配对修改排针焊盘和焊接标记');
 const {next,pages}=mirrorDefinitions(sch,[{fp,refs:items.map(t=>t.ref),changes}]);
 return {next,pages,approval:{digest:next.digest,pages}};
}
// CHECKFLOATPIN primitives are paginated in batches of 30. Compare every
// occurrence with its metadata, irrespective of chunk boundaries.
function electrical(rows){
 check(Array.isArray(rows),'缺少原生原理图检查');
 const marks=[],others=[];
 let mismatches=0;
 for(const v of rows){
  check(Array.isArray(v.primitives)&&v.rule,'原理图原生检查记录不完整');
  if(eq(v,{type:'error',rule:'PIN2PAD',primitives:[]})){mismatches++;continue}
  check(v.type==='warn','原理图存在其他错误');
  if(v.rule==='CHECKFLOATPIN'&&v.primitives.length){
   const {primitives,...meta}=v;
   for(const p of primitives)marks.push([meta,p]);
  }else others.push(v);
 }
 return {mismatches,warnings:rows.length-mismatches,marks:sorted(marks),others:sorted(others)};
}
export function compareElectrical(before,after,maxDrop){
 const a=electrical(before),z=electrical(after);
 check(eq(a.marks,z.marks)&&eq(a.others,z.others)&&a.warnings===z.warnings&&
  a.mismatches>=z.mismatches&&a.mismatches-z.mismatches<=maxDrop,
  '新增或遗漏原理图检查记录，或浮空引脚对象发生变化');
 return {errors:[a.mismatches,z.mismatches],warnings:a.warnings,floating:a.marks.length};
}
export function compareFormats(before,after,sch,next,pages){
 const records=(r,doc,uuid)=>{
  const f=doc.files.find(t=>t.name===doc.pages.find(p=>p.uuid===uuid&&!p.deleted)?.name);
  const v=r[uuid],m=v?.summary;
  check(f&&v?.hash===sha(f.text)&&v.bytes===Buffer.byteLength(f.text)&&Array.isArray(v.problems)&&
   v.problems.length===m.error+m.warning+m.info&&['error','warning','info'].every(k=>
    v.problems.filter(t=>t.severity===k).length===m[k]),'图页格式检查和目标文件不对应');
  return sorted(v.problems.map(({offset,...t})=>t));
 };
 let existing=0;
 for(const id of pages){
  check(eq(records(before,sch,id),records(after,next,id)),'原理图封装更新后格式诊断发生变化');
  existing+=before[id].summary.error;
 }
 return {pages:pages.length,existing};
}
export function checkMirrorDisk(sch,trial){
 check(eq(sch.files,trial.files)&&trial.digest===sch.digest&&eq(sch.pages,trial.pages)&&
  sch.uuid===trial.uuid&&sch.folder===trial.folder,'重开后的图纸与封装候选不一致');
}
