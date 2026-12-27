// Offline compatibility repair. Only byte-preserving field insertions and whole-row removals.
import {isDeepStrictEqual as equal} from 'node:util';
import {parseBoard,sha} from './copper.mjs';
import {tunePairs} from './pair-tune.mjs';

const check=(ok,why)=>{if(!ok)throw Error(why);};
const text=s=>typeof s==='string'&&s.trim().length>0;
const key=(...a)=>JSON.stringify(a);
// "Import Changes" references its own generated error number. No physical
// object ID, rule, location or description may be discarded in this comparison.
export function stableFindings(rows){
 return rows.map(e=>{
  const ref=e.errorType==='Netlist Error'&&e.errorObjType==='Netlist Error'&&
   e.ruleName==='Import Changes'&&/^err\d+$/.test(e.globalIndex)&&equal(e.objs,[e.globalIndex])
  return JSON.stringify(ref?{...e,objs:['self']}:e,(k,v)=>k==='globalIndex'?undefined:v)
 }).sort()
}

function insert(m,k,v){check(!m.has(k),'重复记录 '+k);m.set(k,v);}
export function netData(uuid,resp){
  const {target:t,netlist:n}=resp?.value||{};
  check(resp?.ok===true&&t?.documentType===3&&t.uuid===uuid&&text(t.parentProjectUuid)&&
    t.parentProjectUuid===n?.projectId&&n.version==='2.0.0'&&n.components&&Object.keys(n.components).length,'PCB 网表或文档不匹配');
  check(['designRule','netClass','equalLengthNetGroup','differentialPair','differentialPairGroups'].every(
    field=>n[field]&&typeof n[field]==='object'),'缺少网表规则或网络分组');
  return n;
}
export function formatData(src,b,fmt){
  const {input,docs,problems,summary}=fmt?.value||{};
  check(fmt?.ok===true&&input?.kind==='file'&&input.bytes===Buffer.byteLength(src)&&input.records===b.rows.filter(s=>s.trim()).length&&
    docs?.some(d=>d.docType==='PCB'&&d.uuid===b.uuid)&&Array.isArray(problems),'格式报告和文件不匹配');
  const counts={error:0,warning:0,info:0};
  for(const p of problems){
    check(Object.hasOwn(counts,p.severity)&&Number.isSafeInteger(p.fileLine)&&p.fileLine>0&&p.fileLine<=b.rows.length,'格式报告条目损坏');
    counts[p.severity]++;
  }
  check(Object.keys(counts).every(k=>counts[k]===summary?.[k]),'格式报告不完整，请提高 max-problems');
  return {counts,problems};
}

function index(b,n){
  const components=new Map(),attrs=new Map(),pads=new Map(),modern=new Map(),legacy=new Map(),ids=new Set(),records=new Map();
  const shadowed=[];
  let doc;
  for(const [i,row] of b.rows.entries()){
    if(!row.trim())continue;
    const sep=row.indexOf('||'),h=JSON.parse(row.slice(0,sep)),s=row.slice(sep+2).trim();
    if(s==='|')continue;
    if(h.type==='DOCHEAD'){doc=JSON.parse(s.slice(0,-1));continue;}
    if(!['PCB','FOOTPRINT'].includes(doc?.docType))continue;
    const pcb=doc.docType==='PCB';
    if(pcb&&h.id)ids.add(h.id);
    if(!(pcb?['COMPONENT','PAD_NET','POURED','ATTR','CANVAS','META']:['PAD','FILL','META','PANELIZE','CANVAS']).includes(h.type))continue;
    check(s.endsWith('|'),'记录未终止');
    const v=JSON.parse(s.slice(0,-1)),r={h,v,doc,line:i+1};
    records.set(i+1,r);
    if(!pcb){
      if(h.type==='PAD')insert(pads,key(doc.uuid,h.id),v.num);
      continue;
    }
    if(h.type==='COMPONENT')insert(components,h.id,v.attrs?.['Unique ID']);
    if(h.type==='ATTR'&&['Footprint','Designator','Device'].includes(v.key)){
      const k=key(v.parentId,v.key);
      if(attrs.has(k)&&attrs.get(k)!==v.value){
        check(v.key==='Footprint','器件属性冲突');
        shadowed.push({id:v.parentId,field:v.key,previous:attrs.get(k),next:v.value});
      }
      attrs.set(k,v.value);
    }
    if(h.type==='PAD_NET'){
      const a=JSON.parse(h.id);
      check(Array.isArray(a)&&[3,4].includes(a.length)&&a[0]==='PAD_NET'&&text(a[1])&&typeof a[2]==='string'&&typeof v.padNet==='string','不支持的焊盘映射');
      const [,id,num,local=v.padId]=a;
      check(text(local),'缺少焊盘标识');
      insert(a.length===3?legacy:modern,key(id,num,local),{...r,id,num,local});
    }
  }
  const uids=new Set(),pins=new Set(),inferred=[],conflicts=[],redundant=[],missing=[];
  for(const [id,uid] of components){
    const c=n.components[uid],p=c?.props;
    check(text(uid)&&!uids.has(uid)&&p?.['Unique ID']===uid&&text(p.Footprint)&&text(p.Designator)&&
      p.Designator===attrs.get(key(id,'Designator'))&&c.pinInfoMap&&Object.keys(c.pinInfoMap).length,'元件身份或引脚不匹配 '+id);
    uids.add(uid);
    for(const field of ['Footprint','Device']){
      const k=key(id,field);
      if(attrs.has(k))check(attrs.get(k)===p[field],'器件属性不匹配 '+id);
      else inferred.push({id,field,ref:p.Designator});
    }
  }
  check(uids.size===Object.keys(n.components).length,'元件数量不匹配');
  let active=0;
  for(const {id,num,local,v,line} of modern.values()){
    if(!components.has(id)){missing.push(line);continue;}
    const c=n.components[components.get(id)],p=c.pinInfoMap[num];
    check(p?.number===num&&p.net===v.padNet&&pads.get(key(c.props.Footprint,local))===num,'原生网表、封装或新版焊盘不匹配 '+id+' '+num);
    pins.add(key(id,num));active++;
  }
  const total=Object.values(n.components).reduce((a,c)=>a+Object.keys(c.pinInfoMap).length,0);
  check(pins.size===total,'新版映射没有覆盖全部原生引脚');
  for(const [k,{id,num,local,v,line}] of legacy){
    const current=modern.get(k)?.v;
    if(!components.has(id)){missing.push(line);continue;}
    check(current&&Object.keys(v).every(f=>['padId','padLen','partitionId','padNet'].includes(f))&&v.partitionId===current.partitionId&&
      (v.padLen??0)===(current.padLen??0),'旧焊盘包含独有信息 '+id+' '+num);
    if(v.padNet!==current.padNet)conflicts.push({line,id,ref:n.components[components.get(id)].props.Designator,num,local,old:v.padNet,native:current.padNet});
    redundant.push(line);
  }
  return {ids,records,modern,missing,redundant,summary:{components:uids.size,pins:total,mappings:active,legacy:legacy.size,
    superseded:redundant.length,conflicts,inferred,shadowed}};
}

const defaults={COMPONENT:{footprintPrimitives:true},CANVAS:{layerBrightness:'NORMAL'},PANELIZE:{row:1,column:1,rowSpacing:0,columnSpacing:0}};
export function migrateLegacy(src,fmt,nets,expectedSha){
  check(sha(src)===expectedSha,'原文件指纹不匹配');
  const b=parseBoard(src),n=netData(b.uuid,nets),{counts,problems}=formatData(src,b,fmt);
  const {records,ids,summary,missing,redundant}=index(b,n);
  const drop=new Set(redundant),add=new Map(),changes={};
  for(const p of problems){
    const r=records.get(p.fileLine);
    check(r&&r.h.id===p.id&&r.h.type===p.type&&r.doc.uuid===p.docUuid&&r.doc.docType===p.docType,'报告行号、类型或对象不符 '+p.fileLine);
    if(p.code==='REF_UNVERIFIABLE'&&p.type==='META'&&p.field==='board'&&p.severity==='info')continue;
    const {v,line}=r;
    if(p.code==='REF_DANGLING'&&p.docType==='PCB'&&['PAD_NET','ATTR','POURED'].includes(p.type)){
      const parent=p.type==='ATTR'?v.parentId:JSON.parse(p.id)[1];
      check(p.field===(p.type==='ATTR'?'parentId':'id[1]')&&text(parent)&&!ids.has(parent)&&!drop.has(line),'父对象仍存在或报告重复');
      drop.add(line);
    }else if(p.code==='SCHEMA_REQUIRED'&&Object.hasOwn(defaults,p.type)&&Object.hasOwn(defaults[p.type],p.field)){
      check(!Object.hasOwn(v,p.field)&&(p.type!=='PANELIZE'||v.on===false&&p.docType==='FOOTPRINT'),'不修改已有属性或启用的拼板');
      if(!add.has(line))add.set(line,{});
      const fields=add.get(line);
      check(!Object.hasOwn(fields,p.field),'重复字段报告');
      fields[p.field]=defaults[p.type][p.field];
    }else throw Error('不支持自动修复的格式问题 '+p.code+' '+p.type);
    const k=p.type+'.'+p.field;changes[k]=(changes[k]||0)+1;
  }
  check(missing.every(line=>drop.has(line)),'仍有未确认的孤立焊盘');
  check(drop.size+add.size>0,'没有待迁移内容');
  const rows=b.rows.slice();
  for(const [line,fields] of add){
    const row=rows[line-1],at=row.lastIndexOf('}');
    check(at>row.indexOf('||')&&/^\|\r?$/.test(row.slice(at+1)),'字段插入位置异常');
    rows[line-1]=row.slice(0,at)+(Object.keys(records.get(line).v).length?',':'')+JSON.stringify(fields).slice(1,-1)+row.slice(at);
  }
  const candidate=rows.filter((_,i)=>!drop.has(i+1)).join('\n');
  const after=parseBoard(candidate),next=index(after,n).summary;
  check(after.uuid===b.uuid&&next.legacy===0&&next.mappings===summary.mappings&&equal(b.shapes.map(({index,...v})=>v),after.shapes.map(({index,...v})=>v))&&equal(b.features,after.features),'迁移影响铜形或网络解析');
  return {candidate,report:{status:'HOLD',source:expectedSha,sha256:sha(candidate),uuid:b.uuid,counts,changes,removed:drop.size,extended:add.size,...summary,
    warning:'仅核对 PCB 宿主当前读法。保留原件，重新打开副本并验证格式、网表、设计规则、覆铜和 DRC。未核对原理图。'}};
}

export function inspected(data,target){
  const h=data?.value,p=h?.before;
  check(data?.ok===true&&h?.action==='inspect'&&!h.after&&text(target.tabId)&&
    ['uuid','documentType','tabId','parentProjectUuid'].every(k=>h.target?.[k]===target[k])&&p?.active==='active'&&
    Array.isArray(p.ratlines)&&Array.isArray(p.details)&&p.passed===(p.details.length===0),'需要同一工程和图页的原生检查与飞线');
  const rows=p.details.flatMap(g=>{
    check(Array.isArray(g.list)&&g.list.length,'缺少原生分组');
    const items=g.list.flatMap(t=>{
      check(Array.isArray(t.list)&&t.list.length&&t.count===t.list.length,'原生子分组计数不符');
      return t.list;
    });
    check(g.count===items.length&&items.every(e=>text(e.errorType)&&e.errorType===g.name&&text(e.errorObjType)&&e.explanation),'原生明细异常');
    return items;
  });
  return {rows,rats:p.ratlines};
}
const ordered=items=>items.map(item=>JSON.stringify(item,(k,v)=>k==='globalIndex'?undefined:v)).sort();
export function inspectedPCB(src,nets,drc){
  const b=parseBoard(src),n=netData(b.uuid,nets);
  const {records,modern,summary}=index(b,n);
  return {uuid:b.uuid,n,records,modern,summary,...inspected(drc,nets.value.target)};
}
export function recheckTuned(src,fmt,nets,drc,request,candidate,fmt2,nets2,drc2){
  const tuned=tunePairs(src,drc,request);
  check(tuned.candidate===candidate,'差分修复候选与重算不符');
  const board=parseBoard(src),after=parseBoard(candidate);
  const beforeFormat=formatData(src,board,fmt),nextFormat=formatData(candidate,after,fmt2);
  check([beforeFormat,nextFormat].every(r=>r.counts.error===0&&r.counts.warning===0)&&
    equal(beforeFormat.problems.map(({offset,...item})=>item),nextFormat.problems.map(({offset,...item})=>item)),'差分修复前后格式检查未通过或报告不一致');
  const {projectId:id,...a}=netData(board.uuid,nets),{projectId:other,...b}=netData(board.uuid,nets2);
  check(id!==other&&equal(a,b),'需要网表和规则一致的独立副本');
  const old=inspected(drc,nets.value.target),fresh=inspected(drc2,nets2.value.target);
  const changed=tuned.report.edits.map(e=>e.net);
  const remaining=old.rows.filter(e=>!(e.errorType==='Differential Pair Error'&&e.explanation.param?.type==='DifferentPairLengthError'&&
    changed.some(n=>e.objs?.includes(n))));
  check(old.rows.length-remaining.length===changed.length&&!fresh.rats.length&&equal(ordered(remaining),ordered(fresh.rows)),
    '预期差分错误未消除或其他 DRC 与飞线发生变化');
  return {...tuned.report,netlistUnchanged:true,ratlines:0,format:nextFormat.counts,
    nativeBefore:old.rows.length,nativeAfter:fresh.rows.length,unchangedViolations:remaining.length};
}
export function recheckLegacy(src,fmt,nets,drc,expectedSha,candidate,fmt2,nets2,drc2){
  const recomputed=migrateLegacy(src,fmt,nets,expectedSha);
  check(recomputed.candidate===candidate,'候选文件与重算结果不符');
  const {report}=recomputed;
  const {counts,problems}=formatData(candidate,parseBoard(candidate),fmt2);
  check(counts.error===0&&counts.warning===0&&problems.every(p=>p.type==='META'&&p.field==='board'&&p.code==='REF_UNVERIFIABLE'),'候选格式仍有异常');
  const {projectId:id,...a}=netData(report.uuid,nets);
  const {projectId:id2,...z}=netData(report.uuid,nets2);
  check(id!==id2,'必须使用两个独立工程副本，不能重复使用同一份网表');
  check(equal(a,z),'原生网表或设计规则发生变化');
  const old=inspected(drc,nets.value.target),fresh=inspected(drc2,nets2.value.target);
  check(equal(ordered(old.rows),ordered(fresh.rows))&&equal(ordered(old.rats),ordered(fresh.rats)),'原生 DRC 或飞线发生变化');
  const {conflicts,warning,...details}=report;
  return {...details,conflictingLegacy:conflicts.length,after:counts,netlistUnchanged:true,ratlines:fresh.rats.length,
    violations:Object.fromEntries(fresh.rows.map(e=>[e.errorType,fresh.rows.filter(x=>x.errorType===e.errorType).length])),
    warning:'仅确认所提供副本的 PCB 网表、规则及原生检查结果一致。仍须对照原理图、封装、覆铜和工程引用，不可直接投板。'};
}
