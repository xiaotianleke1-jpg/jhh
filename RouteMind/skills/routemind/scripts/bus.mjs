// A bus is added as one transaction. Keep original lines, vias, attributes
// and all rule objects byte-identical. IDs are derived from the plan.
import {parseBoard,sha,topology,lineDistance} from './copper.mjs';
import {hit} from './features.mjs';
import {escapes,gap} from './escape.mjs';
import {channelGrid} from './bus-grid.mjs';
import {simplify,matchLengths,total,length} from './bus-length.mjs';
import {validateTiming,traceLimit,measureTiming} from './bus-time.mjs';
import {isDeepStrictEqual as equal} from 'node:util';
import {readEvidence,boardRules} from './terminals.mjs';
import {inspected} from './legacy.mjs';
import {isolatePours} from './pair-pours.mjs';
import {readFileSync} from 'node:fs';
const check=(v,msg)=>{if(!v)throw Error(msg)};
const round=x=>+x.toFixed(6);
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const segments=(path,net,layer,r)=>path.slice(1).map((p,i)=>({net,layer,a:path[i],b:p,r,via:false}));
function inspectPath(path,net){
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],dx=Math.abs(b[0]-a[0]),dy=Math.abs(b[1]-a[1]);
    check(dist(a,b)>.1&&(dx<1e-6||dy<1e-6||Math.abs(dx-dy)<1e-6),'存在非 45 度或极短走线 '+net);
    if(i>1){
      const p=path[i-2];
      check((a[0]-p[0])*(b[0]-a[0])+(a[1]-p[1])*(b[1]-a[1])+1e-6>=dist(p,a)*dist(a,b)*Math.SQRT1_2,'存在急转弯 '+net);
    }
  }
}
// On short chamfers the width of two non-adjacent strokes can overlap
// without the centreline turning back. Require strict forward progress on
// every segment of the intervening local chain, including the two strokes.
export function forwardBend(all,s,t){
  const i=all.lastIndexOf(t);
  if(i<0||all.length-i>4)return false;
  const dx=s.b[0]-t.a[0],dy=s.b[1]-t.a[1];
  return [...all.slice(i),s].every((q,k,chain)=>!q.via&&q.net===s.net&&q.layer===s.layer&&
    (!k||dist(chain[k-1].b,q.a)<1e-7)&&(q.b[0]-q.a[0])*dx+(q.b[1]-q.a[1])*dy>.01);
}
export function checkCopper(b,r,routes,allowChamfer=false){
  const all=[],fixed=[...b.shapes,...b.arcs],features=[...b.features,...b.guards];
  const cfg={clearanceMil:r.padGapMil,keepoutMarginMil:r.padGapMil,edgeMarginMil:r.edgeMil};
  let minNew=Infinity,minExisting=Infinity;
  for(const {link,path,net} of routes){
    check(path.length>=2,'内层走线长度不足 '+net);
    inspectPath(path,net);inspectPath(link.path,net);
    const inner=segments(path,net,r.layer,r.widthMil/2);
    check(dist(link.at,path[0])+r.widthMil/2<r.diameterMil/2&&dist(link.pad.center,path.at(-1))+r.widthMil/2<link.pad.r,'未接到过孔或焊盘');
    for(const s of [...link.all,...inner]){
      for(const t of fixed){
        if(!s.via&&!t.via&&s.layer!==t.layer)continue;
        const d=gap(s,t);
        check(d+1e-7>=(s.via&&t.via?r.holeGapMil:r.clearanceMil),'与现有铜冲突 '+net+' '+t.id);
        minExisting=Math.min(minExisting,d);
      }
      for(const t of all){
        if(!s.via&&!t.via&&s.layer!==t.layer)continue;
        const d=gap(s,t);
        if(s.net===t.net){
          if(!s.via&&!t.via&&t!==all.at(-1))check(d>1e-6||allowChamfer&&forwardBend(all,s,t),'线段自交 '+net);
          continue;
        }
        check(d+1e-7>=(s.via&&t.via?r.holeGapMil:r.clearanceMil),'新线之间冲突 '+net+' '+t.net);
        minNew=Math.min(minNew,d);
      }
      for(const f of features){
        if(f.guard&&f.id===r.region?.id&&f.reason==='约束区域')continue;
        if(!s.via&&(f===link.pad&&s.layer===r.layer||f===link.source&&s.layer===1))continue;
        check(hit(s,f,cfg,lineDistance,true)===undefined,'与焊盘或区域冲突 '+net+' '+f.id);
      }
      all.push(s);
    }
  }
  const minimum=d=>Number.isFinite(d)?round(d):null;
  return {betweenNetsMil:minimum(minNew),toExistingMil:minimum(minExisting)};
}
function writeRoutes(b,r,routes){
  const added=[],ids=new Set(),index=b.routeIndex,cr=b.rows[index].endsWith('\r')?'\r':'';
  const put=(type,value)=>{
    const id=sha(JSON.stringify(['bus',b.digest,type,value])).slice(0,16);
    check(!ids.has(id)&&!b.items.has(id)&&!b.arcs.some(a=>a.id===id),'图元编号冲突');
    ids.add(id);
    added.push(JSON.stringify({type,id,ticket:1})+'||'+JSON.stringify(value)+'|'+cr);
    return id;
  };
  const jobs=routes.map(t=>{
    const {net,link,path}=t;
    const base={partitionId:'',groupId:0,netName:net};
    const lines=ss=>ss.map(s=>put('LINE',{...base,layerId:s.layer,startX:s.a[0],startY:s.a[1],endX:s.b[0],endY:s.b[1],
      width:r.widthMil,locked:false,zIndex:-1}));
    const top=lines(link.lines);
    const via=put('VIA',{...base,ruleName:'',centerX:link.at[0],centerY:link.at[1],holeDiameter:r.holeMil,
      viaDiameter:r.diameterMil,viaType:'NORMAL',topSolderExpansion:null,bottomSolderExpansion:null,locked:false,unusedInnerLayers:[]});
    const inner=lines(segments(path,net,r.layer,r.widthMil/2));
    return {net,from:link.source.label,to:link.pad.label,at:link.at,via,top,inner,initialMil:round(t.untuned),
      lengthMil:round(total(t)),jogs:t.jogs};
  });
  const rows=[...b.rows];rows.splice(index,0,...added);
  return {candidate:rows.join('\n'),jobs};
}
const keys=(obj,allowed)=>check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).every(k=>allowed.includes(k)),'不支持的配置字段');
const empty=v=>v&&typeof v==='object'&&Object.keys(v).length===0;
const positive=n=>Number.isFinite(n)&&n>0;
const canonical=items=>items.map(e=>JSON.stringify(e,(k,v)=>k==='globalIndex'?undefined:v)).sort();
const spread=a=>round(Math.max(...a)-Math.min(...a));
export function validate(proof,r,existing=false){
  const {state:{b}}=proof;
  const sizes=[...(existing?[]:['pitchMil']),'widthMil','diameterMil','holeMil','clearanceMil','holeGapMil','padGapMil','edgeMil',
    'targetMil','toleranceMil','marginMil'];
  keys(r,[...sizes,'sha256','acceptIgnored','acceptDeleted','from','to','layer','stepMil','region','nets','avoid',...(existing?[]:['timing'])]);
  if(Object.hasOwn(r,'timing'))validateTiming(r.timing,r.nets);
  check(b.digest===r.sha256&&r.acceptIgnored===b.ignored.length&&r.acceptDeleted===b.deleted,'版本或复核记录不匹配');
  const modeled=new Set([...b.guards,...b.arcs].map(g=>g.id));
  check(!b.guardFailures.length&&!b.unsupportedArcNets.size&&b.ignored.every(id=>modeled.has(id)),'存在无避让范围的铜对象');
  check(['from','to'].every(k=>typeof r[k]==='string'&&r[k].trim())&&r.from!==r.to,'需要两个不同位号');
  check(r.nets===undefined||Array.isArray(r.nets)&&r.nets.length&&new Set(r.nets).size===r.nets.length&&
    r.nets.every(n=>typeof n==='string'&&n.trim()),'所选网络重复或无效');
  check(b.layers.get(1)==='TOP'&&b.layers.get(2)==='BOTTOM'&&b.layers.get(r.layer)==='SIGNAL'&&
    ![...b.layers].some(([l,k])=>['TOP','BOTTOM','SIGNAL','PLANE','INTERNAL'].includes(k)&&b.lockedLayers.has(l)),
    '需要完整的未锁定内层信号板');
  check(sizes.every(k=>positive(r[k]))&&[.5,1].includes(r.stepMil)&&r.toleranceMil<r.targetMil&&
    r.widthMil>=3&&r.clearanceMil>=4&&r.holeGapMil>=5&&r.padGapMil>=5&&r.edgeMil>=12&&
    (existing||r.marginMil>=2*r.pitchMil)&&r.diameterMil>=r.holeMil+8&&r.diameterMil>=r.widthMil+2,'实验参数或孔环余量不合格');
  const index=boardRules(b);
  const defaults=kind=>[...index.rules].filter(([k,v])=>JSON.parse(k)[1]===kind&&v.ruleState==='DEFAULT');
  const holes=defaults('RADIUS'),h=holes[0]?.[1].ruleContext;
  check(holes.length===1&&h.unit==='mil'&&r.diameterMil>=2*h.minRadius&&r.diameterMil<=2*h.maxRadius&&
    r.holeMil>=2*h.minInner&&r.holeMil<=2*h.maxInner,'默认通孔规则不匹配');
  const design=proof.netlist.designRule;
  const widths=Object.values(design.trackPhysics).filter(v=>v.isDefault);
  check(widths.length===1&&widths[0].unit==='mil'&&[1,r.layer].every(l=>{
    const t=widths[0].strokeValue[l];
    return t&&t.min<=r.widthMil&&r.widthMil<=t.max;
  }),'网表默认线宽不匹配');
  const safe=defaults('SAFE');
  const spacing=v=>{
    const c=v?.ruleContext,m=c?.safeSpacing?.[0]?.content;
    check(c?.unit==='mil'&&c.isForAll==='ALL'&&c.safeSpacing.length===1&&c.safeSpacing[0].isOpen&&
      Array.isArray(m)&&m.length===13&&m.every((row,i)=>row.length===(i<11?i+1:i)&&row.every(positive))&&
      r.clearanceMil>=Math.max(m[0][0],m[2][0])&&r.padGapMil>=Math.max(m[1][0],m[2][1],m[3][0],m[3][2])&&r.holeGapMil>=m[2][2]&&r.edgeMil>=Math.max(...m.flat()),
      '间距矩阵未复核或低于约束');
  };
  check(safe.length===1,'缺少唯一默认间距');spacing(safe[0][1]);
  if(r.region!==undefined){
    keys(r.region,['id','safeRule']);
    const {id,safeRule}=r.region;
    const region=index.regions.get(id),selector=index.selectors.get(JSON.stringify(['RULE_SELECTOR',['REGION',id]]));
    const rule=index.rules.get(JSON.stringify(['RULE','SAFE',safeRule]));
    check(region?.regionType==='CONSTRAINT'&&region.layerId===1&&region.locked===false&&
      !region.groupId&&!region.partitionId&&Array.isArray(region.prohibitType)&&region.prohibitType.length===0&&
      rule?.ruleState==='NORMAL'&&selector?.ruleKeyValue?.SAFE===safeRule&&empty(selector.copperValue)&&empty(selector.innerPlaneValue)&&
      Object.keys(selector.ruleKeyValue).every(k=>['SAFE','DIFFER_ENTAIL'].includes(k)),'不能解除禁止区或未知选择器');
    spacing(rule);
  }
  return index;
}
export function requireOrdinary(proof,index,net){
  const {state:{b},netlist}=proof;
  const sel=index.selectors.get(JSON.stringify(['RULE_SELECTOR',['NET',net]]));
  check(net&&b.nets.has(net)&&!b.specialNets.has(net)&&!b.nets.get(net).netType&&
    !b.nets.get(net).differentialName&&!b.nets.get(net).equalLengthGroupName&&
    !Object.values(netlist.differentialPair).some(d=>[d.positiveNet,d.negativeNet].includes(net))&&
    !Object.values(netlist.equalLengthNetGroup).some(g=>JSON.stringify(g).includes(JSON.stringify(net)))&&
    netlist.designRule.netRule[net]?.ruleMap?.TrackPhysics===''&&empty(sel?.ruleKeyValue)&&
    empty(sel.copperValue)&&empty(sel.innerPlaneValue),'不接受差分、等长、网络类或特殊规则网络 '+net);
}
function candidates(proof,r,index){
  const {state:{b,host,rows},rats,errors}=proof;
  const selected=[r.from,r.to].map(ref=>{
    const c=host.filter(x=>x.ref===ref);
    check(c.length===1&&!c[0].locked,'位号不存在、重复或已锁定 '+ref);
    return c[0];
  });
  const result=[];
  for(const rat of rats){
    const net=rat.net;
    const records=rows.filter(p=>p.net===net);
    const ends=selected.map(c=>records.find(p=>p.ref===c.ref));
    if(!ends.every(Boolean)||r.nets&&!r.nets.includes(net))continue;
    const [src,dst]=ends;
    requireOrdinary(proof,index,net);
    const graph=topology(b,net);
    check(records.length===2&&graph.pads.length===2&&!graph.tracks.length&&rats.filter(t=>t.net===net).length===1&&
      rat.locked===false&&rat.startId!==rat.endId&&Math.abs(dist(src.xy,dst.xy)-rat.length)<1e-6,
      '需要未布线的点对点网络 '+net);
    const errs=errors.filter(e=>e.net===net&&e.errorType==='Connection Error');
    check(errs.length===2&&src.layer===1&&!src.hole&&dst.layer===12&&dst.plated&&dst.hole==='ROUND',
      '需要顶层焊盘至金属化通孔的断路证据 '+net);
    const pads=ends.map((p,i)=>{
      const point=rat.startId===p.hostId?rat.start:rat.endId===p.hostId?rat.end:null;
      const f=graph.pads.find(f=>f.id===p.id);
      const type=i?'TH Pad':'SMD Pad';
      check(point&&dist(p.xy,[point.x,point.y])<1e-6&&f?.mapped&&f.r>=r.widthMil/2+1&&
        (i===0||dist(f.a,f.b)<1e-6)&&errs.some(e=>{
          const o=e.explanation.errData;
          return e.objs?.length===1&&e.objs[0]===p.hostId&&e.errorObjType===type&&
            e.explanation.param?.type==='ConnectError'&&o.obj1===p.hostId&&o.obj1Type===type&&o.net===net&&o.layerIds?.includes(p.layer);
        }),'原生飞线、DRC、焊盘或位置不符 '+net);
      return f;
    });
    result.push({net,source:pads[0],pad:pads[1]});
  }
  check(result.length>0&&result.length<=16&&(!r.nets||result.length===r.nets.length),'没有匹配的待布总线或目标数超限');
  return result.sort((a,b)=>a.net<b.net?-1:a.net>b.net?1:0);
}
export function addAvoid(b,r){
  if(r.avoid!==undefined){
    check(Array.isArray(r.avoid)&&r.avoid.length<=32,'避让区过多');
    for(const [i,box] of r.avoid.entries()){
      check(Array.isArray(box)&&box.length===4&&box.every(Number.isFinite)&&box[0]<box[2]&&box[1]<box[3],'避让框无效');
      const [left,low,right,high]=box,vertices=[[left,low],[left,high],[right,high],[right,low]];
      b.features.push({id:'user-'+i,left,low,right,high,vertices,layer:null,kind:'KEEP_OUT',track:true,via:true,r:0});
    }
  }
}
function plan(src,data,r){
  check(sha(src)===r?.sha256,'板图指纹不匹配');
  const proof=readEvidence(src,data,true);
  return routeStep(src,proof,r);
}
function fanout(sources,b,r){
  const first=escapes(sources,b,r);
  if(first.sets.length)return {fan:first,siteDelta:0};
  // Shift trial sites by at most 0.15 mil per coordinate. Keep all clearances.
  for(const delta of [-.1,.1,-.05,.05]){
    const fan=escapes(sources,b,{...r,pitchMil:+(r.pitchMil+delta).toFixed(5)});
    if(fan.sets.length)return {fan,siteDelta:delta};
  }
  const outer=escapes(sources,b,r,true);
  if(outer.sets.length)return {fan:outer,siteDelta:0,outer:true};
  throw Error('找不到互不冲突的引脚扇出');
}
function routeStep(src,proof,r,reserved=new Map(),protectedSites){
  // Rules and native evidence always refer to the original board. Only the
  // obstacle geometry evolves between banks. Re-bind pads to the current copy.
  const index=validate(proof,r);
  const current=sha(src)===proof.state.b.digest?proof.state.b:parseBoard(src);
  const b={...current,guards:proof.state.b.guards,features:[...current.features],shapes:[...current.shapes,...(protectedSites??[])]};
  const inputs=candidates({...proof,state:{...proof.state,b}},r,index);
  addAvoid(b,r);
  // The strobe pair of each pending group receives a temporary search margin
  // for its data tracks. No design rule or strobe geometry is written.
  const search=reserved.size?{...b,shapes:b.shapes.map(s=>s.layer===r.layer&&reserved.has(s.net)?
    {...s,r:s.r+reserved.get(s.net)}:s)}:b;
  const sources=inputs.map(l=>l.source);
  const {fan,siteDelta,outer}=fanout(sources,b,r);
  const attempts=[];
  for(const set of fan.sets.slice(0,3)){
    const links=inputs.map(l=>({...set.escapes.find(q=>q.net===l.net),...l}));
    const grid=channelGrid(search,links,r);
    // Try routing from each bank of the bundle. A lateral cost biases
    // successive tracks to the same edge and reserves room for later nets.
    const normal=[[1,1],[1,-1],[0,1],[0,-1]];
    const dense=[[1,1,.002],[1,-1,-.002],[0,1,.002],[0,-1,-.002]];
    for(const [axis,sign,strong] of (siteDelta?[...dense,...normal]:[...normal,...dense])){
      const order=[...links].sort((a,b)=>sign*(a.pad.center[axis]-b.pad.center[axis]));
      const routes=[],attempt={order:order.map(l=>l.net),expanded:0};
      attempts.push(attempt);
      for(const link of order){
        const ans=grid.solve(link,routes,{side:strong??sign*.0008,bias:.54,bend:0,reverse:!!strong});
        attempt.expanded+=ans.expanded;
        if(!ans.path){attempt.stopped=link.net;break;}
        routes.push({...ans,link});
      }
      if(routes.length!==links.length)continue;
      if(r.timing){
        try{for(const t of routes)t.limit=traceLimit(r.timing,t.net,length(t.link.path))}
        catch(e){attempt.stopped=e.message;continue}
      }
      const matched=t=>Math.abs(total(t)-(t.limit??r).targetMil)<=(t.limit??r).toleranceMil;
      simplify(routes,grid);
      const plain=routes.map(t=>[...t.path]);
      for(const ratio of (strong?[.32,.45,0]:[0,.32])){
        for(const [i,t] of routes.entries())t.path=[...plain[i]];
        matchLengths(routes,grid,r,ratio);
        if(routes.every(matched)){
          if(ratio)attempt.bayRatio=ratio;
          break;
        }
      }
      if(!routes.every(matched)){
        attempt.stopped='LENGTH';continue;
      }
      let gaps;
      try{gaps=checkCopper(b,r,routes,!!protectedSites);}catch(e){attempt.stopped=e.message;continue;}
      const {candidate,jobs}=writeRoutes(b,r,routes),after=parseBoard(candidate);
      const added=jobs.flatMap(j=>[...j.top,j.via,...j.inner]);
      const newRows=new Set(added.map(id=>after.items.get(id)?.index));
      check(newRows.size===added.length&&!newRows.has(undefined)&&after.rows.filter((_,i)=>!newRows.has(i)).join('\n')===src&&
        equal(b.ignored,after.ignored)&&after.deleted===b.deleted&&added.every(id=>!proof.state.idx.used.has(id)),
        '候选回读后出现范围外改动');
      for(const j of jobs){
        const graph=topology(after,j.net);
        check(graph.parts===1&&graph.ends.length===0&&graph.pads.length===2&&graph.tracks.length===j.inner.length+j.top.length+1,
          '候选网络未完整连通 '+j.net);
      }
      return {proof,candidate,report:{status:'HOLD',source:b.digest,candidateSha256:after.digest,jobs,
        ...(r.timing?{timing:measureTiming(after,r,jobs)}:{}),
        lines:added.length-jobs.length,vias:jobs.length,initialSpreadMil:spread(jobs.map(j=>j.initialMil)),
        spreadMil:spread(jobs.map(j=>j.lengthMil)),gaps,...(outer?{outer:true}:{}),...(siteDelta?{siteDelta}:{}),fanoutChoices:fan.counts,attempts,
        warning:'必须在独立副本重铺并重新采集验证。平面长度不等于传播延时，未核对阻抗、参考平面、时序或原理图。'}};
    }
  }
  throw Error('未完成整组布线，未输出候选 '+JSON.stringify(attempts.map(a=>a.stopped)));
}
export function routeBanks(src,data,groups,lanes=[]){
  check(groups.length>=2,'需提供二至四组互不重复的数据网络');
  return routePrepared(readEvidence(src,data,true),src,groups,lanes);
}
// First allocate BGA sites across banks, in order of scarcity. The
// envelopes are search obstacles only. Each bank is still checked against
// all previous real tracks, and every envelope is removed before its turn.
function protectSites(proof,groups,order){
  const sites=[],fixed=[...proof.state.b.shapes];
  for(const i of order){
    const r=groups[i],b={...proof.state.b,shapes:fixed,features:[...proof.state.b.features]};
    const pads=candidates(proof,r,validate(proof,r)).map(t=>t.source);
    addAvoid(b,r);
    const {fan,outer}=fanout(pads,b,r);
    const obstacles=fan.sets[0].escapes.flatMap(e=>e.all.map(s=>({...s,
      left:Math.min(s.a[0],s.b[0])-s.r,right:Math.max(s.a[0],s.b[0])+s.r,
      low:Math.min(s.a[1],s.b[1])-s.r,high:Math.max(s.a[1],s.b[1])+s.r})));
    sites[i]={obstacles,outer};fixed.push(...obstacles);
  }
  return sites;
}
// The caller has already checked any added gap segments against the
// original evidence. Treat them as fixed obstacles in every search.
export function routePrepared(proof,src,groups,lanes){
  const all=groups.flatMap(g=>g.nets);
  check(groups.length>=1&&groups.length<=4&&new Set(all).size===all.length&&
    groups.every(g=>Array.isArray(g.nets)&&g.nets.length>0&&g.nets.length<=8),'需提供一至四组互不重复的数据网络');
  const priority=groups.map(g=>{
    const b={...proof.state.b,features:[...proof.state.b.features]};
    const pads=candidates(proof,g,validate(proof,g)).map(t=>t.source);
    addAvoid(b,g);
    return fanout(pads,b,g).fan.sets.length;
  });
  const order=groups.map((_,i)=>i).sort((a,b)=>priority[a]-priority[b]);
  const orders=order.length===1?[order]:[order,order.toReversed()];
  if(order.length>2)for(let i=1;i<order.length;i++)orders.push([...order.slice(i),...order.slice(0,i)]);
  const rejected=[];
  let sites;
  if(order.length>2){
    try{sites=protectSites(proof,groups,order);}
    catch(e){rejected.push({sequence:order,reason:e.message.slice(0,240)});}
  }
  const trials=orders.map(sequence=>({sequence}));
  if(sites){
    const sequence=order.toSorted((a,b)=>Number(!!sites[b].outer)-Number(!!sites[a].outer));
    trials.unshift({sequence,sites});
  }
  for(const {sequence,sites:layout} of trials){
    let candidate=src;
    const banks=[];
    for(const i of sequence){
      try{
        const reserved=new Map();
        const future=sequence.slice(sequence.indexOf(i)+1);
        for(const j of layout&&layout[i].outer?[]:future){
          const g=groups[j],lane=lanes.find(l=>g.nets.every(n=>l.data.includes(n)));
          const half=Math.ceil(g.nets.length/2);
          const margin=half*(Math.ceil(g.widthMil+g.clearanceMil)+Math.ceil(g.padGapMil+g.stepMil));
          for(const n of lane?.strobe??[])reserved.set(n,margin);
        }
        const next=routeStep(candidate,proof,groups[i],reserved,layout&&future.flatMap(j=>layout[j].obstacles));
        banks[i]=next.report;
        candidate=next.candidate;
      }catch(e){
        rejected.push({sequence,at:i,reason:e.message.slice(0,240)});
        break;
      }
    }
    if(banks.filter(Boolean).length!==groups.length)continue;
    const after=parseBoard(candidate),jobs=banks.flatMap(g=>g.jobs);
    const ids=jobs.flatMap(j=>[...j.top,j.via,...j.inner]);
    const indexes=new Set(ids.map(k=>after.items.get(k)?.index));
    check(indexes.size===ids.length&&!indexes.has(undefined)&&jobs.length===all.length&&
      after.rows.filter((_,i)=>!indexes.has(i)).join('\n')===src,'联合布线回读发现范围外修改');
    const report={source:proof.state.b.digest,candidateSha256:after.digest,status:'HOLD',jobs,
      lines:ids.length-jobs.length,vias:jobs.length,sequence,rejected,...(layout?{preallocated:true}:{}),banks:banks.map(t=>({...t,candidateSha256:after.digest})),
      warning:'多组走线待重铺和工程复核，统计目标不能验证时序。'};
    return {proof,candidate,report};
  }
  throw Error('多组布线未全部完成，未写出部分结果 '+JSON.stringify(rejected));
}
export function routeBus(src,data,r){
  const {candidate,report}=plan(src,data,r);
  return {candidate,report};
}

// The same native snapshots must agree across four independent projects.
export function nativeBus(b,target,data,nets,unrouted=new Set(),padVias=new Map()){
  const v=data?.value;
  check(data?.ok===true&&['tabId','uuid','parentProjectUuid','documentType'].every(k=>target[k]&&v?.target?.[k]===target[k]),
    '过孔报告工程或图页不匹配');
  const remain=new Map(b.shapes.filter(s=>s.via).map(s=>[s.id,s]));
  check(Array.isArray(v.vias)&&v.vias.length===remain.size,'原生过孔数量不匹配');
  for(const row of v.vias){
    check(Array.isArray(row)&&row.length===8,'过孔记录不完整');
    const [id,net,x,y,d,h,locked,type]=row,s=remain.get(id);
    check(s&&s.net===net&&s.value.viaType==='NORMAL'&&type===0&&locked===s.value.locked&&
      [x,y,d,h].every(Number.isFinite)&&dist(s.a,[x,y])<1e-6&&s.r*2===d&&s.value.holeDiameter===h,'过孔记录不符 '+id);
    remain.delete(id);
  }
  const validLength=(n,value)=>{
    if(unrouted.has(n))return value===0&&!b.shapes.some(t=>t.net===n)&&!b.arcs.some(t=>t.net===n)
    if(!padVias.has(n))return positive(value)
    const items=b.shapes.filter(t=>t.net===n),v=items[0]
    return value===0&&items.length===1&&v.via&&v.id===padVias.get(n)&&v.value.locked===true&&
      v.value.viaType==='NORMAL'&&!v.value.unusedInnerLayers?.length&&!b.arcs.some(t=>t.net===n)
  }
  check(Array.isArray(v.lengths)&&v.lengths.length===nets.length&&nets.every(n=>
    v.lengths.some(j=>j.net===n&&validLength(n,j.length))),'原生长度记录不全');
  return new Map(v.lengths.map(j=>[j.net,j.length]));
}
export function recheckBus(src,data,r,candidate,trial,saved,repour,isolated,last,reference){
  return verifyBusStages(plan(src,data,r),r,candidate,trial,saved,repour,isolated,last,reference);
}
// Only a clearance against an identified pre-existing filled region may
// be deferred until repour. The new copper ID and type must both match.
export function oldFillConflict(board,copper){
  const fills=new Set();
  for(const row of board.rows)if(row.startsWith('{"type":"POURED",')){
    const obj=JSON.parse(row.slice(row.indexOf('||')+2).trim().replace(/\|$/,''));
    for(const p of obj.pourFill??[])if(p.id)fills.add(p.id);
  }
  return e=>{
    const o=e.explanation?.errData;
    return e.errorType==='Clearance Error'&&o?.obj1Type==='Copper Region(Filled)'&&fills.has(o.obj1)&&
      copper.has(o.obj2)&&copper.get(o.obj2)===o.obj2Type&&equal(e.objs,[o.obj1,o.obj2]);
  };
}

export function verifyBusStages(planResult,r,candidate,trial,saved,repour,isolated,last,reference){
  const {proof:a,candidate:computed,report}=planResult;
  check(computed===candidate,'布线候选和重算结果不符');
  const pours=isolatePours(candidate,saved,repour,true);
  check(pours.candidate===isolated,'重铺候选与缓存提取结果不符');
  const {target,before,after}=repour.value;
  const x=readEvidence(candidate,trial,true),y=readEvidence(isolated,last,true);
  check(target.uuid===a.state.b.uuid&&target.documentType===3&&target.parentProjectUuid&&
    new Set([a.projectId,x.projectId,target.parentProjectUuid,y.projectId]).size===4,'需要四个不同的离线工程');
  const sort=host=>[...host].sort((u,v)=>u.id.localeCompare(v.id));
  const nets=report.jobs.map(j=>j.net);
  const limits=r.banks?new Map(r.banks.flatMap(q=>q.nets.map(n=>[n,q]))):null;
  if(limits)check(limits.size===nets.length&&nets.every(n=>limits.has(n)),'分组目标未覆盖候选');
  const measured=[];
  for(const [proof,d] of [[x,trial],[y,last]]){
    check(equal(a.netlist,proof.netlist)&&equal(sort(a.state.host),sort(proof.state.host))&&
      equal(a.counts,proof.counts),'网表、焊盘、格式或规则变化');
    const lengths=nativeBus(proof.state.b,proof.state.target,d.bus,reference?[...reference.keys()]:nets);
    if(reference)for(const [net,n] of reference)if(!nets.includes(net))check(lengths.get(net)===n,'未授权的网络长度变化 '+net);
    check(report.jobs.every(j=>{
      const q=limits?.get(j.net)??r,len=lengths.get(j.net);
      return Math.abs(len-j.lengthMil)<1.1e-6&&(q.timing||Math.abs(len-q.targetMil)<=q.toleranceMil);
    }),'原生长度和几何长度或目标不符');
    for(const [i,q] of (r.banks??[r]).entries())if(q.timing){
      const part=r.banks?report.banks[i]:report;
      check(d.lines?.ok&&d.lines.value&&['tabId','uuid','parentProjectUuid','documentType'].every(k=>
        d.lines.value.target?.[k]===proof.state.target[k])&&equal(measureTiming(proof.state.b,q,part.jobs,d.lines.value),part.timing),
       '重开后分层估算与候选不符');
    }
    measured.push(lengths);
  }
  check(equal(...measured),'重铺前后原生长度变化');
  const snapshot=before=>inspected({ok:true,value:{target,action:'inspect',before}},target);
  const pre=snapshot(before),post=snapshot(after);
  const expected=canonical(a.errors.filter(e=>e.errorType!=='Connection Error'||!nets.includes(e.net)));
  const rats=canonical(a.rats.filter(q=>!nets.includes(q.net)));
  const copper=new Map(report.jobs.flatMap(j=>j.added?j.added.map(id=>[id,'Track']):[[j.via,'Via'],...[...j.top,...j.inner].map(id=>[id,'Track'])]));
  const stale=oldFillConflict(a.state.b,copper);
  check(equal(canonical(x.errors),canonical(pre.rows))&&equal(expected,canonical(x.errors.filter(e=>!stale(e)))),
    '布线后出现非旧铺铜冲突或重铺输入变化');
  check([pre.rats,post.rats,x.rats,y.rats].every(v=>equal(canonical(v),rats))&&
    [post.rows,y.errors].every(v=>equal(canonical(v),expected)),'仍有断路、新增间距冲突或其他 DRC 变化');
  const actual=Object.fromEntries(nets.map(n=>[n,measured[1].get(n)]));
  return {...report,isolatedSha256:sha(isolated),outlines:pours.report.outlines,changed:pours.report.changed,
    ratlines:[a.rats.length,x.rats.length,post.rats.length,y.rats.length],
    drc:[a.errors.length,x.errors.length,post.rows.length,y.errors.length],stale:x.errors.filter(stale).length,
    nativeLines:last.lines.value.ids.length,nativeVias:last.bus.value.vias.length,pads:y.state.rows.length,
    format:y.counts,actual,nativeSpreadMil:spread(Object.values(actual)),
    warning:'已核对独立副本与重铺后回读。保留原有 DRC，平面长度不能证明时序、阻抗、回流、原理图或实板功能。'};
}

// Export only a local visual context. The review document cannot touch the PCB.
export function busPage(candidate,r,report,memory){
  const b=parseBoard(candidate);
  check(report.candidateSha256===b.digest,'预览与布线候选不符');
  const payload=r.banks?{request:r,views:r.banks.map((q,i)=>bankView(b,q,{...report.banks[i],basis:report.basis.banks[i]}))}:bankView(b,r,report);
  if(memory)payload.memory=memory;
  const data=JSON.stringify(payload).replaceAll('<','\\u003c');
  return readFileSync(new URL('./bus.html',import.meta.url),'utf8').replace('/*DATA*/',()=>data);
}
function bankView(b,r,report){
  const ids=new Set(report.jobs.flatMap(j=>[...j.top,j.via,...j.inner]));
  const item=id=>b.items.get(id);
  const jobs=report.jobs.map(j=>({...j,top:j.top.map(id=>item(id).a),
    inner:[...j.inner.map(id=>item(id).a),item(j.inner.at(-1)).b]}));
  const points=jobs.flatMap(j=>[...j.top,j.at,...j.inner]);
  const lo=i=>Math.min(...points.map(p=>p[i]))-150,hi=i=>Math.max(...points.map(p=>p[i]))+150;
  const [x,y,X,Y]=[lo(0),lo(1),hi(0),hi(1)];
  const context=[...b.shapes,...b.features.filter(f=>f.kind==='PAD'&&f.a&&f.b)]
    .filter(s=>!ids.has(s.id)&&[1,r.layer,null,12].includes(s.layer)&&s.right>x&&s.left<X&&s.high>y&&s.low<Y)
    .map(s=>[s.layer,s.a,s.b,s.r]);
  return {r,report:{...report,jobs},context};
}
