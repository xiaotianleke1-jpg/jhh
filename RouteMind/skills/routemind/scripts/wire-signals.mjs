// Connect multi-terminal nets, optionally retaining the existing fanouts.
import {leadGroup} from './lead-groups.mjs';
import {traceGaps} from './trace-gaps.mjs';
import {hostVias} from './via-verify.mjs';
import {deepStack} from './layer-stack.mjs';
import {isDeepStrictEqual as eq} from 'node:util';
import {topology,sha,lineDistance} from './copper.mjs';
import {hit,separation} from './features.mjs';
import {boardRules} from './terminals.mjs';
import {solveTrees,writeTrees} from './tree-route.mjs';
import {reviewCopper,verifyAdditions} from './plane.mjs';
const check=(ok,m)=>{if(!ok)throw Error(m)};
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
const id=p=>p.id.replace('/','');
const body=l=>JSON.parse(l.split('||')[1].trim().replace(/\|$/,''));

// Confirm that the native minimum spanning tree really covers these pads.
// Repeated endpoints, disjoint cycles, shifted locations and unrelated errors
// must not turn an ambiguous board into a routing request.
export function openGroup(pads,rows,rats,net,allowThrough=false){
 const map=new Map(pads.map(p=>[id(p),p])),left=new Set(map.keys());
 const links=rats.filter(r=>r.net===net),errors=rows.filter(e=>e.net===net);
 check(map.size===pads.length&&links.length===pads.length-1&&errors.length===pads.length,'焊盘、飞线或错误数不符 '+net);
 for(const e of errors){
  const q=e.explanation?.errData;
  const through=allowThrough&&map.get(q?.obj1)?.layer===null,type=through?'TH Pad':'SMD Pad';
  check(e.errorType==='Connection Error'&&e.errorObjType===type&&e.explanation?.param?.type==='ConnectError'&&
   q?.obj1Type===type&&q.net===net&&eq(q.layerIds,[through?12:1])&&eq(e.objs,[q.obj1])&&left.delete(q.obj1),'焊盘断路身份不符 '+net);
 }
 const group=new Map([...map.keys()].map(k=>[k,k]));
 const air=links.map(r=>{
  const a=map.get(r.startId),b=map.get(r.endId);
  check(a&&b&&r.locked===false&&group.get(id(a))!==group.get(id(b))&&
   distance(a.center,[r.start.x,r.start.y])<.0001&&distance(b.center,[r.end.x,r.end.y])<.0001&&
   Math.abs(distance(a.center,b.center)-r.length)<.001,'飞线不连通或端点与板图不符 '+net);
  const old=group.get(id(b));
  for(const [k,v] of group)if(v===old)group.set(k,group.get(id(a)));
  return [a.center,b.center];
 });
 check(new Set(group.values()).size===1,'飞线未覆盖全部焊盘');
 return {air,span:links.reduce((s,t)=>s+t.length,0)};
}
export function pinOrder(jobs){
 const shared=jobs[0].pads.map(p=>p.componentId).filter(c=>jobs.every(j=>j.pads.filter(p=>p.componentId===c).length===1));
 const axes=shared.flatMap(c=>[0,1].map(i=>{
  const points=jobs.map(j=>j.pads.find(p=>p.componentId===c));
  const coords=points.map(p=>p.center[i]),along=points.map(p=>p.center[1-i]);
  return {points,along,spread:Math.max(...coords)-Math.min(...coords)};
 })).filter(t=>new Set(t.along).size===jobs.length).sort((a,b)=>a.spread-b.spread);
 check(axes.length&&axes[0].spread<.1,'需有一排共同的出线引脚');
 const row=axes[0],ordered=jobs.map((j,i)=>({net:j.net,pos:row.along[i]})).sort((a,b)=>a.pos-b.pos).map(t=>t.net);
 const middle=Math.floor((ordered.length-1)/2);
 // Give the tight inner pins both sides of their channel first.
 return {order:[ordered[middle],...ordered.slice(Math.max(0,middle-1),middle),...ordered.slice(middle+1),
    ...ordered.slice(0,Math.max(0,middle-1)).reverse()],parts:shared.map(c=>jobs[0].pads.find(p=>p.componentId===c).label.split('.')[0])};
}
// Temporary routing obstacles. Never write them to the board or mutate
// original geometry. A through hole must clear every selected layer.
export function signalFences(zones,layers,points){
 check(Array.isArray(zones)&&zones.length<=8,'避让框数量不符');
 const bounds=[0,1].map(i=>points.map(p=>p[i])).map(v=>[Math.min(...v)-145,Math.max(...v)+145]);
 return zones.map((box,i)=>{
  check(Array.isArray(box)&&box.length===5&&box.every(Number.isFinite),'避让框参数不符');
  const [layer,x,y,X,Y]=box;
  check((layer===0||layers.includes(layer))&&X-x>=3&&Y-y>=3&&x>=bounds[0][0]&&X<=bounds[0][1]&&
    y>=bounds[1][0]&&Y<=bounds[1][1],'避让框层、尺寸或范围不符');
  return {kind:'KEEP_OUT',layer:layer||null,track:true,via:true,manual:true,
   left:x,right:X,low:y,high:Y,vertices:[[x,y],[X,y],[X,Y],[x,Y]],id:'manual-'+i};
 });
}
export function zoneCheck(shapes,fences){
 return fences.map(f=>{
  const active=shapes.filter(t=>t.via||!f.layer||t.layer===f.layer);
  let nearest=null;
  for(const t of active){
   check(hit(t,f,{keepoutMarginMil:12},lineDistance,true)===undefined,'新增图元侵入避让框');
   const d=separation(t,f,lineDistance);
   nearest=nearest===null?d:Math.min(nearest,d);
  }
  return nearest===null?null:+nearest.toFixed(4);
 });
}
// A via whose centre is very close to the boundary of a ground pour can
// depend on a thin tongue of copper. Reserve a local bottom-layer corridor
// for existing ground, while still requiring a full native repour and DRC.
export function returnGuards(regions,pads){
 const limits=[0,1].map(k=>pads.map(p=>p.center[k])).map(a=>[Math.min(...a)-200,Math.max(...a)+200]);
 const list=[];
 for(const region of regions?.get(2)??[]){
  if(region.vias.length<2||!/(?:^|_)[APDS]?GND$/i.test(region.net))continue;
  for(const v of region.vias){
   if(!v.a.every((n,k)=>n>=limits[k][0]&&n<=limits[k][1]))continue;
   const path=region.path;
   let d=Infinity;
   for(let i=1;i<path.length;i++)d=Math.min(d,lineDistance(v.a,v.a,path[i-1],path[i]));
   if(d<=v.r)list.push({net:region.net,at:v.a,radius:v.r+32,edgeMil:+d.toFixed(4)});
  }
 }
 return list.sort((a,b)=>a.at[0]-b.at[0]||a.at[1]-b.at[1]);
}
function context(src,data,sch,review,zones=[],bank=false,two=false){
 const {b,audit}=review;
 const deep=deepStack(b);
 const {rows,rats}=audit.status;
 const nets=[...new Set(rats.map(t=>t.net))];
 check(nets.length>=1&&nets.length<=(two?16:bank?12:6)&&rows.every(e=>nets.includes(e.net))&&rows.length<=96,
  two?'多层联合布线每批最多十六网':bank?'仅支持至多十二条未布线的串联信号':'仅支持一至六个未布完的信号网络');
 check(!audit.definitions&&!b.arcs.length&&!b.unsupported.length&&!b.guards.length&&!b.guardFailures.length&&
  !b.lockedLayers.has(12)&&b.digest===sha(src),'不支持当前板图、图元或锁定层');
 const {rules,selectors,regions}=boardRules(b);
 check([...regions.values()].every(r=>r.regionType==='PROHIBIT'),'存在未支持的约束区');
 const host=new Map(data.pads.value.components.map(c=>[c.id,c]));
 const planes=new Set(b.rows.filter(l=>l.startsWith('{"type":"POUR"')&&!l.trim().endsWith('|||')).map(l=>body(l).netName));
 const design=data.net.value.netlist.designRule;
 const jobs=nets.map(net=>{
  const n=b.nets.get(net),group=topology(b,net),{pads,tracks}=group;
  check(n&&!n.differentialName&&!n.equalLengthGroupName&&!b.specialNets.has(net)&&!planes.has(net)&&
   !/(?:^|[_-])(?:[ADPS]?GND|VCC\w*|VBUS|VDD\w*|VIN|SW|MOT|BATT?|POWER|VSS)(?:$|[_-])/i.test(net)&&
   tracks.length===b.shapes.filter(t=>t.net===net).length,'含铺铜或属于特殊网络 '+net);
  const sel=selectors.get(JSON.stringify(['RULE_SELECTOR',['NET',net]]));
  const broken=two&&group.ends.length>=2&&rows.filter(e=>e.net===net).every(e=>e.errorObjType==='Track');
  const viaRule=two?retainedViaRule(sel,rules,tracks,net,broken):undefined;
  check((!sel||!sel.parent&&(eq(sel.ruleKeyValue,{})||viaRule)&&eq(sel.copperValue,{})&&eq(sel.innerPlaneValue,{}))&&
   eq(design.netRule[net]?.ruleMap,{TrackPhysics:''}),'网络有专用规则 '+net);
  const supported=p=>p.layer===1||bank&&p.layer===null&&host.get(p.componentId)?.pads.some(t=>
   t.id===id(p)&&t.layer===12&&t.plated===true&&t.hole?.[0]==='ROUND'&&t.net===net);
  const size=two?pads.length>=2&&pads.length<=(broken?32:2):(!bank||!tracks.length&&pads.length===3)&&pads.length>=3&&pads.length<=8;
  check(size&&new Set(pads.map(p=>p.label)).size===pads.length&&
   pads.every(p=>p.mapped&&p.kind==='PAD'&&supported(p)&&host.get(p.componentId)?.locked===false)&&
   b.features.filter(f=>f.net===net).length===pads.length,two?'暂不支持这组信号的焊盘或端点 '+net:
    bank?'需要未布线的三端信号网和可识别的焊盘 '+net:'需要唯一、未锁定的顶层贴片焊盘 '+net);
  return {net,pads,holes:[],old:[],unwired:true,...(viaRule?{viaRule}:{}),
   ...(broken?traceGaps(group,rows,rats,net):tracks.length?leadGroup(group,rows,rats,net,two):openGroup(pads,rows,rats,net,bank))};
 });
 if(jobs.some(j=>j.seed)){
  const witness=data.bus?.value?.lengths;
  check(witness?.length&&witness.every(t=>b.nets.has(t.net)),'需要原生过孔和线长读数');
  hostVias(b,data,audit.details,new Set(witness.map(t=>t.net)));
  const ids=new Set(audit.geo.lines.map(t=>t[0]));
  check(jobs.every(j=>!j.seed||j.seed.every(t=>t.via||ids.has(t.id))),'有保留走线未获原生回读');
 }
 const get=k=>{
  const list=[...rules].filter(([key,r])=>JSON.parse(key)[1]===k&&r.ruleState==='DEFAULT');
  check(list.length===1,'默认规则不唯一 '+k);return list[0][1].ruleContext;
 };
 const via=get('RADIUS'),track=get('TRACK').track,safe=get('SAFE'),matrix=safe.safeSpacing?.[0]?.content;
 const widths=Object.values(design.trackPhysics).filter(t=>t.isDefault);
 const unit=widths[0]?.unit,factor=unit==='mm'?0.0254:1;
 const range=widths[0]?.strokeValue?.[1],rule=track.content?.[0];
 check(widths.length===1&&['mm','mil'].includes(unit)&&track.isOpen&&track.content.length===1&&rule.layerId===1&&
  Math.abs(range.min-factor*rule.stroMin)<.0001&&Math.abs(range.max-factor*rule.stroMax)<.0001&&
  Math.abs(range.default-factor*rule.stroDef)<.0001,'板图与原生默认线宽不一致');
 check(safe.isForAll==='ALL'&&safe.safeSpacing.length===1&&safe.safeSpacing[0].isOpen&&matrix?.length===13&&
  matrix.every((r,i)=>r.length===(i<11?i+1:i)&&r.every(v=>Number.isFinite(v)&&v>=0&&v<=12))&&
  matrix[0][0]<=8&&matrix.slice(1,7).flat().every(v=>v<=6),'需要支持的默认间距矩阵');
 const vias=b.shapes.filter(v=>v.via&&v.value.viaType==='NORMAL'&&v.r>=via.minRadius&&v.r<=via.maxRadius&&
  v.value.holeDiameter>=2*via.minInner&&v.value.holeDiameter<=2*via.maxInner&&
  v.r*2>=v.value.holeDiameter+6&&v.r<=20).sort((a,b)=>a.r-b.r||b.value.holeDiameter-a.value.holeDiameter);
 check(vias.length,'没有可复用的通孔规格');
 const diameter=vias[0].r*2,hole=vias[0].value.holeDiameter;
 const layers=[1,2];
 const inner=[...b.layers].filter(([i,l])=>l==='SIGNAL'&&!b.lockedLayers.has(i)&&
  !b.rows.some(t=>t.startsWith('{"type":"POUR"')&&!t.trim().endsWith('|||')&&body(t).layerId===i&&
   (deep||(two?/(?:^|[_-])[ADPS]?GND(?:$|[_-])/i:/(?:^|_)GND$/i).test(body(t).netName))))
  .map(([i])=>({i,used:b.shapes.filter(t=>t.layer===i).length})).sort((a,b)=>b.used-a.used);
 if(two)layers.push(...inner.map(t=>t.i));
 else if(inner[0]?.used)layers.push(inner[0].i);
 check(b.layers.get(1)==='TOP'&&b.layers.get(2)==='BOTTOM'&&layers.every(i=>!b.lockedLayers.has(i)),'铜层锁定或缺失');
 const widthList=[...new Set([rule.stroDef,8,6,Math.max(5,rule.stroMin)])].filter(v=>v>=5&&v>=rule.stroMin&&
  v<=Math.min(rule.stroDef,rule.stroMax,diameter-4,16));
 const {order,parts}=bank||two?{order:nets,parts:[]}:pinOrder(jobs);
 const fences=signalFences(zones,layers,jobs.flatMap(t=>t.pads.map(p=>p.center)));
 const guards=returnGuards(review.regions,jobs.flatMap(t=>t.pads));
 return {b,audit,sch,unwired:true,order,parts,jobs,diameter,hole,layers,widthList,rule,fences,zones,guards};
}
export function retainedViaRule(sel,rules,tracks,net,broken=false){
 const name=sel?.ruleKeyValue?.RADIUS;
 if(typeof name!=='string'||!name||!eq(sel.ruleKeyValue,{RADIUS:name}))return;
 const rule=rules.get(JSON.stringify(['RULE','RADIUS',name])),r=rule?.ruleContext;
 const holes=tracks.filter(t=>t.via);
 check(rule?.ruleState==='NORMAL'&&r?.unit==='mm'&&r.minInner>0&&r.minRadius>0&&
  r.minRadius<=r.maxRadius&&r.minInner<=r.maxInner&&(broken||holes.length===2)&&
  holes.every(t=>t.r>=r.minRadius&&t.r<=r.maxRadius&&t.value.holeDiameter>=2*r.minInner&&
   t.value.holeDiameter<=2*r.maxInner),'专用孔径规则与保留孔不符 '+net);
 return name;
}
export function twoPinContext(src,data,sch,review){
 return context(src,data,sch,review,[],false,true);
}
export function seriesContext(src,data,sch,review){
 return context(src,data,sch,review,[],true);
}
// The first preview can request board minima with an empty list. Replays
// carry a complete, ordered set of limits tied to the physical pin order.
export function widthLimits(order,choices,limits){
 check(Array.isArray(limits)&&choices.length>0,'缺少逐网线宽下限');
 if(!limits.length)return order.map(n=>[n,Math.min(...choices)]);
 check(limits.length===order.length&&order.every((n,i)=>{
  const row=limits[i];
  return Array.isArray(row)&&row.length===2&&row[0]===n&&choices.includes(row[1]);
 }),'逐网线宽下限或网络顺序不符');
 return limits;
}
export function fitSignal(job,run,widths,min){
 let last;
 for(const width of widths.toSorted((a,b)=>b-a)){
  if(width<min)continue;
  for(const step of [1.6,1.5]){
   try{return run({...job.spec,width,step,viaGap:6})}
   catch(e){last=e}
  }
 }
 throw Error(job.net+' 无法满足 '+min+' mil 下限 · '+(last?.message??'无可用线宽'));
}
function search(c,width,bottomCost,minimums,style){
 const {order,jobs,diameter,hole,layers,widthList}=c;
 check(widthList.includes(width)&&[1,.45].includes(bottomCost),'请求的试算参数无效');
 const spec={width,diameter,hole,layers,step:1.5,margin:140,bottomCost};
 let chooseSpec;
 if(minimums!==undefined){
  const min=new Map(widthLimits(order,widthList,minimums));
  check(minimums.length&&['adaptive','uniform','protected','protected-uniform','standard'].includes(style),'线宽策略不符');
  if(style==='adaptive'||style==='protected')chooseSpec=(job,run)=>fitSignal(job,run,widthList,min.get(job.net));
  else{
   check([...min.values()].every(v=>width>=v),'统一线宽低于指定下限');
   if(style!=='standard')spec.viaGap=6;
  }
 }
 const b={...c.b,features:c.b.features.concat(c.fences)};
 const guarded=style==='protected'||style==='protected-uniform';
 if(guarded){
  check(c.guards.length,'缺少底层地孔保护依据');
  b.shapes=c.b.shapes.concat(c.guards.map(g=>({a:g.at,b:g.at,r:g.radius,layer:2,via:false})));
 }
 const solution=solveTrees({...c,b,chooseSpec,describe:net=>({...jobs.find(j=>j.net===net),spec})},order);
 if(minimums)Object.assign(solution.request,{minimums,style});
 if(guarded)solution.request.guards=c.guards;
 for(const route of solution.request.routes)route.air=jobs.find(j=>j.net===route.net).air;
 if(c.fences.length){
  solution.request.zones=c.zones;
  solution.request.gaps=zoneCheck(solution.routes.flatMap(t=>t.copper),c.fences);
 }
 return solution;
}
export function wireOptions(src,data,sch,review=reviewCopper(src,data,sch),zones=[],limits){
 const c=context(src,data,sch,review,zones),plans=[],attempts=[];
 const minimums=limits===undefined?undefined:widthLimits(c.order,c.widthList,limits);
 const widths=minimums?c.widthList.filter(w=>minimums.every(([,m])=>w>=m)):c.widthList;
 const guard=minimums&&c.guards.length;
 const passes=minimums?[[widths[0],guard?'protected':'adaptive'],
  ...(guard&&zones.length?[[widths[0],'adaptive']]:[]),
  ...widths.map(w=>[w,guard?'protected-uniform':'uniform']),
  ...widths.map(w=>[w,'standard'])]:widths.map(w=>[w]);
 for(const [width,style] of passes){
  // Existing locked fanouts may need the older, more conservative routing
  // grid. Keep the user's floors and zones even on this fallback.
  if(style==='standard'&&plans.length&&plans[0].request.style!=='standard')break;
  for(const cost of [1,.45]){
   try{
    const {request}=search(c,width,cost,minimums,style),routes=request.routes;
    if(plans.some(p=>eq(p.request.routes,routes)))break;
    const stats={oldVias:0,oldMil:0,newVias:routes.flatMap(t=>t.after).filter(t=>t[0]==='via').length,
     newMil:routes.reduce((s,r)=>s+r.newMil,0)};
    plans.push({request,stats,parts:c.parts,defaultWidth:c.rule.stroDef,minWidth:c.rule.stroMin});
    break;
   }catch(e){attempts.push({order:c.order,reason:(style==='adaptive'||style==='protected'?'逐网优先默认宽度':width+' mil')+' · 底层附加代价 '+cost+' · '+e.message})}
  }
  if(plans.length>=2)break;
 }
 check(plans.length,attempts[0]?.reason??'没有合适的走线规格');
 return {plans,attempts,...(minimums?{widths:c.widthList,minimums}:{})};
}
export function wirePlan(src,data,sch,approval){
 const review=reviewCopper(src,data,sch),c=context(src,data,sch,review,approval.zones);
 const {width,bottomCost}=approval.routes[0].spec;
 const {request,routes}=search(c,width,bottomCost,approval.minimums,approval.style);
 check(eq(request,approval),'原理图、板图、飞线或自动布线方案与请求不符');
 return {...writeTrees(c.b,routes,request,c.audit),review};
}
export function verifySignals(src,data,sch,request,candidate,saved,raw,isolated,last){
 const plan=wirePlan(src,data,sch,request),result=verifyAdditions(plan,...arguments);
 if(request.guards){
  const added=plan.ids.map(id=>result.review.b.items.get(id)).filter(t=>t.via||t.layer===2);
  result.verified.groundMargins=request.guards.map(g=>{
   let nearest=Infinity;
   for(const t of added){
    const distance=lineDistance(t.a,t.b,g.at,g.at)-t.r-g.radius;
    check(distance>=(t.via?6:8)-1e-7,'重铺后底层地孔保护间距不足');
    nearest=Math.min(distance,nearest);
   }
   return nearest===Infinity?null:+nearest.toFixed(4);
  });
 }
 if(request.zones){
  const r=request.routes;
  const fences=signalFences(request.zones,r[0].spec.layers,r.flatMap(t=>t.pads.map(p=>p.center)));
  const gaps=zoneCheck(plan.ids.map(id=>result.review.b.items.get(id)),fences);
  check(eq(gaps,request.gaps),'重铺后避让间距不符');
  result.verified.zoneGaps=gaps;
 }
 return result;
}
