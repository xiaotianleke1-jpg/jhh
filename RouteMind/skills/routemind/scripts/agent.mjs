// Single-board local workflow. A trial is never copied back to the source.
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {project,workspace,inspectCopy,write,json} from './agent-host.mjs';
import {suggestTerminals,terminalPage,repairTerminals,recheckTerminals} from './terminals.mjs';
import {camAudit,camPage,normalizeRounds,recheckRounds} from './cam.mjs';
import {laneMap,laneNets,laneAudit,lanePage} from './lanes.mjs';
import {inspected,formatData} from './legacy.mjs';
import {pairScan} from './pairs.mjs';
import {sha} from './copper.mjs';

const check=(v,m)=>{if(!v)throw Error(m)};
const message=e=>String(e.message).slice(0,320);
export function dashboard(report){
 const payload=JSON.stringify(report).replaceAll('<','\\u003c');
 return readFileSync(new URL('./agent.html',import.meta.url),'utf8').replace('/*REPORT*/',()=>payload);
}
function summarize(drc,b){
 const target=drc.value.target;
 check(target.uuid===b.uuid&&target.documentType===3,'板图与检查结果不一致');
 const {rows,rats}=inspected(drc,target);
 return {drc:rows.length,ratlines:rats.length,
  errors:rows.map(e=>({type:e.errorType,kind:e.errorObjType,layer:e.layer,rule:e.ruleName,
   objects:[e.net,e.obj1?.suffix,e.obj2?.suffix].filter(Boolean).join(' · ')||e.objs?.join(' · '),
   measured:e.explanation.param?.minDistance??e.explanation.param?.width,required:e.explanation.param?.shouldBe})),
  opens:rats.map(r=>({net:r.net,from:r.startId,to:r.endId,length:r.length}))};
}
export function runAgent(input,{out,trial=false,request,inspect=inspectCopy,log=()=>{}}={}){
 const {src,b,meta,name,unchanged}=project(input);
 check(!request||request.sha256===b.digest,'修复请求与当前板图指纹不符');
 const dir=workspace(out),save=(f,s)=>write(join(dir,f),s);
 log('本地结果目录 '+dir);
 const report={status:'HOLD',name,source:b.digest,nets:b.nets.size,pairs:pairScan(b).pairs.length,
  notes:[],blocked:[],pages:[],actions:[],mode:request?'request':trial?'trial':'inspect'};
 const attempt=(title,fn)=>{
  try{return fn()}catch(e){report.notes.push({title,reason:message(e)})}
 };
 const page=(file,title,html)=>{save(file,html);report.pages.push({file,title})};
 const map=[...b.nets.keys()].some(n=>/^M_(DATA_|DQS_)/.test(n))?attempt('识别内存网络',()=>laneMap(src)):undefined;
 log('读取独立副本，等待嘉立创原生检查');
 const {data,missing={}}=inspect(join(dir,'source'),meta,src,map&&laneNets(map));
 unchanged();
 Object.assign(report,summarize(data.drc,b));
 for(const [key,reason] of Object.entries(missing))report.notes.push({title:'未采集 '+key,reason});
 for(const [key,value] of Object.entries(data))save('source/host-'+key+'.json',JSON.stringify(value));
 if(data.fmt)report.format=attempt('格式检查',()=>formatData(src,b,data.fmt).counts);
 log('核对原生走线、焊盘、制版输出与内存网络');
 const plan=attempt('差分线头',()=>suggestTerminals(src,data));
 if(plan){
  const {counts,loose}=plan.report;
  Object.assign(report,{counts,loose,blocked:plan.blocked});
  if(plan.preview){
   save('terminals.json',plan.request);
   report.actions.push({type:'terminals',items:plan.request.jobs.map(j=>j.net)});
   attempt('补线预览',()=>page('terminals.html','逐对查看补线',terminalPage(src,data,plan.request,plan.preview.report)));
  }
 }
 const cam=data.cam&&attempt('钻孔与制版文件',()=>camAudit(src,data));
 if(cam){
  report.cam={holes:cam.holes.total,pads:cam.pads,cases:cam.cases.length,unresolved:cam.unresolved,rounds:cam.rounds.map(t=>t.id)};
  attempt('制版复核页',()=>page('cam.html','查看钻孔与铜桥',camPage(src,data,cam)));
 }
 if(map&&data.bus)attempt('内存分组复核',()=>{
  const audit=laneAudit(src,data,map);
  report.memory={nets:audit.nets,groups:audit.groups.length,outliers:audit.groups.filter(g=>g.finding==='OUTLIER').map(g=>g.id)};
  save('lane-map.json',map);
  page('lanes.html','查看内存分组',lanePage(src,audit));
 });
 const rounds=cam?.rounds.length?{sha256:b.digest,pins:report.cam.rounds}:undefined;
 if(rounds){
  save('rounds.json',rounds);
  report.actions.push({type:'rounds',items:rounds.pins});
 }
 let failure;
 if(trial||request){
  const req=request??plan?.request??(!report.ratlines?rounds:undefined);
  if(!req)report.notes.push({title:'未自动改板',reason:'存在未能处理的飞线，或没有满足条件的修改。请复核明细。'});
  else try{
   unchanged();
   const pins=Array.isArray(req.pins);
   const type=pins?'rounds':'terminals';
   const {candidate,report:preview}=pins?normalizeRounds(src,data,req):repairTerminals(src,data,req);
   check(preview.candidateSha256===sha(candidate),'试算指纹不一致');
   if(!pins&&request)page('selected.html','查看本次选定的补线',terminalPage(src,data,req,preview));
   save('selected.json',req);
   log('已生成试验方案，正在另开离线副本复检');
   const final=inspect(join(dir,'trial'),meta,candidate,undefined,undefined,pins);
   for(const [key,value] of Object.entries(final.data))save('trial/host-'+key+'.json',JSON.stringify(value));
   const result=pins?recheckRounds(src,data,req,candidate,final.data):recheckTerminals(src,data,req,candidate,final.data);
   unchanged();
   const after=summarize(final.data.drc,b);
   save('recheck.json',result);
   report.trial={type,hash:sha(candidate),drc:after.drc,ratlines:after.ratlines,warning:result.warning,
    items:pins?req.pins:req.jobs.map(j=>j.net),files:result.matchedFiles,added:result.added};
  }catch(e){
   failure=e;
   report.failed=true;
   report.notes.push({title:'修复未通过，请勿使用试验文件',reason:message(e)});
  }
 }
 unchanged();
 save('report.json',report);
 save('index.html',dashboard(report));
 log('HOLD · 仅供复核 '+join(dir,'index.html'));
 if(failure)throw failure;
 return {dir,report};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [input,...args]=process.argv.slice(2);
  check(input,'用法  node agent.mjs 工程路径 [--out 新目录] [--trial | --request 文件.json]');
  const opts={log:console.log};
  while(args.length){
   const k=args.shift();
   if(k==='--trial'&&!opts.request&&!opts.trial)opts.trial=true;
   else if(k==='--out'&&args.length&&!opts.out)opts.out=args.shift();
   else if(k==='--request'&&args.length&&!opts.request&&!opts.trial){
    opts.request=json(args.shift());
    check(opts.request&&typeof opts.request==='object','需要修改请求');
   }else throw Error('参数错误 '+k);
  }
  runAgent(input,opts);
 }catch(e){console.error(message(e));process.exitCode=1}
}
