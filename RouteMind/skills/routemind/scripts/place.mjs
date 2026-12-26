// Bounded placement of explicitly approved top-side parts before fan-out.
// All geometry is in board axes. No rotation, fabrication signoff or net deletion.
import {parseBoard,validateRules,protectedRoute,sha,lineDistance,compare,topology} from './copper.mjs';
import {isDeepStrictEqual} from 'node:util';
import {padInputs,routePads} from './pads.mjs';
import {metrics} from './length.mjs';
import {matchNetlists,checkRepour} from './native.mjs';
const need=(ok,msg)=>{if(!ok)throw Error(msg);};
const finite=Number.isFinite;
const box=a=>Array.isArray(a)&&a.length===4&&a.every(finite)&&a[0]<a[2]&&a[1]<a[3];
const within=(b,r,m=0)=>b[0]>=r[0]+m&&b[1]>=r[1]+m&&b[2]<=r[2]-m&&b[3]<=r[3]-m;
const overlaps=(a,b,m=0)=>a[0]<b[2]+m&&b[0]<a[2]+m&&a[1]<b[3]+m&&b[1]<a[3]+m;
const rect=s=>[s.left,s.low,s.right,s.high];
const shift=(r,x,y)=>[r[0]+x,r[1]+y,r[2]+x,r[3]+y];
const round=x=>+x.toFixed(7);
const pt=(v,dx,dy)=>[round(v[0]+dx),round(v[1]+dy)];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const side=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function crossing(a,b){
  if(!a.goal||!b.goal)return false;
  return side(a.p,a.goal,b.p)*side(a.p,a.goal,b.goal)<0&&side(b.p,b.goal,a.p)*side(b.p,b.goal,a.goal)<0;
}
const unlocked=v=>v.locked===false&&!v.groupID&&!v.groupId&&!v.partitionId;
function records(b){
  let active=false;
  const components=new Map(),attrs=new Map();
  for(const [index,line] of b.rows.entries()){
    if(!line.trim())continue;
    const i=line.indexOf('||'),h=JSON.parse(line.slice(0,i));
    if(!['DOCHEAD','COMPONENT','ATTR'].includes(h.type))continue;
    const body=line.slice(i+2).trim().replace(/\|$/,'');
    if(!body)continue;
    const v=JSON.parse(body);
    if(h.type==='DOCHEAD'){active=v.docType==='PCB';continue;}
    if(!active)continue;
    const item={v,index,id:h.id};
    if(h.type==='COMPONENT'){
      need(!components.has(h.id),'器件标识重复');
      components.set(h.id,item);
    }else{
      if(!attrs.has(v.parentId))attrs.set(v.parentId,[]);
      attrs.get(v.parentId).push(item);
    }
  }
  const refs=new Map();
  for(const [id,c] of components){
    const list=attrs.get(id)??[],labels=list.filter(a=>a.v.key==='Designator');
    need(labels.length===1&&!refs.has(labels[0].v.value),'位号缺失或重复');
    refs.set(labels[0].v.value,{...c,list});
  }
  return refs;
}
function change(rows,item,x,y){
  const line=rows[item.index],i=line.indexOf('||')+2;
  rows[item.index]=line.slice(0,i)+JSON.stringify({...item.v,x,y})+(line.endsWith('\r')?'|\r':'|');
}
function translated(b,parts,moves){
  const rows=b.rows.slice();
  for(const m of moves){
    const p=parts.find(part=>part.ref===m.ref);
    const [x,y]=m.to;
    if(x===p.x&&y===p.y)continue;
    change(rows,p.component,x,y);
    for(const a of p.attrs)change(rows,a,round(a.v.x+x-p.x),round(a.v.y+y-p.y));
  }
  return rows.join('\n');
}
function blocked(s,r,gap){
  if(!overlaps(r,rect(s),gap))return false;
  const [l,d,h,u]=r,vertices=[[l,d],[l,u],[h,u],[h,d]];
  if(s.a[0]>=l&&s.a[0]<=h&&s.a[1]>=d&&s.a[1]<=u)return true;
  return vertices.some((a,i)=>lineDistance(a,vertices[(i+1)%4],s.a,s.b)<s.r+gap-1e-7);
}
function prepare(b,rules,jobs,config,bounds){
  const {parts,areas,stepMil,gapMil,reviewedAreas}=config;
  need(reviewedAreas===true&&box(bounds)&&Object.keys(config).every(k=>
    ['reviewedAreas','parts','areas','stepMil','gapMil','trials'].includes(k)),'须核实放置区域和参数');
  need(Array.isArray(parts)&&parts.length&&parts.length<=12&&new Set(parts.map(p=>p.ref)).size===parts.length&&
    finite(stepMil)&&stepMil>=.1&&finite(gapMil)&&gapMil>=rules.clearanceMil&&rules.clearanceMil>0,'器件、步长或间距无效');
  const outlines=b.features.filter(f=>f.kind==='OUTLINE'),outline=outlines[0];
  const corners=outline?.vertices;
  need(outlines.length===1&&corners&&[4,5].includes(corners.length)&&
    (corners.length===4||distance(corners[0],corners[4])<1e-7)&&
    new Set(corners.slice(0,4).map(p=>p.join(','))).size===4&&corners.slice(0,4).every(([x,y],i)=>{
      const q=corners[(i+1)%4];return [outline.left,outline.right].includes(x)&&[outline.low,outline.high].includes(y)&&
        (q[0]===x||q[1]===y);
    }),'暂限单一矩形板框');
  need(Array.isArray(areas)&&areas.length&&areas.length<=12&&areas.every(a=>box(a)&&within(a,bounds)&&
    within(a,rect(outline),Math.max(gapMil,rules.edgeMarginMil))),'放置区域越界');
  const named=records(b),nets=new Set(jobs.map(j=>j.net));
  need(nets.size===jobs.length&&!b.shapes.some(s=>nets.has(s.net)),'仅可布置已授权且无旧线或过孔的网络');
  const moved=new Set(),touched=new Set();
  const selected=parts.map(spec=>{
    const {ref,envelope}=spec,component=named.get(ref);
    need(component&&box(envelope)&&Object.keys(spec).every(k=>['ref','envelope'].includes(k)),'位号或外形范围无效 '+ref);
    const {v,id,list}=component,{x,y}=v;
    need(finite(x)&&finite(y)&&v.layerId===1&&!b.lockedLayers.has(1)&&unlocked(v)&&
      !v.attrs?.['Reuse Block']&&!v.attrs?.['Group ID']&&!v.pinSwap,'器件层、锁定或分组不支持 '+ref);
    const body=shift(envelope,x,y),attrs=[];
    for(const a of list){
      const z=a.v;
      if(!z.keyVisible&&!z.valueVisible&&z.x==null&&z.y==null)continue;
      need(finite(z.x)&&finite(z.y)&&z.layerId===3&&!b.lockedLayers.has(z.layerId)&&
        unlocked(z)&&!z.mirror&&z.origin==='CENTER_MIDDLE'&&z.x>=body[0]&&z.x<=body[2]&&z.y>=body[1]&&z.y<=body[3],
        '丝印属性不明确或超出确认范围 '+ref);
      attrs.push(a);
    }
    const pads=b.features.filter(p=>p.componentId===id);
    need(pads.length>=2&&pads.every(p=>p.mapped&&p.kind==='PAD'&&p.layer===1&&
      within(rect(p),body)&&nets.has(p.net)&&rules.expectedPads[p.label]===p.net&&!protectedRoute(b,p,rules)),
      '焊盘范围、层或网络未获确认 '+ref);
    for(const p of pads)touched.add(p.net);
    moved.add(id);
    return {ref,id,x,y,component,pads,attrs,envelope};
  });
  need(touched.size===nets.size,'存在与移动器件无关的布线任务');
  const fixed=b.features.filter(f=>!moved.has(f.componentId)&&f.kind!=='OUTLINE'&&(f.layer===1||f.layer===null));
  const areasNear=s=>areas.some(a=>overlaps(rect(s),a,gapMil+rules.keepoutMarginMil));
  const forbidden=fixed.filter(areasNear).map(f=>({r:rect(f),gap:f.kind==='KEEP_OUT'?Math.max(rules.keepoutMarginMil,gapMil):gapMil}));
  const traces=b.shapes.filter(s=>(s.layer===1||s.via)&&areasNear(s));
  const pins=b.features.filter(f=>!moved.has(f.componentId)&&f.kind==='PAD'&&nets.has(f.net));
  const faults=[],choices=[];
  for(const p of selected){
    const initial=shift(p.envelope,p.x,p.y);
    if(!areas.some(a=>within(initial,a)))faults.push({ref:p.ref,kind:'AREA'});
    for(const other of selected.slice(0,selected.indexOf(p)))if(overlaps(initial,shift(other.envelope,other.x,other.y),gapMil))
      faults.push({ref:p.ref,other:other.ref,kind:'OVERLAP'});
    const options=[];
    const goals=p.pads.map(pad=>({pad,ends:pins.filter(t=>t.net===pad.net)}));
    need(goals.some(g=>g.ends.length),'每个器件至少需要一个固定参照焊盘 '+p.ref);
    for(const a of areas){
      const nx=Math.floor((a[2]-a[0])/stepMil),ny=Math.floor((a[3]-a[1])/stepMil);
      need((nx+1)*(ny+1)<=20000,'放置网格过密');
      for(let ix=0;ix<=nx;ix++)for(let iy=0;iy<=ny;iy++){
        const x=round(a[0]+ix*stepMil),y=round(a[1]+iy*stepMil),r=shift(p.envelope,x,y);
        if(!within(r,a)||forbidden.some(f=>overlaps(r,f.r,f.gap)))continue;
        const at=goals.map(({pad,ends})=>({net:pad.net,p:pt(pad.center,x-p.x,y-p.y),pin:pad.pinNumber,ends}));
        if(p.pads.some(pad=>traces.some(s=>blocked(s,shift(rect(pad),x-p.x,y-p.y),rules.clearanceMil))))continue;
        let cost=0;
        for(const a of at)if(a.ends.length){
          a.goal=a.ends.reduce((best,f)=>distance(a.p,best.center)<=distance(a.p,f.center)?best:f).center;
          cost+=distance(a.p,a.goal);
          a.penalty=jobs.find(j=>j.net===a.net).via?.penaltyMil??100;
        }
        options.push({ref:p.ref,from:[p.x,p.y],to:[x,y],r,at,cost});
      }
    }
    need(options.length&&options.length<=4096,'无可用位置或网格过密 '+p.ref);
    choices.push(options.sort((a,b)=>a.cost-b.cost));
  }
  function search(strategy){
  let beam=[{moves:[],cost:0}];
  for(const options of choices.sort((a,b)=>a.length-b.length)){
    const pool=[];
    for(const state of beam)for(const seat of options){
      if(state.moves.some(m=>overlaps(m.r,seat.r,gapMil)))continue;
      let cost=state.cost+seat.cost;
      if(strategy!=='balanced'){
        const pins=seat.at.filter(a=>a.goal).sort((a,b)=>a.pin.localeCompare(b.pin,'en',{numeric:true}));
        const focus=strategy==='first-pin'?pins[0]:pins.at(-1);
        // Explore either side of a passive chain as a fixed fan-out first.
        cost+=2*distance(focus.p,focus.goal);
      }
      for(const m of state.moves)for(const a of seat.at)for(const b of m.at){
        if(a.net===b.net)cost+=distance(a.p,b.p);
        else if(crossing(a,b))cost+=Math.min(a.penalty,b.penalty);
      }
      pool.push({moves:[...state.moves,seat],cost});
    }
    need(pool.length,'器件间距冲突，未找到成组布局');
    // Keep neighbouring grid points from crowding distinct escape corridors
    // out of the beam before later components have been assigned.
    const sorted=pool.sort((a,b)=>a.cost-b.cost);
    const span=3*stepMil;
    beam=[];
    for(const state of sorted){
      if(beam.some(s=>s.moves.every((m,i)=>distance(m.to,state.moves[i].to)<span)))continue;
      beam.push(state);
      if(beam.length===48)break;
    }
  }
  return beam.map(s=>({strategy,moves:s.moves.map(({ref,from,to})=>({ref,from,to}))}));
  }
  const orders=['balanced','first-pin','last-pin'].slice(0,config.trials??3).map(search);
  const alternatives=[],seen=new Set();
  for(let i=0;i<48;i++)for(const order of orders)if(order[i]){
    const key=JSON.stringify(order[i].moves);
    if(!seen.has(key)){alternatives.push(order[i]);seen.add(key);}
  }
  return {selected,faults,counts:choices.map(c=>({ref:c[0].ref,count:c.length})),alternatives};
}

export function placeRoute(source,input,request,pair){
  const base=parseBoard(source);
  need(request?.sha256===base.digest&&request.reviewedWindow===true,'指纹不匹配或未确认布线窗口');
  const {placement,...recipe}=request;
  need(placement&&Array.isArray(recipe.jobs)&&recipe.jobs.length&&recipe.jobs.length<=32,'缺少放置或网络任务');
  const {rules,req}=padInputs(source,input,recipe,pair);
  const cfg=validateRules(rules),trials=placement.trials??3;
  need(Number.isInteger(trials)&&trials>=1&&trials<=8,'布局试算次数应为 1 到 8');
  const report={status:'HOLD',source:base.digest,rules,attempts:[]};
  try{
    const {selected,faults,counts,alternatives}=prepare(base,cfg,req.jobs,placement,req.bounds);
    Object.assign(report,{faults,counts});
    let best;
    for(const {moves,strategy} of alternatives.slice(0,trials)){
      const placed=translated(base,selected,moves),next=parseBoard(placed);
      const mapping=matchNetlists(next,pair);
      need(!mapping.issues.length&&!mapping.channels.length&&!next.ignored.length,'移动后的引脚或网表发生变化');
      for(const m of moves){
        const part=selected.find(p=>p.ref===m.ref);
        for(const pad of part.pads){
          const result=next.features.find(f=>f.id===pad.id);
          need(result?.net===pad.net&&distance(result.center,pt(pad.center,m.to[0]-part.x,m.to[1]-part.y))<1e-6,
            '焊盘未随器件平移 '+pad.label);
        }
      }
      const result=routePads(placed,rules,{...req,sha256:sha(placed),refine:true});
      const attempt={strategy,moves,status:result.report.status};
      report.attempts.push(attempt);
      if(!result.candidate){
        const last=result.report.rounds.at(-1);
        attempt.reason=result.report.reason??last?.reason??result.report.reasons?.join(' / ')??'布线受阻';continue;
      }
      const quality=metrics(parseBoard(result.candidate),result.report.nets);
      const score=result.report.traces.reduce((n,t)=>n+t.cost,0);
      Object.assign(attempt,{score,quality});
      if(!best||score<best.score)best={score,placed,moves,result,quality};
    }
    if(!best)return {candidate:null,report:{...report,reason:'所有试算布局均未通过布线检查'}};
    const {result,moves,placed,quality}=best;
    return {candidate:result.candidate,report:{...report,status:result.report.status,placed:sha(placed),moves,quality,
      sha256:result.report.sha256,routing:result.report,warning:'仅按确认的占用范围平移，固定器件本体、丝印和电气功能须人工及原生复核。'}};
  }catch(e){return {candidate:null,report:{...report,reason:e.message}};}
}

// Verify the movement separately from routing. compare() must keep its normal
// rejection of all component edits when used outside this placement command.
export function verifyLayout(source,request,pair,report,candidate,after){
  const base=parseBoard(source),now=parseBoard(candidate);
  need(request?.reviewedWindow===true&&request.sha256===base.digest&&report.source===base.digest&&
    report.sha256===now.digest&&report.status==='NEEDS_NATIVE_REVIEW','布局来源、状态或候选指纹不符');
  const {placement,...recipe}=request;
  const {rules,req}=padInputs(source,report.rules,recipe,pair);
  const prepared=prepare(base,validateRules(rules),req.jobs,placement,req.bounds);
  const selected=prepared.alternatives.slice(0,placement.trials??3).find(a=>isDeepStrictEqual(a.moves,report.moves));
  need(selected,'坐标不属于当前放置区域的试算结果');
  const placed=translated(base,prepared.selected,selected.moves),nets=recipe.jobs.map(j=>j.net);
  need(sha(placed)===report.placed,'器件平移或关联丝印未通过回读');
  const checked=compare(placed,candidate,rules,nets);
  need(checked.status==='NEEDS_NATIVE_REVIEW'&&isDeepStrictEqual(checked.changed,report.routing.changed),'布线变化不匹配');
  for(const s of base.shapes)need(base.rows[s.index]===now.rows[now.items.get(s.id)?.index],'非目标铜变化 '+s.id);
  for(const net of nets){
    const g=topology(now,net);
    need(g.parts===1&&!g.ends.length,'网络仍有未连接端点 '+net);
  }
  const quality=metrics(now,nets);
  need(isDeepStrictEqual(quality,report.quality),'走线统计不匹配');
  if(after!==undefined)need(checkRepour(candidate,after).status==='CHECK_NATIVE_DRC','重铺过程发生额外变化');
  return {source:base.digest,sha256:sha(after??candidate),moves:selected.moves.map(m=>{
    const part=prepared.selected.find(p=>p.ref===m.ref);
    return {...m,id:part.id,envelope:part.envelope,nets:part.pads.map(p=>p.net)};
  }),strategy:selected.strategy,quality,faults:prepared.faults,areas:placement.areas};
}
