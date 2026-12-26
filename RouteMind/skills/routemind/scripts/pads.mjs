// Route explicitly approved, completely unrouted nets from their physical pads.
import {parseBoard,validateRules,topology,protectedRoute,compare,padConflicts,lineDistance} from './copper.mjs';
import {separation,padRadius} from './features.mjs';
import {sizing} from './sizing.mjs';
import {matchNetlists} from './native.mjs';
import {routingStack,writeConnection} from './route.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const valid=n=>Number.isFinite(n)&&n>=0.0001;
const distance=(a,b)=>Math.hypot(a.center[0]-b.center[0],a.center[1]-b.center[1]);

function prepare(board,rules,job){
  check(job&&Object.keys(job).every(k=>['net','widthMil','via','escape'].includes(k)),'未知网络参数');
  const {net,widthMil,via}=job;
  check(typeof net==='string'&&net.trim()&&board.nets.has(net)&&valid(widthMil)&&
    widthMil>=(rules.minWidthMil[net]??0),'网络未声明或线宽不足 '+net);
  const {pads,tracks}=topology(board,net);
  const escape=job.escape;
  if(escape!==undefined){
    check(escape&&Object.keys(escape).every(k=>['id','pin','layer'].includes(k))&&
      tracks.length===1&&tracks[0].via&&tracks[0].id===escape.id&&via?.layers?.includes(escape.layer),
      '只允许保留一个已指定的焊盘内通孔 '+net);
    const members=pads.filter(p=>p.mapped&&separation({...tracks[0],r:0},p,lineDistance)<=1e-7);
    check(members.length===1&&members[0].label===escape.pin&&members[0].layer!==null&&
      escape.layer!==members[0].layer&&!protectedRoute(board,tracks[0],rules),
      '原孔中心未落在唯一的指定焊盘内，或换层未授权 '+net);
  }else check(!tracks.length,'网络已有走线或过孔，禁止覆盖 '+net);
  check(pads.length>=2&&pads.length<=12,'焊盘数须为 2 至 12 '+net);
  const signal=layer=>['TOP','BOTTOM','SIGNAL'].includes(board.layers.get(layer));
  const labels=new Set();
  for(const p of pads){
    check(p.kind==='PAD'&&p.mapped!==false&&typeof p.label==='string'&&p.label.trim()&&!labels.has(p.label),
      '焊盘编号重复、网络映射缺失或存在封装过孔 '+net);
    labels.add(p.label);
    check(rules.expectedPads&&Object.hasOwn(rules.expectedPads,p.label)&&rules.expectedPads[p.label]===net,
      '缺少独立引脚确认 '+p.label);
    check((p.layer===null||signal(p.layer))&&!protectedRoute(board,p,rules),'网络或焊盘图层受保护 '+net);
  }
  const layers=via?.layers??[pads.find(p=>p.layer!==null)?.layer??1];
  check(Array.isArray(layers)&&layers.length&&layers.every(l=>signal(l)&&!board.lockedLayers.has(l))&&
    pads.every(p=>p.layer===null||layers.includes(p.layer)),'存在未授权或锁定的信号层 '+net);
  const pin=pad=>({net,layer:pad.layer??layers[0],r:widthMil/2});
  routingStack(via,pin(pads[0]),pin(pads[1]),board,rules);
  return {net,widthMil,via,layers,escape,ids:pads.map(f=>f.id)};
}

function tree(board,rules,job,req){
  const {net,widthMil,via,layers}=job,traces=[];
  let holes=0,text;
  const attempts=[];
  while(traces.length<job.ids.length-1){
    const graph=topology(board,net),edges=[];
    const pads=job.ids.map(id=>graph.pads.find(p=>p.id===id));
    for(const [i,a] of pads.entries())for(const b of pads.slice(i+1)){
      if(!graph.connected(a,b))edges.push({a,b,length:distance(a,b)});
    }
    if(!edges.length)break;
    edges.sort((x,y)=>x.length-y.length);
    let winner;
    const endpoint=(pad,layer)=>{
      const anchor=job.escape?.pin===pad.label?board.items.get(job.escape.id):undefined;
      return {s:{net,layer:anchor?job.escape.layer:layer,r:widthMil/2,index:board.routeIndex},
        p:anchor?anchor.a:pad.center,pad,anchor};
    };
    outer:for(const {a,b} of edges){
      const fromLayer=a.layer??b.layer??layers[0],toLayer=b.layer??fromLayer;
      const stack=via&&holes<via.maxVias?{...via,maxVias:via.maxVias-holes}:undefined;
      if(!stack&&fromLayer!==toLayer)continue;
      for(const step of req.stepsMil)for(const flip of [false,true]){
        const ends=[endpoint(a,fromLayer),endpoint(b,toLayer)];
        if(flip)ends.reverse();
        // Round-off in imported footprints can create tiny diagonal stubs.
        // For a through pad, allow a sub-0.01 mil landing offset inside
        // the pad. Do not move a footprint, an existing hole, or a line.
        const thru=ends.find(e=>!e.anchor&&e.pad.layer===null&&
          (req.refine?padRadius(e.pad):e.pad.r)>=widthMil/2+0.01);
        if(thru){
          const target=ends.find(e=>e!==thru);
          for(const axis of [0,1])if(Math.abs(thru.p[axis]-target.p[axis])<=0.01&&
            Math.abs(thru.p[1-axis]-target.p[1-axis])>widthMil){
            thru.p=thru.p.slice();thru.p[axis]=target.p[axis];
          }
        }
        const from=ends[0].pad.label,to=ends[1].pad.label;
        const record={from,to,step};
        attempts.push(record);
        check(attempts.length<=64,'网络试算次数超限 '+net);
        try{
          const config=routingStack(stack,ends[0].s,ends[1].s,board,rules);
          winner=writeConnection(board,ends,req.bounds,step,rules,config,from,to);
          winner.trace.stepMil=step;
          winner.trace.keptVias=ends.filter(x=>x.anchor).map(x=>x.anchor.id);
          break outer;
        }catch(e){record.reason=e.message;}
      }
    }
    if(!winner)throw Object.assign(Error('焊盘无法接通 '+net),{attempts});
    text=winner.text;
    board=parseBoard(text);
    check(topology(board,net).parts===graph.parts-1,'出现非预期的额外接触 '+net);
    traces.push(winner.trace);holes+=winner.trace.vias.length;
  }
  const final=topology(board,net);
  check(final.parts===1&&!final.ends.length&&traces.length===job.ids.length-1,'连通性或自由端点异常 '+net);
  return {text,board,traces,attempts};
}

export function padInputs(source,input,req,pair){
  const board=parseBoard(source),pins=matchNetlists(board,pair);
  check(!pins.issues.length&&!pins.channels.length&&!board.ignored.length,'网表、引脚或器件信息不一致，请先复核');
  check(req?.jobs?.length&&!Object.hasOwn(req,'trackPhysics'),'请提供网络任务，线宽参照由原生网表提取');
  const wanted=new Set(req.jobs.map(job=>job.net));
  const expectedPads={...input.expectedPads};
  for(const c of Object.values(pair.value.schematic.components)){
    for(const pin of Object.values(c.pinInfoMap))if(wanted.has(pin.net)){
      const label=c.props.Designator+'.'+pin.number;
      check(!Object.hasOwn(expectedPads,label)||expectedPads[label]===pin.net,'原有引脚约束与原理图不符 '+label);
      expectedPads[label]=pin.net;
    }
  }
  validateRules(input);
  const rules={...input,checkNets:[...new Set([...(input.checkNets??[]),...wanted])],expectedPads};
  return {rules,req:{...req,trackPhysics:pair.value.pcb.designRule?.trackPhysics}};
}

export function routePads(source,input,req){
  const base=parseBoard(source),rules=validateRules(input);
  check(req?.sha256===base.digest&&req.reviewedWindow===true,'核对指纹并确认布线区域');
  check(Object.keys(req).every(k=>['sha256','reviewedWindow','bounds','stepsMil','jobs','maxOrders','trackPhysics','refine'].includes(k)),'未知参数');
  check(req.refine===undefined||typeof req.refine==='boolean','refine 必须为布尔值');
  check(!base.ignored.length&&rules.clearanceMil>0,'存在未解析图元或缺少间距');
  const {bounds,stepsMil,jobs,maxOrders=3}=req;
  check(Array.isArray(bounds)&&bounds.length===4&&bounds.every(Number.isFinite)&&bounds[0]<bounds[2]&&bounds[1]<bounds[3],'布线区域无效');
  check(Array.isArray(stepsMil)&&stepsMil.length>=1&&stepsMil.length<=4&&stepsMil.every(valid)&&new Set(stepsMil).size===stepsMil.length,'网格列表无效');
  check(Array.isArray(jobs)&&jobs.length&&jobs.length<=32&&new Set(jobs.map(j=>j?.net)).size===jobs.length,'单批需要 1 至 32 个不重复网络');
  check(Number.isInteger(maxOrders)&&maxOrders>=1&&maxOrders<=6,'最多尝试 6 种顺序');
  const conflicts=padConflicts(base,rules);
  const report={source:base.digest,status:'HOLD',conflicts,rounds:[]};
  if(conflicts.length)return {candidate:null,report};
  let order;
  try{
    const checkSizes=sizing(base,req.trackPhysics);
    order=jobs.map(j=>prepare(base,rules,j));
    report.sizing=order.map(j=>checkSizes(j.net,j.widthMil,j.via));
  }catch(e){return {candidate:null,report:{...report,reason:e.message}};}
  const nets=order.map(j=>j.net),seen=new Set();
  for(let i=0;i<maxOrders;i++){
    const key=JSON.stringify(order.map(j=>j.net));
    if(seen.has(key))break;
    seen.add(key);
    const round={order:JSON.parse(key),results:[]};
    report.rounds.push(round);
    let board=base,candidate,failed;
    for(const job of order){
      try{
        const result=tree(board,rules,job,req);
        board=result.board;candidate=result.text;
        round.results.push({net:job.net,attempts:result.attempts,traces:result.traces});
      }catch(e){
        failed=job;round.failed=job.net;round.reason=e.message;round.attempts=e.attempts;break;
      }
    }
    if(!failed){
      const audit=compare(source,candidate,{...rules,checkNets:[...new Set([...(rules.checkNets??[]),...nets])]},nets);
      if(audit.status==='HOLD')return {candidate:null,report:{...report,...audit}};
      const traces=round.results.flatMap(r=>r.traces);
      return {candidate,report:{...report,...audit,nets,traces,
        lengthMil:traces.reduce((s,t)=>s+t.lengthMil,0),vias:traces.reduce((s,t)=>s+t.vias.length,0)}};
    }
    // Reserve the corridor for the first failed network, then retry from the untouched input.
    if(order[0]===failed)break;
    order=[failed,...order.filter(j=>j!==failed)];
  }
  return {candidate:null,report};
}
