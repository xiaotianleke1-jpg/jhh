import {readFileSync,writeFileSync,readdirSync,realpathSync,mkdirSync,statSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,extname,basename,join,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {captureEvidence} from './terminal-capture.mjs';
import {parseBoard,sha} from './copper.mjs';
import {inspected} from './legacy.mjs';
import {sameInnerControl,sameOpenArray} from './pair-pours.mjs';
import {schematicSource,copySchematic} from './schematic-source.mjs';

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
 const root=dirname(manifest),schematic=schematicSource(root,src);
 return {src,meta,b,schematic,name:basename(board),unchanged(){
  check(sha(readFileSync(board))===b.digest&&read(manifest)===meta,'原始文件已变化，请重新检查');
  check(schematicSource(root,src)?.digest===schematic?.digest,'原理图已变化，请重新检查');
 }};
}
// A local installation can name an absolute directory. In a portable
// package only the literal ./runs is relative, always to the config.
// An explicit --out always takes precedence.
export function outputBase(config=new URL('../../../.jhh-output.local',import.meta.url)){
 let base;
 try{base=read(config).trim()}catch(e){if(e.code==='ENOENT')return tmpdir();throw e}
 if(base==='./runs')base=fileURLToPath(new URL('./runs',config));
 check(isAbsolute(base)&&statSync(base).isDirectory(),'请检查 .jhh-output.local 中的输出目录');
 return base;
}
export function workspace(out){
 if(out)mkdirSync(resolve(out));
 const root=realpathSync(out||mkdtempSync(join(outputBase(),'jhh-')));
 write(join(root,'.gitignore'),'*\n');
 return root;
}
export function inspectCopy(root,meta,src,nets,run=execFileSync,cam=true,sch){
 return sessionCopy(root,meta,src,nets,run,cam,false,sch);
}
// Only these two synthetic fixtures may start with disconnected supply vias.
// Rebuilding must close every ratline before saving the isolated copy.
export function pourD10Copy(root,meta,src,run=execFileSync){
 const board=parseBoard(src)
 const name=JSON.parse(meta).name
 const {POUR,POURED,COMPONENT,VIA,PAD_NET}=board.inventory
 const p=name==='jhh-D10P'&&COMPONENT===38&&VIA===254&&PAD_NET===492
 const q=name==='jhh-D10Q'&&COMPONENT===40&&VIA===260&&PAD_NET===496&&
  board.nets.has('DDR_VTP')&&board.nets.has('DRAM_ZQ')
 check(POUR===4&&!POURED&&(p||q)&&board.nets.has('VDDS_DDR')&&board.nets.has('GND'),'非 D10P 或 D10Q 独立样板')
 return sessionCopy(root,meta,src,undefined,run,false,true,undefined,undefined,{d10:true})
}
export function repourCopy(root,meta,src,run=execFileSync,sch){
 return sessionCopy(root,meta,src,undefined,run,false,true,sch);
}
export function routeBlankCopy(root,meta,src,nets,sch,log=()=>{},run=execFileSync,priority=[],guide=[]){
 const b=parseBoard(src);
 const seed=b.shapes.map(t=>[t.id,t.net,!!t.via]);
 check(Array.isArray(guide)&&(!guide.length?!seed.length:guide.length===2&&new Set(guide).size===2&&
  seed.length<=60&&guide.every(n=>!nets?.includes(n)&&seed.filter(t=>t[1]===n&&t[2]).length===2)&&
  seed.every(t=>guide.includes(t[1]))),'引导线与布线清单不一致，仅支持未布线的原始工程');
 check(sch&&nets?.length&&nets.every(n=>n.trim()&&b.nets.has(n))&&new Set(nets).size===nets.length&&
  (b.inventory.LINE??0)+(b.inventory.VIA??0)===seed.length&&!b.inventory.ARC,'自动布线需要未布线的离线板图及明确的网络清单');
 return sessionCopy(root,meta,src,nets,run,false,false,sch,{log,priority,seed});
}
export function repourOpenArray(root,meta,src,rats,sch,run=execFileSync){
 check(sameOpenArray(rats,rats),'阵列对照缺少完整飞线');
 return sessionCopy(root,meta,src,undefined,run,false,true,sch,undefined,{array:rats});
}
// Matrix trunks and drive pins share the same nets. Keep the complete ID
// list inside the owned CLI session (it can exceed Windows argv limits).
export function routeMatrixCopy(root,meta,src,nets,sch,log=()=>{},run=execFileSync,priority=[]){
 const b=parseBoard(src),lines=b.inventory.LINE,vias=b.inventory.VIA
 check(sch&&lines>0&&vias>0&&lines+vias===b.shapes.length&&lines+vias<=10000&&!b.inventory.ARC&&
  !b.inventory.POURED&&b.inventory.POUR&&nets.length<=320&&nets.length===new Set(nets).size&&
  nets.every(n=>n.trim()&&b.nets.has(n))&&b.shapes.every(t=>nets.includes(t.net)&&t.value.locked===true)&&
  [...b.nets.keys()].every(n=>!n||nets.includes(n)),'整板引导线或网络范围不匹配')
 return sessionCopy(root,meta,src,nets,run,false,false,sch,{log,priority,seed:[],matrix:{lines,vias}})
}
export function repourOpenByte(root,meta,src,rats,sch,run=execFileSync,byGroup){
 check(sameInnerControl(rats,rats,byGroup),'对照组需要完整的原始飞线及固定端点');
 return sessionCopy(root,meta,src,undefined,run,false,true,sch,undefined,{rats,byGroup});
}
function sessionCopy(root,meta,src,nets,run,cam,repour,sch,blank,control){
 const b=parseBoard(src);
 mkdirSync(root);
 const dir=realpathSync(root),folder=join(dir,'pcb'),file=join(folder,'PCB.epcb2'),path=join(dir,'Review.eprj3');
 mkdirSync(folder);write(path,meta);write(file,src);
 copySchematic(dir,sch);
 const checkPages=()=>check(schematicSource(dir,src)?.digest===sch?.digest,'副本原理图发生变化');
 checkPages();
 const timeout=b.shapes.length>20000?850000:repour?540000:260000;
 const cli=(...args)=>{
  const raw=run('lceda-pro',args,{encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,timeout:timeout+40000});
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
   tab=cli('invoke','--session',id,'--code-file',activate,'--args',JSON.stringify({uuid:b.uuid}),'--timeout',String(timeout));
   if(!tab?.loading)break;
  }
  check(!tab?.loading,'工程未就绪');
  check(tab?.uuid===b.uuid&&tab.documentType===3&&tab.tabId&&tab.parentProjectUuid,'未能激活指定板图');
  if(blank){
   const code=fileURLToPath(new URL('./native-blank-job.js.txt',import.meta.url));
   const call=(action,details)=>{
    owned(id);
    const args={action,confirmCopy:true,uuid:tab.uuid,tab:tab.tabId,project:tab.parentProjectUuid,...details};
    return cli('invoke','--session',id,'--code-file',code,'--args',JSON.stringify(args),'--timeout',String(timeout));
   };
   check(read(file)===src,'布线前板图有变化');
   const skip=[...b.nets.keys()].filter(n=>n&&!nets.includes(n));
   const {priority,seed,matrix}=blank;
   const job=call('start',{nets,skip,priority,seed,matrix});
   check(typeof job?.jobId==='string'&&job.jobId,'未获得布线作业编号');
   const {jobId}=job;
   write(join(dir,'job.json'),{jobId,target:tab,nets,priority,matrix,...(seed.length?{seed}:{})});
   blank.log('已提交自动布线作业 '+jobId);
   let previous,failures=0;
   for(;;){
    let state;
    try{state=call('status',{jobId});failures=0}
    catch(e){if(++failures>=3)throw e;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2500);continue}
    check(state?.jobId===jobId&&['queued','running','completed'].includes(state.state),
     '布线未完成 '+(state?.error?.message??state?.state??'作业异常'));
    if(state.state==='completed')break;
    if(previous!==state.progress)blank.log('自动布线 '+state.progress+'%');
    previous=state.progress;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2500);
   }
   const result=call('save',{jobId,nets,priority,seed,matrix});
   check(result?.state?.jobId===jobId&&result.state.state==='completed'&&!result.state.partial&&
    !result.state.error&&Number.isInteger(result.size)&&result.size>0,'没有可验证的布线结果');
   capture={target:tab,...result};
  }else if(repour){
   const request=JSON.stringify({action:'repour-copy',confirmCopy:true,uuid:tab.uuid,tab:tab.tabId,project:tab.parentProjectUuid});
   const invoke=script=>{
    owned(id);
    const code=fileURLToPath(new URL('./'+script+'.js.txt',import.meta.url));
    return cli('invoke','--session',id,'--code-file',code,'--args',request,'--timeout',String(timeout));
   };
   check(read(file)===src,'重铺前板图有变化');
   const v=invoke('native-check');
   check(v?.action==='repour-copy'&&v.target?.tabId===tab.tabId&&v.target.uuid===tab.uuid&&
    v.target.parentProjectUuid===tab.parentProjectUuid&&v.pours?.outlines>0&&v.pours.rebuilt===v.pours.outlines,'重铺会话或轮廓数不符');
   for(const before of [v.before,v.after]){
    const stage=inspected({ok:true,value:{action:'inspect',target:v.target,before}},tab);
    if(control?.d10){
     check(v.pours.rebuilt===4&&(before===v.before?stage.rats.every(t=>['VDDS_DDR','GND'].includes(t.net)):!stage.rats.length),
      'D10P 铺铜前存在信号飞线或重铺后仍有飞线 '+stage.rats.length+' '+stage.rats.slice(0,5).map(t=>t.net))
    }else if(control)check(control.array?sameOpenArray(stage.rats,control.array):sameInnerControl(stage.rats,control.rats,control.byGroup),'未布对照组的飞线改变');
    else if(stage.rats.length){
     const r=stage.rats[0],at=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)?[p.x,p.y].join(', '):'?';
     throw Error((before===v.before?'重铺前':'重铺后')+'仍有 '+stage.rats.length+' 条飞线 · '+r.net+
      ' ('+at(r.start)+') → ('+at(r.end)+') mil，请检查该网络的回流与铜区');
    }
   }
   check(invoke('native-save-copy')===true,'重铺副本保存失败');
   capture={ok:true,value:v};
  }else{
   capture=captureEvidence(id,file,join(dir,'host'),run,nets,cam,true);
   const review=inspected(capture.data.drc,tab);
   if(sch){
    const code=fileURLToPath(new URL('./native-netlists.js.txt',import.meta.url));
    const auditId=sch.auditPage??sch.groundPage;
    const ground=auditId&&sch.pages.find(p=>!p.deleted&&p.uuid===auditId);
    const pageUuid=(ground||sch.pages.find(p=>!p.deleted&&p.parts.length)||sch.pages.find(p=>!p.deleted))?.uuid;
    check(pageUuid,'没有可读取的原理图页');
    const request={pageUuid,project:tab.parentProjectUuid,pcbUuid:b.uuid,ascii:true};
    if(sch.compareNets||!review.rats.length&&review.rows.some(t=>t.errorObjType==='Netlist Error'))request.compare=sch.uuid;
    if(sch.checkPins)request.checkSheet=true;
    if(ground){
     const page=sch.files.find(f=>f.name===ground.name);
     check(page,'缺少安装孔图页');
     request.checkSheet=true;
     const doc=join(dir,'sch',sch.folder,page.name);
     try{
      const format=cli('format','validate','--file',doc,'--max-problems','12000');
      capture.data.sheet={pageUuid,hash:sha(page.text),project:request.project,format};
     }catch(e){capture.missing.sheet=e.message.slice(0,240)}
    }
    owned(id);checkPages();
    try{
     const value=cli('invoke','--session',id,'--code-file',code,'--args',JSON.stringify(request),'--timeout',String(timeout));
     check(typeof value?.ascii==='string'&&!/[^\x20-\x7e]/.test(value.ascii),'双网表传输不完整');
     capture.data.pair={ok:true,value:JSON.parse(value.ascii)};
    }catch(e){capture.missing.pair=e.message.slice(0,240)}
   }
   check(capture.src===src,'打开后副本已变化');
  }
 }finally{
  owned(id);
  cli('session','close','--session',id,'--destroy');
 }
 checkPages();
 if(blank){
  const saved=read(file),board=parseBoard(saved);
  check(board.uuid===b.uuid&&board.inventory.LINE===capture.size,'自动布线结果未完整落盘');
  return {saved,raw:capture};
 }
 if(repour){
  const saved=read(file);
  check(saved!==src&&parseBoard(saved).uuid===b.uuid,'重铺副本未落盘或板图改变');
  return {saved,raw:capture};
 }
 check(read(file)===src,'关闭会话后板图发生变化');
 return {data:capture.data,missing:capture.missing};
}

export function inspectLibraryPages(root,sch,pages,run=execFileSync){
 const disk=schematicSource(root,read(join(root,'pcb','PCB.epcb2')));
 check(disk?.digest===sch.digest,'图纸内容在检查前发生变化');
 const reports={};
 for(const uuid of pages){
  const page=disk.pages.find(p=>p.uuid===uuid&&!p.deleted);
  check(page&&!Object.hasOwn(reports,uuid),'无效或重复的图页');
  const path=join(root,'sch',disk.folder,page.name),hash=sha(read(path));
  const result=JSON.parse(run('lceda-pro',['format','validate','--file',path,'--max-problems','12000'],
   {encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,timeout:120000}));
  const v=result.value;
  check(result.ok&&v.docs.filter(t=>t.uuid===uuid&&t.docType==='SCH_PAGE').length===1&&sha(read(path))===hash,
   '图页检查与当前文件不符');
  reports[uuid]={hash,bytes:v.input.bytes,summary:v.summary,problems:v.problems};
 }
 return reports;
}
