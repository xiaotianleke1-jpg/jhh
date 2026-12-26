// Repair the network assignment only. Existing copper and the full schematic
// are separate witnesses, never editing targets. A request must cover every fault.
import {isDeepStrictEqual as eq} from 'node:util';
import {parseBoard,sha,lineDistance} from './copper.mjs';
import {hit} from './features.mjs';
import {isolatePours} from './pair-pours.mjs';
import {inspected} from './legacy.mjs';
import {camFiles} from './cam-files.mjs';
import {schematicCheck,captureGeometry,channelPlan} from './schematic.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const one=(list,msg)=>{check(list.length===1,msg);return list[0]};
const close=(n,v,t=.001)=>Number.isFinite(n)&&Number.isFinite(v)&&Math.abs(n-v)<t;
const near=(p,q,t)=>p.every((v,i)=>close(v,q[i],t));
const clean=v=>!v.partitionId&&!v.groupId&&v.locked===false;
const json=line=>JSON.parse(line.slice(line.indexOf('||')+2).trim().replace(/\|$/,''));
const probeName='FlyingProbeTesting.json';
const fields=['PIN_NO','PIN_NAME','PIN_X','PIN_Y','LAYER','PIN_TYPE','NET_NAME','NET_TYPE','PAD_SHAPE','PAD_SIZEX','PAD_SIZEY','HOLE_SIZE','HOLE_LEN','PAD_ANGLE'];
function probe(d){
 const f=JSON.parse(camFiles(d.cam,d.net.value.target).get(probeName));
 check(f.lengthUnit==='mil'&&eq(f.pins.fields,fields)&&Array.isArray(f.pins.rows)&&f.pins.rows.length,'飞针文件不完整');
 return f;
}
function records(b){
 const maps=new Map(),parts=new Map(),pads=new Map(),fills=new Map(),outlines=new Map(),origins=[];
 const put=(m,id,v)=>{check(!m.has(id),'重复的板图记录 '+id);m.set(id,v)};
 let doc;
 for(const [index,row] of b.rows.entries()){
  if(!row.trim())continue;
  const split=row.indexOf('||'),h=JSON.parse(row.slice(0,split));
  if(h.type==='DOCHEAD'){doc=json(row);continue}
  if(doc.docType==='FOOTPRINT'&&h.type==='PAD'){
   put(pads,JSON.stringify([doc.uuid,h.id]),json(row));continue;
  }
  if(doc.docType!=='PCB')continue;
  if(h.type==='CANVAS'){const c=json(row);origins.push([c.originX,c.originY])}
  if(h.type==='COMPONENT')put(parts,h.id,json(row));
  if(h.type==='PAD_NET'){
   const id=JSON.parse(h.id);
   check(Array.isArray(id)&&id.length===4&&id[0]==='PAD_NET','不支持的焊盘映射键');
   put(maps,JSON.stringify(id),{index,v:json(row)});
  }
  if(h.type==='POUR')put(outlines,h.id,json(row));
  if(h.type==='POURED'){
   const key=JSON.parse(h.id);
   check(key.length===2&&key[0]==='POURED','不支持的铺铜键');
   for(const f of json(row).pourFill)if(f.id)put(fills,f.id,{f,owner:key[1]});
  }
 }
 return {maps,parts,pads,fills,outlines,origin:one(origins,'缺少唯一板图原点')};
}
function identify(row,issue,b,index,components,flying,data){
 const {label,ref,pcb:from,schematic:to}=row;
 check(row.pages.length===1&&row.points.length===1&&from&&to&&from!==to&&
  [from,to].every(n=>typeof n==='string'&&n.trim()===n&&b.nets.has(n)&&!b.specialNets.has(n)&&
    !b.nets.get(n).differentialName&&!b.nets.get(n).equalLengthGroupName),'需要单页单焊盘且两侧网络明确 '+label);
 const pad=one(b.features.filter(f=>f.kind==='PAD'&&f.label===label),'焊盘定位不唯一 '+label);
 const num=pad.pinNumber,xy=pad.center;
 const c=one(components.filter(c=>c.ref===ref),'原生器件不唯一 '+ref);
 const part=index.parts.get(c.id),uid=c.uid;
 check(part&&clean(part)&&part.layerId===1&&!part.pinSwap&&!Object.values(part.pinSwapInfo??{}).some(p=>p.pinClass||p.differentialPairClass)&&!c.locked&&c.layer===1&&
  c.id===pad.componentId&&uid&&part.attrs?.['Unique ID']===uid&&pad.mapped&&pad.layer===1&&pad.net===from&&
  issue.source.length===1&&issue.source[0].id===pad.id&&issue.source[0].net===from&&label===ref+'.'+num,
  '器件受保护、引脚交换或映射不一致 '+label);
 for(const [doc,net] of [[data.pair.value.schematic,to],[data.pair.value.pcb,from]]){
  const item=doc.components[uid],pin=item?.pinInfoMap?.[num];
  check(item?.props.Designator===ref&&item.props.Footprint===c.fp&&pin?.number===num&&pin.net===net&&!pin.pinDifferentialPairClass,
   '原生引脚网络不符 '+label);
 }
 const m=one(c.map.filter(m=>m.padNumber===num),'需要一个原生焊盘映射 '+label);
 const host=one(c.pads.filter(p=>p.num===num),'需要一个实体焊盘 '+label);
 const id=m.primitiveId,key=JSON.stringify(['PAD_NET',c.id,num,id]);
 const raw=index.pads.get(JSON.stringify([c.fp,id])),entry=index.maps.get(key);
 check(entry&&entry.v.padNet===from&&!entry.v.partitionId&&Object.keys(entry.v.attrsMap??{}).length===0&&
  raw&&clean(raw)&&raw.num===num&&raw.layerId===1&&!raw.netName&&raw.hole===null&&raw.padType==='NORMAL'&&
  raw.defaultPad.padType==='RECT'&&!raw.defaultPad.radius&&!raw.specialPad?.length&&
  m.net===from&&host.net===from&&host.parent===c.id&&host.id===c.id+id&&pad.id===c.id+'/'+id&&
  host.hole===null&&host.layer===1&&near(xy,[host.x,host.y],.05001)&&host.pad[0]==='RECT'&&!host.pad[3]&&
  close(raw.defaultPad.width,host.pad[1],.05001)&&close(raw.defaultPad.height,host.pad[2],.05001),
  '焊盘、封装或网络身份不符 '+label);
 const tip=one(flying.pins.rows.filter(p=>p[1]===ref+'_'+num),'飞针引脚不唯一 '+label);
 check(near(xy.map((v,i)=>v-index.origin[i]),tip.slice(2,4))&&tip[4]==='T'&&tip[5]==='SMD'&&tip[6]===from&&
  tip[8]==='R'&&close(tip[9],raw.defaultPad.width)&&close(tip[10],raw.defaultPad.height)&&!tip[11]&&!tip[12],
  '飞针文件与目标焊盘不一致 '+label);
 return {label,uid,ref,num,from,to,xy,layer:1,id:host.id,component:c.id,local:id,page:row.pages[0],entry,tip,pad};
}
const importError=e=>e.errorType==='Netlist Error'&&e.errorObjType==='Netlist Error'&&e.ruleName==='Import Changes';
export function corroborate(jobs,index,b,geom,rows,rats){
 const errors=new Set(rows),opens=new Set(rats);
 errors.delete(one(rows.filter(importError),'缺少唯一的原生网表同步错误'));
 check(rats.length===jobs.length,'飞线数量与错接焊盘不符');
 const lines=new Set(geom.lines.map(t=>t[0]));
 for(const j of jobs){
  const {id,xy,from,to,label}=j;
  const r=one([...opens].filter(r=>r.net===from&&(r.startId===id||r.endId===id)),'缺少唯一飞线 '+label);
  const forward=r.startId===id,other=forward?r.endId:r.startId;
  const end=forward?r.start:r.end,far=forward?r.end:r.start;
  check(r.locked===false&&near(xy,[end.x,end.y])&&other!==id&&r.length>0&&
   close(r.length,Math.hypot(end.x-far.x,end.y-far.y)),'飞线端点不符 '+label);
  opens.delete(r);
  for(const k of [id,other]){
   const err=one([...errors].filter(e=>e.errorType==='Connection Error'&&e.net===from&&eq(e.objs,[k])),
    '原生断路对象不符 '+label);
   const o=err.explanation.errData;
   check(err.explanation.param?.type==='ConnectError'&&o?.net===from&&o.obj1===k&&o.obj1Type===err.errorObjType&&
    (k!==id||o.obj1Type==='SMD Pad'&&eq(o.layerIds,[1])),'原生断路类型不符 '+label);
   errors.delete(err);
  }
  const contacts=[];
  let confirmedContact=false;
  for(const e of errors){
   const o=e.explanation.errData;
   if(e.errorType!=='Clearance Error'||o?.obj2!==id)continue;
   check(o.obj2Type==='SMD Pad'&&eq(o.layerIds,[1])&&eq(e.objs,[o.obj1,id])&&
    Number.isFinite(o.minDistance)&&o.minDistance>=0&&o.clearance>o.minDistance&&
    o.obj1Suffix?.startsWith('('+to+'):')&&o.obj2Suffix?.startsWith('('+from+'):'),
    '接触对象的层或网络不匹配 '+label);
   if(o.obj1Type==='Track'){
    const t=b.items.get(o.obj1);
    check(lines.has(o.obj1)&&t?.layer===1&&!t.via&&t.net===to,'目标铜线与原理图不一致 '+label);
    if(o.minDistance===0&&[t.a,t.b].some(q=>near(xy,q)))confirmedContact=true;
    contacts.push({kind:'track',id:o.obj1});
   }else if(o.obj1Type==='Copper Region(Filled)'){
    const fill=index.fills.get(o.obj1),outline=index.outlines.get(fill?.owner);
    check(o.minDistance===0&&outline?.layerId===1&&outline.netName===to&&fill.f.fill===true&&
     Array.isArray(fill.f.path)&&fill.f.path.length,'接触铺铜的归属或层不符 '+label);
    confirmedContact=true;
    contacts.push({kind:'fill',id:o.obj1,outline:fill.owner});
   }else throw Error('存在未建模的接触对象 '+label);
   errors.delete(e);
  }
  // Do not trust the DRC list alone. A same-net trace on the wrong network
  // can touch the pad without a clearance warning until the reassignment.
  const reported=new Set(contacts.filter(c=>c.kind==='track').map(c=>c.id));
  for(const t of [...b.shapes,...b.arcs]){
   if(hit(t,j.pad,{clearanceMil:0},lineDistance,true)===undefined)continue;
   check(t.net===to&&reported.has(t.id)&&!t.via&&t.type!=='ARC','存在未核实的接触铜线或过孔 '+label);
  }
  check(confirmedContact&&new Set(contacts.map(t=>t.id)).size===contacts.length,'缺少可确认的走线端点或同层铺铜 '+label);
  j.contacts=contacts.sort((a,b)=>a.id.localeCompare(b.id));
 }
 check(!errors.size&&!opens.size,'存在未解释的 DRC 或飞线，停止修正');
}
export function padPlan(src,data,sch,request){
 const before=schematicCheck(src,data,sch),b=parseBoard(src);
 const wrong=before.rows.filter(r=>!r.ok);
 check(!b.ignored.length&&wrong.length>=1&&wrong.length<=16&&wrong.length===before.issues.length&&
  before.issues.every(i=>i.kind==='PIN_NET')&&new Set(wrong.map(t=>t.label)).size===wrong.length,
  '仅支持一至十六个已定位的引脚网络差异');
 const geom=captureGeometry(src,data,before.summary);
 const index=records(b),flying=probe(data);
 check(eq(flying.remark,['fly_line']),'飞针文件含意外标记');
 const jobs=wrong.map(row=>identify(row,one(before.issues.filter(i=>i.label===row.label),'引脚不唯一'),
  b,index,geom.components,flying,data));
 check(new Set(jobs.map(j=>j.id)).size===jobs.length,'重复目标焊盘');
 const {rows,rats}=inspected(data.drc,data.net.value.target);
 corroborate(jobs,index,b,geom,rows,rats);
 const expected={action:'restore-pads',sha256:b.digest,schematicHash:sch.digest,
  pins:jobs.map(({label,uid,num,id,page,xy,from,to,contacts})=>({label,uid,num,id,page,xy,from,to,contacts}))};
 if(request===undefined)return {request:expected};
 check(eq(request,expected),'请求必须与原理图、板图和全部待修正焊盘一致');
 const recordsOut=b.rows.slice();
 for(const {entry:{index:i,v},from,to} of jobs){
  const token='"padNet":'+JSON.stringify(from),old=recordsOut[i];
  check(old.split(token).length===2,'焊盘网络字段不唯一');
  const next=old.replace(token,()=>'"padNet":'+JSON.stringify(to));
  check(eq(json(next),{...v,padNet:to}),'焊盘映射出现额外修改');
  recordsOut[i]=next;
 }
 const candidate=recordsOut.join('\n'),after=parseBoard(candidate);
 check(eq(b.shapes,after.shapes)&&eq(b.layers,after.layers)&&eq(b.nets,after.nets)&&
  eq(after.features,b.features.map(f=>{
   const j=jobs.find(j=>f===j.pad);
   return j?{...f,net:j.to}:f;
  })),'修正影响焊盘网络之外的几何或规则');
 return {request:expected,candidate,before,geom,jobs,flying,drc:rows.length};
}
const withoutProject=({projectId,...v})=>v;
function clearanceState(s,d,sch,source,plan,geo,scan){
 check(scan.project!==plan.before.project&&scan.issues.length===0&&scan.summary.pinErrors===0&&
  eq(scan.channels,plan.before.channels)&&eq(withoutProject(source.pair.value.schematic),withoutProject(d.pair.value.schematic)),
  '工程未独立、引脚未恢复或原理图与通道标识变化');
 const status=inspected(d.drc,d.net.value.target);
 if(scan.channels.length){
  check(status.rows.length===1&&importError(status.rows[0]),'原有通道标识之外仍有问题');
  channelPlan(s,d,sch);
 }else check(!status.rows.length&&d.drc.value.before.passed,'焊盘修正后仍有 DRC 违规');
 check(!status.rats.length,'焊盘修正后仍有飞线');
 const expected=structuredClone(withoutProject(source.net.value.netlist));
 const components=structuredClone(plan.geom.components);
 const expectedProbe=structuredClone(plan.flying);
 expectedProbe.remark=[];
 for(const j of plan.jobs){
  expected.components[j.uid].pinInfoMap[j.num].net=j.to;
  const part=components.find(c=>c.id===j.component);
  part.pads.find(p=>p.id===j.id).net=j.to;
  part.map.find(m=>m.primitiveId===j.local).net=j.to;
  expectedProbe.pins.rows[plan.flying.pins.rows.indexOf(j.tip)][6]=j.to;
 }
 check(eq(expected,withoutProject(d.net.value.netlist)),'原生网表在目标引脚外变化');
 check(eq(components,geo.components),'原生器件或焊盘在目标之外变化');
 for(const k of ['lines','diskOnly','format','problems'])check(eq(plan.geom[k],geo[k]),'原生走线或格式变化 '+k);
 check(eq(expectedProbe,probe(d)),'飞针文件在预期网络和飞线标记之外变化');
 const rest=files=>Object.fromEntries(Object.entries(files).filter(([key])=>key!==probeName));
 check(eq(rest(plan.geom.files),rest(geo.files)),'光绘、钻孔或其他制版文件发生变化');
 return {drc:status.rows.length,files:Object.keys(geo.files).length-1,probePins:expectedProbe.pins.rows.length};
}
export function verifyPads(src,data,sch,request,candidate,last){
 const plan=padPlan(src,data,sch,request);
 check(plan.candidate===candidate,'焊盘候选与重算结果不同');
 const after=schematicCheck(candidate,last,sch),geom=captureGeometry(candidate,last,after.summary);
 const v=clearanceState(candidate,last,sch,data,plan,geom,after);
 const verified={status:'HOLD',source:sha(src),candidateSha256:sha(candidate),before:plan.before.summary,after:after.summary,
  corrected:plan.jobs.map(j=>j.label),drc:[plan.drc,v.drc],ratlines:[plan.jobs.length,0],
  lines:geom.lines.length,diskOnly:geom.diskOnly,format:geom.format,unchangedFiles:v.files,probePins:v.probePins,
  warning:'仅恢复焊盘网络标记，未改动走线。请复核原理图意图、铺铜、格式与实际电气功能。'};
 return {after,verified};
}
export function verifyPadPours(src,data,sch,request,candidate,trial,saved,raw,isolated,last){
 const checked=verifyPads(src,data,sch,request,candidate,trial);
 const v=raw?.value,t=v?.target;
 check(checked.after.channels.length===0&&t?.uuid===parseBoard(candidate).uuid&&t.parentProjectUuid&&
  new Set([data.pair.value.project,trial.pair.value.project,t.parentProjectUuid,last.pair?.value?.project]).size===4,
  '重铺需要已消除通道差异的四个独立工程');
 for(const stage of [v.before,v.after]){
  const {rows,rats}=inspected({ok:true,value:{target:t,action:'inspect',before:stage}},t);
  check(!rows.length&&!rats.length&&stage.passed,'重铺前后仍有 DRC 或飞线');
 }
 const cache=isolatePours(candidate,saved,raw,true,true);
 check(isolated===cache.candidate,'隔离后的铺铜缓存与重算不一致');
 const scan=schematicCheck(isolated,last,sch),geo=captureGeometry(isolated,last,scan.summary);
 const plan=padPlan(src,data,sch,request);
 clearanceState(isolated,last,sch,data,plan,geo,scan);
 check(eq(checked.after.rows,scan.rows)&&eq(checked.after.summary,scan.summary),'重铺后原理图或焊盘映射变化');
 return {hash:sha(isolated),outlines:cache.report.outlines,changed:cache.report.changed,
  restoredTitle:!!cache.report.restoredTitle,drc:0,ratlines:0,matchedFiles:Object.keys(geo.files).length,status:'HOLD'};
}
