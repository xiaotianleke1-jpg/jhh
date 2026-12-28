// Empty-net connector and mounting pads only. Never remove geometry,
// infer the position of NC1, or edit a locked member of a shared footprint.
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as eq} from 'node:util';
import {camInspection} from './cam.mjs';
import {matchSheets} from './sense-link.mjs';
import {captureGeometry} from './schematic.mjs';
import {stableFindings} from './legacy.mjs';
import {nativeBus} from './bus.mjs';
import {laneMap,laneNets} from './lanes.mjs';
import {libraryRows,row,put,mirrorDefinitions,compareElectrical,checkMirrorDisk} from './footprint-pages.mjs';

const check=(v,m)=>{if(!v)throw Error(m)};
const empty=n=>({name:'',number:n,net:'',pinClass:'',pinDifferentialPairClass:''});
const order=(a,b)=>a.localeCompare(b,'en',{numeric:true});
const plain=({projectId,...v})=>v;
const key=(...a)=>JSON.stringify(a);
const mapId=(c,n,id)=>key('PAD_NET',c.id,n,id);
const warning='保留实体焊盘和孔，但飞针名称改变。空网不能证明机械用途。请核对实物、金属化、装配和测试资料，不能直接投产。';

export function classifyPad(pads,missing,extra){
 check(pads.length&&pads.every(p=>p.layerId===12&&p.locked===false&&!p.groupId&&!p.partitionId&&
  p.netName===''&&typeof p.plated==='boolean'&&p.padType==='NORMAL'&&p.hole?.width>0&&p.hole.height>0&&p.padOffsetX===0&&p.padOffsetY===0&&
  !p.specialPad?.length&&Number.isFinite(p.centerX)&&Number.isFinite(p.centerY)),'焊盘锁定、偏移、有网络或缺少可核对的孔');
 if(missing.length){
  check(eq(missing,['NC1'])&&!extra.length&&pads.length===2&&pads.every(p=>p.num==='NC2'&&p.plated&&
   p.hole.holeType==='ROUND'&&eq(p.hole,pads[0].hole)&&eq(p.defaultPad,pads[0].defaultPad))&&
   (pads[0].centerX!==pads[1].centerX||pads[0].centerY!==pads[1].centerY),'未找到两个相同且空网的 NC2');
  return 'split';
 }
 if(pads.every(p=>!p.plated&&['ROUND','ELLIPSE'].includes(p.defaultPad?.padType)&&p.hole.holeType==='ROUND'&&p.hole.width===p.hole.height&&
  p.defaultPad.width===p.hole.width&&p.defaultPad.height===p.hole.height))
  return 'npth';
 check(eq(extra,['G7'])&&pads.length===4&&pads.every(p=>p.num==='G7'&&p.plated&&p.hole.holeType==='SLOT'&&
  p.defaultPad.padType==='OVAL'&&p.defaultPad.width>=Math.min(p.hole.width,p.hole.height)&&
  p.defaultPad.height>=Math.max(p.hole.width,p.hole.height)),'金属化空网焊盘，缺少可识别的固定槽组');
 return 'slots';
}
function inspect(src,data,sch){
 const cam=camInspection(src,data),{proof:p}=cam,{b,host,rows}=p.state;
 const sheets=matchSheets(data,sch,[],cam);
 check(!p.rats.length&&!b.guardFailures.length&&![1,2,12,47].some(k=>b.lockedLayers.has(k))&&
  p.errors.every(e=>e.errorType==='Clearance Error in the same footprint'||
   e.errorType==='Netlist Error'&&e.ruleName==='Import Changes'),'需先复核飞线、障碍、图层和其他板级问题');
 const bus=[...b.nets.keys()].some(n=>/^M_(DATA_|DQS_)/.test(n))?
  nativeBus(b,p.state.target,data.bus,laneNets(laneMap(src))):new Map();
 return {cam,p,b,host,rows,bus,sheets,schematic:data.pair.value.schematic};
}
function describe(s,fp,docs){
 const {host,p,b,sheets,schematic}=s;
 const group=host.filter(c=>c.fp===fp).sort((a,b)=>order(a.ref,b.ref));
 const refs=group.map(c=>c.ref),source=docs.get(fp),board=docs.get(b.uuid);
 check(group.every(c=>!c.locked&&!p.state.idx.parts.get(c.id).v.locked),'器件已锁定，整组保留');
 const errors=ref=>sheets.differences.filter(t=>t.ref===ref);
 const first=errors(refs[0]);
 const missing=first.filter(t=>t.pcb===null&&t.sch==='').map(t=>t.num).sort(order);
 const extra=first.filter(t=>t.pcb===''&&t.sch===null).map(t=>t.num).sort(order);
 check(missing.length+extra.length===first.length&&first.length&&source,'同时存在电气引脚差异');
 const pads=[...source.values()].filter(t=>t.h.type==='PAD'&&(missing.length?t.v.num==='NC2':extra.includes(t.v.num)));
 const kind=classifyPad(pads.map(t=>t.v),missing,extra);
 const active=pads.map(t=>t.h.id);
 check(active.every(id=>typeof id==='string'&&id.length)&&new Set(active).size===pads.length,'封装焊盘 ID 缺失或重复');
 const items=group.map(c=>{
  const v=p.state.idx.parts.get(c.id).v;
  const x=p.netlist.components[c.uid],y=schematic.components[c.uid];
  const same=errors(c.ref).map(t=>({...t,ref:refs[0]}));
  check(c.layer===1&&!v.groupId&&!v.partitionId&&!v.pinSwapInfo&&!v.pinSwap&&!v.layerIdReplacements&&
   !sheets.channelRefs.includes(c.ref)&&eq(first,same)&&!x.pinInfoMap['']&&
   x.props.Footprint===fp&&y.props.Footprint===fp,'共享实例的映射、图层或引脚差异不一致');
  if(kind==='split')check(!x.pinInfoMap.NC1&&['NC1','NC2'].every(n=>y.pinInfoMap[n]?.net===''&&
    y.pinInfoMap[n].number===n&&y.pinInfoMap[n].name===n)&&!c.pads.some(t=>t.num==='NC1'),'NC1 或 NC2 存在有效连接');
  const lands=pads.map(t=>{
   const id=t.h.id,n=t.v.num,pad=c.pads.find(r=>r.id===c.id+id),m=c.map.find(r=>r.primitiveId===id);
   const link=row(board,'PAD_NET',mapId(c,n,id)),actual=s.rows.find(r=>r.hostId===c.id+id);
   check(eq(x.pinInfoMap[n],empty(n))&&pad?.num===n&&pad.net===''&&pad.plated===t.v.plated&&pad.hole&&
    actual?.net===''&&actual.num===n&&m?.padNumber===n&&m.net===''&&
    link&&[null,0].some(padLen=>eq(link.v,{partitionId:'',padNet:'',padLen}))&&
    !row(board,'PAD_NET',mapId(c,kind==='split'?'NC1':'',id)),'焊盘引脚、孔或供电映射未核实');
   return {id,num:n,xy:actual.xy,plated:pad.plated,hole:pad.hole};
  });
  return {ref:c.ref,uid:c.uid,id:c.id,lands};
 });
 return {fp,refs,pads,items,kind};
}
function groups(s){
 const {sheets,host,b}=s;
 const flags=sheets.differences.filter(t=>!sheets.headers.some(h=>h.ref===t.ref)&&
  (t.pcb===''&&t.sch===null||t.pcb===null&&t.sch===''));
 const ids=new Set(host.filter(c=>flags.some(t=>c.ref===t.ref)).map(c=>c.fp));
 const docs=libraryRows(b.rows,new Set([...ids,b.uuid])),ready=[],blocked=[];
 for(const fp of ids)try{ready.push(describe(s,fp,docs))}catch(e){
  blocked.push({refs:host.filter(c=>c.fp===fp).map(c=>c.ref),reason:e.message});
 }
 return {ready,blocked,docs};
}
export function authorizePads(view,r){
 const {groups,sha256,schematic}=view;
 check(Array.isArray(r?.edits)&&r.edits.length,'需选择待核对的封装');
 const edits=groups.flatMap(({fp,kind,refs,items})=>{
  const selected=r.edits.find(t=>t?.fp===fp);
  if(!selected)return [];
  const id=kind==='split'?selected.nc1:null;
  check(kind!=='split'||typeof id==='string'&&id.length&&items[0].lands.some(t=>t.id===id),'请指定 NC1 所在的实际孔');
  return [{fp,kind,refs,nc1:id}];
 });
 check(eq(r,{action:'repair-empty-pads',sha256,schematic,edits,confirmPhysical:true,mirrorLocal:true}),
  '工程、图页、共享封装、目标孔或确认不匹配');
 return edits;
}
function build(s,sch,docs,ready,choices){
 const rows=s.b.rows.slice(),board=docs.get(s.b.uuid),expected=structuredClone(s.p.netlist),host=structuredClone(s.host);
 const changes=[];
 const edits=choices.map(({fp,kind,nc1})=>{
  const {items,refs,pads}=ready.find(k=>k.fp===fp);
  const to=kind==='split'?'NC1':'';
  const selected=pads.filter(t=>kind!=='split'||t.h.id===nc1);
  const updates=selected.map(old=>{
   const next={...old.v,num:to},from=old.v.num,id=old.h.id;
   put(rows,old,old.h,next);
   for(const item of items){
    const c=host.find(t=>t.id===item.id),map=row(board,'PAD_NET',mapId(c,from,id));
    put(rows,map,{...map.h,id:mapId(c,to,id)},map.v);
    c.pads.find(t=>t.id===c.id+id).num=to;
    c.map.find(t=>t.primitiveId===id).padNumber=to;
    const pins=expected.components[c.uid].pinInfoMap;
    if(!to)delete pins[from];
    pins[to]=empty(to);
    const land=item.lands.find(t=>t.id===id);
    changes.push({ref:c.ref,from,to,xy:land.xy.map((n,i)=>n-s.cam.report.origin[i])});
   }
   return {old,next};
  });
  return {fp,refs,changes:updates};
 });
 const {next,pages}=mirrorDefinitions(sch,edits);
 return {candidate:rows.join('\n'),next,pages,expected,host,changes};
}

export function compareProbeNames(original,updated,changes){
 const {pins:p,...a}=original,{pins:q,...b}=updated;
 check(eq(a,b)&&eq(p.fields,q.fields)&&p.rows.length===q.rows.length,'飞针元件或总数变化');
 const expected=structuredClone(p.rows),hit=new Set();
 for(const {ref,from,to,xy} of changes){
  const found=expected.filter(t=>t[1]===ref+'_'+from&&Math.hypot(t[2]-xy[0],t[3]-xy[1])<.001);
  check(found.length===2&&eq(found[0].slice(1),found[1].slice(1))&&found[0][5]==='DIP'&&
   /^NET_\d+$/.test(found[0][6])&&found.every(t=>!hit.has(t)),'飞针目标非唯一空网通孔');
  for(const t of found){t[1]=ref+'_'+(to||'999');hit.add(t)}
 }
 // The host sorts the probe rows by name, changing row numbers. Preserve
 // the entire multiset of every other field, including the exporter net.
 check(eq(sortedRows(expected),sortedRows(q.rows)),'飞针坐标、网络、孔形或非目标名称变化');
 return hit.size;
}
const sortedRows=a=>a.map(t=>JSON.stringify(t.slice(1))).sort();
function validate(s,data,plan,opened,last,choices){
 check(opened.src===plan.candidate,'PCB 候选发生变化');
 checkMirrorDisk(plan.next,opened.schematic);
 const z=inspect(opened.src,last,opened.schematic);
 check(s.p.projectId!==z.p.projectId&&eq(plan.host,z.host)&&eq(plan.expected,z.p.netlist)&&
  eq(plain(s.schematic),plain(z.schematic))&&eq(s.bus,z.bus)&&eq({...s.p.lengths,sha256:z.p.lengths.sha256},z.p.lengths)&&
  eq(s.cam.report.holes,z.cam.report.holes)&&eq(stableFindings(s.p.errors),stableFindings(z.p.errors)),
  '器件、引脚、网表、钻孔、长度或 PCB 规则检查变化');
 const compare=(o,d)=>{
  const g=captureGeometry(o.b.rows.join('\n'),d,{components:o.host.length,pads:o.rows.length});
  delete g.files['FlyingProbeTesting.json'];delete g.components;
  return g;
 };
 const x=compare(s,data),y=compare(z,last);
 check(eq(x,y),'非目标制版输出、板图格式或走线变化');
 const probe=t=>JSON.parse(t.cam.files.get('FlyingProbeTesting.json'));
 const probeNames=compareProbeNames(probe(s),probe(z),plan.changes);
 const selected=choices.flatMap(t=>t.refs);
 const left=s.sheets.differences.filter(t=>!selected.includes(t.ref));
 const anon=choices.filter(t=>t.kind!=='split').flatMap(t=>t.refs);
 check(eq(left,z.sheets.differences)&&eq([...s.sheets.anonymous,...anon].sort(),[...z.sheets.anonymous].sort())&&
  eq(s.sheets.aliases,z.sheets.aliases)&&eq(s.sheets.mismatch,z.sheets.mismatch)&&
  eq(s.sheets.channelRefs,z.sheets.channelRefs)&&eq(s.sheets.headers,z.sheets.headers),'未选差异、通道、排针或别名变化');
 const electrical=compareElectrical(data.pair.value.schDrc,last.pair.value.schDrc,choices.filter(t=>t.kind==='split').length);
 return {type:'repair-empty-pads',status:'HOLD',items:selected,source:s.b.digest,hash:z.b.digest,schematic:opened.schematic.digest,
  differences:[s.sheets.differences.length,left.length],electrical,drc:z.p.errors.length,ratlines:0,
  drills:z.cam.report.holes.total,pads:z.rows.length,renamed:plan.changes.length,probeNames,unchangedFiles:Object.keys(x.files).length,
  bus:z.bus.size,lines:y.lines.length,channels:z.sheets.channels,warning};
}
export function emptyPlan(src,data,sch,request){
 const s=inspect(src,data,sch);
 const {ready,blocked,docs}=groups(s);
 const view={sha256:s.b.digest,schematic:sch.digest,blocked,warning,differences:s.sheets.differences.length,
  groups:ready.map(({fp,kind,refs,items})=>({fp,kind,refs,items}))};
 if(!request)return {view};
 const choices=authorizePads(view,request),plan=build(s,sch,docs,ready,choices);
 return {view,...plan,verify:(disk,last)=>validate(s,data,plan,disk,last,choices)};
}
export function emptyPage(view,verified,request){
 const raw=JSON.stringify({view,verified,request}).replaceAll('<','\\u003c');
 return readFileSync(new URL('empty-pads.html',import.meta.url),'utf8').replace('/*DATA*/',()=>raw);
}
