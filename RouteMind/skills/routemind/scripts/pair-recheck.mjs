import {parseBoard,topology} from './copper.mjs';
import {routePair} from './pair-route.mjs';
const check=(c,m)=>{if(!c)throw Error(m)};
const canonical=t=>JSON.stringify(t,(k,v)=>k==='globalIndex'?undefined:v);
const compare=(a,b)=>a.length===b.length&&a.sort().every((v,i)=>v===b[i]);
function unpack(d,uuid){
  const host=d?.value,probe=host?.before;
  check(d?.ok===true&&host?.action==='inspect'&&host.target?.uuid===uuid&&host.target.documentType===3&&
    Array.isArray(probe?.ratlines)&&probe.active==='active'&&Array.isArray(probe.details)&&
    probe.passed===(probe.details.length===0),'需要本板完整的原生 DRC 和启用中的飞线');
  const errors=probe.details.flatMap(g=>{
    const items=g.list.flatMap(type=>type.list);
    check(items.length>0&&items.length===g.count&&items.every(e=>e.errorType===g.name),'原生报告明细不完整');
    return items;
  });
  return {errors,rats:probe.ratlines};
}
export function recheckRoute(source,request,candidate,baseline,final){
  const result=routePair(source,request);
  check(result.candidate&&result.candidate===candidate,'候选与按同一请求重算的结果不一致');
  const b=parseBoard(source),jobs=result.report.jobs??[result.report];
  const legs=jobs.flatMap(j=>j.legs.map(l=>({...l,mode:j.mode})));
  const a=unpack(baseline,b.uuid),z=unpack(final,b.uuid);
  const nets=legs.map(s=>s.net);
  const relevant=e=>e.errorType==='Connection Error'&&nets.includes(e.net);
  for(const {net,mode} of legs){
    const list=a.rats.filter(e=>e.net===net);
    check(list.length===1&&list[0].locked===false,'目标网络飞线证据不足或已锁定');
    const rat=list[0],graph=topology(b,net);
    if(mode==='RECONNECT'){
      const ends=graph.ends.map(([id,k])=>({id,p:b.items.get(id)[k]}));
      check(rat.startId!==rat.endId&&['start','end'].every(key=>ends.some(e=>e.id===rat[key+'Id']&&
        Math.hypot(e.p[0]-rat[key]?.x,e.p[1]-rat[key]?.y)<1e-6)),'飞线位置与线头不符');
      const faults=a.errors.filter(e=>relevant(e)&&e.net===net);
      check(faults.length===2&&ends.every(e=>faults.some(f=>f.objs?.length===1&&f.objs[0]===e.id&&
        f.explanation?.param?.type==='ConnectError')),'原生断线对象不符');
    }else{
      const pads=graph.pads;
      check(new Set([rat.startId,rat.endId]).size===2&&[rat.start,rat.end].every(p=>pads.some(s=>
        Math.hypot(s.center[0]-p?.x,s.center[1]-p?.y)<1e-6))&&Math.hypot(rat.start.x-rat.end.x,rat.start.y-rat.end.y)>0,'原生焊盘位置不符');
    }
  }
  check(!z.rats.some(e=>nets.includes(e.net))&&!z.errors.some(relevant),'仍有目标飞线或断线');
  const stable=(old,now)=>compare(old.map(canonical),now.map(canonical).sort());
  check(stable(a.rats.filter(e=>!nets.includes(e.net)),z.rats)&&stable(a.errors.filter(e=>!relevant(e)),z.errors),
    '非目标飞线或 DRC 发生变化');
  return {status:'HOLD',localRouteVerified:true,source:b.digest,candidateSha256:result.report.candidateSha256,
    name:request.name??jobs.map(j=>j.name),mode:result.report.mode??'BATCH',ratlines:[a.rats.length,z.rats.length],drc:[a.errors.length,z.errors.length],
    newLines:legs.map(l=>l.ids.length),newVias:legs.map(l=>l.vias.length),lengthsMil:legs.map(l=>l.lengthMil),
    skewMil:result.report.skewMil??jobs.map(j=>j.skewMil),
    ignored:b.ignored.length,deleted:b.deleted,warning:'原生报告不自带文件摘要。需独立核对采集副本，复查引脚、铺铜、阻抗和时序。'};
}
