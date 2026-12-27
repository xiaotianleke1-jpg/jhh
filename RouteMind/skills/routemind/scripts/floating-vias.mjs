// FOOTPRINT_NET can be correct for other primitives. Offer a conversion only
// when a physical VIA is proved unassigned by the native host and DRC.
import {isDeepStrictEqual as eq} from 'node:util';
import {parseBoard,sha} from './copper.mjs';
import {inspected} from './legacy.mjs';
import {captureGeometry,schematicCheck,checkLink} from './schematic.mjs';
import {hostVias,plotCheck} from './via-verify.mjs';
import {records,packagePlan,viaProbeNets} from './package-links.mjs';
import {reviewCopper} from './plane.mjs';
import {isolatePours} from './pair-pours.mjs';
import {camFiles,drillFile} from './cam-files.mjs';
import {matchHoles} from './cam.mjs';

const key=(...a)=>JSON.stringify(a);
const check=(x,m)=>{if(!x)throw Error(m)};
const close=(x,y)=>Math.abs(x-y)<.11;
const strip=({projectId,...o})=>o;
export function restoreKey(h,value){
 const a=JSON.parse(h.id);
 check(Array.isArray(a)&&a.length===3&&a[0]==='FOOTPRINT_NET'&&h.type===a[0]&&
  a.every(t=>typeof t==='string'&&t.trim())&&h.id===key(...a)&&
  Number.isSafeInteger(h.ticket)&&eq(h,{type:h.type,ticket:h.ticket,id:h.id})&&
  typeof value.net==='string'&&value.net.trim()&&eq(value,{net:value.net}),'不支持的封装映射记录');
 const [,component,local]=a;
 const next={type:'PAD_NET',ticket:h.ticket,id:key('PAD_NET',component,local,local)};
 const payload={partitionId:'',padNet:value.net,padLen:null,propagationDelay:null,attrsMap:null};
 return {component,local,net:value.net,row:JSON.stringify(next)+'||'+JSON.stringify(payload)+'|'};
}
function propose(b){
 const rows=b.rows.slice(),changes=new Map(),defs=new Map(),origins=[],parts=new Map();
 let doc;
 for(const [i,l] of b.rows.entries()){
  if(!l.trim())continue;
  const n=l.indexOf('||'),h=JSON.parse(l.slice(0,n)),raw=l.slice(n+2).trim().replace(/\|$/,'');
  if(!raw)continue;
  const val=JSON.parse(raw);
  if(h.type==='DOCHEAD'){doc=val;continue}
  if(doc.docType==='FOOTPRINT'&&h.type==='VIA'){
   const id=key(doc.uuid,h.id);
   check(!defs.has(id),'重复封装孔位');defs.set(id,val);
  }
  if(doc.docType!=='PCB'||doc.uuid!==b.uuid)continue;
  if(h.type==='CANVAS')origins.push([val.originX,val.originY]);
  if(h.type==='COMPONENT')parts.set(h.id,val);
  if(h.type!=='FOOTPRINT_NET')continue;
  check(l.trimEnd()===JSON.stringify(h)+'||'+JSON.stringify(val)+'|','封装映射包含额外内容');
  const {component,local,net,row}=restoreKey(h,val),id=component+'/'+local;
  check(!changes.has(id)&&b.nets.has(net),'映射重复或网络不存在');
  changes.set(id,{component,local,net,line:i+1});
  rows[i]=row+(l.endsWith('\r')?'\r':'');
 }
 check(origins.length===1&&changes.size&&changes.size<=96,'缺少唯一原点或封装映射数量异常');
 const candidate=rows.join('\n'),next=parseBoard(candidate);
 check(!next.ignored.length&&!next.guardFailures.length&&!next.guards.length&&!next.arcs.length&&
  ![1,12].some(k=>next.lockedLayers.has(k))&&eq(next.shapes,b.shapes)&&eq(next.nets,b.nets)&&eq(next.layers,b.layers)&&
  eq(next.features.filter(f=>!changes.has(f.id)),b.features),'候选仍有歧义、几何变化或受保护图元');
 return {candidate,next,changes,defs,parts,origin:origins[0]};
}
export function proveFloating(t,rows,rec){
 const via=t.component+t.local,used=new Set(),fills=new Map();
 let pad=0;
 for(const e of rows){
  const q=e.explanation?.errData;
  if(q?.obj2!==via)continue;
  check(q.minDistance===0&&eq(e.objs,[q.obj1,via])&&q.obj1Suffix?.startsWith('('+t.to+'):')&&
   q.obj2Suffix?.startsWith(':')&&e.explanation.param?.type==='ClearanceError'&&
   e.errorObjType===q.obj1Type+' to '+q.obj2Type,'过孔未处于空网接触状态 '+t.label);
  if(e.errorType==='Clearance Error in the same footprint'){
   check(q.obj1===t.padId&&q.isInSameComponent===true&&q.obj1Type==='SMD Pad'&&q.obj2Type==='Via'&&
    eq(q.layerIds,[1]),'封装内焊盘证据不符');pad++;
  }else{
   const parent=rec.fills.get(q.obj1),pour=rec.index.get(key('POUR',parent))?.v;
   const kinds=fills.get(q.obj1)??new Set();
   check(e.errorType==='Clearance Error'&&q.obj1Type==='Copper Region(Filled)'&&q.isInSameComponent===false&&
    pour?.netName===t.to&&['Hole','Via'].includes(q.obj2Type)&&!kinds.has(q.obj2Type)&&
    eq(q.layerIds,q.obj2Type==='Hole'?[pour.layerId,12]:[pour.layerId]),'铺铜接触层、孔位或目标网络不符');
   kinds.add(q.obj2Type);fills.set(q.obj1,kinds);
  }
  used.add(e);
 }
 check(pad===1&&fills.size&&[...fills.values()].every(s=>s.size===2),'需要焊盘和铺铜对孔及铜环的独立接触记录');
 return used;
}
export function floatingPlan(src,data,sch,approval){
 const b=parseBoard(src),{candidate,next,changes,defs,parts,origin}=propose(b);
 const scan=schematicCheck(src,data,sch),status=inspected(data.drc,data.net.value.target);
 check(!scan.issues.length&&!scan.channels.length&&!scan.summary.pinErrors&&!status.rats.length,'原理图、引脚或其他飞线需先处理');
 const geo=captureGeometry(src,data,scan.summary),rec=records(b);
 check(geo.problems.every(p=>p.code==='REF_UNVERIFIABLE'&&p.type==='META'&&p.field==='board'&&p.severity==='info'),
  '存在其他格式错误');
 const groups=[],items=[],used=new Set(),embedded=[];
 for(const f of next.features.filter(f=>f.kind==='FP_VIA')){
  const k=changes.get(f.id);
  check(k&&f.net===k.net,'仅支持全部封装过孔的失效映射');
  const {component,local,net,line}=k,c=geo.components.find(c=>c.id===component),part=parts.get(component);
  const raw=defs.get(key(c?.fp,local)),links=c?.map.filter(m=>m.primitiveId===local);
  check(part?.locked===false&&!part.groupId&&!part.partitionId&&c?.locked===false&&c.layer===1&&
   raw?.locked===false&&raw.viaType==='NORMAL'&&!raw.groupId&&!raw.netName&&!raw.ruleName&&raw.viaDiameter===2*f.r&&
   raw.holeDiameter>0&&raw.holeDiameter<2*f.r&&links.length===1&&links[0].padNumber===local&&links[0].net==='',
   '原生器件过孔已有网络、受保护或定义不符 '+f.label);
  const pads=next.features.filter(p=>p.componentId===component&&p.kind==='PAD'&&p.layer===1&&p.vertices?.length===4&&
   p.vertices.every(([x,y])=>[p.left,p.right].includes(x)&&[p.low,p.high].includes(y))&&
   f.left>p.left&&f.right<p.right&&f.low>p.low&&f.high<p.high);
  const p=pads[0],padId=p?.id.replace('/',''),host=c.pads.find(s=>s.id===padId),logical=scan.rows.find(r=>r.label===p?.label);
  check(pads.length===1&&p.net===net&&p.mapped&&logical?.ok&&logical.points.length===1&&logical.pages.length&&
   logical.schematic===net&&logical.pcb===net&&host?.net===net&&host.parent===component&&host.layer===1&&host.hole===null&&
   host.pad[0]==='RECT'&&!host.pad[3]&&host.angle%90===0&&close(host.x,p.center[0])&&close(host.y,p.center[1])&&
   close(host.pad[host.angle%180?2:1],p.right-p.left)&&close(host.pad[host.angle%180?1:2],p.high-p.low),
   '无法确认原理图和矩形焊盘归属 '+f.label);
  const t={component,local,label:f.label,land:p.label,padId,xy:f.center,from:'',to:net,hole:raw.holeDiameter,width:2*f.r,line};
  const evidence=proveFloating(t,status.rows,rec);
  for(const e of evidence)used.add(e);
  t.conflicts=evidence.size;items.push(t);
  let group=groups.find(g=>g.land===p.label);
  if(!group){
   group={ref:c.ref,land:p.label,net,pages:logical.pages,center:p.center,size:[p.right-p.left,p.high-p.low],holes:[]};
   groups.push(group);
  }
  group.holes.push(t);
  embedded.push({component,local,net:'',xy:f.center.map((x,i)=>x-origin[i]),diameter:t.hole,width:t.width});
 }
 check(changes.size===items.length&&used.size===status.rows.length,'有其他错误或未确认的封装映射');
 const witness=data.bus.value.lengths;
 check(witness.length&&witness.every(q=>b.nets.has(q.net)),'缺少原生走线读数');
 const vias=hostVias(b,data,{embedded},new Set(witness.map(q=>q.net))),plots=plotCheck(b,data,geo,{embedded});
 const files=camFiles(data.cam,data.net.value.target),drill=k=>drillFile(files.get('Drill_'+k+'.DRL'),k);
 const circle=(id,xy,d)=>({id,xy,diameter:d,length:d,slot:false});
 matchHoles(drill('PTH_Through_Via'),[...embedded.map(q=>circle(q.component+q.local,q.xy,q.diameter)),
  ...b.shapes.filter(q=>q.via).map(q=>circle(q.id,q.a.map((x,i)=>x-origin[i]),q.value.holeDiameter))],'VIA');
 const summary={floating:true,format:geo.format.error,fields:0,references:0,changes:items.length,vias,embedded:items.length,
  drills:drill('PTH_Through').length+drill('NPTH_Through').length,tracks:plots.tracks,flashes:plots.viaFlashes,
  pins:scan.summary.pins,ratlines:0,drc:status.rows.length};
 const request={action:'restore-via-nets',sha256:b.digest,schematicHash:sch.digest,changes:items,fields:[],acceptReferences:items.length};
 if(approval)check(eq(approval,request),'映射、接触证据或兼容性提示未确认');
 return {view:{groups,summary,scan,geo,changes:items},request,...(approval?{candidate}:{})};
}
export function verifyFloating(src,data,sch,request,candidate,last,rebuilt){
 const plan=floatingPlan(src,data,sch,request),{scan,geo,summary:s}=plan.view;
 check(candidate===plan.candidate&&rebuilt,'恢复过孔网络需要原始候选与重铺结果');
 const {saved,raw,isolated}=rebuilt,cache=isolatePours(candidate,saved,raw,true,true);
 check(cache.candidate===isolated,'重铺副本有额外变动');
 const {target,before,after}=raw.value;
 check(target.uuid===data.net.value.target.uuid&&target.parentProjectUuid&&
  ![scan.project,last.pair.value.project].includes(target.parentProjectUuid),'重铺工程不独立');
 for(const stage of [before,after]){
  const state=inspected({ok:true,value:{action:'inspect',target,before:stage}},target);
  check(stage.passed&&!state.rows.length&&!state.rats.length,'恢复映射后仍有飞线或 DRC 错误');
 }
 const checked=checkLink(isolated,last,sch,scan,data);
 check(eq(strip(data.pair.value.pcb),strip(last.pair.value.pcb))&&eq(strip(data.net.value.netlist),strip(last.net.value.netlist)),
  '器件、引脚或网络规则变动');
 const review=reviewCopper(isolated,last,sch),{b,audit}=review;
 const result=packagePlan(isolated,last,sch).view;
 const {geo:z,details:d,status}=audit;
 check(last.drc.value.before.passed&&!status.rats.length&&!status.rows.length&&!result.changes.length&&
  !result.fields.length&&result.summary.references===s.embedded&&z.format.error===s.embedded&&
  z.format.warning===0&&z.format.info===geo.format.info,'复检结果有未解释的错误');
 const restored=result.groups.flatMap(g=>g.holes);
 check(restored.length===s.embedded&&request.changes.every(t=>restored.some(q=>q.flagged&&q.component===t.component&&
  q.local===t.local&&q.land===t.land&&q.padId===t.padId&&q.hole===t.hole&&q.width===t.width&&q.from===t.to&&
  Math.hypot(q.xy[0]-t.xy[0],q.xy[1]-t.xy[1])<.0001)),'恢复后的封装过孔、接地或引用提示不匹配');
 const expected=geo.components.map(c=>({...c,map:c.map.map(m=>({...m,
  net:request.changes.find(t=>t.component===c.id&&t.local===m.primitiveId)?.to??m.net}))}));
 check(eq(expected,z.components)&&eq(geo.lines,z.lines)&&eq(geo.diskOnly,z.diskOnly)&&eq(geo.files,z.files)&&
  s.drills===d.total&&s.vias===hostVias(b,last,d,new Set(viaProbeNets(b)))&&s.flashes===review.plots.viaFlashes,
  '原有器件、孔位、线段、制版输出或飞针有额外变动');
 const verified={status:'HOLD',source:sha(src),candidate:sha(candidate),hash:b.digest,
  corrected:request.changes.map(t=>t.label),settings:0,format:[s.format,z.format.error],floating:[s.embedded,0],
  references:d.viaFindings,embedded:d.embedded.length,drills:d.total,vias:s.vias,layers:review.plots.layers,
  flashes:s.flashes,tracks:s.tracks,diskOnly:z.diskOnly.length,pads:d.pads,pins:checked.summary.pins,probeRows:d.probeRows,
  files:Object.keys(geo.files).length,unchanged:Object.keys(z.files).length,drc:[s.drc,0,0,0],ratlines:[0,0,0,0],
  poured:{changed:cache.report.changed,outlines:cache.report.outlines,hash:b.digest,drc:0,ratlines:0},
  warning:'已恢复原生网络。格式检查新增 '+s.embedded+' 项封装过孔引用错误。请保留原件，核对版本兼容性、孔盘工艺及回流。'};
 return {verified,after:checked,review};
}
