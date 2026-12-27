// Connect multi-terminal nets, optionally retaining the existing fanouts.
import {leadGroup} from './lead-groups.mjs';
import {hostVias} from './via-verify.mjs';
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
export function openGroup(pads,rows,rats,net){
 const map=new Map(pads.map(p=>[id(p),p])),left=new Set(map.keys());
 const links=rats.filter(r=>r.net===net),errors=rows.filter(e=>e.net===net);
 check(map.size===pads.length&&links.length===pads.length-1&&errors.length===pads.length,'焊盘、飞线或错误数不符 '+net);
 for(const e of errors){
  const q=e.explanation?.errData;
  check(e.errorType==='Connection Error'&&e.errorObjType==='SMD Pad'&&e.explanation?.param?.type==='ConnectError'&&
   q?.obj1Type==='SMD Pad'&&q.net===net&&eq(q.layerIds,[1])&&eq(e.objs,[q.obj1])&&left.delete(q.obj1),'焊盘断路身份不符 '+net);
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
function context(src,data,sch,review,zones=[]){
 const {b,audit}=review;
 const {rows,rats}=audit.status;
 const nets=[...new Set(rats.map(t=>t.net))];
 check(nets.length>=1&&nets.length<=6&&rows.every(e=>nets.includes(e.net))&&rows.length<=96,
  '仅支持一至六个未布完的信号网络');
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
  check((!sel||!sel.parent&&eq(sel.ruleKeyValue,{})&&eq(sel.copperValue,{})&&eq(sel.innerPlaneValue,{}))&&
   eq(design.netRule[net]?.ruleMap,{TrackPhysics:''}),'网络有专用规则 '+net);
  check(pads.length>=3&&pads.length<=8&&new Set(pads.map(p=>p.label)).size===pads.length&&
   pads.every(p=>p.mapped&&p.kind==='PAD'&&p.layer===1&&host.get(p.componentId)?.locked===false)&&
   b.features.filter(f=>f.net===net).length===pads.length,'需要唯一、未锁定的顶层贴片焊盘 '+net);
  return {net,pads,holes:[],old:[],unwired:true,...(tracks.length?leadGroup(group,rows,rats,net):openGroup(pads,rows,rats,net))};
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
  !b.rows.some(t=>t.startsWith('{"type":"POUR"')&&!t.trim().endsWith('|||')&&body(t).layerId===i&&/(?:^|_)GND$/i.test(body(t).netName)))
  .map(([i])=>({i,used:b.shapes.filter(t=>t.layer===i).length})).sort((a,b)=>b.used-a.used);
 if(inner[0]?.used)layers.push(inner[0].i);
 check(b.layers.get(1)==='TOP'&&b.layers.get(2)==='BOTTOM'&&layers.every(i=>!b.lockedLayers.has(i)),'铜层锁定或缺失');
 const widthList=[...new Set([rule.stroDef,8,6,Math.max(5,rule.stroMin)])].filter(v=>v>=5&&v>=rule.stroMin&&
  v<=Math.min(rule.stroDef,rule.stroMax,diameter-4,16));
 const {order,parts}=pinOrder(jobs);
 const fences=signalFences(zones,layers,jobs.flatMap(t=>t.pads.map(p=>p.center)));
 return {b,audit,sch,unwired:true,order,parts,jobs,diameter,hole,layers,widthList,rule,fences,zones};
}
function search(c,width,bottomCost){
 const {order,jobs,diameter,hole,layers,widthList}=c;
 check(widthList.includes(width)&&[1,.45].includes(bottomCost),'请求的试算参数无效');
 const spec={width,diameter,hole,layers,step:1.5,margin:140,bottomCost};
 const b=c.fences.length?{...c.b,features:c.b.features.concat(c.fences)}:c.b;
 const solution=solveTrees({...c,b,describe:net=>({...jobs.find(j=>j.net===net),spec})},order);
 for(const route of solution.request.routes)route.air=jobs.find(j=>j.net===route.net).air;
 if(c.fences.length){
  solution.request.zones=c.zones;
  solution.request.gaps=zoneCheck(solution.routes.flatMap(t=>t.copper),c.fences);
 }
 return solution;
}
export function wireOptions(src,data,sch,review=reviewCopper(src,data,sch),zones=[]){
 const c=context(src,data,sch,review,zones),plans=[],attempts=[];
 for(const width of c.widthList){
  for(const cost of [1,.45]){
   try{
    const {request}=search(c,width,cost),routes=request.routes;
    const stats={oldVias:0,oldMil:0,newVias:routes.flatMap(t=>t.after).filter(t=>t[0]==='via').length,
     newMil:routes.reduce((s,r)=>s+r.newMil,0)};
    plans.push({request,stats,parts:c.parts,defaultWidth:c.rule.stroDef,minWidth:c.rule.stroMin});
    break;
   }catch(e){attempts.push({order:c.order,reason:width+' mil · 底层附加代价 '+cost+' · '+e.message})}
  }
  if(plans.length>=2)break;
 }
 check(plans.length,attempts.at(-1)?.reason??'没有合适的走线规格');
 return {plans,attempts};
}
export function wirePlan(src,data,sch,approval){
 const review=reviewCopper(src,data,sch),c=context(src,data,sch,review,approval.zones);
 const {width,bottomCost}=approval.routes[0].spec;
 const {request,routes}=search(c,width,bottomCost);
 check(eq(request,approval),'原理图、板图、飞线或自动布线方案与请求不符');
 return {...writeTrees(c.b,routes,request,c.audit),review};
}
export function verifySignals(src,data,sch,request,candidate,saved,raw,isolated,last){
 const plan=wirePlan(src,data,sch,request),result=verifyAdditions(plan,...arguments);
 if(request.zones){
  const r=request.routes;
  const fences=signalFences(request.zones,r[0].spec.layers,r.flatMap(t=>t.pads.map(p=>p.center)));
  const gaps=zoneCheck(plan.ids.map(id=>result.review.b.items.get(id)),fences);
  check(eq(gaps,request.gaps),'重铺后避让间距不符');
  result.verified.zoneGaps=gaps;
 }
 return result;
}
