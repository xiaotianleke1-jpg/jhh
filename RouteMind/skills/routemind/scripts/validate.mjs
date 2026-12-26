import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {sha} from './copper.mjs';

// Fail closed on old projects, partial problem lists and races with editor saves.
export function checkFile(file,run=execFileSync){
  const path=resolve(file),digest=sha(readFileSync(path));
  const result=JSON.parse(run('lceda-pro',['format','validate','--file',path,'--max-problems','64'],
    {encoding:'utf8',maxBuffer:16*1024*1024,windowsHide:true,timeout:60000}));
  if(sha(readFileSync(path))!==digest)throw Error('检查时文件发生变化，请重新检查');
  const v=result.value;
  if(result.ok!==true||!v?.summary||!Array.isArray(v.problems))
    throw Error(result.error?.message||'无法识别 CLI 返回的校验结果');
  const {error,warning,info}=v.summary;
  if(![error,warning,info].every(n=>Number.isInteger(n)&&n>=0))throw Error('校验结果缺少计数');
  const complete=v.problems.length===error+warning+info;
  return {sha256:digest,status:v.ok===true&&complete&&!error&&!warning?'FORMAT_ONLY':'HOLD',
    summary:v.summary,complete,problems:v.problems};
}

export function checkPair(source,candidate,run){
  const before=checkFile(source,run),after=checkFile(candidate,run);
  if(before.sha256!==sha(readFileSync(source)))throw Error('比对过程中原件已改变');
  const key=p=>JSON.stringify([p.severity,p.code,p.docUuid,p.type,p.id,p.field,p.message]);
  const remaining=before.problems.map(key);
  const added=after.problems.filter(p=>{
    const i=remaining.indexOf(key(p));
    if(i===-1)return true;
    remaining.splice(i,1);
    return false;
  });
  const complete=before.complete&&after.complete;
  const clean=complete&&after.status==='FORMAT_ONLY'&&!added.some(p=>p.severity!=='info');
  return {status:clean?'FORMAT_ONLY':'HOLD',source:before.sha256,sha256:after.sha256,
    before:before.summary,after:after.summary,added:complete?added:null,problems:after.problems,
    warning:'只检查文档格式，不执行电气规则或 PCB 原生 DRC。原件已有错误也不能豁免。'};
}
