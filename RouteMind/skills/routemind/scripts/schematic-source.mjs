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
export function schematicSource(root,src){
 const dirs=entries(root).filter(e=>e.name.toLowerCase()==='sch');
 if(!dirs.length)return;
 check(dirs.length===1&&dirs[0].isDirectory(),'原理图目录重复或包含链接');
 const base=join(root,dirs[0].name),folders=entries(base);
 if(!folders.length)return;
 check(folders.length===1&&folders[0].isDirectory()&&safe(folders[0].name),'需要唯一且未链接的原理图目录');
 const folder=folders[0].name,path=join(base,folder);
 const files=entries(path).map(e=>{
  check(e.isFile()&&safe(e.name)&&/\.(ecfg|esch2)$/i.test(e.name),'原理图目录包含链接、子目录或未支持的文件');
  const bytes=readFileSync(join(path,e.name)),text=bytes.toString('utf8');
  check(Buffer.from(text).equals(bytes),'原理图需要 UTF-8 编码');
  return {name:e.name,text};
 });
 const configs=files.filter(f=>/\.ecfg$/i.test(f.name));
 check(configs.length===1&&files.length>1,'缺少唯一的原理图配置或图页');
 const sch=document(configs[0].text,'SCH'),pcb=document(src,'PCB');
 check(typeof sch.meta.board==='string'&&sch.meta.board&&sch.meta.board===pcb.meta.board,'原理图与 PCB 不属于同一块板');
 const pages=files.filter(f=>f!==configs[0]).map(f=>{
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
