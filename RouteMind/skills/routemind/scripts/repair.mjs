// Local repair planner. Each trial is re-read from native records, never applied to the input.
import {parseBoard,audit,compare,detour,propose,protectedRoute,validateRules} from './copper.mjs';

const at=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])<1e-7;
const collision=f=>['CONTACT','CLEARANCE','KEEP_OUT','KEEP_OUT_MARGIN','BOARD_EDGE','PAD_CONTACT','PAD_CLEARANCE'].includes(f.kind);
const identity=f=>JSON.stringify([f.kind,...[f.id,f.otherId].sort(),f.nets]);
const editable=(b,s,r,scope)=>s&&!s.via&&scope.includes(s.net)&&!protectedRoute(b,s,r)&&
  s.value.locked===false&&!s.value.groupId&&!s.value.partitionId;

// Only unbranched, two-way joints can move. Search adjacent segments too:
// a collision on a diagonal leg may be solved by shifting the middle run.
function chains(b,r,scope,impacted){
  const results=[];
  for(const m of b.shapes){
    if(!editable(b,m,r,scope)||(m.a[0]!==m.b[0]&&m.a[1]!==m.b[1]))continue;
    const sides=[m.a,m.b].map(p=>b.shapes.filter(x=>x!==m&&x.net===m.net&&
      (x.via||x.layer===m.layer)&&(at(p,x.a)||at(p,x.b))));
    if(sides.some(xs=>xs.length!==1||!editable(b,xs[0],r,scope)))continue;
    const ids=[sides[0][0].id,m.id,sides[1][0].id];
    if(new Set(ids).size===3&&ids.some(id=>impacted.has(id)))results.push(ids);
  }
  return results;
}

export function repair(text,input,request){
  const rules=validateRules(input),initial=parseBoard(text);
  if(!request||Object.keys(request).some(k=>!['sha256','nets','maxSteps','stepMil','maxShiftMil'].includes(k)))
    throw Error('修复参数不完整或含未知字段');
  const {sha256,nets,maxSteps=4,stepMil,maxShiftMil}=request;
  if(sha256!==initial.digest)throw Error('工程指纹不匹配');
  if(!rules.clearanceMil||initial.ignored.length)throw Error('需要正间距和可解析的走线及过孔');
  if(!Array.isArray(nets)||!nets.length||new Set(nets).size!==nets.length||
    !nets.every(n=>typeof n==='string'&&n.trim()&&initial.nets.has(n)))throw Error('指定的网络缺失或重复');
  if(!Number.isInteger(maxSteps)||maxSteps<1||maxSteps>32)throw Error('maxSteps 范围 1 到 32');
  if(!Number.isFinite(stepMil)||!Number.isFinite(maxShiftMil)||stepMil<=0||maxShiftMil<stepMil||maxShiftMil/stepMil>64)
    throw Error('避障步长和范围无效');
  const start=audit(initial,rules),steps=[],refused=[];
  if(start.counts.PIN_NET)return {candidate:null,report:{status:'HOLD',source:initial.digest,steps,refused,
    before:start.counts,after:start.counts,trials:0,conflicts:start.issues.filter(f=>f.kind==='PIN_NET')}};
  let current=text,board=initial,scan=start,trials=0;
  while(steps.length<maxSteps&&scan.issues.length&&trials<96){
    const impacted=new Set(scan.issues.filter(collision).flatMap(f=>[f.id,f.otherId]));
    const jobs=chains(board,rules,nets,impacted).map(ids=>({ids,stepMil,maxShiftMil}));
    for(const f of scan.issues){
      if(f.kind==='THIN'&&editable(board,board.items.get(f.id),rules,nets))jobs.push({id:f.id,kind:f.kind});
      if(f.kind==='VIA_RING'&&rules.maxRepairViaMil&&nets.includes(f.net))jobs.push({id:f.id,kind:f.kind});
    }
    const prior=new Set(scan.issues.map(identity));
    let best;
    for(const job of jobs){
      if(trials>=96)break;
      trials++;
      const req={...job,sha256:board.digest};
      try{
        const trial=(job.ids?detour:propose)(current,rules,req);
        const next=parseBoard(trial.candidate),after=audit(next,rules);
        const removed=scan.issues.filter(f=>!after.issues.some(x=>identity(x)===identity(f)));
        if(!removed.length||after.issues.some(x=>!prior.has(identity(x))))throw Error('引入新疑点或没有改善');
        const check=compare(current,trial.candidate,rules,nets);
        if(!check.scopeIntact)throw Error(check.reasons.join(' / '));
        const benefit=removed.reduce((n,f)=>n+(collision(f)?100:1),0);
        const movement=Math.abs(trial.report.shiftMil??0);
        if(!best||benefit>best.benefit||(benefit===best.benefit&&movement<best.movement))
          best={...trial,benefit,movement,req,next,after};
      }catch(e){refused.push({request:req,reason:e.message});}
    }
    if(!best)break;
    steps.push({request:best.req,change:best.report});
    current=best.candidate;board=best.next;scan=best.after;
  }
  const check=compare(text,current,rules,nets);
  // Partial plans are diagnostics only. In particular a guessed gap is never bridged.
  const ready=check.status==='NEEDS_NATIVE_REVIEW';
  return {candidate:ready?current:null,report:{...check,written:false,trials,steps,refused,
    remaining:scan.issues,limitReached:trials===96||(steps.length===maxSteps&&scan.issues.length>0)}};
}
