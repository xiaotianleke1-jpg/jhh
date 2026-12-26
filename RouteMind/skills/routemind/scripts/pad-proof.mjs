// Reconcile PCB instance attributes with the native netlist AND component pad API.
// Work exclusively on copies. This does not infer what the schematic intended.
import {isDeepStrictEqual as equal} from 'node:util';
import {readFileSync} from 'node:fs';
import {parseBoard,sha} from './copper.mjs';
import {libraryOrigin,mount} from './mount.mjs';
import {netData,formatData,inspected} from './legacy.mjs';
import {pairScan} from './pairs.mjs';
const check=(ok,m)=>{if(!ok)throw Error(m);};
const str=s=>typeof s==='string'&&s.trim().length>0;
const key=(...a)=>JSON.stringify(a);
const close=(a,b,t=1e-6)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const sameAngle=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y-360*Math.round((x-y)/360))<1e-6;
function add(map,k,v){check(!map.has(k),'重复标识 '+k);map.set(k,v);}
function indexBoard(b){
  const parts=new Map(),attrs=new Map(),footprints=new Map(),devices=new Map(),links=new Map(),used=new Set();
  let doc;
  for(const [i,line] of b.rows.entries()){
    if(!line.trim())continue;
    const j=line.indexOf('||'),h=JSON.parse(line.slice(0,j)),payload=line.slice(j+2).trim().replace(/\|$/,'');
    if(h.type==='DOCHEAD'){
      doc=JSON.parse(payload);
      if(doc.docType==='FOOTPRINT')add(footprints,doc.uuid,[]);
      continue;
    }
    if(doc?.docType==='PCB'&&str(h.id)){
      check(!used.has(h.id),'PCB 图元编号重复 '+h.id);
      used.add(h.id);
    }
    if(!payload)continue;
    if(doc?.docType==='DEVICE'&&h.type==='META')add(devices,doc.uuid,JSON.parse(payload).attributes?.Footprint);
    if(doc?.docType==='FOOTPRINT'&&['PAD','CANVAS','ATTR','VIA'].includes(h.type))
      footprints.get(doc.uuid).push({h,v:JSON.parse(payload)});
    if(doc?.docType!=='PCB'||!['COMPONENT','ATTR','PAD_NET'].includes(h.type))continue;
    const v=JSON.parse(payload),r={h,v,i};
    if(h.type==='COMPONENT')add(parts,h.id,r);
    if(h.type==='ATTR'){
      const k=key(v.parentId,v.key);
      if(!attrs.has(k))attrs.set(k,[]);
      attrs.get(k).push(r);
    }
    if(h.type==='PAD_NET'){
      const a=JSON.parse(h.id);
      check(Array.isArray(a)&&a.length===4&&a[0]==='PAD_NET'&&typeof v.padNet==='string','先迁移旧版焊盘映射');
      add(links,key(...a.slice(1)),v.padNet);
    }
  }
  return {parts,attrs,footprints,devices,links,used};
}
// The host may reverse winding or start a closed polygon at a different point.
function segments(path,transform){
  check(Array.isArray(path)&&path.length>=6,'无效多边形轮廓');
  const start=transform(path.slice(0,2)),out=[];
  let p=start;
  for(let i=2;i<path.length;){
    const op=path[i];
    if(op==='L'||op==='ARC')i++;
    const angle=op==='ARC'?path[i++]:0;
    const q=transform([path[i++],path[i++]]);
    check([...p,...q,angle].every(Number.isFinite),'不支持的多边形路径');
    out.push([p,q,angle]);p=q;
  }
  check(out.length>1&&start.every((v,i)=>close(v,p[i])),'焊盘轮廓未闭合');
  return out;
}
function polygonMatches(local,world,convert){
  const a=segments(local,convert),b=segments(world,p=>p);
  const same=(p,q)=>p.every((n,i)=>close(n,q[i],.00011));
  if(a.length!==b.length)return false;
  return b.some((_,i)=>[1,-1].some(dir=>a.every(([p,q,s],k)=>{
    const [x,y,u]=b[(b.length+i+dir*k)%b.length];
    return same(p,dir>0?x:y)&&same(q,dir>0?y:x)&&close(s,dir*u,.00011);
  })));
}
function verifyShape(part,v,p,convert,notes){
  const {padType,width,height,path,radius}=v.defaultPad??{},shape=p.pad;
  check(Array.isArray(shape)&&shape[0]===padType&&p.plated===v.plated&&!v.specialPad?.length,'焊盘类型或金属化信息不符 '+p.id);
  if(padType==='POLYGON'){
    check(polygonMatches(path,shape[1],convert),'多边形轮廓不符 '+p.id);
  }else{
    check(['OVAL','RECT','ELLIPSE'].includes(padType)&&close(width,shape[1],.050001)&&close(height,shape[2],.050001)&&
      (padType!=='RECT'||close(radius??0,shape[3]??0,.050001)),'焊盘尺寸不符 '+p.id);
  }
  if(!v.hole&&padType==='POLYGON'&&p.hole?.[0]==='ROUND'){
    notes.push({ref:part.ref,id:p.id,reason:'POLYGON_HOLE_API'});
  }else if(v.hole){
    const h=v.hole;
    check(p.hole?.[0]===h.holeType&&['ROUND','SLOT'].includes(h.holeType)&&
      close(p.hole[1],Math.min(h.width,h.height))&&(h.holeType!=='SLOT'||close(p.hole[2],Math.max(h.width,h.height)))&&
      sameAngle(v.relativeAngle??0,p.holeAngle),'孔类型、尺寸或方向不符 '+p.id);
    if(h.holeType==='ROUND'&&h.width!==h.height)notes.push({ref:part.ref,id:p.id,reason:'UNEQUAL_ROUND_FIELDS'});
  }else check(p.hole===null,'额外孔信息 '+p.id);
  check(close(v.padOffsetX??0,p.dx,.050001)&&close(v.padOffsetY??0,p.dy,.050001),'焊盘偏移不符 '+p.id);
}

// Additional footprint VIA records are allowed only in a dedicated drill audit.
// Do not expose this state to the autorouter or waive format errors.
function footprintVias(c,partsFP,convert,summary,links,embedded){
 const vias=partsFP.filter(r=>r.h.type==='VIA');
 for(const {h:{id},v} of vias){
  const m=summary.get(id);
  check(str(id)&&v.viaType==='NORMAL'&&!v.netName&&Number.isFinite(v.holeDiameter)&&
   v.holeDiameter>0&&Number.isFinite(v.viaDiameter)&&v.viaDiameter>v.holeDiameter&&
   m?.padNumber===id&&str(m.net)&&m.net===links.get(key(c.id,id,id))&&
   !c.pads.some(p=>p.id===c.id+id||p.num===id),'封装过孔映射不符 '+c.ref);
  embedded.push({component:c.id,ref:c.ref,local:id,net:m.net,xy:convert([v.centerX,v.centerY]),
   diameter:v.holeDiameter,width:v.viaDiameter});
 }
 return vias.length;
}
export function drillState(src,nets,probe){
 const embedded=[];
 const state=inspect(src,nets,probe,embedded);
 verifyCoverage(state);
 return {...state,embedded};
}
function inspect(src,nets,probe,embedded){
  const b=parseBoard(src),native=netData(b.uuid,nets),target=probe?.value?.target,host=probe?.value?.components;
  check(probe?.ok===true&&str(target?.tabId)&&['documentType','uuid','tabId','parentProjectUuid'].every(k=>target[k]===nets.value.target[k])&&
    Array.isArray(host)&&host.length>0,'PCB 网表和焊盘不是同一图页');
  const idx=indexBoard(b),{parts,attrs,footprints,devices,links}=idx;
  check(parts.size===host.length&&host.length===Object.keys(native.components).length,'器件数不符');
  const seen=new Set(),uids=new Set(),physical=new Set(),notes=[],inherited=[],shadowed=[],shifted=[],rows=[];
  const lookup=(id,k)=>attrs.get(key(id,k))??[];
  let maxError=0;
  for(const c of host){
    const v=parts.get(c.id)?.v,entry=native.components[c.uid],props=entry?.props;
    check(v&&str(c.id)&&str(c.uid)&&str(c.ref)&&str(c.fp)&&!seen.has(c.id)&&!uids.has(c.uid)&&
      v.attrs?.['Unique ID']===c.uid&&props?.['Unique ID']===c.uid&&props.Designator===c.ref&&props.Footprint===c.fp&&
      close(v.x,c.x)&&close(v.y,c.y)&&sameAngle(v.angle??0,c.angle)&&v.locked===c.locked&&
      v.layerId===1&&c.layer===1&&!v.pinSwap&&!Object.keys(v.layerIdReplacements??{}).length,'器件标识或位置不符 '+c.id);
    seen.add(c.id);uids.add(c.uid);
    const device=lookup(c.id,'Device'),ref=lookup(c.id,'Designator'),foot=lookup(c.id,'Footprint');
    check(str(props.Device)&&device.length&&device.every(a=>a.v.value===props.Device)&&ref.length&&ref.every(a=>a.v.value===c.ref),
      '位号或器件引用不符 '+c.id);
    const partsFP=footprints.get(c.fp);
    check(partsFP,'未找到宿主使用的封装 '+c.ref);
    if(!foot.length){
      check(devices.get(props.Device)===c.fp,'器件库默认封装与宿主不符 '+c.ref);
      inherited.push({id:c.id,ref:c.ref,fp:c.fp});
    }else check(foot.some(f=>f.v.value===c.fp),'宿主封装不在属性中 '+c.ref);
    for(const [name,list] of [['Footprint',foot],['Designator',ref]])if(list.length>1)
      shadowed.push({id:c.id,ref:c.ref,field:name,selected:name==='Footprint'?c.fp:c.ref});
    const origin=libraryOrigin(partsFP),convert=p=>mount(p,v,origin);
    const pads=new Map(),summary=new Map();
    for(const part of partsFP)if(part.h.type==='PAD')add(pads,c.id+part.h.id,part);
    check(Array.isArray(c.map)&&Array.isArray(c.pads)&&c.pads.length===pads.size&&pads.size>0,'物理焊盘数量不符 '+c.ref);
    for(const m of c.map)add(summary,m.primitiveId,m);
    const viaCount=embedded?footprintVias(c,partsFP,convert,summary,links,embedded):0;
    check(c.map.length===pads.size+viaCount,'物理焊盘数量不符 '+c.ref);
    const pins=new Set();
    for(const p of c.pads){
      const rec=pads.get(p.id),local=rec?.h.id,q=rec?.v,m=summary.get(local);
      const k=key(c.id,p.num,local);
      check(q&&p.parent===c.id&&p.layer===q.layerId&&p.num===q.num&&m?.padNumber===p.num&&typeof p.net==='string'&&m.net===p.net&&
        links.get(k)===p.net&&!physical.has(p.id)&&entry.pinInfoMap?.[p.num]?.net===p.net&&
        sameAngle((v.angle??0)+(q.padAngle??0),p.angle),'引脚、网络、图层或角度不符 '+p.id);
      physical.add(p.id);pins.add(p.num);
      const xy=convert([q.centerX,q.centerY]),error=Math.max(Math.abs(xy[0]-p.x),Math.abs(xy[1]-p.y));
      check([p.x,p.y].every(Number.isFinite)&&error<=.050001,'宿主焊盘中心不符 '+p.id);
      maxError=Math.max(maxError,error);
      verifyShape(c,q,p,convert,notes);
      rows.push({id:c.id+'/'+local,ref:c.ref,num:p.num,net:p.net,xy,actual:[p.x,p.y],layer:p.layer,
        kind:p.pad[0],plated:p.plated,hole:q.hole?.holeType,hostId:p.id,
        previous:origin.some(n=>n!==0)?mount([q.centerX,q.centerY],v,[0,0]):undefined});
    }
    check(pins.size===Object.keys(entry.pinInfoMap).length,'逻辑引脚清单不完整 '+c.ref);
    if(origin.some(n=>n!==0))shifted.push({id:c.id,ref:c.ref,origin,pads:pads.size});
  }
  check(physical.size+(embedded?.length??0)===links.size,'有未核对的焊盘映射');
  return {b,idx,rows,host,target,report:{status:'HOLD',source:b.digest,components:seen.size,pads:physical.size,maxAxisErrorMil:+maxError.toFixed(8),
    inherited,shadowed,shifted,notes,warning:'仅核对当前 PCB 副本的焊盘身份、位置、网络和支持的几何属性。孔属性疑点须单独确认，未核对原理图、覆铜或制造要求。'}};
}
export function padAudit(src,nets,probe){return inspect(src,nets,probe).report;}
// Keep guards intact for all routing. A host pad ID is only a terminal
// candidate when all independent links and the offline coordinates agree.
export function physicalState(src,nets,probe){
  const state=inspect(src,nets,probe);
  check(!state.report.inherited.length&&!state.report.shadowed.length,'先复核并补齐封装引用');
  verifyCoverage(state);
  return state;
}
function hidden(r){
  const v=r.v;
  return v.keyVisible===false&&v.valueVisible===false&&v.locked===false&&!v.groupId&&!v.groupID&&!v.partitionId;
}
export function bindFootprints(src,nets,probe,hash){
  check(sha(src)===hash,'原件指纹不匹配');
  const {b,idx,report}=inspect(src,nets,probe);
  const {parts,attrs,footprints,used}=idx,drop=new Set(),added=new Map(),removed=[];
  const editable=id=>{
    const part=parts.get(id);
    check(part.v.locked===false&&!part.v.partitionId&&!part.v.groupId&&!part.v.groupID&&!b.lockedLayers.has(part.v.layerId),'禁止改动锁定或分组元件');
    return part;
  };
  for(const {id,field,selected} of report.shadowed){
    editable(id);
    const list=attrs.get(key(id,field));
    const keep=list.filter(r=>r.v.value===selected&&(field==='Footprint'||r.v.valueVisible===true));
    check(list.length===2&&keep.length===1,'无法唯一确认应保留的属性 '+id);
    const omit=list.find(r=>r!==keep[0]);
    check(hidden(omit)&&str(omit.h.id)&&!src.replace(b.rows[omit.i],'').includes(JSON.stringify(omit.h.id)),'旧属性可见、被锁定或另有引用 '+id);
    drop.add(omit.i);removed.push(omit.h.id);
  }
  for(const {id,fp} of report.inherited){
    const part=editable(id),templates=footprints.get(fp).filter(p=>p.h.type==='ATTR'&&p.v.key==='Footprint');
    const t=templates[0];
    check(templates.length===1&&str(t.h.id)&&hidden(t)&&t.v.x===null&&t.v.y===null,'没有唯一的隐藏封装属性模板 '+id);
    const newId=id+t.h.id;
    check(!used.has(newId),'属性编号冲突 '+id);used.add(newId);
    const data={...t.v,partitionId:'',parentId:id,value:fp};
    added.set(part.i,JSON.stringify({type:'ATTR',ticket:1,id:newId})+'||'+JSON.stringify(data)+'|'+(b.rows[part.i].endsWith('\r')?'\r':''));
  }
  check(added.size+drop.size>0,'没有需要补齐的封装引用');
  const candidate=b.rows.flatMap((row,i)=>drop.has(i)?[]:added.has(i)?[row,added.get(i)]:[row]).join('\n');
  const after=inspect(candidate,nets,probe);
  check(!after.report.inherited.length&&!after.report.shadowed.length,'引用仍未明确');
  verifyCoverage(after);
  return {candidate,report:{...report,removed,inserted:added.size,sha256:after.b.digest}};
}
function verifyCoverage({b,rows}){
  const pads=new Map(b.features.filter(p=>p.kind==='PAD').map(p=>[p.id,p])),guards=new Map(b.guards.map(g=>[g.id,g]));
  for(const p of rows){
    const f=pads.get(p.id),g=guards.get(p.id);
    check(f?f.mapped&&f.label===p.ref+'.'+p.num&&f.net===p.net&&f.center.every((x,i)=>close(x,p.xy[i])):
      g?.guard&&g.a.every((x,i)=>close(x,p.xy[i])),'离线焊盘或避让包络与宿主证据不符 '+p.id);
  }
  return {modeled:rows.filter(p=>pads.has(p.id)).length,envelopes:rows.filter(p=>!pads.has(p.id)).length};
}

function endpointEvidence({b,rows}){
  const scan=pairScan(b),ends=[],multiplicity=[];
  for(const pair of scan.pairs)for(const leg of pair.legs){
    const same=rows.filter(p=>p.net===leg.net);
    if(same.length!==2)multiplicity.push({pair:pair.name,net:leg.net,pads:same.length});
    for(const [id,end] of leg.looseEnds??[]){
      const s=b.items.get(id)??b.arcs.find(a=>a.id===id),at=s[end];
      // A colocated host pad is evidence to review, not an inferred electrical joint.
      const near=same.filter(p=>(s.layer===p.layer||p.layer===12&&p.plated)&&
        p.xy.every((v,i)=>close(v,at[i],.050001))&&p.actual.every((v,i)=>close(v,at[i],.050001)));
      const m=near.length===1?near[0]:null;
      ends.push({pair:pair.name,net:leg.net,id,end,layer:s.layer,at,
        witness:m?{id:m.id,ref:m.ref,num:m.num,xy:m.xy,actual:m.actual,kind:m.kind,hole:m.hole}:null});
    }
  }
  return {pairCounts:scan.counts,ends,multiplicity};
}
function nativeState(src,data){
  const state=inspect(src,data.net,data.pads);
  const {projectId,...net}=netData(state.b.uuid,data.net);
  const {rows,rats}=inspected(data.drc,state.target);
  const {counts,problems}=formatData(src,state.b,data.fmt);
  check(rats.length===0&&counts.error===0&&counts.warning===0&&
    problems.every(p=>p.type==='META'&&p.field==='board'&&p.code==='REF_UNVERIFIABLE'),'仍有飞线或格式异常');
  const errors=rows.map(r=>JSON.stringify(r,(k,v)=>k==='globalIndex'?undefined:v)).sort();
  return {state,projectId,net,errors,counts};
}
export function recheckBindings(src,hash,first,candidate,last){
  const work=bindFootprints(src,first.net,first.pads,hash);
  check(work.candidate===candidate,'候选与按原输入重算的属性修改不符');
  const a=nativeState(src,first),b=nativeState(candidate,last);
  check(a.projectId!==b.projectId&&equal(a.net,b.net)&&equal(a.counts,b.counts)&&equal(a.errors,b.errors),
    '需独立副本，网表、规则、格式和 DRC 必须一致');
  const ordered=arr=>[...arr].sort((u,v)=>u.id.localeCompare(v.id));
  check(equal(ordered(a.state.host),ordered(b.state.host)),'宿主器件或物理焊盘属性发生变化');
  const coverage=verifyCoverage(b.state),{b:board}=b.state;
  const handled=new Set([...board.guards,...board.arcs].map(g=>g.id));
  const remaining=board.unsupported.filter(u=>!handled.has(u.id));
  return {...work.report,...coverage,format:b.counts,ratlines:0,nativeViolations:b.errors.length,
    nativePadsUnchanged:true,nativeNetlistUnchanged:true,beforeReview:a.state.b.ignored.length,afterReview:board.ignored.length,
    remaining,guardFailures:board.guardFailures,...endpointEvidence(b.state)};
}

export function bindingPage(src,nets,probe,report){
  check(sha(src)===report.sha256,'页面与候选不一致');
  const state=inspect(src,nets,probe);
  verifyCoverage(state);
  const guards=new Set(state.b.guards.map(g=>g.id));
  const notes=new Map(state.report.notes.map(n=>[n.id,n.reason]));
  const changed=new Set([...report.inherited,...report.shadowed].map(c=>c.id));
  const rows=state.rows.map(p=>({...p,guard:guards.has(p.id),note:notes.get(p.hostId),
    changed:changed.has(p.id.split('/')[0]),ends:report.ends.filter(e=>e.witness?.id===p.id).map(e=>e.pair)}));
  const data={rows,sha:report.sha256,violations:report.nativeViolations,
    noMatch:report.ends.filter(e=>!e.witness).length};
  const template=readFileSync(new URL('./pin-map.html',import.meta.url),'utf8');
  return template.replace('/*DATA*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
}
