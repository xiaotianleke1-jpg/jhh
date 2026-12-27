// Local, opt-in draft runs. The general trial and reviewed request paths
// do not enter this workflow. No board is ever written back to its source.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isDeepStrictEqual as equal} from 'node:util';
import {project,workspace,write,json} from './agent-host.mjs';
import {requireBands} from './plane-width.mjs';

const check=(ok,message)=>{if(!ok)throw Error(message)};
const labels={
 'restore-chip':'恢复错位芯片','place-series':'排列串联电阻并连接两端',
 'wire-signals':'自动连接多端信号','stitch-plane':'补接地网','escape-vias':'移孔与邻线改道'
};
const fields={'restore-chip':'chip','place-series':'series','wire-signals':'signals','stitch-plane':'plane','escape-vias':'escape'};
const clear=s=>s&&s.issues===0&&s.pinErrors===0&&s.channels===0&&s.pins>0&&!!s.sha256;
const halt=(reason,kind='review')=>({reason,kind});
const select=(q,reason)=>({request:q,reason,kind:'selected'});
export function chooseDraft(report,choices,connectOnly=false){
 const {schematic:s,drc,ratlines}=report;
 if(!s)return halt('未取得完整的原理图与 PCB 对照，请先核实工程文件。');
 if(!clear(s))return halt('原理图、通道或引脚仍有差异，请逐脚核实。');
 if(![drc,ratlines].every(n=>Number.isInteger(n)&&n>=0))return halt('缺少有效的规则检查或飞线记录。');
 if(report.packages?.changes||report.headerPreview||report.sense?.pending)
  return halt('存在需要人工确认的封装或跨网接触。');
 const {chip,series,signals,stitch,escapes}=choices;
 if(drc||ratlines){
  const candidates=[chip,series,signals,stitch].filter(Boolean);
  if(candidates.length!==1)return halt(candidates.length?'多种故障解释同时成立，请选择一项复核。':'仍有未匹配到可验证方案的规则错误或飞线。');
  if(chip)return select(chip.request,'根据原线头与焊盘位置推断芯片中心和朝向，保留原走线。');
  if(stitch)return select(stitch.request,'原生断点与铜区证据指向同一条地网支线。');
  if(series){
   // Prefer fewer vias, then less new trace length across feasible rows.
   const best=series.plans.slice().sort((a,b)=>a.vias-b.vias||a.mil-b.mil)[0];
   if(best)return select(best.request,'比较 '+series.plans.length+' 组排列，先选过孔较少、再选总走线较短的方案。');
  }
  if(signals?.plans.length){
   const q=signals.plans[0].request;
   const cuts=q.routes?.flatMap(t=>t.cuts??[])??[];
   if(q.engine==='jhh-multi-v2'&&cuts.length)return select(q,'按原生飞线匹配 '+cuts.length+' 处缺口，逐段保留两侧线宽与所在铜层，复核锁定图元。');
   if(q.engine==='jhh-multi-v2')return select(q,report.multi?.manual?'按人工限定的铜层和避让范围，保留已有出线与通孔。':
    '比较 '+signals.plans.length+' 组多层路径，优先减少新增孔，再比较线宽、线长和弯折。');
   return select(q,'按现有规则优先采用带避让与逐网线宽约束的首个可行方案。');
  }
  return halt('未找到完整的布局布线候选。');
 }
 if(connectOnly)return halt('已核对连接，按所选范围跳过移孔。','scope');
 if(report.format?.error)return halt('存在既有格式错误，先核对相关封装或图页，再继续移孔。');
 if(report.drills?.definitions)return halt('存在待核实的贴片焊盘孔定义。');
 if(!report.drills)return halt('没有完整孔位证据，请检查制版记录。');
 if(report.drills.edges===0)return halt('本次规则、飞线和孔边检查没有待处理项。','clear');
 if(escapes?.request?.moves.length)return select(escapes.request,'检查邻线与内层供电通路，选择一组能一起复核的孔位。');
 return halt('仍有孔边伸出，未找到保持连接的联合移孔方案。');
}

export function chooseStep(report,choices,connectOnly){
 const {request,reason,kind}=chooseDraft(report,choices,connectOnly);
 report.draft={reason,kind};
 if(!request)return;
 check(Object.hasOwn(fields,request.action)&&request.sha256===report.source&&
  request.schematicHash===report.schematic.sha256,'候选不属于当前工程或超出自动范围');
 report.draft.action=request.action;
 return request;
}
export function holeState(review){
 const a=review.audit.details;
 return {edges:a.onPad.filter(t=>t.marginMil<0).length,contacts:a.onPad.length,
  definitions:review.audit.definitions,drills:a.total,unresolved:a.onPad.filter(t=>t.marginMil<0).map(t=>t.land)};
}
export function validatePass(report,input,output,request,verified,seen,prior){
 const {trial:t,schematic:s,draft:d}=report;
 const v=t?.[fields[t?.type]],after=report.afterHoles;
 check(report.status==='HOLD'&&!report.failed&&d?.kind==='selected'&&Object.hasOwn(fields,d.action)&&
  t?.type===d.action&&request.action===t.type&&v&&equal(v,verified),'自动方案或复核记录不匹配');
 check(report.source===input&&request.sha256===input&&v.source===input&&v.hash===output&&
  t.hash===output&&t.poured?.hash===output&&!seen.has(output),'前后板图不连续或重复');
 check(clear(s)&&equal(s,t.schematic)&&request.schematicHash===s.sha256&&v.pins===s.pins,'图页、引脚或通道有变化');
 check(v.status==='HOLD'&&t.drc===0&&t.ratlines===0&&t.poured.drc===0&&t.poured.ratlines===0&&t.poured.changed>0&&
  v.drc.length===4&&v.ratlines.length===4&&v.drc[0]===report.drc&&v.ratlines[0]===report.ratlines&&
  v.drc.slice(-2).every(n=>n===0)&&v.ratlines.slice(-2).every(n=>n===0),'重铺与重开结果不完整');
 check(Number.isInteger(after?.edges)&&after.edges>=0&&after.contacts>=after.edges&&after.unresolved.length===after.edges&&
  after.drills===(Array.isArray(v.drills)?v.drills.at(-1):v.drills),'缺少复检后的孔位数据');
 if(prior)check(t.type==='escape-vias'&&input===prior.hash&&equal(s,prior.schematic)&&prior.after.edges===report.drills?.edges&&
  prior.after.contacts===report.drills?.touch,'阶段间原理图或孔位证据变化');
 if(t.type==='escape-vias'){
  if(request.detours?.some(t=>t.relief)){
   check(request.checkSupplyPaths===true&&v.supplyPaths?.length,'缺少供电通路对照');
   requireBands(v.supplyPaths);
   const limits=request.sectionLimits??[];
   check(equal(request.sectionLimits,v.sectionLimits)&&limits.length===(v.sections?.length??0)&&
    limits.every(({net,land,layer,minMil},i)=>{
     const s=v.sections[i];
     return net===s.net&&land===s.land&&layer===s.layer&&minMil>0&&s.mil[0]===minMil&&s.mil[1]>=minMil;
    }),'截线没有达到原有铜宽');
  }
  check(!report.drc&&!report.ratlines&&equal(v.edges,[report.drills.edges,after.edges])&&
   equal(v.overlaps,[report.drills.touch,after.contacts])&&after.edges<report.drills.edges&&
   request.moves.length===v.moved&&report.drills.edges-after.edges===v.moved,'孔边问题没有按计划减少');
 }else check(report.ratlines>0&&!prior,'未消除原有飞线或重复布局');
 const joint=request.engine==='jhh-multi-v2';
 if(joint){
  const held=request.routes.flatMap(r=>r.preserved??[]);
  check(v.engine===request.engine&&request.jobHash===v.jobHash&&request.routes.length===v.routes.length&&
   equal(request.gaps,v.zoneGaps)&&held.length===(v.retained?.lines??0)+(v.retained?.vias??0)&&
   equal(request.routes.map(r=>r.net),v.items),'多层布线复检证据与选定方案不符');
  const cuts=request.routes.flatMap(r=>r.cuts??[]);
  if(cuts.length||v.breaks){
   const widths=[],oldVias=held.filter(t=>t.shape[0]==='via').length;
   let islands=0,vias=0;
   for(const [i,r] of request.routes.entries()){
    const record=v.routes[i];
    if(!r.cuts){
     for(const [layer] of r.after)if(layer===null)vias++;else widths.push(r.spec.width);
     continue;
    }
    let start=0;
    for(const c of r.cuts){
     const end=start+c.count;
     check(Number.isInteger(c.count)&&c.count>0&&c.start===start&&end<=r.after.length&&
      equal(c.from.at,r.after[start][1])&&equal(c.to.at,r.after[end-1][2])&&
      r.after.slice(start,end).every(([l,a],k)=>l===c.layer&&l!==null&&r.widths[start+k]===c.width&&
       (!k||equal(a,r.after[start+k-1][2]))),'补线与选定的断点不符');
     start=end;
    }
    check(start===r.widths.length&&start===r.after.length&&record.net===r.net&&
     record.islands===r.islands&&record.breaks===r.cuts.length&&equal(record.widths,[...new Set(r.widths)]),
     '逐网缺口或线宽记录不一致');
    islands+=r.islands;
    widths.push(...r.widths);
   }
   check(cuts.length>0&&cuts.length===v.breaks&&v.islands===islands&&v.addedVias===vias&&v.addedLines===widths.length&&
    equal(v.widths,[...new Set(widths)].sort((a,b)=>a-b))&&v.retained.vias===oldVias&&
    v.retained.locked===held.filter(t=>t.locked).length,'断点、锁定图元或新增铜统计不符');
  }
 }
 return {action:t.type,title:joint?(v.breaks?'多层断点续布':'多层续布两端信号'):labels[t.type],reason:d.reason,source:input,hash:output,schematic:s,after,
  ...(v.breaks?{breaks:v.breaks,islands:v.islands,widths:v.widths}:{}),
  ...(joint?{engine:v.engine,retained:v.retained,zoneGaps:v.zoneGaps,paths:v.paths}:{}),
  before:{drc:report.drc,ratlines:report.ratlines,edges:report.drills?.edges,contacts:report.drills?.touch},
  items:t.items,drc:v.drc,ratlines:v.ratlines,format:v.format,diskOnly:v.diskOnly,warning:v.warning,
  vias:v.vias,protectedGroups:v.protectedGroups,repoured:t.poured.changed,
  ...(v.ref?{ref:v.ref,angle:v.angle,anchors:v.anchors}:{}),
  ...(v.routes?{routes:v.routes,addedLines:v.addedLines,addedVias:v.addedVias}:{}),
  ...(v.moves?{parts:v.moves.map(t=>t.ref),gap:v.gap}:{}),
  ...(v.detours?{detours:v.detours,sections:v.sections,supplyPaths:v.supplyPaths,relocated:v.relocated}:{}),
  ...(v.branch?{branch:v.branch,lengthMil:v.lengthMil}:{})};
}
// Planar length excludes vertical travel in vias and copper pours. Keep the
// edited segments and holes for local before/after overlays in the report.
export function trackDelta(before,after){
 const stats=b=>{
  const map=new Map();
  for(const t of b.shapes){
   if(!map.has(t.net))map.set(t.net,{shapes:new Map(),vias:0,mil:0});
   const row=map.get(t.net);
   const shape=[t.via?0:t.layer,...t.a,...t.b,t.r];
   row.shapes.set(JSON.stringify([t.id,...shape]),shape);
   if(t.via)row.vias++;
   else row.mil+=Math.hypot(t.a[0]-t.b[0],t.a[1]-t.b[1]);
  }
  return map;
 };
 const from=stats(before),to=stats(after),empty={shapes:new Map(),vias:0,mil:0};
 const diff=(a,b)=>[...a.shapes].filter(([id])=>!b.shapes.has(id)).map(([,shape])=>shape);
 return [...new Set([...from.keys(),...to.keys()])].sort().flatMap(net=>{
  const a=from.get(net)??empty,b=to.get(net)??empty;
  const drawing=[diff(a,b),diff(b,a)];
  if(!drawing.some(group=>group.length))return [];
  const holes=drawing.map(g=>g.filter(([layer])=>!layer).length);
  const lines=drawing.map((g,i)=>g.length-holes[i]);
  return [{net,lines,holes,drawing,length:[+a.mil.toFixed(3),+b.mil.toFixed(3)],vias:[a.vias,b.vias]}];
 });
}
export function draftPage(report){
 const payload=JSON.stringify(report).replaceAll('<','\\u003c');
 return readFileSync(new URL('./draft.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
const stepName=i=>'step-'+String(i).padStart(2,'0');
const note=e=>String(e.message??e).slice(0,400);
export function runDraft(input,options,step){
 const {out,log=()=>{},connectOnly=false,inspect,rebuild}=options;
 check(!options.trial&&!options.request,'连续试算不能与单次试修或请求同时使用');
 const origin=project(input),dir=workspace(out);
 const report={status:'HOLD',name:origin.name,source:origin.b.digest,schematicHash:origin.schematic?.digest,
  connectOnly,steps:[]};
 const seen=new Set([report.source]),snapshots=[origin];
 const intact=()=>snapshots.forEach(p=>p.unchanged());
 let fault,source=input;
 try{
  for(let i=1;i<=4;i++){
   intact();
   const folder=stepName(i),dest=join(dir,folder),prefix='第 '+i+' 轮 · ';
   const current=snapshots.at(-1);
   report.pending=folder;
   log(prefix+'检查独立副本');
   const {report:r}=step(source,{out:dest,inspect,rebuild,repour:true,log:t=>log(prefix+t),
    connectOnly,solver:options.solver,constraints:options.constraints},true);
   intact();
   check(r.source===current.b.digest,'检查期间输入已变化');
   if(!report.start)report.start={drc:r.drc,ratlines:r.ratlines,drills:r.drills,schematic:r.schematic,format:r.format,notes:r.notes};
   if(!r.trial){
    check(!r.failed&&['review','clear','scope'].includes(r.draft?.kind),'本轮中断或无有效检查结果');
    report.stop={...r.draft,folder};
    delete report.pending;break;
   }
   const nextDir=join(dest,'poured'),next=project(nextDir),captured=project(join(dest,'source'));
   check(current.b.digest===captured.b.digest&&current.meta===captured.meta&&next.meta===origin.meta&&
    next.b.uuid===origin.b.uuid&&current.schematic?.digest===captured.schematic?.digest&&
    next.schematic?.digest===report.schematicHash&&r.schematic?.sha256===report.schematicHash,'跨阶段工程身份或原理图不匹配');
   const q=json(join(dest,'selected.json')),v=json(join(dest,'recheck.json'));
   check(equal(v,json(join(nextDir,'verified.json'))),'重开复检与阶段结果不一致');
   const accepted=validatePass(r,current.b.digest,next.b.digest,q,v,seen,report.steps.at(-1));
   accepted.folder=folder;
   accepted.changes=trackDelta(current.b,next.b);
   accepted.overall=report.steps.length?trackDelta(origin.b,next.b):accepted.changes;
   accepted.pages=r.pages.map(({file,title})=>({file,title}));
   accepted.notes=r.notes;
   next.unchanged();intact();
   snapshots.push(next);
   seen.add(next.b.digest);
   report.steps.push(accepted);
   delete report.pending;
   source=nextDir;
   log(prefix+accepted.title+'，重开后无飞线，剩余 '+accepted.after.edges+' 处孔边伸出');
   if(connectOnly){report.stop=halt('按所选范围在连接复检后停止，跳过后续移孔。','scope');break}
   if(accepted.after.definitions){report.stop=halt('存在需人工确认的零孔定义。');break}
   if(accepted.format?.error){report.stop=halt('存在既有格式错误，先核对相关封装或图页，再继续移孔。');break}
   if(!accepted.after.edges){report.stop=halt('已完成本次连接与孔边复核。','clear');break}
   if(i===4)report.stop=halt('已达到四轮上限，剩余孔位需要人工复核。');
  }
  intact();
  if(report.steps.length)report.last=report.steps.at(-1).folder+'/poured';
 }catch(e){
  fault=e;report.failed=true;
  report.stop=halt(note(e),'failed');
  delete report.last;
 }
 write(join(dir,'report.json'),report);
 write(join(dir,'index.html'),draftPage(report));
 log('HOLD · 连续试算报告 '+join(dir,'index.html'));
 if(fault)throw fault;
 return {dir,report};
}
