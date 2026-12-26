// Bounded A* over an explicitly reviewed rectangle. Work on copper copies only.
import {randomBytes} from 'node:crypto';
import {hit} from './features.mjs';
import {parseBoard,audit,compare,validateRules,protectedRoute,lineDistance,topology,padConflicts} from './copper.mjs';

const requireValue=(ok,msg)=>{if(!ok)throw Error(msg);};
const directions=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
const dist=(p,q)=>Math.hypot(q[0]-p[0],q[1]-p[1]);
const bend=(a,b)=>Math.min(Math.abs(a-b),8-Math.abs(a-b));
const obstacle=(p,q,s,r)=>lineDistance(p,q,s.a,s.b)<s.r+r-1e-7;
const heading=(p,q)=>directions.findIndex(([x,y])=>Math.sign(q[0]-p[0])===x&&Math.sign(q[1]-p[1])===y);
// Four coordinates rounded independently to 0.0001 mil can differ by 0.0002
// in |dx|-|dy|. Apply only to classifying the heading of existing stubs.
const straight=(p,q)=>p[0]===q[0]||p[1]===q[1]||
  (dist(p,q)>0.01&&Math.abs(Math.abs(q[0]-p[0])-Math.abs(q[1]-p[1]))<=0.000200001);

export function routingStack(via,s,t,board,rules){
  if(via===undefined){
    requireValue(s.layer===t.layer,'跨层连接需要明确指定通孔和信号层');
    return {layers:[s.layer],maxVias:0,penaltyMil:0};
  }
  requireValue(via&&Object.keys(via).every(k=>['layers','diameterMil','holeMil','maxVias','penaltyMil','minRingMil'].includes(k)),'未知过孔参数');
  const {layers,diameterMil,holeMil,maxVias,penaltyMil}=via;
  requireValue(Array.isArray(layers)&&layers.length>=2&&layers.length<=8&&
    new Set(layers).size===layers.length&&layers.includes(s.layer)&&layers.includes(t.layer)&&
    layers.every(l=>['TOP','BOTTOM','SIGNAL'].includes(board.layers.get(l))),'指定已启用且包含端点的信号层');
  requireValue(board.layers.get(1)==='TOP'&&board.layers.get(2)==='BOTTOM'&&
    !protectedRoute(board,{net:s.net,via:true},rules),'普通通孔需要未锁定的完整铜层');
  requireValue(Number.isInteger(maxVias)&&maxVias>=1&&maxVias<=4&&
    Number.isFinite(penaltyMil)&&penaltyMil>0,'需指定 1 至 4 个过孔上限和正换层代价');
  const {minRingMil=rules.minRingMil}=via;
  requireValue(Number.isFinite(diameterMil)&&Number.isFinite(holeMil)&&holeMil>0&&
    diameterMil>=2*s.r&&Number.isFinite(minRingMil)&&minRingMil>0&&
    (diameterMil-holeMil)/2+1e-7>=Math.max(rules.minRingMil,minRingMil),
    '请核对孔径、盘径、线宽及 minRingMil');
  return via;
}

function unwind(node,expanded){
  const nodes=[];
  for(let n=node;n;n=n.prev)nodes.push(n);
  nodes.reverse();
  const path=[nodes[0].p],layers=[],vias=[];
  for(let i=1;i<nodes.length;i++){
    const a=nodes[i-1],b=nodes[i],c=nodes[i+1];
    if(a.layer!==b.layer){
      vias.push({at:b.p,from:a.layer,to:b.layer});
    }else if(!c||b.layer!==c.layer||b.h!==c.h){
      path.push(b.p);layers.push(b.layer);
    }
  }
  return {path,layers,vias,expanded};
}

export function findPath(start,end,bounds,step,board,rules,stack){
  const {clearanceMil:clearance}=rules;
  // Existing, explicitly verified via-in-pad anchors may carry the escape.
  // They remain obstacles for any new drill.
  const shapes=board.shapes.filter(s=>s!==start.anchor&&s!==end.anchor);
  const [x0,y0,x1,y1]=bounds;
  const [p,q]=[start.p,end.p];
  const radius=start.s.r+clearance;
  requireValue(!board.guardFailures.length&&!board.arcs.length,'单网自动布线不能跳过未知区域或弧线');
  const margin=Math.max(rules.keepoutMarginMil,clearance);
  const features=[...board.features,...board.guards].filter(f=>f.kind==='OUTLINE'||
    (f.left<=x1+margin&&f.right>=x0-margin&&f.low<=y1+margin&&f.high>=y0-margin));
  const inside=([x,y])=>x>=x0+radius&&x<=x1-radius&&y>=y0+radius&&y<=y1-radius;
  requireValue(inside(p)&&inside(q)&&dist(p,q)>0,'端点不在授权区域内或重合');
  const first=start.pad||start.anchor?null:heading(start.outer,p),last=end.pad||end.anchor?null:heading(q,end.outer);
  const linesOnly=features.filter(f=>f!==start.pad&&f!==end.pad);
  const attached=s=>[start,end].some(t=>t.pad&&s.net===t.s.net&&!s.via&&s.layer===t.s.layer&&
    (dist(s.a,t.p)<1e-7||dist(s.b,t.p)<1e-7));
  const incident=shapes.filter(attached);
  const diverges=(pt,v)=>incident.every(s=>{
    const other=dist(s.a,pt)<1e-7?s.b:dist(s.b,pt)<1e-7?s.a:null;
    return !other||(v[0]-pt[0])*(other[0]-pt[0])+(v[1]-pt[1])*(other[1]-pt[1])<=1e-6;
  });
  const direct=heading(p,q);
  if(start.s.layer===end.s.layer&&(p[0]===q[0]||p[1]===q[1]||Math.abs(Math.abs(q[0]-p[0])-Math.abs(q[1]-p[1]))<1e-7)&&
    (first===null||bend(first,direct)<=1)&&(last===null||bend(direct,last)<=1)&&
    diverges(p,q)&&diverges(q,p)&&
    !shapes.some(s=>s!==start.s&&s!==end.s&&!incident.includes(s)&&(s.via||s.layer===start.s.layer)&&obstacle(p,q,s,radius))&&
    !linesOnly.some(f=>hit({...start.s,a:p,b:q},f,rules,lineDistance,true)!==undefined))
    return {path:[p,q],layers:[start.s.layer],vias:[],expanded:0};
  const dx=(q[0]-p[0])/step,dy=(q[1]-p[1])/step;
  const aligned=[dx,dy].every(d=>Math.abs(d-Math.round(d))<1e-7);
  const local=shapes.filter(s=>s.left<=x1&&s.right>=x0&&s.low<=y1&&s.high>=y0);
  const obstacles=new Map(stack.layers.map(l=>[l,local.filter(s=>(s.via||s.layer===l)&&s!==start.s&&s!==end.s&&!incident.includes(s))]));
  const holes=new Map();
  function clearRun(a,v){
    if((a.p===p&&!diverges(p,v))||(v===q&&!diverges(q,a.p)))return false;
    if(incident.some(s=>s.layer===a.layer&&[start,end].some(t=>{
      if(!t.pad||dist(s.a,t.p)>1e-7&&dist(s.b,t.p)>1e-7)return false;
      if(dist(a.p,t.p)<radius+s.r||dist(v,t.p)<radius+s.r)return false;
      return obstacle(a.p,v,s,radius);
    })))return false;
    const left=Math.min(a.p[0],v[0])-radius,right=Math.max(a.p[0],v[0])+radius;
    const low=Math.min(a.p[1],v[1])-radius,high=Math.max(a.p[1],v[1])+radius;
    if(obstacles.get(a.layer).some(s=>s.left<=right&&s.right>=left&&s.low<=high&&s.high>=low&&obstacle(a.p,v,s,radius)))return false;
    const trial={a:a.p,b:v,r:start.s.r,layer:a.layer,net:start.s.net};
    if(linesOnly.some(f=>hit(trial,f,rules,lineDistance,true)!==undefined))return false;
    return ![start,end].some(t=>!t.pad&&!t.anchor&&t.s.layer===a.layer&&dist(v,t.outer)+1e-7<dist(v,t.p));
  }
  function canDrill(a){
    const [x,y]=a.p,r=stack.diameterMil/2,d=r+clearance;
    if(dist(a.p,a.runStart)<=r+start.s.r)return false;
    if(x<x0+d||x>x1-d||y<y0+d||y>y1-d||a.drills.some(pt=>dist(pt,a.p)<2*r+clearance))return false;
    const key=a.ix+','+a.iy;
    if(!holes.has(key)){
      const probe={via:true,a:a.p,b:a.p,r,net:start.s.net,layer:null};
      holes.set(key,![start.anchor,end.anchor].some(s=>s&&obstacle(a.p,a.p,s,d))&&
        !local.some(s=>s.left<=x+d&&s.right>=x-d&&s.low<=y+d&&s.high>=y-d&&obstacle(a.p,a.p,s,d))&&
        !features.some(f=>hit(probe,f,rules,lineDistance,true)!==undefined));
    }
    return holes.get(key);
  }
  const estimate=(v,l)=>dist(v,q)+(l===end.s.layer?0:stack.penaltyMil);
  const queue=[],best=new Map();
  function push(node){
    let i=queue.length;
    while(i&&queue[(i-1)>>1].score>node.score){
      queue[i]=queue[(i-1)>>1];i=(i-1)>>1;
    }
    queue[i]=node;
  }
  function pop(){
    const top=queue[0],tail=queue.pop();
    if(queue.length){
      let i=0;
      while(i*2+1<queue.length){
        let j=i*2+1;
        if(queue[j+1]?.score<queue[j].score)j++;
        if(queue[j].score>=tail.score)break;
        queue[i]=queue[j];i=j;
      }
      queue[i]=tail;
    }
    return top;
  }
  // The target may not be on the source grid. Finish with a legal 45°+
  // axial pair in either order, without snapping or moving the endpoint.
  function finish(a){
    const x=q[0]-a.p[0],y=q[1]-a.p[1],d=Math.min(Math.abs(x),Math.abs(y));
    const sx=Math.sign(x)*d,sy=Math.sign(y)*d;
    const paths=!d||Math.abs(Math.abs(x)-Math.abs(y))<1e-7?[[q]]:
      [[[a.p[0]+sx,a.p[1]+sy],q],[[q[0]-sx,q[1]-sy],q]];
    for(const suffix of paths){
      let node=a;
      for(const v of suffix){
        const h=heading(node.p,v),turn=node.h!==null&&h!==node.h;
        if(dist(node.p,v)<1e-7||(turn&&bend(node.h,h)>1)||(v===q&&last!==null&&bend(h,last)>1)||
          (turn&&node.drills.length&&dist(node.drills.at(-1),node.p)<=stack.diameterMil/2+start.s.r)||
          !inside(v)||!clearRun(node,v))break;
        const cost=node.cost+dist(node.p,v)+(turn?step*1.5:0);
        node={p:v,prev:node,h,cost,score:cost,layer:node.layer,drills:node.drills};
      }
      if(node.p===q)push(node);
    }
  }
  push({p,ix:0,iy:0,cost:0,score:0,h:first,layer:start.s.layer,drills:[],runStart:p});
  let expanded=0;
  while(queue.length&&expanded<30000){
    const a=pop();
    if(best.get(a.key)<a.cost)continue;
    expanded++;
    if(a.p===q)return unwind(a,expanded);
    if(!aligned&&a.layer===end.s.layer)finish(a);
    if(a.drills.length<stack.maxVias&&a.prev&&a.prev.layer===a.layer&&canDrill(a)){
      for(const layer of stack.layers){
        if(layer===a.layer||(a.drills.length+1===stack.maxVias&&layer!==end.s.layer))continue;
        const key=[a.ix,a.iy,layer,'via',a.drills.length+1].join(',');
        const cost=a.cost+stack.penaltyMil;
        if(best.has(key)&&best.get(key)<=cost)continue;
        best.set(key,cost);
        push({p:a.p,ix:a.ix,iy:a.iy,layer,drills:[...a.drills,a.p],key,h:null,runStart:a.p,
          cost,score:cost+estimate(a.p,layer),prev:a});
      }
    }
    for(let h=0;h<8;h++){
      if(a.h!==null&&bend(a.h,h)>1)continue;
      const ix=a.ix+directions[h][0],iy=a.iy+directions[h][1];
      const goal=aligned&&a.layer===end.s.layer&&ix===Math.round(dx)&&iy===Math.round(dy);
      if(goal&&last!==null&&bend(h,last)>1)continue;
      const v=goal?q:[p[0]+step*ix,p[1]+step*iy].map(n=>+n.toFixed(7));
      if(!inside(v))continue;
      const key=[ix,iy,a.layer,h,a.drills.length].join(',');
      const cost=a.cost+dist(a.p,v)+(a.h===null||a.h===h?0:step*1.5);
      if(best.has(key)&&best.get(key)<=cost)continue;
      if(a.h!==null&&a.h!==h&&a.drills.length&&dist(a.drills.at(-1),a.p)<=stack.diameterMil/2+start.s.r)continue;
      if(!clearRun(a,v))continue;
      best.set(key,cost);
      push({ix,iy,key,cost,p:v,layer:a.layer,drills:a.drills,runStart:a.h===h?a.runStart:a.p,score:cost+estimate(v,a.layer),prev:a,h});
    }
  }
  throw Error(expanded>=30000?'路径搜索超过 30000 个状态':'无可用路径，已检查 '+expanded+' 个状态');
}


// A pad, via, same-net branch, or even one extra loose end means the
// endpoint pair must not be inferred from proximity alone.
function discover(board,rules,net){
  requireValue(typeof net==='string'&&net.trim()&&board.nets.has(net),'网络未声明');
  const {ends,parts,connected}=topology(board,net);
  requireValue(parts===2,'网络 '+net+' 有 '+parts+' 组几何连通的铜，须人工核对');
  requireValue(ends.length===2,'网络 '+net+' 有 '+ends.length+' 个自由端点，不能唯一确定连接');
  const [from,to]=ends;
  const a=board.items.get(from[0]),b=board.items.get(to[0]);
  requireValue(a!==b&&a.r===b.r,'两个端点不在不同的同宽线段上');
  requireValue(!connected(a,b),'自由端点已有其他铜连接');
  requireValue([a,b].every(s=>!protectedRoute(board,s,rules)&&s.value.locked===false&&
    !s.value.groupId&&!s.value.partitionId&&straight(s.a,s.b)),'端点不允许自动修改');
  return {from,to};
}

export function suggest(source,input,nets){
  const b=parseBoard(source),rules=validateRules(input);
  requireValue(nets.length&&new Set(nets).size===nets.length,'需要指定不重复的网络名');
  requireValue(!b.ignored.length&&rules.clearanceMil>0,'未解析对象或缺少间距');
  const suggestions=[],refused=[];
  for(const net of nets)try{
    const {from,to}=discover(b,rules,net);
    const [a,z]=[from,to].map(([id,k])=>b.items.get(id)[k]);
    suggestions.push({net,from,to,a,b:z,layer:b.items.get(from[0]).layer,toLayer:b.items.get(to[0]).layer,distanceMil:dist(a,z)});
  }catch(e){refused.push({net,reason:e.message});}
  return {status:'REVIEW_ENDPOINTS',sha256:b.digest,suggestions,refused,
    warning:'仅依照直线、过孔及已解析的焊盘推测。先核对原理图、飞线、覆铜和可用区域，再提交 route。'};
}

export function connect(board,rules,job){
  if(Object.hasOwn(job,'net')){
    requireValue(Object.keys(job).every(k=>['net','bounds','stepMil','via'].includes(k)),'按网名连接时不可混用端点参数');
    job={...discover(board,rules,job.net),bounds:job.bounds,stepMil:job.stepMil,via:job.via};
  }
  const {from,to,bounds,stepMil}=job;
  requireValue(Object.keys(job).every(k=>['from','to','bounds','stepMil','via'].includes(k)),'未知布线参数');
  requireValue(Array.isArray(bounds)&&bounds.length===4&&bounds.every(Number.isFinite)&&
    Number.isFinite(stepMil)&&stepMil>=0.0001,'区域或网格无效');
  const ends=[from,to].map(ref=>{
    requireValue(Array.isArray(ref)&&ref.length===2&&['a','b'].includes(ref[1]),'端点应为 [ID, a 或 b]');
    const s=board.items.get(ref[0]);
    requireValue(s&&!s.via&&!protectedRoute(board,s,rules)&&s.value.locked===false&&!s.value.groupId&&
      !s.value.partitionId&&straight(s.a,s.b)&&dist(s.a,s.b)>0,'端点未找到、非直线、受保护或锁定');
    const p=s[ref[1]];
    requireValue(!board.shapes.some(z=>z!==s&&z.net===s.net&&(z.via||z.layer===s.layer)&&
      lineDistance(p,p,z.a,z.b)<=s.r+z.r),'所选端点已有同网连接');
    return {s,p,outer:s[ref[1]==='a'?'b':'a']};
  });
  const [{s},{s:t}]=ends;
  requireValue(s!==t&&s.net===t.net&&s.r===t.r,'必须选择同网同宽的两段线');
  const stack=routingStack(job.via,s,t,board,rules);
  requireValue(!topology(board,s.net).connected(s,t),'现有铜已连接两个端点，避免增加回路');
  return writeConnection(board,ends,bounds,stepMil,rules,stack,from,to);
}

export function writeConnection(board,ends,bounds,stepMil,rules,stack,from,to){
  const [{s},{s:t}]=ends;
  const {path,expanded,layers,vias}=findPath(...ends,bounds,stepMil,board,rules,stack);
  for(let i=1;i<path.length;i++){
    for(let j=1;j<i-1;j++){
      if(layers[i-1]===layers[j-1])
        requireValue(lineDistance(path[i-1],path[i],path[j-1],path[j])>2*s.r,'路径自交或折返过近');
    }
  }
  const rows=board.rows.slice();
  const records=[];
  const append=(type,value)=>{
    const id=randomBytes(8).toString('hex');
    records.push(JSON.stringify({type,ticket:1,id})+'||'+JSON.stringify(value)+'|'+(rows[s.index].endsWith('\r')?'\r':''));
  };
  for(const v of vias){
    for(let i=1;i<path.length;i++){
      if(path[i]===v.at||path[i-1]===v.at)continue;
      requireValue(lineDistance(v.at,v.at,path[i-1],path[i])>stack.diameterMil/2+s.r,'过孔与非相邻新走线接触');
    }
    append('VIA',{groupId:0,locked:false,partitionId:'',netName:s.net,ruleName:'',
      centerX:v.at[0],centerY:v.at[1],viaType:'NORMAL',viaDiameter:stack.diameterMil,holeDiameter:stack.holeMil,
      topSolderExpansion:null,bottomSolderExpansion:null,unusedInnerLayers:[],propagationDelay:0});
  }
  let lengthMil=0;
  for(let i=1;i<path.length;i++){
    const [startX,startY]=path[i-1],[endX,endY]=path[i];
    append('LINE',{partitionId:'',groupId:0,netName:s.net,layerId:layers[i-1],startX,startY,endX,endY,width:s.r*2,locked:false,zIndex:-1});
    lengthMil+=dist(path[i-1],path[i]);
  }
  rows.splice(s.index,0,...records);
  const text=rows.join('\n'),next=parseBoard(text);
  const anchors=ends.map(e=>e.pad?next.features.find(f=>f.id===e.pad.id):next.items.get(e.s.id));
  requireValue(topology(next,s.net).connected(...anchors),'回读后端点未连通');
  return {text,trace:{net:s.net,layer:s.layer,from,to,path,layers,vias,lengthMil,expanded,
    cost:lengthMil+vias.length*stack.penaltyMil}};
}

// Try different net orders without carrying changes between attempts.
export function route(source,input,req){
  const b=parseBoard(source),rules=validateRules(input);
  requireValue(req?.sha256===b.digest&&req.reviewedWindow===true,'需确认工程指纹和布线窗口');
  requireValue(Object.keys(req).every(k=>['sha256','reviewedWindow','connections','fallbackStepsMil'].includes(k)),'未知参数');
  requireValue(!b.ignored.length&&rules.clearanceMil>0,'未解析对象或缺少间距');
  const jobs=req.connections;
  requireValue(Array.isArray(jobs)&&jobs.length&&jobs.length<=8,'每组指定 1 至 8 项连接');
  const fallback=req.fallbackStepsMil===undefined?[]:req.fallbackStepsMil;
  requireValue(Array.isArray(fallback)&&fallback.length<=3&&new Set(fallback).size===fallback.length&&
    fallback.every(step=>Number.isFinite(step)&&step>=0.0001)&&
    (!fallback.length||jobs.every(j=>Number.isFinite(j?.stepMil)&&j.stepMil>=0.0001)),
    '备用步长必须是最多 3 个不同的有效数值，且不得省略初始步长');
  const attempts=[];
  const conflicts=padConflicts(b,rules);
  if(conflicts.length)return {candidate:null,report:{status:'HOLD',source:b.digest,attempts,conflicts}};
  for(const stepMil of [undefined,...fallback]){
    const round=stepMil===undefined?jobs:jobs.map(j=>({...j,stepMil}));
    const best=tryOrders(source,b,rules,round,attempts);
    if(best)return {candidate:best.candidate,report:{...best.report,attempts,stepMil:round.map(j=>j.stepMil)}};
  }
  return {candidate:null,report:{status:'HOLD',source:b.digest,attempts}};
}

function tryOrders(source,b,rules,jobs,attempts){
  let best;
  const steps=jobs.map(j=>j?.stepMil);
  for(let i=0;i<jobs.length;i++){
    const order=jobs.map((_,j)=>(j+i)%jobs.length),traces=[];
    let text=source;
    try{
      for(const index of order){
        const pass=connect(parseBoard(text),rules,jobs[index]);
        traces.push(pass.trace);text=pass.text;
      }
      const check=compare(source,text,rules,traces.map(t=>t.net));
      requireValue(check.status==='NEEDS_NATIVE_REVIEW',check.reasons.join(' / ')+' '+JSON.stringify(check.after));
      const score=traces.reduce((s,t)=>s+t.cost,0);
      attempts.push({order,steps,score});
      if(!best||score<best.score)best={score,candidate:text,report:{...check,traces,order}};
    }catch(e){attempts.push({order,steps,reason:e.message});}
  }
  return best;
}
