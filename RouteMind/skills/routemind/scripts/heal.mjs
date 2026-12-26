// First preserve existing copper with short bridges. Rebuild only failed,
// explicitly listed signals, deriving any embedded exit from existing copper.
import {parseBoard,validateRules,sha,topology,protectedRoute,compare,audit,lineDistance} from './copper.mjs';
import {separation} from './features.mjs';
import {connect,writeConnection,routingStack} from './route.mjs';
import {routePads,padInputs} from './pads.mjs';
import {sizing} from './sizing.mjs';
const requireData=(ok,message)=>{if(!ok)throw Error(message);};
const removable=new Set(['OPEN_HINT','UNROUTED','THIN','ZERO_LENGTH','CONTACT','CLEARANCE','PAD_CONTACT','PAD_CLEARANCE','BOARD_EDGE','KEEP_OUT','KEEP_OUT_MARGIN']);
const same=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<1e-7;
const inWindow=(s,[x,y,r,t])=>s.left>=x&&s.low>=y&&s.right<=r&&s.high<=t;

function inspect(board,rules,job,bounds){
  const {net,widthMil}=job;
  const {pads,tracks}=topology(board,net);
  requireData(pads.length>=2&&pads.length<=12&&pads.every(p=>p.kind==='PAD'&&p.mapped!==false&&
    !protectedRoute(board,p,rules)&&rules.expectedPads?.[p.label]===net)&&
    new Set(pads.map(p=>p.label)).size===pads.length,'引脚不全、重复或受保护 '+net);
  const exits=[];
  for(const s of tracks){
    requireData(inWindow(s,bounds)&&!protectedRoute(board,s,rules)&&s.value.locked===false&&
      !s.value.groupId&&!s.value.partitionId,'已有铜越界、分组或锁定 '+s.id);
    if(!s.via)continue;
    const touches=pads.filter(p=>separation(s,p,lineDistance)<=1e-7);
    if(!touches.length)continue;
    const [p]=touches;
    requireData(touches.length===1&&p.mapped&&p.layer!==null&&
      separation({...s,r:0},p,lineDistance)<=1e-7,'原孔与焊盘关系不明确 '+s.id);
    const joined=tracks.filter(t=>!t.via&&t.layer!==p.layer&&(same(t.a,s.a)||same(t.b,s.a)));
    const layers=new Set(joined.map(t=>t.layer));
    requireData(layers.size===1&&job.via?.layers?.includes(joined[0].layer),'无法唯一确认原孔出线层 '+s.id);
    exits.push({id:s.id,pin:p.label,layer:joined[0].layer});
  }
  requireData(exits.length<=1,'多个盘中孔需单独规划 '+net);
  const widest=Math.max(0,...tracks.filter(t=>!t.via).map(t=>t.r*2));
  return {tracks,escape:exits[0],widest,widthMil};
}

// A remaining via is an endpoint only when exactly one trace lands at its
// centre, no pad touches it and no other same-net branch already uses it.
function bridgeVia(board,rules,job,bounds,step,g){
  const {net,widthMil,via}=job;
  requireData(via&&g.parts===2&&g.ends.length<2,'没有适用的换层配置');
  const pins=[];
  for(const [id,k] of g.ends){
    const s=board.items.get(id);
    requireData(s.r*2===widthMil,'断口与请求线宽不同');
    pins.push({s,p:s[k],outer:s[k==='a'?'b':'a']});
  }
  const used=new Set();
  for(const s of g.tracks.filter(s=>s.via)){
    if(g.pads.some(p=>separation(s,p,lineDistance)<=1e-7))continue;
    const touching=g.tracks.filter(t=>t!==s&&lineDistance(t.a,t.b,s.a,s.a)<=s.r+t.r+1e-7);
    if(touching.length!==1)continue;
    const [t]=touching;
    if(t.via||(!same(t.a,s.a)&&!same(t.b,s.a)))continue;
    requireData(via.layers.includes(t.layer)&&2*s.r>=widthMil,'原孔出线层或孔盘直径不符');
    used.add(t.layer);
    pins.push({anchor:s,p:s.a,s:{id:s.id,net,r:widthMil/2,index:board.routeIndex}});
  }
  requireData(pins.length===2&&!g.connected(...pins.map(p=>p.anchor||p.s)),'原孔与断口无法唯一配对');
  const options=via.layers.filter(l=>!used.has(l)&&!board.lockedLayers.has(l)&&pins.every(p=>p.anchor||p.s.layer===l));
  requireData(options.length,'未授权过孔出口层');
  let best;
  for(const layer of options){
    for(const p of pins)if(p.anchor)p.s.layer=layer;
    routingStack(via,pins[0].s,pins[1].s,board,rules);
    try{
      const result=writeConnection(board,pins,bounds,step,rules,{layers:[layer],maxVias:0,penaltyMil:0},
        pins[0].s.id,pins[1].s.id);
      result.trace.keptVias=pins.filter(p=>p.anchor).map(p=>p.anchor.id);
      if(!best||result.trace.lengthMil<best.trace.lengthMil)best=result;
      if(result.trace.path.length===2)break;
    }catch(e){if(!best&&layer===options.at(-1))throw e;}
  }
  return best;
}

export function heal(source,input,request,pair){
  const base=parseBoard(source);
  requireData(request?.sha256===base.digest&&request.reviewedWindow===true,'请先核对指纹与授权区域');
  const {allowRebuild=[],monitorNets=[],...recipe}=request;
  requireData(Array.isArray(monitorNets)&&monitorNets.length<=32&&new Set(monitorNets).size===monitorNets.length&&
    monitorNets.every(n=>typeof n==='string'&&n.trim()&&base.nets.has(n)),'复查网络清单无效');
  requireData(Object.keys(recipe).every(k=>['sha256','reviewedWindow','jobs','bounds','stepsMil','maxOrders'].includes(k)),'未知修复参数');
  const {bounds,stepsMil,jobs,maxOrders=3}=recipe;
  requireData(Array.isArray(bounds)&&bounds.length===4&&bounds.every(Number.isFinite)&&bounds[0]<bounds[2]&&bounds[1]<bounds[3]&&
    Array.isArray(stepsMil)&&stepsMil.length&&stepsMil.length<=4&&stepsMil.every(x=>Number.isFinite(x)&&x>=0.0001)&&
    new Set(stepsMil).size===stepsMil.length&&Number.isInteger(maxOrders)&&maxOrders>=1&&maxOrders<=6,'区域、试算顺序或网格无效');
  requireData(Array.isArray(jobs)&&jobs.length&&jobs.length<=32&&jobs.every(j=>j&&typeof j.net==='string'&&j.net.trim()&&
    Number.isFinite(j.widthMil)&&j.widthMil>=.0001&&Object.keys(j).every(k=>['net','widthMil','via'].includes(k))),'任务参数无效');
  const nets=new Set(jobs.map(j=>j.net));
  requireData(nets.size===jobs.length&&Array.isArray(allowRebuild)&&new Set(allowRebuild).size===allowRebuild.length&&
    allowRebuild.every(n=>nets.has(n)),'重布授权范围不匹配');
  const prepared=padInputs(source,input,recipe,pair),rules=validateRules(prepared.rules);
  requireData(rules.clearanceMil>0,'需要正间距');
  const before=audit(base,rules),sizes=sizing(base,prepared.req.trackPhysics);
  const report={status:'HOLD',source:base.digest,before:before.counts,rules:prepared.rules,
    skipped:[],bridges:[],plans:[],removed:[],needed:[]};
  const stop=reason=>({candidate:null,report:{...report,reason}});
  if(before.counts.PIN_NET||base.ignored.length)return stop('引脚或未解析对象需要人工复核');
  const cut=new Set(),rebuild=[];
  let current=source,board=base;
  try{
    for(const job of jobs){
      const {net,widthMil}=job;
      const faults=before.issues.filter(f=>f.net===net&&removable.has(f.kind));
      if(!faults.length){report.skipped.push(net);continue;}
      const {tracks,escape,widest}=inspect(base,rules,job,bounds);
      requireData(widthMil>=(rules.minWidthMil[net]??0),'未满足工程线宽 '+net);
      sizes(net,widthMil);
      const g=topology(board,net);
      let reason='没有唯一的同层等宽断口';
      if(faults.length===1&&faults[0].kind==='OPEN_HINT'&&g.parts===2&&g.ends.length<=2&&
        g.ends.every(([id])=>board.items.get(id).r*2===widthMil)&&
        (g.ends.length<2||board.items.get(g.ends[0][0]).layer===board.items.get(g.ends[1][0]).layer)){
        let done=false;
        for(const stepMil of stepsMil)try{
          const pass=g.ends.length===2?connect(board,rules,{net,bounds,stepMil}):bridgeVia(board,rules,job,bounds,stepMil,g);
          const next=parseBoard(pass.text),graph=topology(next,net);
          requireData(graph.parts===1&&!graph.ends.length,'补线复核失败');
          current=pass.text;board=next;report.bridges.push(pass.trace);done=true;break;
        }catch(e){reason=e.message;}
        if(done)continue;
      }
      const ids=tracks.filter(s=>s.id!==escape?.id).map(s=>s.id);
      report.plans.push({net,issues:faults.map(f=>f.kind),reason,escape,ids});
      if(ids.length&&!allowRebuild.includes(net)){report.needed.push(net);continue;}
      requireData(widthMil>=widest,'整网重布不能缩窄旧线 '+net);
      for(const id of ids)cut.add(id);
      rebuild.push(escape?{...job,escape}:job);
    }
    if(report.needed.length)return stop('部分网络需整网重布，请复核 plans 与 allowRebuild');
    if(!report.bridges.length&&!rebuild.length)return stop('范围内没有可处理的问题');
    const strip=b=>{
      const rows=new Set([...cut].map(id=>b.items.get(id).index));
      return b.rows.filter((_,i)=>!rows.has(i)).join('\n');
    };
    const baseline=strip(base);
    if(rebuild.length){
      const clean=strip(board);
      const result=routePads(clean,prepared.rules,{...prepared.req,sha256:sha(clean),refine:true,jobs:rebuild});
      report.routing=result.report;
      if(!result.candidate)return stop(result.report.reason??'无法完成整组重布');
      current=result.candidate;
    }
    const selected=[...report.bridges.map(b=>b.net),...rebuild.map(j=>j.net)];
    const check=compare(baseline,current,rules,selected);
    if(check.status==='HOLD')return stop(check.reasons.join(' / '));
    const final=parseBoard(current);
    for(const s of base.shapes){
      const kept=final.items.get(s.id);
      requireData(cut.has(s.id)?!kept:kept&&base.rows[s.index]===final.rows[kept.index],'未授权的铜变化 '+s.id);
    }
    for(const net of selected){
      const graph=topology(final,net);
      requireData(graph.parts===1&&!graph.ends.length,'仍有断口或分离铜 '+net);
    }
    const unselected=monitorNets.filter(n=>!nets.has(n));
    const outstanding=unselected.length?audit(final,{...rules,checkNets:unselected}).issues.filter(i=>unselected.includes(i.net)):[];
    return {candidate:current,report:{...report,status:check.status,nets:selected,removed:[...cut],added:check.changed,
      sha256:check.sha256,after:check.after,unselected,outstanding,
      warning:(outstanding.length?'只完成所选范围，仍有 '+outstanding.length+' 项未选问题。':'')+check.warning}};
  }catch(e){return stop(e.message);}
}
