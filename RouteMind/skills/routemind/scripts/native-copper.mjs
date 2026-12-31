// Compare the on-disk line inventory with an independent native snapshot.
// No length threshold alone authorizes removal. Never write to the host.
import {isDeepStrictEqual as equal} from 'node:util';
import {parseBoard,sha} from './copper.mjs';
import {verifyNativeStack} from './layer-stack.mjs';
import {pairScan} from './pairs.mjs';
import {netData,formatData,inspected} from './legacy.mjs';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
function read(r,uuid,target){
  const v=r?.value,t=v?.target;
  check(r?.ok===true&&t?.uuid===uuid&&t.documentType===3&&nonempty(t.tabId)&&nonempty(t.parentProjectUuid)&&
    (!target||t.tabId===target.tabId&&t.parentProjectUuid===target.parentProjectUuid),'图页或工程不匹配');
  return v;
}
export function nativeLengths(b,response){
  const host=read(response,b.uuid);
  const scan=pairScan(b),pairs=host.pairs;
  check(Array.isArray(pairs)&&pairs.length>0&&pairs.length===scan.pairs.length&&
    new Set(pairs.map(p=>p.name)).size===pairs.length,'差分对数量或名称不匹配');
  const rows=[];
  for(const p of scan.pairs){
    const item=pairs.find(q=>q.name===p.name);
    check(item&&item.legs?.length===2&&nonempty(p.name)&&
      !p.issues.some(i=>i.startsWith('PAIR_')||i==='UNKNOWN_ARC'),'差分定义或圆弧不明确 '+p.name);
    for(const [side,leg] of p.legs.entries()){
      const x=item.legs[side];
      check(x.net===leg.net&&nonempty(x.net)&&Number.isFinite(x.lengthMil)&&x.lengthMil>=0,'网络名称、极性或线长不匹配');
      rows.push({name:p.name,net:x.net,measured:leg.lengthMil,native:x.lengthMil,arcs:leg.arcs??0,
        deltaMil:+(leg.lengthMil-x.lengthMil).toFixed(6)});
    }
  }
  const differences=rows.filter(r=>Math.abs(r.deltaMil)>0.000001);
  return {status:'HOLD',sha256:b.digest,pairs:pairs.length,legs:rows.length,matched:rows.length-differences.length,
    curved:rows.filter(r=>r.arcs),differences,warning:'核对实际布线几何长度，不是传播延迟、阻抗或信号完整性验证。'};
}
function inventory(b,resp){
  const {ids}=read(resp,b.uuid);
  const available=new Set(ids),lines=b.shapes.filter(s=>!s.via);
  check(Array.isArray(ids)&&ids.length&&available.size===ids.length&&ids.every(id=>b.items.get(id)?.type==='LINE'&&b.items.get(id).a),
    '宿主包含重复或未知的直线');
  return {lines,available,missing:lines.filter(s=>!available.has(s.id))};
}
export function probeRequest(src,response,hash){
  check(sha(src)===hash,'原文件指纹不匹配');
  const b=parseBoard(src),{missing}=inventory(b,response);
  check(missing.length&&missing.length<=2000,'没有待核对的记录或超出一次核对上限');
  return {source:b.digest,uuid:b.uuid,check:missing.map(s=>s.id)};
}
function geometry(b,response,probe){
  const {shapes,source,absent}=read(response,b.uuid);
  const {available,missing}=inventory(b,response);
  check(source===probe.source&&Array.isArray(absent)&&equal(absent,probe.check),'须逐个查询确认所有缺失的直线');
  check(Array.isArray(shapes)&&shapes.length===available.size,'原生几何信息不完整');
  for(const shape of shapes){
    check(Array.isArray(shape)&&shape.length===9&&available.delete(shape[0]),'宿主直线编号重复或无效');
    const [id,net,layer,x,y,X,Y,width,locked]=shape,s=b.items.get(id);
    check(net===s.net&&layer===s.layer&&width===s.r*2&&locked===s.value.locked&&[x,y,X,Y].every(Number.isFinite)&&
      Math.hypot(x-s.a[0],y-s.a[1],X-s.b[0],Y-s.b[1])<1e-6,'原生直线属性与磁盘不一致 '+id);
  }
  return missing;
}
export function verifyNativeTracks(b,lines,lengths,target){
  read(lines,b.uuid,target);read(lengths,b.uuid,target);
  verifyNativeStack(b,lines.value);
  const missing=geometry(b,lines,{source:b.digest,check:[]});
  check(!missing.length,'宿主直线清单不完整');
  const report=nativeLengths(b,lengths);
  check(!report.differences.length,'差分网络长度与宿主不一致');
  return report;
}
export function reconcileLines(src,hash,lines,lengths,drc){
  const request=probeRequest(src,lines,hash),b=parseBoard(src),target=lines.value.target;
  read(lengths,b.uuid,target);
  const native=inspected(drc,target);
  check(!native.rats.length,'有未完成的原生连接');
  const before=nativeLengths(b,lengths),missing=geometry(b,lines,request);
  const affected=new Map(),removed=new Set(),ids=new Set(request.check);
  for(const s of missing){
    const len=Math.hypot(s.a[0]-s.b[0],s.a[1]-s.b[1]);
    check(/^[a-f0-9]{16}$/.test(s.id)&&s.value.locked===false&&!s.value.groupId&&!s.value.partitionId&&
      !b.lockedLayers.has(s.layer)&&b.nets.has(s.net)&&nonempty(s.net)&&len>0&&len<=.1000001,
      '缺失对象含受限、异常或非微短线 '+s.id);
    removed.add(s.index);
    affected.set(s.net,(affected.get(s.net)??0)+len);
  }
  check(!native.rows.some(e=>e.objs?.some(id=>ids.has(id))),'宿主检查仍引用缺失直线');
  const candidate=b.rows.filter((_,i)=>!removed.has(i)).join('\n');
  for(const block of candidate.matchAll(/[0-9a-f]{16,}/g)){
    const value=block[0];
    for(let i=0;i<=value.length-16;i++)check(!ids.has(value.slice(i,i+16)),'其他图元引用待清理对象');
  }
  const next=parseBoard(candidate),after=nativeLengths(next,lengths);
  check(!after.differences.length&&before.differences.every(d=>Math.abs(d.deltaMil-affected.get(d.net))<.000002),
    '清理后差分对几何长度仍有偏差');
  check(!geometry(next,lines,request).length&&next.ignored.length===b.ignored.length&&next.deleted===b.deleted&&
    equal(b.arcs,next.arcs)&&equal(b.features,next.features),'清理后原生对照未通过');
  return {candidate,report:{status:'HOLD',source:hash,sha256:next.digest,uuid:b.uuid,
    before,after,removed:removed.size,retained:lines.value.ids.length,affectedNets:affected.size,
    retainedShort:next.shapes.filter(s=>!s.via&&Math.hypot(s.a[0]-s.b[0],s.a[1]-s.b[1])<=.1000001).length,
    warning:'仅为当前宿主版本生成对照副本。保留原件和清单，用独立工程重开核对，不能直接投板。'}};
}
const stable=items=>items.map(e=>JSON.stringify(e,(k,v)=>k==='globalIndex'?undefined:v)).sort();
export function recheckLines(src,hash,first,candidate,last){
  const work=reconcileLines(src,hash,first.lines,first.lengths,first.drc);
  check(work.candidate===candidate,'候选与重新生成的文件不符');
  const next=parseBoard(candidate),request=probeRequest(src,first.lines,hash);
  check(!geometry(next,last.lines,request).length&&last.lines.value.ids.length===work.report.retained,'重开后直线集合变化');
  const checkSide=(text,set)=>{
    const b=parseBoard(text),t=set.lines.value.target;
    for(const doc of [set.lengths,set.nets])read(doc,b.uuid,t);
    const {projectId,...net}=netData(b.uuid,set.nets);
    const {rows,rats}=inspected(set.drc,t),{counts,problems}=formatData(text,b,set.format);
    check(!rats.length&&!counts.error&&!counts.warning&&problems.every(p=>p.type==='META'&&p.field==='board'&&p.code==='REF_UNVERIFIABLE'),
      '飞线或格式检查未通过');
    return {projectId,net,rows:stable(rows),counts};
  };
  const a=checkSide(src,first),b=checkSide(candidate,last);
  check(a.projectId!==b.projectId&&equal(a.net,b.net)&&equal(a.rows,b.rows)&&equal(a.counts,b.counts),'需要不同副本、相同网表、规则和原生违规明细');
  const lengths=nativeLengths(next,last.lengths);
  check(!lengths.differences.length&&stable(first.lengths.value.pairs).join('\n')===stable(last.lengths.value.pairs).join('\n'),'原生差分长度发生变化');
  return {...work.report,format:b.counts,unchangedViolations:b.rows.length,ratlines:0,nativeNetlistUnchanged:true,nativeLineGeometryUnchanged:true,
    warning:'仅验证当前宿主加载的直线、PCB 网表、差分线长、规则及 DRC 报告，未做重铺、原理图比对或生产签核。'};
}
