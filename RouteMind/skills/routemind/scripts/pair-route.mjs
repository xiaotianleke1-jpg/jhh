// Match two declared nets as a single corridor. No existing copper is changed.
import {parseBoard,topology,lineDistance,sha} from './copper.mjs';
import {hit,padRadius} from './features.mjs';
import {trackDistance} from './arcs.mjs';
import {pairScan} from './pairs.mjs';
const check=(c,m)=>{if(!c)throw Error(m)};
const near=(a,b)=>Math.abs(a-b)<1e-7;
const round=x=>+x.toFixed(8);
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const gap=(s,t)=>trackDistance(s,t,lineDistance)-s.r-t.r;
const keys=['sha256','acceptIgnored','acceptDeleted','name','layer','widthMil','gapMil','clearanceMil','maxSkewMil','maxLengthMil','gridMil','bounds','pads','avoid','through'];
function stack(b,r){
  const v=r.through;
  if(v===undefined)return [r.layer];
  check(v&&Object.keys(v).every(k=>['layers','diameterMil','holeMil','minRingMil','pitchMil','centers'].includes(k)),'未知通孔参数');
  const {layers,diameterMil:d,holeMil:h,minRingMil:ring,pitchMil:p}=v;
  check(Array.isArray(layers)&&[2,3].includes(layers.length)&&layers[0]===r.layer&&
    layers.every((l,i)=>['TOP','BOTTOM','SIGNAL'].includes(b.layers.get(l))&&l!==layers[i-1])&&
    b.layers.get(1)==='TOP'&&b.layers.get(2)==='BOTTOM'&&
    ![...b.lockedLayers].some(l=>['TOP','BOTTOM','SIGNAL','PLANE','INTERNAL'].includes(b.layers.get(l))),
    '通孔需要完整未锁定铜层，指定依次经过的信号层');
  check([d,h,ring,p].every(n=>Number.isFinite(n)&&n>0)&&d>=r.widthMil&&d>=h+2*ring&&
    p>=d+r.gapMil&&(p-r.gapMil-r.widthMil)/2>=r.widthMil/Math.SQRT2,
    '孔径、焊环、孔距或扇出长度不符合要求');
  check(v.centers===undefined||Array.isArray(v.centers)&&v.centers.length===layers.length-1&&
    v.centers.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(Number.isFinite)),'逐组指定成对孔的中心坐标');
  return layers;
}
function inputs(b,r){
  check(!b.guardFailures.length&&!b.unsupportedArcNets.size,'存在无法确定范围的铜弧或避让轮廓');
  check(r&&Object.keys(r).every(k=>keys.includes(k))&&r.sha256===b.digest&&r.acceptIgnored===b.ignored.length&&r.acceptDeleted===b.deleted,'核对字段、原板指纹及未覆盖记录');
  const {layer,widthMil:w,gapMil:g,clearanceMil:c,bounds,pads,name}=r;
  check(typeof name==='string'&&name.trim()&&['TOP','BOTTOM','SIGNAL'].includes(b.layers.get(layer))&&!b.lockedLayers.has(layer),'指定已启用、未锁定的信号层和差分对');
  check([w,g,c,r.gridMil,r.maxLengthMil].every(x=>Number.isFinite(x)&&x>0)&&Number.isFinite(r.maxSkewMil)&&r.maxSkewMil>=0&&g>=c,'需要合理的正线宽、间距和长度限制');
  check(Array.isArray(bounds)&&bounds.length===4&&bounds.every(Number.isFinite)&&bounds[2]>bounds[0]&&bounds[3]>bounds[1],'需要授权矩形范围');
  check(r.avoid===undefined||Array.isArray(r.avoid)&&r.avoid.length<=32&&r.avoid.every(box=>
    Array.isArray(box)&&box.length===4&&box.every(Number.isFinite)&&box[0]>=bounds[0]&&box[1]>=bounds[1]&&
    box[2]<=bounds[2]&&box[3]<=bounds[3]&&box[2]>box[0]&&box[3]>box[1]),'手工避让框越界或无效');
  check(Array.isArray(pads)&&pads.length===2&&pads.every(a=>Array.isArray(a)&&a.length===2&&a.every(k=>typeof k==='string'&&k))&&new Set(pads.flat()).size===4,'需给出四个唯一焊盘名');
  const layers=stack(b,r),p=pairScan(b,{name}).pairs[0],nets=[p.positive,p.negative];
  const bare=p.legs.every(a=>!a.lines&&!a.vias);
  check(p.issues.every(i=>(bare?['MISSING_TRACK']:['DISCONNECTED','FREE_END']).includes(i))&&p.legs[0].vias===p.legs[1].vias,'差分声明、铜线或过孔存在冲突');
  const anchors=nets.map((net,i)=>{
    check(!b.nets.get(net)?.equalLengthGroupName&&!b.lengthGroups.some(t=>t.nets.includes(net)),'不自动修改等长组');
    const t=topology(b,net);
    check(t.parts===2&&t.pads.length===2&&pads[i].every(n=>t.pads.some(f=>f.kind==='PAD'&&f.label===n)&&b.features.filter(f=>f.label===n).length===1)&&
      !t.connected(...t.pads),'引脚或分段状态不匹配 '+net);
    if(bare)return t.pads.map(s=>{
      check((layers.includes(s.layer)||s.layer===null)&&s.center&&padRadius(s)>=w/2,'焊盘尺寸或层不支持');
      return {s,p:s.center};
    });
    check(t.ends.length===2,'需要两个独立的开路线头');
    const list=t.ends.map(([id,key])=>{
      const s=b.items.get(id);
      check(layers.includes(s.layer)&&s.r*2===w&&!s.value.locked&&!s.value.partitionId&&!s.value.groupId,'线头已锁定、分组或线宽和图层不符');
      return {s,p:s[key],outer:s[key==='a'?'b':'a']};
    });
    check(!t.connected(list[0].s,list[1].s),'两个线头属于同一段');
    return list;
  });
  const pitch=w+g;
  for(const axis of [0,1]){
    const u=1-axis;
    for(const side of anchors)side.sort((a,b)=>a.p[axis]-b.p[axis]);
    if(!anchors.every(side=>side.every(({s},i)=>s.layer===null||s.layer===(i?layers.at(-1):layer))))continue;
    if(!anchors.every(side=>side[1].p[axis]>side[0].p[axis]&&side.every(({outer,p},i)=>!outer||
      near(p[u],outer[u])&&(i?1:-1)*(outer[axis]-p[axis])>0)))continue;
    const sign=Math.sign(anchors[0][0].p[u]-anchors[1][0].p[u]);
    if(!anchors[0].every(({p},j)=>near(p[axis],anchors[1][j].p[axis])&&near(p[u]-anchors[1][j].p[u],sign*pitch)))continue;
    const toWorld=(x,y)=>axis?[y,x]:[x,y];
    const [start,end]=anchors[0].map(({p})=>[p[axis],round(p[u]-sign*pitch/2)]);
    return {anchors,axis,sign,pitch,nets,bare,start,end,toWorld,p,layers};
  }
  throw Error('端点方向、极性或中心距不一致');
}
function obstacles(b,r,m,layer){
  const {clearanceMil:c,widthMil:w}=r,[x0,y0,x1,y1]=r.bounds;
  const local=s=>(layer===null||s.layer===layer||s.layer===null)&&
    (s.kind==='OUTLINE'||(s.right>=x0-c&&s.left<=x1+c&&s.high>=y0-c&&s.low<=y1+c));
  const copper=[...b.shapes,...b.arcs].filter(local),features=[...b.features,...b.guards].filter(local);
  for(const [left,low,right,high] of r.avoid??[])features.push({kind:'KEEP_OUT',track:true,via:true,layer,left,low,right,high,
    vertices:[[left,low],[right,low],[right,high],[left,high]]});
  const rules={clearanceMil:c,edgeMarginMil:c,keepoutMarginMil:c};
  const terminals=new Set(m.anchors.flat().map(t=>t.s));
  const inside=([x,y],radius)=>x>=x0+radius&&x<=x1-radius&&y>=y0+radius&&y<=y1-radius;
  function clear(a,b,radius,allow){
    if(!inside(a,radius)||!inside(b,radius))return false;
    const probe={a,b,layer,r:radius,via:layer===null},pad=radius+c;
    const left=Math.min(a[0],b[0])-pad,right=Math.max(a[0],b[0])+pad,
      low=Math.min(a[1],b[1])-pad,high=Math.max(a[1],b[1])+pad;
    for(const s of copper){
      if(s.left>right||s.right<left||s.high<low||s.low>high||allow.has(s))continue;
      if(gap(probe,s)<c-1e-7)return false;
    }
    return !features.some(f=>!allow.has(f)&&hit(probe,f,rules,lineDistance,true)!==undefined);
  }
  return {hole:(p)=>clear(p,p,r.through.diameterMil/2,new Set()),
    corridor:(a,b)=>clear(m.toWorld(...a),m.toWorld(...b),(m.pitch+w)/2,terminals),
    clear:(a,b,allow)=>clear(a,b,w/2,allow)};
}
function crossing(m,r,obs,prev,step){
  const {pitchMil:p,diameterMil:d}=r.through,fan=(p-m.pitch)/2;
  const [x,y]=prev.p,span=step*r.gridMil,target=r.through.centers?.[prev.k];
  if(target&&(!near(y,target[1-m.axis])||Math.abs(target[m.axis]-x-span/2)>r.gridMil/2+1e-7))return;
  const cx=target?target[m.axis]:round(x+span/2),a=round(cx-fan),b=round(cx+fan);
  if(Math.min(a-x,x+span-b)<r.widthMil+1e-7)return;
  const from=obs[prev.k],to=obs[prev.k+1],next=[round(x+span),y];
  if(!from.corridor(prev.p,[a,y])||!to.corridor([b,y],next))return;
  for(const sign of [1,-1]){
    const z=round(y+sign*m.pitch/2),hole=m.toWorld(cx,round(y+sign*p/2));
    if(!obs.holes.hole(hole)||!from.clear(m.toWorld(a,z),hole,new Set())||!to.clear(hole,m.toWorld(b,z),new Set()))return;
    // Pads of other-net through holes must clear both 45 degree fanouts.
    const opposite=m.toWorld(cx,round(y-sign*p/2));
    if(lineDistance(m.toWorld(a,z),hole,opposite,opposite)<(d+r.widthMil)/2+r.gapMil-1e-7)return;
  }
  return {p:next,change:[[a,y,'neck'],[cx,y,'via'],[b,y,'neck']]};
}
// Directed sweep. Each state includes the last heading. A new heading must
// advance a full minimum run, so a later miter cannot invert a short segment.
function search(m,r,obs){
  const {start,end,pitch}=m,[x0,y0]=start,[x1,y1]=end;
  const {gridMil:g,widthMil:w,maxLengthMil:limit}=r;
  const size=Math.ceil((x1-x0)/g);
  check(size>0&&size<=3000,'搜索范围过大，请调整步进');
  const min=w+pitch*(Math.SQRT2-1)+0.000001;
  // Leave enough straight escape for the second segment to clear the
  // pad it departs, including the setback of the inner miter.
  const lead=k=>Math.max(min,...m.anchors.map(side=>{
    const pad=side[k].s;
    const extent=m.bare?(m.axis?pad.high-pad.low:pad.right-pad.left)/2:pad.r;
    return extent+w/2+r.clearanceMil+pitch*(Math.SQRT2-1)/2;
  }));
  const firstLead=lead(0),lastLead=lead(1);
  const minSteps=Math.ceil(min/g),turnCost=pitch/2;
  const fan=r.through?(r.through.pitchMil-pitch)/2:0;
  const landing=Math.max(min,firstLead,lastLead,(r.through?.diameterMil??0)/2+w/2+r.clearanceMil);
  const span=2*Math.ceil((landing+fan)/g),crossLength=span*g+2*fan*(Math.SQRT2-1);
  const levels=new Map(),first={p:start,dir:0,length:0,cost:0,index:0,j:0,k:0};
  let best,visited=0;
  function enqueue(node){
    const i=node.index,key=(node.j*3+node.dir)*3+node.k,layer=levels.get(i)??new Map();
    const old=layer.get(key);
    if(!old||old.cost>node.cost||old.cost===node.cost&&old.length>node.length)layer.set(key,node);
    levels.set(i,layer);
  }
  enqueue(first);
  for(let i=0;i<=size;i++){
    const level=levels.get(i);
    if(!level)continue;
    levels.delete(i);
    for(const prev of level.values()){
      check(++visited<=180000,'超出搜索预算，缩小窗口或增大网格');
      const [x,y]=prev.p,dx=x1-x,dy=y1-y,sy=Math.sign(dy),remaining=Math.abs(dy);
      const k=prev.k,changes=m.layers.length-1-k;
      const estimate=dx+(Math.SQRT2-1)*remaining+changes*(crossLength-span*g);
      if(dx<remaining+changes*span*g-1e-7)continue;
      if(dx<remaining-1e-7||prev.length+estimate>limit+1e-7||prev.cost+estimate>=best?.cost)continue;
      if(changes&&prev.dir===0&&i+span<size){
        const hop=crossing(m,r,obs,prev,span);
        if(hop)enqueue({...hop,prev,index:i+span,j:prev.j,k:k+1,dir:0,length:prev.length+crossLength,cost:prev.cost+crossLength});
      }
      if(!changes&&((!remaining&&prev.dir===0&&dx>0)||(remaining>=min&&prev.dir===0&&x-x0>=firstLead&&dx>=remaining+lastLead))){
        const elbow=remaining?[round(x+remaining),y1]:null;
        const cost=prev.cost+estimate+(remaining?2*turnCost:0);
        if((!best||cost<best.cost)&&(!elbow||obs[k].corridor(prev.p,elbow))&&obs[k].corridor(elbow??prev.p,end)){
          const prior=elbow?{p:elbow,dir:sy,prev}:prev;
          best={cost,prev:prior,p:end,dir:0};
        }
      }
      for(const dir of [0,-1,1]){
        const turn=dir!==prev.dir;
        if(Math.abs(dir-prev.dir)>1||turn&&(x-x0<firstLead||dx<lastLead))continue;
        const n=turn?minSteps:1,index=i+n,j=prev.j+dir*n;
        if(index>=size)continue;
        const p=[round(x0+g*index),round(y0+g*j)];
        if(p[0]>=x1||!obs[k].corridor(prev.p,p))continue;
        const run=n*g*(dir?Math.SQRT2:1);
        enqueue({p,index,j,dir,k,prev,length:prev.length+run,cost:prev.cost+run+(turn?turnCost:0)});
      }
    }
  }
  if(!best)return {visited};
  const spine=[end];
  for(let t=best;t.prev;t=t.prev){
    if(t.change)spine.push(...t.change.slice().reverse());
    if(!t.prev.prev||t.dir!==t.prev.dir)spine.push(t.prev.p);
  }
  return {visited,spine:spine.reverse()};
}
function project(m,spine,side,r){
  const off=m.pitch/2*m.sign*(side?-1:1);
  return spine.map(([x,y,marker],i)=>{
    if(i===0||i===spine.length-1)return m.anchors[side][i?1:0].p;
    if(marker)return m.toWorld(x,round(y+(marker==='via'?Math.sign(off)*r.through.pitchMil/2:off)));
    const slope=Math.sign(spine[i+1][1]-spine[i-1][1]);
    return m.toWorld(round(x-slope*off*(Math.SQRT2-1)),round(y+off));
  });
}
function assemble(b,m,r,obs,spine){
  const rows=[...b.rows],insert=[],legs=[],segments=[];
  const index=Math.min(...m.anchors.flat().map(t=>t.s.index??b.routeIndex));
  const cr=rows[index].endsWith('\r')?'\r':'';
  for(const [side,net] of m.nets.entries()){
    const path=project(m,spine,side,r),ids=[],vias=[],layers=[];
    let total=0,k=0;
    for(let i=1;i<path.length;i++){
      const a=path[i-1],q=path[i],length=dist(a,q),s={a,b:q,r:r.widthMil/2,net,i,layer:m.layers[k]};
      const allow=new Set();
      if(i===1)allow.add(m.anchors[side][0].s);
      if(i===path.length-1)allow.add(m.anchors[side][1].s);
      check(length>=r.widthMil-1e-7&&obs[k].clear(a,q,allow),'拐角受阻或过短，未写入');
      for(const t of segments){
        if(!t.via&&s.layer!==t.layer)continue;
        if(s.net!==t.net)check(gap(s,t)>=r.gapMil-1e-7,'拐角对内间距不够');
        else if(i-t.i>1&&!t.via)check(gap(s,t)>1e-7,'走线自身重叠');
      }
      const value={partitionId:'',groupId:0,netName:net,layerId:s.layer,startX:a[0],startY:a[1],endX:q[0],endY:q[1],width:r.widthMil,locked:false,zIndex:-1};
      const id=sha(JSON.stringify([b.digest,i,value])).slice(0,16);
      check(!b.items.has(id),'新走线编号冲突');
      insert.push(JSON.stringify({type:'LINE',ticket:1,id})+'||'+JSON.stringify(value)+'|'+cr);
      segments.push(s);ids.push(id);layers.push(s.layer);total+=length;
      if(spine[i][2]==='via'){
        const {diameterMil:viaDiameter,holeMil:holeDiameter}=r.through;
        const via={a:q,b:q,r:viaDiameter/2,via:true,net,i};
        check(obs.holes.hole(q)&&segments.every(t=>
          t.net===net?!t.via||gap(via,t)>=r.clearanceMil-1e-7:gap(via,t)>=r.gapMil-1e-7),'过孔间距不足');
        const data={partitionId:'',groupId:0,netName:net,ruleName:'',centerX:q[0],centerY:q[1],holeDiameter,viaDiameter,
          viaType:'NORMAL',topSolderExpansion:null,bottomSolderExpansion:null,locked:false,unusedInnerLayers:[]};
        const viaId=sha(JSON.stringify([b.digest,i,data])).slice(0,16);
        check(!b.items.has(viaId),'过孔 ID 冲突');
        insert.push(JSON.stringify({type:'VIA',ticket:1,id:viaId})+'||'+JSON.stringify(data)+'|'+cr);
        segments.push(via);vias.push({id:viaId,at:q,from:s.layer,to:m.layers[++k]});
      }
    }
    check(k===m.layers.length-1,'过孔数量不符');
    check(total<=r.maxLengthMil+1e-7,'超出授权长度');
    legs.push({net,path,ids,layers,vias,lengthMil:round(total)});
  }
  rows.splice(index,0,...insert);
  const candidate=rows.join('\n'),after=parseBoard(candidate);
  const result=pairScan(after,{name:r.name,maxSkewMil:r.maxSkewMil}).pairs[0];
  check(!result.issues.length&&after.ignored.length===b.ignored.length&&after.deleted===b.deleted&&
    after.items.size===b.items.size+insert.length&&Math.abs(legs[0].lengthMil-legs[1].lengthMil)<1e-6,'差分回读、长度或连通性不合格');
  return {candidate,legs,result,digest:after.digest};
}
export function routePair(source,r){
  if(Array.isArray(r))return routeMany(source,r);
  const b=parseBoard(source),m=inputs(b,r),obs=m.layers.map(l=>obstacles(b,r,m,l));
  if(r.through)obs.holes=obstacles(b,r,m,null);
  const report={status:'HOLD',sha256:b.digest,name:r.name,ignored:b.ignored.length,deleted:b.deleted,
    curvedTracks:b.arcs.length,additionalGuards:b.guards.length,
    warning:'限独立试验副本。请重新打开并检查原生飞线、DRC、网表、铺铜与时序。'};
  const {visited,spine}=search(m,r,obs);
  report.visited=visited;
  if(!spine)return {candidate:null,report:{...report,reason:'未在受限窗口找到合格的差分通道'}};
  const {candidate,legs,result,digest}=assemble(b,m,r,obs,spine);
  return {candidate,report:{...report,mode:m.bare?'PAD':'RECONNECT',candidateSha256:digest,spine:spine.map(p=>m.toWorld(...p)),legs,
    addedGapMil:r.gapMil,skewMil:result.skewMil,overallGapMil:result.nearest?.gapMil}};
}
// Run in the requested order and treat earlier traces and plated holes as
// immutable obstacles. A failed item never releases a partial candidate.
function routeMany(source,tasks){
  const digest=sha(source);
  check(tasks.length>0&&tasks.length<=12&&tasks.every(t=>t?.sha256===digest&&!Array.isArray(t))&&
    new Set(tasks.map(t=>t.name)).size===tasks.length,'批量任务须同版、差分对不重复且最多 12 项');
  let work=source;
  const jobs=[];
  for(const task of tasks){
    const step=routePair(work,{...task,sha256:sha(work)});
    jobs.push(step.report);
    if(!step.candidate)return {candidate:null,report:{status:'HOLD',sha256:digest,jobs,
      reason:task.name+' 未找到通道，整批未输出'}};
    work=step.candidate;
  }
  const after=parseBoard(work);
  for(const [i,job] of jobs.entries()){
    const p=pairScan(after,{name:job.name,maxSkewMil:tasks[i].maxSkewMil}).pairs[0];
    check(!p.issues.length&&p.skewMil===job.skewMil,'批量布线回读不一致');
  }
  return {candidate:work,report:{status:'HOLD',sha256:digest,candidateSha256:after.digest,jobs,
    warning:'各任务共用原板指纹，按顺序检查相互避让。候选须整批复测。'}};
}
