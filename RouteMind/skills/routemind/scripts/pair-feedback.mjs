// Generate a new request, never edit cached copper. A symmetric cavity is
// only a location hint. Re-running native DRC is mandatory after any shift.
import {parseBoard} from './copper.mjs';
import {routePair} from './pair-route.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const near=(a,b)=>Math.abs(a-b)<1e-5;
function cavity(path,axis,task,at){
  if(!Array.isArray(path)||path.length!==18||![2,6,10,14].every(i=>path[i]==='ARC'&&
    Number.isFinite(path[i+1])&&path[i+1]>90&&path[i+1]<180&&near(path[3],path[i+1])))return;
  const points=[0,4,8,12,16].map(i=>[path[i],path[i+1]]);
  if(!points.flat().every(Number.isFinite)||!points[0].every((n,i)=>near(n,points[4][i])))return;
  const center=points[0].map((n,i)=>(n+points[2][i])/2);
  if(!center.every((n,i)=>near(n*2,points[1][i]+points[3][i])))return;
  const half=[0,1].map(i=>Math.max(...points.map(q=>Math.abs(q[i]-center[i]))));
  if(half[axis]>=half[1-axis]||!points.every(p=>p.filter((n,i)=>near(n,center[i])).length===1))return;
  // Some older POURED caches use tenths of PCB coordinates. Only accept
  // a scale which matches both via centers and the local aperture size.
  const {diameterMil:d,pitchMil:p}=task.through;
  for(const scale of [1,10]){
    const c=center.map(n=>+(n*scale).toFixed(7)),margin=half[1-axis]*scale-(p+d)/2;
    if(!near(c[1-axis],at[1-axis])||margin<task.clearanceMil-1e-6||
       Math.abs(c[axis]-at[axis])>Math.min(1,task.gridMil/2)+1e-7)continue;
    const chord=Math.hypot(...half)*scale;
    const radius=chord/(2*Math.sin(path[3]*Math.PI/360));
    if(Math.abs(half[1-axis]*scale-radius-p/2)>0.001)continue;
    return c;
  }
}
export function viaFeedback(source,request,trial,probe){
  const run=routePair(source,request),b=parseBoard(source);
  check(run.candidate&&trial===run.candidate,'初次候选与原请求不一致');
  const host=probe?.value,scan=host?.before;
  check(probe?.ok===true&&host?.action==='inspect'&&host.target?.uuid===b.uuid&&host.target.documentType===3&&
    scan?.passed===false&&scan.active==='active'&&Array.isArray(scan.ratlines)&&scan.ratlines.length===0&&
    Array.isArray(scan.details),'需要初次候选的原生检查，且不能有剩余飞线');
  const tasks=structuredClone(Array.isArray(request)?request:[request]),jobs=run.report.jobs??[run.report];
  const fillings=new Map(),seen=new Set();
  let active=false;
  for(const line of b.rows){
    if(!line.includes('"DOCHEAD"')&&!line.includes('"POURED"'))continue;
    const [head,payload]=line.trim().split('||'),h=JSON.parse(head);
    if(h.type==='DOCHEAD'){active=JSON.parse(payload.slice(0,-1)).docType==='PCB';continue}
    if(!active||h.type!=='POURED'||payload.length<=1)continue;
    const v=JSON.parse(payload.slice(0,-1));
    for(const f of v.pourFill??[])if(f.fill===true&&f.id&&Array.isArray(f.path)){
      check(!fillings.has(f.id),'重复铺铜结果 ID');fillings.set(f.id,f.path);
    }
  }
  const errors=scan.details.flatMap(g=>{
    const list=g.list.flatMap(l=>l.list);check(list.length===g.count,'原生报错不完整');return list;
  });
  const fixes=[];
  for(const [i,task] of tasks.entries()){
    const job=jobs[i],ids=new Set(job.legs.flatMap(l=>[...l.ids,...l.vias.map(v=>v.id)]));
    const associated=errors.filter(e=>e.objs?.some(id=>ids.has(id)));
    if(!associated.length)continue;
    check(task.through&&!task.through.centers&&task.through.layers.length===2,'仅支持一组未指定中心的通孔');
    const [a,z]=job.legs.map(l=>l.vias[0]),axis=near(a.at[0],z.at[0])?0:1;
    const at=a.at.map((n,k)=>(n+z.at[k])/2),centers=new Map(),bad=new Set();
    for(const error of associated){
      const data=error.explanation?.errData;
      check(error.errorType==='Clearance Error'&&data?.obj1Type==='Copper Region(Filled)'&&
        data.obj2Type==='Via'&&[a.id,z.id].includes(data.obj2)&&fillings.has(data.obj1)&&
        error.objs.includes(data.obj1)&&error.objs.includes(data.obj2)&&data.minDistance<data.clearance,
        '存在非铺铜开窗的新增违规，不能自动移动');
      bad.add(data.obj2);seen.add(error);
      for(const p of fillings.get(data.obj1)){
        const c=cavity(p,axis,task,at);
        if(c)centers.set(c.join(','),c);
      }
    }
    check(bad.size===2&&centers.size===1,'需两孔均有报错且存在唯一匹配的对称开窗');
    const [target]=centers.values();
    check(!near(target[axis],at[axis]),'未识别可改进的孔位');
    task.through.centers=[target];
    fixes.push({name:task.name,from:at,to:target,shiftMil:+(target[axis]-at[axis]).toFixed(7),errors:associated.length});
  }
  check(fixes.length&&seen.size,'无可微调的目标违规');
  const next=Array.isArray(request)?tasks:tasks[0],retry=routePair(source,next);
  check(retry.candidate&&retry.candidate!==trial,'未生成有效的调整方案');
  return {request:next,report:{status:'HOLD',fixes,source:b.digest,first:run.report.candidateSha256,
    retry:retry.report.candidateSha256,warning:'开窗位置仅用于再次搜索。未改动原铺铜或规则。必须重新打开并比对原生检查结果。'}};
}
