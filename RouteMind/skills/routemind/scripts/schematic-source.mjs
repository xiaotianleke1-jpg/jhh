// Preserve the schematic folder byte for byte. Never follow a linked project tree.
import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,basename} from 'node:path';
import {sha} from './copper.mjs';
const check=(c,m)=>{if(!c)throw Error(m)};
const entries=path=>readdirSync(path,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
const safe=name=>name&&name===basename(name)&&!['..','.'].includes(name)&&!/[\\/:]/.test(name);
function document(text,kind){
 let active=false,uuid,meta,deleted=false;
 const attrs=new Map(),ids=new Set();
 for(const line of text.replace(/^\uFEFF/,'').split('\n')){
  if(!line.trim())continue;
  const sep=line.indexOf('||');
  check(sep>0,'无法识别图页记录');
  const h=JSON.parse(line.slice(0,sep));
  if(!active&&h.type!=='DOCHEAD')continue;
  const body=line.slice(sep+2).trim().replace(/\|$/,'');
  if(!body)continue;
  if(h.type==='DOCHEAD'){
   const v=JSON.parse(body);
   active=v.docType===kind;
   if(active){
    check(!uuid&&typeof v.uuid==='string'&&v.uuid,'缺失或重复的文档标识');
    uuid=v.uuid;
   }
  }else if(h.type==='META'){
   check(!meta,'文档内存在多个 META');
   meta=JSON.parse(body);
  }else if(kind==='SCH_PAGE'){
   if(h.type==='DELETE_DOC'&&JSON.parse(body).isDelete===true)deleted=true;
   if(h.type==='COMPONENT')ids.add(h.id);
   if(h.type==='ATTR'){
    const a=JSON.parse(body);
    if(!['Unique ID','Designator','Convert to PCB','Add into BOM'].includes(a.key))continue;
    const o=attrs.get(a.parentId)??{};
    if(['Convert to PCB','Add into BOM'].includes(a.key)){
     // A repeated or contradictory flag never authorizes exclusion. This
     // annotation only explains a finding. Keep the part in every audit.
     o[a.key]=Object.hasOwn(o,a.key)?null:a.value;
     attrs.set(a.parentId,o);continue;
    }
    // Some legacy sheets repeat the same non-empty UID on a component.
    // Never use attribute ordering to resolve a conflicting identity.
    check(!Object.hasOwn(o,a.key)||a.key==='Unique ID'&&typeof a.value==='string'&&
     a.value.trim()&&o[a.key]===a.value,'图页内存在重复器件属性');
    o[a.key]=a.value;attrs.set(a.parentId,o);
   }
  }
 }
 check(uuid&&meta,'缺少 '+kind+' 文档或 META');
 const parts=[];
 for(const id of ids){
  const p=attrs.get(id);
  if(p?.['Unique ID'])parts.push({uid:p['Unique ID'],ref:p.Designator,
   ...(p['Convert to PCB']==='no'&&p['Add into BOM']==='no'?{excluded:true}:{})});
 }
 return {uuid,meta,parts,deleted};
}
function readText(path,name){
 const bytes=readFileSync(join(path,name)),text=bytes.toString('utf8');
 check(Buffer.from(text).equals(bytes),'原理图需要 UTF-8 编码');
 return {name,text};
}
// Resolve by the EDA board id, never by directory order, display name or
// page count. A simulation also has an .ecfg and may have .esch2 files.
function binding(base,entry){
 const folder=entry.name,path=join(base,folder);
 check(entry.isDirectory()&&safe(folder),'原理图目录包含链接或无效路径');
 const entriesHere=entries(path);
 check(entriesHere.every(e=>e.isFile()&&safe(e.name)),'原理图目录包含链接或子目录');
 const configs=entriesHere.filter(e=>/\.ecfg$/i.test(e.name));
 check(configs.length===1,'缺少唯一的原理图配置 '+folder);
 const config=readText(path,configs[0].name);
 const heads=config.text.replace(/^\uFEFF/,'').split('\n').filter(line=>line.trim()).flatMap(line=>{
  const sep=line.indexOf('||');
  check(sep>0,'无法识别原理图配置 '+folder);
  return JSON.parse(line.slice(0,sep)).type==='DOCHEAD'?[JSON.parse(line.slice(sep+2).trim().replace(/\|$/,''))]:[];
 });
 check(heads.length===1&&['SCH','SIMULATION_SCH'].includes(heads[0].docType),'配置缺少唯一且可识别的图纸类型 '+folder);
 if(heads[0].docType==='SIMULATION_SCH')return;
 const sch=document(config.text,'SCH');
 return {folder,path,config,sch,entriesHere};
}
export function schematicSource(root,src){
 const dirs=entries(root).filter(e=>e.name.toLowerCase()==='sch');
 if(!dirs.length)return;
 check(dirs.length===1&&dirs[0].isDirectory(),'原理图目录重复或包含链接');
 const base=join(root,dirs[0].name),folders=entries(base);
 if(!folders.length)return;
 const id=document(src,'PCB').meta.board;
 check(typeof id==='string'&&id.trim(),'此 PCB 未绑定原理图，无法核实同一块板，请选择已关联的 .epcb2');
 const choices=folders.map(e=>binding(base,e)).filter(Boolean);
 const matches=choices.filter(t=>t.sch.meta.board===id);
 check(matches.length,'原理图与 PCB 不属于同一块板');
 check(matches.length===1,'同一块板关联多份原理图，请先核对工程绑定');
 const [{folder,path,config,sch,entriesHere}]=matches;
 check(choices.filter(t=>t.sch.uuid===sch.uuid).length===1,'原理图标识重复');
 check(entriesHere.length>1,'缺少原理图图页');
 const files=entriesHere.map(e=>{
  if(e.name===config.name)return config;
  check(/\.esch2$/i.test(e.name),'原理图目录包含未支持的文件');
  return readText(path,e.name);
 });
 const pages=files.filter(f=>f!==config).map(f=>{
  const {uuid,meta,parts,deleted}=document(f.text,'SCH_PAGE');
  check(meta.schematic===sch.uuid,'图页不属于当前原理图');
  return {uuid,name:f.name,title:meta.title,parts,...(deleted?{deleted:true}:{})};
 });
 check(new Set(pages.map(p=>p.uuid)).size===pages.length,'图页标识重复');
 const digest=sha(JSON.stringify([folder,files.map(f=>[f.name,sha(f.text)])]));
 return {folder,files,pages,uuid:sch.uuid,digest};
}
export function copySchematic(dir,sch){
 if(!sch)return;
 check(safe(sch.folder)&&sch.files.every(f=>safe(f.name)&&/\.(ecfg|esch2)$/i.test(f.name)),'图页路径不合法');
 const target=join(dir,'sch',sch.folder);
 mkdirSync(target,{recursive:true});
 for(const f of sch.files)writeFileSync(join(target,f.name),f.text,{flag:'wx'});
}
