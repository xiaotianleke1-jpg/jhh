// Differential pair inventory and geometric screening. Length is accumulated
// over straight segments and resolved DOT arcs, not propagation time or impedance.
import {lineDistance,topology} from './copper.mjs';
import {trackDistance} from './arcs.mjs';
const ok=(condition,msg)=>{if(!condition)throw Error(msg);};
const trim=n=>Number.isFinite(n)?+n.toFixed(6):null;
const d=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
const length=s=>s.arcLength??d(s.a,s.b);
const tol=1e-6;
function evidence(b){
  const labels=new Map(),pairs=b.pairs.map(p=>({...p,source:'DIFFERENTIAL_PAIR'}));
  for(const [net,meta] of b.nets){
    const name=meta.differentialName;
    if(!name)continue;
    if(!labels.has(name))labels.set(name,[]);
    labels.get(name).push({net,positive:meta.isPositiveNet});
  }
  for(const [name,members] of labels)if(!pairs.some(p=>p.name===name)){
    const find=pol=>members.filter(m=>m.positive===pol).map(m=>m.net);
    pairs.push({name,positive:find(true)[0],negative:find(false)[0],source:'NET'});
  }
  const counts=new Map();
  for(const p of pairs)for(const n of [p.positive,p.negative])counts.set(n,(counts.get(n)??0)+1);
  return pairs.map(p=>{
    const issues=[];
    if(!p.name||pairs.filter(q=>p.name===q.name).length!==1)issues.push('PAIR_NAME');
    if(!p.positive||!p.negative||p.positive===p.negative)issues.push('PAIR_MEMBERS');
    for(const [net,polarity] of [[p.positive,true],[p.negative,false]]){
      const meta=b.nets.get(net);
      if(!meta||counts.get(net)!==1)issues.push('PAIR_NET');
      if(meta?.differentialName&&
         (meta.differentialName!==p.name||meta.isPositiveNet!==polarity))issues.push('PAIR_POLARITY');
    }
    if(labels.has(p.name)){
      const members=labels.get(p.name);
      if(members.length!==2||![p.positive,p.negative].every((n,i)=>
        members.some(m=>m.net===n&&m.positive===(i===0))))issues.push('PAIR_LABELS');
    }
    return {...p,issues:[...new Set(issues)]};
  });
}
// Only count the common projection of two parallel segments. Merge intervals
// so splitting a line into several records cannot change its coverage.
function parallel(x,y){
  if(x.type==='ARC'||y.type==='ARC')return;
  const len=length(x),other=length(y);
  if(!len||!other||x.layer!==y.layer)return;
  const dx=(x.b[0]-x.a[0])/len,dy=(x.b[1]-x.a[1])/len;
  if(Math.abs(dx*(y.b[1]-y.a[1])-dy*(y.b[0]-y.a[0]))>0.0003)return;
  const along=q=>(q[0]-x.a[0])*dx+(q[1]-x.a[1])*dy;
  const a=along(y.a),b=along(y.b),lo=Math.max(0,Math.min(a,b)),hi=Math.min(len,Math.max(a,b));
  if(hi-lo<tol)return;
  const gap=Math.abs((y.a[0]-x.a[0])*dy-(y.a[1]-x.a[1])*dx)-x.r-y.r;
  return {lo,hi,gap};
}
export function overlap(a,b,limits,visit){
  let sum=0;
  for(const s of a){
    const ranges=[];
    for(const t of b){
      const span=parallel(s,t);
      if(!span||span.gap+tol<limits.minGapMil||span.gap>limits.maxGapMil+tol)continue;
      ranges.push(span);
    }
    let end=0;
    for(const {lo,hi} of ranges.sort((a,b)=>a.lo-b.lo)){
      const start=Math.max(end,lo);
      if(visit&&hi>start)visit(s,start,hi);
      sum+=Math.max(0,hi-start);end=Math.max(end,hi);
    }
  }
  return sum;
}
export function pairScan(board,config={}){
  ok(config&&typeof config==='object'&&!Array.isArray(config)&&
    Object.keys(config).every(k=>['name','maxSkewMil','minGapMil','maxGapMil','minWidthMil','maxUnpairedMil','maxViaDifference'].includes(k)),
    '未知的差分检查参数');
  const {name,...limits}=config;
  ok(name===undefined||typeof name==='string'&&name.trim(),'差分对名称无效');
  ok(Object.values(limits).every(n=>Number.isFinite(n)&&n>=0),'差分约束必须为非负数');
  const checkGap=limits.maxGapMil!==undefined;
  ok(!checkGap||limits.maxGapMil>=limits.minGapMil,'平行覆盖需要完整的最小和最大间距');
  ok(checkGap||limits.maxUnpairedMil===undefined,'计算未配对长度需要指定间距范围');
  const pairs=evidence(board).filter(p=>name===undefined||p.name===name);
  ok(!name||pairs.length,'找不到已声明的差分对');
  const groups=new Map();
  for(const s of [...board.shapes,...(board.arcs??[])]){
    if(!groups.has(s.net))groups.set(s.net,[]);
    groups.get(s.net).push(s);
  }
  const records=pairs.map(p=>{
    const sides=[p.positive,p.negative].map(n=>groups.get(n)??[]);
    const lines=sides.map(ss=>ss.filter(s=>!s.via)),issues=[...p.issues];
    const legs=lines.map((ss,i)=>{
      const net=i?p.negative:p.positive;
      const lengthMil=ss.reduce((n,s)=>n+length(s),0),widths=[...new Set(ss.map(s=>2*s.r))];
      if(!ss.length)issues.push('MISSING_TRACK');
      if(widths.some(w=>w+tol<limits.minWidthMil))issues.push('WIDTH');
      if(ss.some(s=>length(s)<tol))issues.push('ZERO_LENGTH');
      const curves=ss.filter(s=>s.type==='ARC');
      if(board.unsupportedArcNets?.has(net))issues.push('UNKNOWN_ARC');
      if(curves.length)issues.push('ARC_REVIEW');
      const info={net,lengthMil:trim(lengthMil),widths,lines:ss.length-curves.length,vias:sides[i].length-ss.length,
        ...(curves.length?{arcs:curves.length,arcMil:trim(curves.reduce((sum,s)=>sum+length(s),0))}:{}),
        layers:[...new Set(ss.map(s=>s.layer))].sort((a,b)=>a-b)};
      if(net&&ss.length){
        const graph=topology(board,net);
        Object.assign(info,{parts:graph.parts,pads:graph.pads.length,looseEnds:graph.ends});
        if(graph.parts!==1)issues.push('DISCONNECTED');
        if(graph.ends.length)issues.push('FREE_END');
        if(graph.pads.length!==2)issues.push('ENDPOINT_REVIEW');
      }
      if(checkGap&&ss.length){
        info.unpairedMil=trim(Math.max(0,lengthMil-overlap(ss,lines[1-i],limits)));
        if(info.unpairedMil>limits.maxUnpairedMil+tol)issues.push('UNPAIRED');
      }
      return info;
    });
    let nearest,space=Infinity;
    for(const a of sides[0])for(const b of sides[1]){
      if(!a.via&&!b.via&&a.layer!==b.layer)continue;
      const gap=trackDistance(a,b,lineDistance)-a.r-b.r;
      if(gap<space){
        space=gap;nearest={a:a.id,b:b.id,layer:a.layer??b.layer,via:a.via||b.via,gapMil:trim(gap)};
      }
    }
    const skewMil=lines.every(ss=>ss.length)?trim(Math.abs(legs[0].lengthMil-legs[1].lengthMil)):null;
    if(skewMil!==null&&skewMil>limits.maxSkewMil+tol)issues.push('SKEW');
    if(Math.abs(legs[0].vias-legs[1].vias)>limits.maxViaDifference)issues.push('VIA_COUNT');
    if(space<=tol)issues.push('CONTACT');else if(space+tol<limits.minGapMil)issues.push('GAP');
    return {...p,legs,skewMil,nearest,issues:[...new Set(issues)]};
  });
  const counts={};
  for(const p of records)for(const k of p.issues)counts[k]=(counts[k]??0)+1;
  return {status:board.ignored.length||board.deleted||!records.length?'INCOMPLETE':records.some(r=>r.issues.length)?'REVIEW':'GEOMETRY_ONLY',
    uuid:board.uuid,sha256:board.digest,ignored:board.ignored.length,deleted:board.deleted,limits,pairs:records,counts,
    warning:'含已识别的直线与两点圆弧。间距不含焊盘。圆弧不计入平行覆盖，含弧线的网络仅供复核。未计换层距离、铺铜和传播延迟。须核实原生飞线、阻抗、回流和电气约束。'};
}
