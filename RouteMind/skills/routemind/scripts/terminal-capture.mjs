// Read-only. The user or calling agent must activate the PCB in an isolated
// headless offline project before capture. Never open, save or close sessions.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,realpathSync} from 'node:fs';
import {resolve,dirname,extname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseBoard,sha} from './copper.mjs';
import {deepStack,verifyNativeStack} from './layer-stack.mjs';
import {camAudit} from './cam.mjs';
import {nativeBus} from './bus.mjs';
import {terminalScan} from './terminals.mjs';
import {readArchive} from './cam-files.mjs';

const check=(ok,msg)=>{if(!ok)throw Error(msg)};
export function collectArchive(first,more){
  if(first?.value?.next===undefined)return first;
  const {target,size}=first.value,parts=[];
  check(Number.isSafeInteger(size)&&size>0&&size<=64*1024*1024,'制版包分段总长异常');
  let offset=0,reply=first;
  while(offset<size){
    const v=reply?.value,end=Math.min(offset+3*1024*1024,size);
    check(reply?.ok===true&&v?.size===size&&v.offset===offset&&
      ['uuid','tabId','parentProjectUuid','documentType'].every(k=>target?.[k]&&v.target?.[k]===target[k])&&
      v.next===(end<size?end:undefined)&&typeof v.archive==='string'&&
      v.archive.length===4*Math.ceil((end-offset)/3)&&Buffer.from(v.archive,'base64').length===end-offset,
      '制版包分段缺失或会话变化');
    parts.push(v.archive);
    offset=end;
    if(offset<size)reply=more(offset);
  }
  const result={...first,value:{target,size,archive:parts.join('')}};
  readArchive(result,target);
  return result;
}
export function captureEvidence(session,file,prefix,run=execFileSync,nets,cam=false,partial=false){
  check(typeof session==='string'&&/^[a-z0-9-]+$/i.test(session)&&file&&prefix,'需要离线会话 ID、板图文件和新报告前缀');
  const board=realpathSync(file),src=readFileSync(board,'utf8'),b=parseBoard(src);
  const scripts={net:'legacy-net',pads:'native-pads',drc:'native-check',lines:'native-lines',lengths:'native-pair-lengths'};
  if(nets!==undefined){
    check(Array.isArray(nets)&&nets.length&&nets.length<=320&&new Set(nets).size===nets.length&&
      nets.every(n=>typeof n==='string'&&b.nets.has(n)),'需要总线报告中的网络');
    scripts.bus='native-bus';
  }
  if(cam)scripts.cam='native-cam';
  const path=k=>resolve(prefix+'-'+k+'.json');
  const keys=['fmt',...Object.keys(scripts)];
  check(keys.every(k=>!existsSync(path(k))),'需要未使用的报告前缀');
  const invoke=(...args)=>{
    const result=JSON.parse(run('lceda-pro',args,{encoding:'utf8',maxBuffer:128*1024*1024,windowsHide:true,timeout:480000}));
    check(result?.ok===true,result?.error?.message||'嘉立创 CLI 采集失败');
    return result;
  };
  function confirm(){
    const sessions=invoke('session','list').value.filter(s=>s.sessionId===session);
    const s=sessions[0];
    check(sessions.length===1&&s.origin==='cli'&&s.headless===true&&s.mode==='OFFLINE'&&s.status==='alive'&&
      typeof s.path==='string'&&extname(s.path)==='.eprj3'&&extname(board)==='.epcb2'&&
      basename(dirname(board)).toLowerCase()==='pcb'&&dirname(dirname(board))===dirname(realpathSync(s.path)),
      '必须使用独立无头离线工程内的 PCB 文件');
    check(sha(readFileSync(board))===b.digest,'采集期间板图已改变');
  }
  confirm();
  const data={},missing={};
  const collect=(key,fn)=>{
    try{data[key]=fn()}
    catch(e){
      if(!partial||key==='drc')throw e;
      missing[key]=e.message.slice(0,240);
    }
  };
  collect('fmt',()=>invoke('format','validate','--file',board,'--max-problems','12000'));
  for(const [key,name] of Object.entries(scripts)){
    const script=fileURLToPath(new URL('./'+name+'.js.txt',import.meta.url));
    if(key==='cam'&&!data.net){missing.cam='无原生网表';continue}
    const extra=key==='net'?['--args',JSON.stringify({ascii:true})]:key==='cam'?['--args',JSON.stringify({uuid:b.uuid,project:data.net.value.target.parentProjectUuid})]:
      key==='bus'?['--args',JSON.stringify({nets})]:key==='lines'?['--args',JSON.stringify({full:true,check:[],source:b.digest,uuid:b.uuid,
        ...(deepStack(b)?{stack:true}:{}),...(!b.inventory.LINE?{expectEmpty:true}:{})})]:[];
    collect(key,()=>{
      const call=options=>invoke('invoke','--session',session,'--code-file',script,...options,'--timeout','420000');
      const first=call(extra);
      return key!=='cam'?first:collectArchive(first,chunk=>{
        confirm();
        return call(['--args',JSON.stringify({...JSON.parse(extra[1]),chunk})]);
      });
    });
    if(key in missing)continue;
    if(key==='net'&&typeof data.net.value?.ascii==='string'){
      check(!/[^\x20-\x7e]/.test(data.net.value.ascii),'网表传输不完整');
      data.net.value=JSON.parse(data.net.value.ascii);
    }
    check(data[key]?.value?.target?.uuid===b.uuid,'当前图页不符');
  }
  confirm();
  verifyNativeStack(b,data.lines?.value);
  return {data,missing,src,b};
}
export function captureTerminals(session,file,prefix,run=execFileSync,nets,cam=false){
  const {data,src,b}=captureEvidence(session,file,prefix,run,nets,cam);
  const report=cam?camAudit(src,data):terminalScan(src,data,true);
  if(nets)report.nativeLengths=Object.fromEntries(nativeBus(b,data.net.value.target,data.bus,nets));
  for(const k of Object.keys(data))writeFileSync(resolve(prefix+'-'+k+'.json'),JSON.stringify(data[k]),{flag:'wx'});
  return report;
}
