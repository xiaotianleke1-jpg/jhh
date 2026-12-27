// Dedicated audit for legacy top-side SMD libraries. No exemptions are
// propagated to the electrical or routing checks.
import {isDeepStrictEqual as eq} from 'node:util';
import {readFileSync} from 'node:fs';
import {parseBoard,sha} from './copper.mjs';
import {inspected} from './legacy.mjs';
import {camFiles,drillFile,topPadFlashes} from './cam-files.mjs';
import {matchHoles,pinTable} from './cam.mjs';
import {drillState} from './pad-proof.mjs';
import {schematicCheck,captureGeometry,checkLink} from './schematic.mjs';

const check=(v,m)=>{if(!v)throw Error(m)};
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.001;
const circle=(id,xy,d)=>({id,xy,diameter:d,length:d,slot:false});
const empty={holeType:'ROUND',width:0,height:0};
const free=p=>!p.partitionId&&!p.groupId&&p.locked===false;
const body=l=>JSON.parse(l.slice(l.indexOf('||')+2).trim().replace(/\|$/,'')||'null');
const key=(...a)=>JSON.stringify(a);
function classify(b){
 let doc;
 const rows=b.rows.slice(),targets=new Map(),mounts=[],origins=[];
 for(const [i,l] of b.rows.entries()){
  if(!l.trim())continue;
  const h=JSON.parse(l.slice(0,l.indexOf('||')));
  if(h.type==='DOCHEAD'){doc=body(l);continue}
  if(doc.docType==='PCB'&&h.type==='CANVAS'){
   const v=body(l);origins.push([v.originX,v.originY]);
  }
  if(h.type!=='PAD')continue;
  const v=body(l);
  if(doc.docType==='PCB'){
   const d=v.hole?.width;
   check(v.layerId===12&&v.plated===false&&!v.netName&&v.hole?.holeType==='ROUND'&&d>0&&d===v.hole.height&&
    !v.padOffsetX&&!v.padOffsetY&&v.defaultPad?.padType==='ELLIPSE'&&v.defaultPad.width===d&&v.defaultPad.height===d,
    '存在未核对的独立焊盘 '+h.id);
   mounts.push(circle(h.id,[v.centerX,v.centerY],d));continue;
  }
  if(doc.docType!=='FOOTPRINT'||!eq(v.hole,empty))continue;
  const id=key(doc.uuid,h.id);
  check(!targets.has(id)&&free(v)&&v.layerId===1&&!v.netName&&v.padType==='NORMAL'&&
   ['RECT','OVAL'].includes(v.defaultPad?.padType)&&!v.specialPad?.length&&v.num,
   '不支持受保护或特殊孔形 '+h.id);
  const token='"hole":'+JSON.stringify(empty);
  check(l.split(token).length===2,'孔字段不唯一');
  rows[i]=l.replace(token,'"hole":null');
  check(eq(body(rows[i]),{...v,hole:null}),'出现额外库属性变更');
  targets.set(id,{fp:doc.uuid,local:h.id,num:v.num,instances:[]});
 }
 check(origins.length===1&&origins[0].every(Number.isFinite),'板图原点不明确');
 return {targets,mounts,origin:origins[0],virtual:rows.join('\n')};
}
// Probe exports can use NET_n aliases. Require a bijection of logical nets,
// with independent aliases for individual unconnected pins.
export function probeNets(rows,pins){
 const to=new Map(),from=new Map(),aliases=[];
 for(const r of rows){
  const label=r.ref+'.'+r.num,net=r.net,alias=pins.get(r.hostId)?.[6],id=net?key(net):key(null,r.hostId);
  check(typeof alias==='string'&&alias&&(alias===net||/^NET_[1-9]\d*$/.test(alias))&&
   (!to.has(id)||to.get(id)===alias)&&(!from.has(alias)||from.get(alias)===id),
    '飞针网络别名冲突 '+label);
  if(!to.has(id)&&alias!==net)aliases.push({net,alias});
  to.set(id,alias);from.set(alias,id);
 }
 return aliases;
}
// Signed minimum distance from a round hole edge to the pad boundary.
// Values below zero mean the drill projects beyond the nominal pad.
export function holeMargin(p,xy,diameter){
 check(['RECT','OVAL'].includes(p.kind)&&!p.radius&&p.angle%90===0&&
  [p.width,p.height,diameter].every(d=>Number.isFinite(d)&&d>0),'不支持的贴片焊盘轮廓 '+p.label);
 const [w,h]=p.angle%180?[p.height,p.width]:[p.width,p.height];
 const r=p.kind==='OVAL'?Math.min(w,h)/2:0;
 const x=Math.abs(xy[0]-p.xy[0])-w/2+r,y=Math.abs(xy[1]-p.xy[1])-h/2+r;
 const signed=Math.hypot(Math.max(x,0),Math.max(y,0))+Math.min(0,Math.max(x,y))-r;
 check(Number.isFinite(signed),'孔或焊盘坐标不完整');
 return -signed-diameter/2;
}
function enclosingLand(v,sites){
 const pads=sites.filter(p=>p.component===v.component&&p.layer===1&&p.kind==='RECT'&&!p.radius&&
  !p.hole&&p.angle%90===0&&(p.angle%180?[p.height,p.width]:[p.width,p.height]).every((d,i)=>Math.abs(v.xy[i]-p.xy[i])+v.width/2<d/2));
 check(pads.length===1,'封装过孔未完全落在同网矩形焊盘内 '+v.ref+'.'+v.local);
 return pads[0];
}
export function viaLand(v,sites){
 const pad=enclosingLand(v,sites);
 check(pad.net===v.net,'封装过孔未完全落在同网矩形焊盘内 '+v.ref+'.'+v.local);
 return pad.label;
}
// Independently reconstruct the intersections from the manufacturer's output.
// Match only positive top-side pad flashes, never track strokes or fills.
export function verifyFlashes(lands,flashes,metal,np,onPad,embedded){
 const used=new Set(),expected=[...onPad,...embedded],holes=[...metal,...np];
 let count=0;
 for(const pad of lands){
  const [w,h]=pad.angle%180?[pad.height,pad.width]:[pad.width,pad.height];
  const matches=flashes.filter(t=>t.kind===pad.kind&&close(t.w,w)&&close(t.h,h)&&
   Math.hypot(t.xy[0]-pad.xy[0],t.xy[1]-pad.xy[1])<.001);
  const flash=matches[0];
  check(matches.length===1&&!used.has(flash),'顶层焊盘曝光不唯一或几何不符 '+pad.label);
  used.add(flash);
  const p={...pad,angle:0,xy:flash.xy,width:flash.w,height:flash.h};
  for(const d of holes){
   const margin=holeMargin(p,d.xy,d.diameter);
   if(margin< -d.diameter-.001)continue;
   const i=expected.findIndex(v=>v.land===p.label&&close(v.diameter,d.diameter)&&
    Math.hypot(v.xy[0]-d.xy[0],v.xy[1]-d.xy[1])<.001);
   check(i>=0,'制版钻孔与焊盘有额外交叠 '+p.label);
   const [v]=expected.splice(i,1);
   if(v.marginMil!==undefined)check(close(margin,v.marginMil)&&(margin<0)===(v.marginMil<0),'实际孔边余量不符 '+p.label);
   count++;
  }
 }
 check(!expected.length,'光绘与钻孔未确认全部交叠');
 return {flashes:used.size,intersections:count};
}
function boardEvidence(src,data,sch,readOnly=false,diagnose=false,displaced){
 const scan=schematicCheck(src,data,sch),b=parseBoard(src);
 check(!scan.issues.length&&!scan.channels.length&&!b.ignored.length&&!b.guardFailures.length,'先核对原理图、通道与未建模图元');
 const geo=captureGeometry(src,data,scan.summary),status=inspected(data.drc,data.net.value.target);
 if(!readOnly)check(!status.rows.length&&!status.rats.length&&data.drc.value.before.passed,'先复核 DRC 或飞线');
 const {targets,mounts,origin,virtual}=classify(b);
 // Validate the zero-hole interpretation using the host, the probe table,
 // and actual drills before exposing a proposal. Never save this projection.
 const state=drillState(virtual,data.net,data.pads);
 check(!targets.size||![1,12,47].some(k=>b.lockedLayers.has(k)),'目标焊盘层或孔层已锁定');
 check(eq(b.features,state.b.features)&&eq(b.shapes,state.b.shapes)&&eq(b.guards,state.b.guards)&&
  !state.report.notes.length&&!state.report.inherited.length&&!state.report.shadowed.length,'封装或几何有未解释差异');
 const rel=p=>p.map((x,i)=>x-origin[i]);
 const files=camFiles(data.cam,state.target);
 const probe=JSON.parse(files.get('FlyingProbeTesting.json'));
 const pins=pinTable(probe,state,rel),aliases=probeNets(state.rows,pins);
 const host=new Map(state.host.flatMap(c=>c.pads.map(p=>[p.id,{c,p}])));
 const sites=[],through=[],offsets=[];
 for(const row of state.rows){
  const {c,p}=host.get(row.hostId),label=c.ref+'.'+p.num,local=p.id.slice(c.id.length);
  const raw=state.idx.footprints.get(c.fp).find(t=>t.h.type==='PAD'&&t.h.id===local).v;
  const {width,height,radius}=raw.defaultPad,pin=pins.get(p.id),xy=rel(row.xy);
  check(pin[8]===({RECT:'R',OVAL:'O',ELLIPSE:'C'})[row.kind]&&close(pin[9],width)&&close(pin[10],height)&&
   close((p.angle-pin[13])/360,Math.round((p.angle-pin[13])/360)),'飞针焊盘尺寸或方向不符 '+label);
  // The host can report 270 degrees as -90.00000000000001. Round only
  // floating point noise at a right angle, after comparing the probe table.
  check(Number.isFinite(p.angle),'原生焊盘角度无效 '+label);
  const axis=Math.round(p.angle/90)*90;
  const angle=Math.abs(p.angle-axis)<1e-9?axis:p.angle;
  sites.push({component:c.id,label,net:p.net,layer:p.layer,kind:row.kind,hole:row.hole,angle,xy:row.xy,width,height,radius});
  if(row.hole){
   const d=raw.hole.width;
   check(row.hole==='ROUND'&&row.plated&&d>0&&raw.hole.height===d&&close(pin[11],d)&&close(pin[12],d)&&
    close(raw.padOffsetX??0,p.dx)&&close(raw.padOffsetY??0,p.dy),'通孔形状或偏移不符 '+label);
   if(p.dx||p.dy){
    check(p.angle===0&&p.holeAngle===0,'尚未确认旋转偏心孔 '+label);
    offsets.push({label,dx:p.dx,dy:p.dy});
   }
   through.push(circle(label,[xy[0]+p.dx,xy[1]+p.dy],d));
  }else{
   check(p.hole===null&&p.layer===1&&pin[11]===0&&pin[12]===0,'贴片焊盘有额外孔 '+label);
   const t=targets.get(key(c.fp,local));
   if(t){
    check(t.num===p.num&&free(state.idx.parts.get(c.id).v)&&!c.locked,'共享焊盘锁定或引脚不符 '+label);
    t.instances.push({label,net:p.net,xy});
   }
  }
 }
 const embedded=state.embedded.map(v=>({...v,land:diagnose?enclosingLand(v,sites).label:viaLand(v,sites),xy:rel(v.xy)}));
 const vias=b.shapes.filter(t=>t.via).map(t=>{
  check(t.value.viaType==='NORMAL','未核对盲埋孔');
  return circle(t.id,rel(t.a),t.value.holeDiameter);
 });
 const boardVias=vias.length;
 const onPad=[],crossed=[];
 for(const v of embedded)vias.push(circle(v.ref+'.'+v.local,v.xy,v.diameter));
 const read=k=>drillFile(files.get('Drill_'+k+'.DRL'),k);
 const metal=read('PTH_Through'),np=read('NPTH_Through');
 matchHoles(metal,[...through,...vias],'PTH');
 matchHoles(read('PTH_Through_Via'),vias,'VIA');
 const mountHoles=mounts.map(t=>({...t,xy:rel(t.xy)}));
 matchHoles(np,mountHoles,'NPTH');
 const lands=sites.filter(p=>!p.hole).map(p=>({...p,xy:rel(p.xy)}));
 const byId=new Map(embedded.map(v=>[v.ref+'.'+v.local,v]));
 for(const site of lands){
  const touches=d=>holeMargin(site,d.xy,d.diameter)>=-d.diameter-.001;
  check(!mountHoles.some(touches)&&!through.some(touches),'额外钻孔接触贴片焊盘 '+site.label);
  for(const v of vias.filter(touches)){
   const inside=byId.get(v.id),t=b.items.get(v.id);
   if(readOnly&&displaced&&site.component===displaced&&!inside&&t?.via&&t.net&&t.net!==site.net){
    const pad=host.get(state.rows.find(p=>p.ref+'.'+p.num===site.label)?.hostId)?.p;
    check(pad&&pad.parent===displaced&&status.rows.some(e=>e.errorType==='Clearance Error'&&
     e.objs?.includes(v.id)&&e.objs.includes(pad.id)),'缺少异网接触的原生间距证据 '+site.label);
    crossed.push({land:site.label,padNet:site.net,via:v.id,viaNet:t.net});
   }else check(inside?(!t&&inside.land===site.label):t?.via&&t.net&&t.net===site.net,
    '与贴片焊盘相交的过孔网络不符 '+site.label);
   if(!inside)onPad.push({land:site.label,net:t.net,id:v.id,xy:v.xy,diameter:v.diameter,
    marginMil:+holeMargin(site,v.xy,v.diameter).toFixed(5)});
  }
 }
 const exposure=verifyFlashes(lands,topPadFlashes(files.get('Gerber_TopLayer.GTL')),metal,np,onPad,embedded);
 const groups=new Map();
 for(const t of targets.values()){
  const users=state.host.filter(c=>c.fp===t.fp);
  check(users.length&&t.instances.length===users.length&&users.every(c=>t.instances.some(i=>i.label===c.ref+'.'+t.num)),
   '未覆盖全部封装实例 '+t.num);
  if(!groups.has(t.fp))groups.set(t.fp,{fp:t.fp,refs:users.map(c=>c.ref).sort(),pads:[]});
  t.instances.sort((a,b)=>a.label.localeCompare(b.label));
  groups.get(t.fp).pads.push(t);
 }
 const dangling=geo.problems.filter(p=>p.code==='REF_DANGLING');
 const ids=new Set(embedded.map(v=>key('PAD_NET',v.component,v.local,v.local)));
 check(dangling.every(p=>p.type==='PAD_NET'&&p.field==='id[3]'&&ids.delete(p.id))&&
  geo.problems.every(p=>p.code==='REF_DANGLING'||p.code==='REF_UNVERIFIABLE'&&p.type==='META'&&p.field==='board'||
   p.code==='SCHEMA_REQUIRED'&&(p.type==='PREFERENCE'&&p.id==='PREFERENCE'&&p.field==='preferenceConfig'||
    p.type==='PRIMITIVE'&&p.field==='display'&&['DRC','PARTITION','PROHIBITEDREGION'].some(k=>p.id===key('PRIMITIVE',k,0)))),
  '格式报告中有未解释的引用或属性');
 const focus=lands.filter(s=>embedded.some(v=>v.land===s.label)||onPad.some(v=>v.land===s.label));
 const labels=new Set([...focus.map(p=>p.label),...[...targets.values()].flatMap(t=>t.instances.map(i=>i.label))]);
 for(const label of labels)check(sites.filter(p=>p.label===label).length===1,'多焊盘编号不能唯一定位 '+label);
 const details={exposure,focus,embedded,onPad,offsets,aliases,boardVias,mounts:np.length,through:through.length,total:metal.length+np.length,
  pads:sites.length,probeRows:probe.pins.rows.length,viaFindings:dangling.length,format:geo.format};
 return {scan,geo,details,groups:[...groups.values()],virtual,status,origin,crossed};
}
// Only for a suspected displaced component on the broken input. Keep all
// mismatched drill contacts visible. Never use this to approve an output.
export function displacedEvidence(src,data,sch,component){
 check(typeof component==='string'&&component.length,'需要疑似错位器件');
 const {details,geo,status,groups,scan,crossed}=boardEvidence(src,data,sch,true,false,component);
 check(!groups.length&&status.rats.length&&details.embedded.every(v=>v.component!==component),
  '错位复核需有飞线，目标器件不得含封装过孔，须先核实零孔焊盘');
 return {details,geo,status,scan,crossed};
}
// For inspection with existing DRC errors. No virtual PCB, alternate pad
// state or executable repair request leaves this boundary.
// Read-only diagnosis. Never return this relaxed state to routing or drill repair.
export function packageEvidence(src,data,sch){
 const {details,geo,status,origin,groups,scan}=boardEvidence(src,data,sch,true,true);
 check(!groups.length,'请先核实贴片焊盘的零孔定义');
 return {details,geo,status,origin,scan};
}
export function reviewDrills(src,data,sch){
 const {details,geo,status,origin,groups,scan}=boardEvidence(src,data,sch,true);
 return {details,geo,status,origin,definitions:groups.flatMap(g=>g.pads).length,summary:scan.summary};
}
export function drillAudit(src,data,sch){
 const {details,groups}=boardEvidence(src,data,sch);
 return {...details,groups,status:'HOLD',sha256:sha(src),schematicHash:sch.digest};
}
export function drillRequest(a){
 return {action:'smd-holes',sha256:a.sha256,schematicHash:a.schematicHash,groups:a.groups,
  viaPads:a.onPad.map(p=>({id:p.id,land:p.land,net:p.net,marginMil:p.marginMil}))};
}
export function drillPlan(src,data,sch,request){
 const input=boardEvidence(src,data,sch);
 const audit={...input.details,groups:input.groups,sha256:sha(src),schematicHash:sch.digest};
 check(input.groups.length&&eq(request,drillRequest(audit)),'封装、孔位、网络或原板与复核请求不一致');
 return {candidate:input.virtual,input};
}
const withoutProject=({projectId,...rest})=>rest;
export function verifyDrills(src,data,sch,request,candidate,last){
 const {candidate:expected,input}=drillPlan(src,data,sch,request);
 check(expected===candidate,'候选包含零孔字段之外的修改');
 const after=checkLink(candidate,last,sch,input.scan,data);
 check(eq(withoutProject(data.pair.value.pcb),withoutProject(last.pair.value.pcb)),'PCB 网表变化');
 const next=boardEvidence(candidate,last,sch);
 check(!next.groups.length&&candidate===next.virtual,'仍有未处理的零孔焊盘');
 for(const k of Object.keys(input.geo))check(eq(input.geo[k],next.geo[k]),'复检不一致 '+k);
 check(eq(input.details,next.details),'钻孔、飞针、格式或孔位关系变化');
 const pads=input.groups.flatMap(g=>g.pads),d=next.details;
 return {after,verified:{status:'HOLD',source:sha(src),hash:sha(candidate),groups:input.groups.length,
  definitions:pads.length,instances:pads.flatMap(p=>p.instances).length,components:input.groups.flatMap(g=>g.refs).length,
  files:Object.keys(next.geo.files).length,drills:d.total,viaPads:d.onPad.length,edges:d.onPad.filter(p=>p.marginMil<0).length,
  footprintVias:d.embedded.length,probeRows:d.probeRows,lines:next.geo.lines.length,diskOnly:next.geo.diskOnly.length,
  pins:after.summary.pins,format:d.format,drc:0,ratlines:0,
  warning:'仅将贴片焊盘中的零尺寸圆孔字段改为无孔。保留全部独立过孔和封装过孔。请核对过孔与焊盘相交位置及板厂工艺。'}};
}
export function drillPage(a){
 const payload=JSON.stringify({...a,request:a.groups.length?drillRequest(a):undefined}).replaceAll('<','\\u003c');
 return readFileSync(new URL('./drill-audit.html',import.meta.url),'utf8').replace('/*DATA*/',()=>payload);
}
