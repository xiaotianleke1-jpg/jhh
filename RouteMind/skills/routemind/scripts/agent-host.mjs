import {readFileSync,writeFileSync,readdirSync,realpathSync,mkdirSync,statSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,extname,basename,join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {captureEvidence} from './terminal-capture.mjs';
import {parseBoard,sha} from './copper.mjs';
import {inspected} from './legacy.mjs';

const check=(v,m)=>{if(!v)throw Error(m)};
const read=p=>readFileSync(p,'utf8');
export const json=p=>JSON.parse(read(p).replace(/^\uFEFF/,''));
export const write=(p,s)=>writeFileSync(p,typeof s==='string'?s:JSON.stringify(s,null,2),{flag:'wx'});
const ext=p=>extname(p).toLowerCase();
function single(dir,suffix){
 const files=readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile()&&ext(e.name)===suffix);
 check(files.length===1,suffix==='.epcb2'?'请直接选择 pcb 目录下要分析的一个 .epcb2 文件':'需要唯一的 .eprj3 目录工程');
 return join(dir,files[0].name);
}
export function project(input){
 let file=realpathSync(input);
 if(statSync(file).isDirectory())file=single(file,'.eprj3');
 check(['.eprj3','.epcb2'].includes(ext(file)),'请选择目录工程 .eprj3 或其中的 .epcb2');
 const direct=ext(file)==='.epcb2';
 const board=direct?file:single(join(dirname(file),'pcb'),'.epcb2');
 check(basename(dirname(board)).toLowerCase()==='pcb','请使用目录工程内的 pcb 文件夹');
 const manifest=direct?single(dirname(dirname(board)),'.eprj3'):file;
 check(dirname(dirname(realpathSync(board)))===dirname(realpathSync(manifest)),'工程和板图路径不匹配');
 const meta=read(manifest),src=read(board);
 check(JSON.parse(meta.replace(/^\uFEFF/,'')).format==='folder','仅支持 folder 格式目录工程');
 const b=parseBoard(src);
 check(sha(readFileSync(board))===b.digest,'不支持该板图编码');
 return {src,meta,b,name:basename(board),unchanged(){
  check(sha(readFileSync(board))===b.digest&&read(manifest)===meta,'原始文件已变化，请重新检查');
 }};
}
export function workspace(out){
 if(out)mkdirSync(resolve(out));
 const root=realpathSync(out||mkdtempSync(join(tmpdir(),'jhh-')));
 write(join(root,'.gitignore'),'*\n');
 return root;
}
export function inspectCopy(root,meta,src,nets,run=execFileSync,cam=true){
 return sessionCopy(root,meta,src,nets,run,cam,false);
}
export function repourCopy(root,meta,src,run=execFileSync){
 return sessionCopy(root,meta,src,undefined,run,false,true);
}
function sessionCopy(root,meta,src,nets,run,cam,repour){
 const b=parseBoard(src);
 mkdirSync(root);
 const dir=realpathSync(root),folder=join(dir,'pcb'),file=join(folder,'PCB.epcb2'),path=join(dir,'Review.eprj3');
 mkdirSync(folder);write(path,meta);write(file,src);
 const cli=(...args)=>{
  const raw=run('lceda-pro',args,{encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,timeout:repour?580000:300000});
  const r=JSON.parse(raw);
  check(r.ok===true,r.error?.message||'嘉立创 CLI 不可用');
  return r.value;
 };
 const matching=()=>cli('session','list').filter(s=>s.status==='alive'&&typeof s.path==='string'&&resolve(s.path)===path);
 const owned=id=>{
  const sessions=matching(),s=sessions[0];
  check(sessions.length===1&&s.headless===true&&s.mode==='OFFLINE'&&s.origin==='cli'&&
   /^[a-z0-9-]+$/i.test(s.sessionId)&&(!id||id===s.sessionId),'未能确认独立离线会话，停止操作');
  return s.sessionId;
 };
 check(!matching().length,'副本已打开');
 const opened=cli('open','--headless','--mode','offline','--path',path);
 const id=owned(opened?.sessionId??(typeof opened==='string'?opened:undefined));
 let capture;
 try{
  const activate=fileURLToPath(new URL('./native-activate.js.txt',import.meta.url));
  let tab;
  for(let i=0;i<12;i++){
   if(i){Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,3500);owned(id)}
   tab=cli('invoke','--session',id,'--code-file',activate,'--args',JSON.stringify({uuid:b.uuid}),'--timeout','260000');
   if(!tab?.loading)break;
  }
  check(!tab?.loading,'工程未就绪');
  check(tab?.uuid===b.uuid&&tab.documentType===3&&tab.tabId&&tab.parentProjectUuid,'未能激活指定板图');
  if(repour){
   const request=JSON.stringify({action:'repour-copy',confirmCopy:true,uuid:tab.uuid,tab:tab.tabId,project:tab.parentProjectUuid});
   const invoke=script=>{
    owned(id);
    const code=fileURLToPath(new URL('./'+script+'.js.txt',import.meta.url));
    return cli('invoke','--session',id,'--code-file',code,'--args',request,'--timeout','540000');
   };
   check(read(file)===src,'重铺前板图有变化');
   const v=invoke('native-check');
   check(v?.action==='repour-copy'&&v.target?.tabId===tab.tabId&&v.target.uuid===tab.uuid&&
    v.target.parentProjectUuid===tab.parentProjectUuid&&v.pours?.outlines>0&&v.pours.rebuilt===v.pours.outlines,'重铺会话或轮廓数不符');
   for(const before of [v.before,v.after]){
    const stage=inspected({ok:true,value:{action:'inspect',target:v.target,before}},tab);
    check(!stage.rats.length,'重铺前后仍有飞线');
   }
   check(invoke('native-save-copy')===true,'重铺副本保存失败');
   capture={ok:true,value:v};
  }else{
   capture=captureEvidence(id,file,join(dir,'host'),run,nets,cam,true);
   inspected(capture.data.drc,tab);
   check(capture.src===src,'打开后副本已变化');
  }
 }finally{
  owned(id);
  cli('session','close','--session',id,'--destroy');
 }
 if(repour){
  const saved=read(file);
  check(saved!==src&&parseBoard(saved).uuid===b.uuid,'重铺副本未落盘或板图改变');
  return {saved,raw:capture};
 }
 check(read(file)===src,'关闭会话后板图发生变化');
 return {data:capture.data,missing:capture.missing};
}
