// Place a row of off-outline series resistors using the fixed connector and taps.
// Never take target coordinates from an existing solution or from a request.
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as eq} from 'node:util';
import {parseBoard,topology,lineDistance} from './copper.mjs';
import {seriesContext} from './wire-signals.mjs';
import {solveTrees,writeTrees} from './tree-route.mjs';
import {reviewCopper,verifyAdditions} from './plane.mjs';
import {schematicCheck} from './schematic.mjs';

const check=(ok,m)=>{if(!ok)throw Error(m)};
const round=x=>+x.toFixed(4);
const shift=(p,d)=>p.map((x,i)=>round(x+d[i]));
const sub=(p,q)=>p.map((x,i)=>round(x-q[i]));
const at=c=>[c.x,c.y];
const within=(p,box,margin=0)=>p[0]>=box.left+margin&&p[0]<=box.right-margin&&
 p[1]>=box.low+margin&&p[1]<=box.high-margin;
const bounds=p=>[p.left,p.low,p.right,p.high];
const corners=p=>[[p.left,p.low],[p.left,p.high],[p.right,p.high],[p.right,p.low]];
const extrema=(p,i)=>[bounds(p)[i],bounds(p)[i+2]];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function envelope(pads){
 return {left:Math.min(...pads.map(p=>p.left)),right:Math.max(...pads.map(p=>p.right)),
  low:Math.min(...pads.map(p=>p.low)),high:Math.max(...pads.map(p=>p.high))};
}
function separate(a,b,gap){
 return a.left>=b.right+gap||b.left>=a.right+gap||a.low>=b.high+gap||b.low>=a.high+gap;
}
function freeBox(box,b,outline,others){
 check(corners(box).every(p=>within(p,outline,16))&&others.every(o=>separate(box,o,12)),
  '新位置超出板框或与其他待放器件过近');
 for(const f of b.features){
  if(f===outline||f.layer!=null&&f.layer!==1)continue;
  check(separate(box,f,12),'新位置靠近焊盘或限制区 '+(f.label??f.kind));
 }
 const points=corners(box);
 for(const t of b.shapes){
  if(!t.via&&t.layer!==1)continue;
  check(!within(t.a,box)&&!within(t.b,box)&&points.every((a,i)=>
   lineDistance(a,points[(i+1)%4],t.a,t.b)>=t.r+8),'新位置靠近原有铜线或孔 '+t.net);
 }
}
export function seriesRow(c,components,gap){
 const {jobs,b}=c,byId=new Map(components.map(t=>[t.id,t]));
 const outlines=b.features.filter(f=>f.kind==='OUTLINE'),[edge]=outlines;
 check(outlines.length===1&&edge.vertices.length===5&&eq(edge.vertices[0],edge.vertices[4])&&
  corners(edge).every(p=>edge.vertices.some(q=>eq(p,q)))&&edge.vertices.slice(1).every((p,i)=>
   p[0]===edge.vertices[i][0]||p[1]===edge.vertices[i][1]),'仅支持一个矩形板框');
 const parked=components.filter(t=>!within(at(t),edge));
 check(parked.length>=2&&parked.length<=6&&parked.length*2===jobs.length&&
  new Set(parked.map(t=>t.fp)).size===1&&new Set(parked.map(t=>t.ref)).size===parked.length&&
  !b.lockedLayers.has(3),'需要板外 2 至 6 只同封装电阻，每只对应两条独立信号网');
 const occupied=[],moves=[],used=new Set();
 const lands=id=>b.features.filter(f=>f.componentId===id);
 const fixedBoxes=components.filter(t=>!parked.includes(t)&&t.layer===1).map(t=>lands(t.id))
  .filter(ps=>ps.length).map(envelope);
 let common;
 for(const t of parked){
  const ps=lands(t.id),from=at(t);
  check(/^R\d+$/i.test(t.ref)&&!t.locked&&t.layer===1&&[0,90,180,270].includes(t.angle)&&
   t.pads.length===2&&t.pads.every(p=>!p.hole&&p.pad[0]==='RECT')&&ps.length===2&&
   ps.every(p=>p.layer===1&&p.kind==='PAD'&&p.vertices?.length===4&&p.mapped)&&
   separate(envelope(ps),edge,0),'只移动完全在板外的未锁定双焊盘贴片电阻 '+t.ref);
  const pair=jobs.filter(j=>j.pads.some(p=>p.componentId===t.id));
  const input=pair.find(j=>j.pads.some(p=>p.layer===null)),output=pair.find(j=>j!==input);
  check(pair.length===2&&input&&output&&output.pads.every(p=>p.layer===1)&&
   pair.every(j=>!used.has(j.net)&&new Set(j.pads.map(p=>p.componentId)).size===3&&
    j.pads.every(p=>p.componentId===t.id||within(p.center,edge))),
   '无法识别唯一的连接器侧与负载侧 '+t.ref);
  used.add(input.net);used.add(output.net);
  const own=input.pads.find(p=>p.componentId===t.id),exit=output.pads.find(p=>p.componentId===t.id);
  const pin=input.pads.find(p=>p.layer===null),tap=input.pads.find(p=>p!==own&&p!==pin);
  const fixed=lands(tap.componentId),stem=byId.get(tap.componentId);
  const axis=Math.abs(exit.center[0]-own.center[0])>.01?0:1,along=1-axis;
  const sign=Math.sign(exit.center[axis]-own.center[axis]);
  check(sign&&tap.layer===1&&stem?.fp===t.fp&&/^R\d+$/i.test(stem.ref)&&fixed.length===2&&
   fixed.every(p=>p.kind==='PAD'&&p.layer===1&&Math.abs(p.center[along]-pin.center[along])<.1)&&
   ps.every(p=>Math.abs(p.center[along]-from[along])<.01)&&
   sign*(tap.center[axis]-pin.center[axis])>0&&fixed.every(p=>sign*(p.center[axis]-tap.center[axis])>=0),
   '固定支路、连接器和串联电阻方向不一致 '+t.ref);
  const ref=[axis,sign,pin.componentId,round(pin.center[axis])];
  check(!common||eq(ref,common),'连接器引脚不在同一排');
  common=ref;
  const far=Math.max(...extrema(envelope(fixed),axis).map(n=>n*sign));
  const near=Math.min(...extrema(envelope(ps),axis).map(n=>n*sign));
  const delta=[];
  delta[along]=round(tap.center[along]-from[along]);
  delta[axis]=round((far+gap-near)*sign);
  const to=shift(from,delta),old=envelope(ps);
  const box={left:old.left+delta[0],right:old.right+delta[0],low:old.low+delta[1],high:old.high+delta[1]};
  check(output.pads.filter(p=>p!==exit).every(p=>sign*p.center[axis]>Math.max(...extrema(box,axis).map(n=>sign*n))),
   '负载位置与出线方向不符 '+t.ref);
  check(fixedBoxes.every(o=>separate(box,o,12)),'新位置与固定器件的焊盘外接框重叠或过近 '+t.ref);
  freeBox(box,b,edge,occupied);occupied.push(box);
  moves.push({ref:t.ref,id:t.id,from,to,angle:t.angle,pin:pin.label,tap:tap.label,
   input:input.net,output:output.net,box:bounds(box).map(round)});
 }
 return moves.sort((a,b)=>a.to[1-common[0]]-b.to[1-common[0]]);
}

// Move only the component and its attached, explicitly positioned attributes.
// Reject unknown children, grouped/locked parts and asymmetric null positions.
export function translateSeries(b,moves){
 const ids=new Map(moves.map(m=>[m.id,m])),seen=new Set(),labels=new Set();
 const placed=b.rows.map(l=>{
  if(!l.trim())return l;
  const split=l.indexOf('||'),h=JSON.parse(l.slice(0,split)),v=JSON.parse(l.slice(split+2).trim().replace(/\|$/,'')||'null');
  if(!v)return l;
  const part=h.type==='COMPONENT',m=ids.get(part?h.id:v.parentId);
  if(!m)return l;
  check(v.locked===false&&!v.partitionId&&!v.groupId&&!v.groupID,'器件或子对象锁定或编组 '+m.ref);
  if(part){
   check(!seen.has(h.id)&&distance(at(v),m.from)<1e-6&&v.layerId===1&&v.angle===m.angle&&!v.pinSwap&&
    !v.attrs?.['Reuse Block']&&!v.attrs?.['Group ID'],'器件位置、分组或方向不符 '+m.ref);
   seen.add(h.id);
  }else{
   check(h.type==='ATTR'&&v.layerId===3,'存在未支持的器件子对象 '+m.ref);
   if(v.key==='Designator'){
    check(!labels.has(m.id)&&v.value===m.ref,'器件位号不符 '+m.ref);
    labels.add(m.id);
   }
   if(v.x===null&&v.y===null&&!v.keyVisible&&!v.valueVisible)return l;
  }
  check(at(v).every(Number.isFinite),'缺少器件或属性坐标 '+m.ref);
  const [x,y]=shift(at(v),sub(m.to,m.from));
  return l.slice(0,split+2)+JSON.stringify({...v,x,y})+(l.trimEnd().endsWith('|')?'|':'')+(l.endsWith('\r')?'\r':'');
 }).join('\n');
 check(moves.length===ids.size&&seen.size===moves.length&&labels.size===moves.length,'器件或位号记录不完整');
 return placed;
}

function routeRow(c,b,width){
 const {diameter,hole,layers}=c;
 const spec={diameter,hole,layers,width,step:1.5,viaGap:6,margin:140,bottomCost:1};
 const jobs=c.jobs.map(({net})=>{
  const {pads}=topology(b,net),p=pads.map(p=>p.center);
  const lengths=[[0,1],[0,2],[1,2]].map(([i,k])=>distance(p[i],p[k])).sort((a,b)=>a-b);
  return {net,pads,old:[],holes:[],unwired:true,span:lengths[0]+lengths[1],spec};
 }).sort((a,b)=>a.span-b.span);
 // The ordinary router handles at most six at once. Feed all frozen copper
 // from the first batch to the second batch, then verify the combined board.
 const routes=[],plans=[];
 for(let i=0;i<jobs.length;i+=6){
  const canvas={...b,shapes:b.shapes.concat(routes.flatMap(r=>r.copper))};
  const batch=solveTrees({...c,b:canvas,describe:net=>jobs.find(j=>j.net===net)},jobs.slice(i,i+6).map(j=>j.net));
  routes.push(...batch.routes);plans.push(...batch.request.routes);
 }
 return {routes,plans};
}
const gaps=[24,18,30,36,48];
function compute(c,components,gap){
 check(gaps.includes(gap),'不支持该布局间距');
 const moves=seriesRow(c,components,gap),placed=translateSeries(c.b,moves),b=parseBoard(placed);
 const width=Math.max(...c.widthList);
 check(Number.isFinite(width),'缺少可用的默认线宽');
 const {routes,plans}=routeRow(c,b,width);
 const request={action:'place-series',sha256:c.b.digest,schematicHash:c.sch.digest,gap,moves,placed:b.digest,routes:plans};
 return {...writeTrees(b,routes,request,c.audit),placed};
}
export function seriesOptions(src,data,sch,review=reviewCopper(src,data,sch)){
 const c=seriesContext(src,data,sch,review),plans=[],attempts=[];
 for(const gap of gaps){
  try{
   const {request}=compute(c,data.pads.value.components,gap);
   const tracks=request.routes.flatMap(t=>t.after);
   const vias=tracks.filter(t=>t[0]==='via').length;
   plans.push({request,vias,lines:tracks.length-vias,mil:round(request.routes.reduce((s,t)=>s+t.newMil,0))});
   if(plans.length===3)break;
  }catch(e){attempts.push({gap,reason:e.message})}
 }
 check(plans.length,attempts[0]?.reason??'无法排布串联电阻');
 return {plans,attempts};
}
export function seriesPlan(src,data,sch,request){
 const review=reviewCopper(src,data,sch);
 const plan=compute(seriesContext(src,data,sch,review),data.pads.value.components,request.gap);
 check(eq(request,plan.request),'布局、器件位置或布线与复核请求不符');
 return {...plan,review};
}
const strip=({projectId,...rest})=>rest;
const norm=t=>({...t,x:0,y:0,pads:t.pads.map(p=>({...p,x:0,y:0}))});
export function checkRow(plan,src,data,sch,mid){
 const {request,placed,review:a}=plan,z=reviewCopper(placed,mid,sch);
 const left=schematicCheck(src,data,sch),right=schematicCheck(placed,mid,sch);
 check(z.b.digest===request.placed&&a.b.digest===request.sha256&&sch.digest===request.schematicHash&&
  left.project!==right.project&&[left,right].every(t=>!t.issues.length&&!t.channels.length&&!t.summary.pinErrors),
  '布局副本身份、图页或网络绑定不符');
 for(const k of ['schematic','pcb'])check(eq(strip(data.pair.value[k]),strip(mid.pair.value[k])),'布局改变了网表 '+k);
 const moves=new Map(request.moves.map(m=>[m.ref,m]));
 const adjust=r=>{
  const m=moves.get(r.ref);
  if(!m)return r;
  check(r.points.length===1,'待放器件存在复用引脚');
  return {...r,points:r.points.map(p=>({...p,xy:shift(p.xy,sub(m.to,m.from))}))};
 };
 check(eq(left.rows.map(adjust),right.rows),'存在预期之外的引脚移动或属性变化');
 const old=a.audit.geo,next=z.audit.geo;
 const adjustHost=t=>{
  if(!moves.has(t.ref))return t;
  const m=moves.get(t.ref),q=next.components.find(s=>s.id===t.id);
  check(q&&distance(at(q),m.to)<1e-6&&eq(norm(t),norm(q))&&t.pads.every(p=>{
   const g=q.pads.find(f=>f.id===p.id);
   return g&&at(p).every((x,k)=>Math.abs(x+m.to[k]-m.from[k]-at(g)[k])<=.101);
  }),'原生器件或焊盘位置异常 '+m.ref);
  return q;
 };
 check(eq(old.components.map(adjustHost),next.components)&&eq(a.audit.details,z.audit.details)&&
  ['lines','format','diskOnly','problems'].every(k=>eq(old[k],next[k])),'布局影响了其他器件、走线或钻孔');
 const files=Object.keys(old.files).filter(k=>old.files[k]!==next.files[k]);
 const permitted=['Gerber_TopLayer.GTL','Gerber_TopSilkscreenLayer.GTO','Gerber_TopSolderMaskLayer.GTS',
  'Gerber_TopPasteMaskLayer.GTP','FlyingProbeTesting.json'];
 check(eq(Object.keys(old.files).sort(),Object.keys(next.files).sort())&&files.every(k=>permitted.includes(k))&&
  files.includes(permitted[0])&&files.includes(permitted[4]),'布件后的制版变化范围不符');
 const current=seriesContext(placed,mid,sch,z);
 check(current.jobs.length===request.routes.length&&current.jobs.every(j=>request.routes.some(r=>
  r.net===j.net&&eq(r.pads,j.pads.map(p=>({label:p.label,center:p.center}))))),'布件后飞线与请求端点不符');
 return {review:z,files,project:left.project};
}
export function verifySeries(src,data,sch,request,mid,candidate,saved,raw,isolated,last){
 const plan=seriesPlan(src,data,sch,request);
 const placed=checkRow(plan,src,data,sch,mid);
 const owners=[placed.project,mid.net.value.target.parentProjectUuid,raw.value.target.parentProjectUuid,last.net.value.target.parentProjectUuid];
 check(owners.every(Boolean)&&new Set(owners).size===4,'需要四份独立的原生工程');
 const result=verifyAdditions({...plan,review:placed.review},plan.placed,mid,sch,
  {...request,action:'wire-signals',sha256:request.placed},candidate,saved,raw,isolated,last);
 const v=result.verified;
 Object.assign(v,{source:request.sha256,placed:request.placed,moves:request.moves,gap:request.gap,layoutFiles:placed.files,
  layoutDRC:plan.review.audit.status.rows.length,layoutRats:plan.review.audit.status.rats.length,
  warning:'仅验证所选器件、信号连接与制版几何。请人工复核装配空间、丝印、回流、串扰和工艺。'});
 return result;
}
export function seriesPage(options,verified,others=[]){
 const payload=JSON.stringify({options,verified,others}).replaceAll('<','\\u003c');
 return readFileSync(new URL('./series-bank.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
