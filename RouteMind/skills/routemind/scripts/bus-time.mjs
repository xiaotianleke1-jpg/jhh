// The model comes from the request. No stack-up or device values are inferred.
// A single through via joins the fixed top escape to one tunable inner route.
const check=(v,m)=>{if(!v)throw Error(m)};
const round=v=>+v.toFixed(6);
const entries=o=>o&&typeof o==='object'&&!Array.isArray(o);
const positive=v=>Number.isFinite(v)&&v>0;
const delay=v=>Number.isFinite(v)&&v>=0;
export function validateTiming(model,nets){
 const fields=['topPsPerMm','innerPsPerMm','viaPs','packagePs','targetPs','tolerancePs'];
 check(entries(model)&&Object.keys(model).length===fields.length&&fields.every(k=>Object.hasOwn(model,k))&&
  ['topPsPerMm','innerPsPerMm','targetPs','tolerancePs'].every(k=>positive(model[k]))&&delay(model.viaPs)&&
  model.tolerancePs<model.targetPs,'需要顶层和内层单位延时、过孔延时、目标与容差');
 const p=model.packagePs;
 check(Array.isArray(nets)&&nets.length&&new Set(nets).size===nets.length&&entries(p)&&
  Object.keys(p).length===nets.length&&nets.every(n=>Object.hasOwn(p,n)&&delay(p[n])&&
   p[n]+model.viaPs+model.tolerancePs<model.targetPs),'每条数据线均需明确的封装延时及足够的走线预算');
}
export function traceLimit(model,net,topMil){
 const {targetPs,tolerancePs,topPsPerMm,innerPsPerMm,viaPs,packagePs}=model;
 const left=targetPs-viaPs-packagePs[net]-topMil*.0254*topPsPerMm;
 const targetMil=topMil+left/(.0254*innerPsPerMm),toleranceMil=tolerancePs/(.0254*innerPsPerMm);
 check(Number.isFinite(topMil)&&topMil>0&&Number.isFinite(targetMil)&&targetMil>topMil&&
  positive(toleranceMil),'顶层扇出后内层预算不足 '+net);
 return {targetMil,toleranceMil};
}
export function estimate(model,net,topMil,innerMil){
 const {topPsPerMm,innerPsPerMm,targetPs,tolerancePs,viaPs}=model,packagePs=model.packagePs[net];
 const limit=traceLimit(model,net,topMil);
 const topPs=topMil*.0254*topPsPerMm,innerPs=innerMil*.0254*innerPsPerMm;
 const totalPs=topPs+innerPs+viaPs+packagePs,errorPs=totalPs-targetPs;
 check(positive(innerMil)&&positive(totalPs)&&delay(packagePs),'延时参数或分层线长无效 '+net);
 return {net,topMil:round(topMil),innerMil:round(innerMil),targetMil:round(limit.targetMil),
  topPs:round(topPs),innerPs:round(innerPs),viaPs,packagePs,totalPs:round(totalPs),errorPs:round(errorPs),
  within:Math.abs(errorPs)<=tolerancePs};
}
// Recompute from the board objects, independently of the planner. For a native
// check, require a 1:1 match to every new line, including layer and endpoints.
export function measureTiming(board,r,jobs,lines){
 const model=r.timing;
 validateTiming(model,r.nets);
 check(jobs.length===r.nets.length&&r.nets.every(n=>jobs.filter(j=>j.net===n).length===1),'延时核对网络范围不符');
 const captured=lines&&new Map();
 if(lines){
  check(lines.source===board.digest&&Array.isArray(lines.shapes),'分层线长回读版本不符');
  for(const row of lines.shapes)if(r.nets.includes(row[1])){
   check(!captured.has(row[0]),'原生线段重复');captured.set(row[0],row);
  }
 }
 const rows=jobs.map(j=>{
  const via=board.items.get(j.via),seen=new Set();
  check(via?.via&&via.net===j.net&&via.value.viaType==='NORMAL'&&j.top.length&&j.inner.length,'延时路径层或过孔不符');
  function sum(ids,layer){
   let length=0;
   for(const id of ids){
    const s=board.items.get(id);
    check(!seen.has(id)&&s&&!s.via&&s.net===j.net&&s.layer===layer,'延时线段编号或层不符');
    seen.add(id);
    if(captured){
     const row=captured.get(id);
     check(row&&row[1]===j.net&&row[2]===layer&&row[7]===2*s.r&&row[8]===s.value.locked&&
      Math.hypot(s.a[0]-row[3],s.a[1]-row[4],s.b[0]-row[5],s.b[1]-row[6])<1e-5,'分层线段与原生读数不符 '+j.net);
     captured.delete(id);
    }
    length+=Math.hypot(s.a[0]-s.b[0],s.a[1]-s.b[1]);
   }
   return length;
  }
  const top=sum(j.top,1),inner=sum(j.inner,r.layer);
  check(board.shapes.filter(t=>t.net===j.net).length===seen.size+1&&Math.abs(top+inner-j.lengthMil)<1e-6,
   '延时核对路径不完整 '+j.net);
  const row=estimate(model,j.net,top,inner);
  check(row.within,'未满足指定的估算延时范围 '+j.net);
  return row;
 });
 check(!captured?.size,'原生回读存在额外线段');
 const values=rows.map(t=>t.totalPs);
 return {rows,targetPs:model.targetPs,tolerancePs:model.tolerancePs,spreadPs:round(Math.max(...values)-Math.min(...values)),
  maxErrorPs:Math.max(...rows.map(t=>Math.abs(t.errorPs)))};
}
