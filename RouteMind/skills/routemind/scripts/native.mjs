import {isDeepStrictEqual} from 'node:util';
import {parseBoard,sha} from './copper.mjs';
const requireData=(x,message)=>{if(!x)throw Error(message);};
const dict=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
const text=x=>typeof x==='string'&&x.trim();
function readRecord(line){
  const i=line.indexOf('||'),data=line.slice(i+2).trim().replace(/\|$/,'');
  return [JSON.parse(line.slice(0,i).trim()),data?JSON.parse(data):null];
}

// A host re-pour should only change the calculated fill, not a rule or a contour.
// The document client and update stamp are refreshed by the editor.
export function checkRepour(before,after){
  const a=parseBoard(before),b=parseBoard(after);
  const result={source:a.digest,sha256:b.digest,status:'HOLD',fills:0,changed:0};
  if(a.rows.length!==b.rows.length||a.uuid!==b.uuid||a.ignored.length||b.ignored.length)
    return {...result,reason:'记录数、板号或未解析图元异常'};
  let inPCB=false;
  const seen=new Set(),contours=new Set();
  for(let i=0;i<a.rows.length;i++){
    const x=a.rows[i],y=b.rows[i];
    if(!x.trim()&&x===y)continue;
    const [h,v]=readRecord(x);
    if(h.type==='DOCHEAD')inPCB=v.docType==='PCB';
    if(inPCB&&v&&h.type==='POUR')contours.add(h.id);
    if(inPCB&&v&&h.type==='POURED'){
      const id=JSON.parse(h.id);
      requireData(id.length===2&&id[0]==='POURED'&&!seen.has(id[1]),'铺铜记录重复或键值异常');
      seen.add(id[1]);result.fills++;
    }
    if(x===y)continue;
    const [g,w]=readRecord(y);
    if(inPCB&&v&&w&&g.type===h.type){
      if(h.type==='DOCHEAD'&&isDeepStrictEqual(h,g)){
        const core=({updateTime,version,client,...rest})=>rest;
        if(isDeepStrictEqual(core(v),core(w)))continue;
      }
      if(h.type==='POURED'&&(isDeepStrictEqual(h,g)||
        (Number.isInteger(h.ticket)&&Number.isInteger(g.ticket)&&isDeepStrictEqual({...h,ticket:g.ticket},g)))){
        const core=({pourFill,...rest})=>rest;
        if(Array.isArray(w.pourFill)&&w.pourFill.length&&isDeepStrictEqual(core(v),core(w))){
          result.changed++;continue;
        }
      }
    }
    return {...result,reason:'重铺范围外变化',line:i+1,type:h.type,id:h.id};
  }
  if(!contours.size||contours.size!==a.inventory.POUR||!isDeepStrictEqual(seen,contours))
    return {...result,reason:'铺铜轮廓和填充记录非一一对应'};
  return {...result,status:'CHECK_NATIVE_DRC'};
}

function checkedPayload(response){
  requireData(response?.ok===true&&dict(response.value),'CLI 未返回有效数据');
  return response.value;
}
function flatten(groups){
  const result=[];
  const visit=group=>{
    requireData(dict(group),'DRC 详情无效');
    if(Array.isArray(group.list)){
      const start=result.length;
      for(const item of group.list)visit(item);
      requireData(result.length>start&&(group.count===undefined||group.count===result.length-start),'DRC 分组数量与叶节点不一致');
    }else{
      requireData(text(group.errorType)&&text(group.errorObjType),'DRC 记录缺少分类');
      result.push({type:group.errorType,category:group.errorObjType,layer:group.layer,rule:group.ruleName,
        a:group.obj1?.suffix,b:group.obj2?.suffix,detail:group.explanation});
    }
  };
  requireData(Array.isArray(groups),'DRC 缺少分组');
  for(const g of groups)visit(g);
  return result;
}

export function nativeAudit(source,pairResponse,drcResponse,pinlessReview){
  const b=parseBoard(source),check=checkedPayload(drcResponse);
  const pins=matchNetlists(b,pairResponse,pinlessReview);
  requireData(check.target?.parentProjectUuid===pairResponse.value.project&&check.target?.uuid===b.uuid&&
    check.target?.documentType===3,'文档、工程或图页信息不匹配');
  requireData(check.action==='inspect'&&check.after===undefined,'请使用重新打开的副本生成只读报告');
  const {passed,details,active,ratlines}=check.before||{};
  requireData(typeof passed==='boolean'&&Array.isArray(ratlines),'原生结果缺失');
  const violations=flatten(details);
  const clear=!pins.issues.length&&!pins.channels.length&&!b.ignored.length&&passed&&!violations.length&&active==='active'&&!ratlines.length;
  return {status:clear?'VERIFY_FORMAT_AND_ENGINEERING':'HOLD',sha256:sha(source),uuid:b.uuid,
    ...pins,unsupported:b.ignored,passed,violations,active,ratlines:ratlines.length,
    warning:'仅核对提供的两张原生网表、磁盘引脚与 DRC 快照。须核实采集时间、项目版本、设计约束、覆铜及电气功能。'};
}

export function matchNetlists(b,pairResponse,pinlessReview){
  const pair=checkedPayload(pairResponse),{pcbUuid,project,schematic,pcb}=pair;
  requireData(text(project)&&project===pcb?.projectId&&project===schematic?.projectId&&
    b.uuid===pcbUuid&&text(pair.pageUuid)&&Number.isInteger(pair.pageCount)&&pair.pageCount>0,
    '文档、工程或图页信息不匹配');
  const pinIndex=new Map(),components=new Map(),attrs=new Map(),issues=[],channels=[];
  const pending=[];
  let inPCB=false;
  for(const row of b.rows){
    if(!row.trim())continue;
    const [h,v]=readRecord(row);
    if(h.type==='DOCHEAD')inPCB=v.docType==='PCB';
    if(!inPCB||!v)continue;
    if(h.type==='COMPONENT'){
      const uid=v.attrs?.['Unique ID'];
      if(uid===''&&pinlessReview){pending.push([h.id,v]);continue}
      requireData(text(uid)&&!components.has(uid),'元件缺少唯一标识或标识重复');
      components.set(uid,{id:h.id,channel:v.attrs['Channel ID']});
    }
    if(h.type==='ATTR'&&['Device','Designator','Footprint'].includes(v.key)){
      const k=JSON.stringify([v.parentId,v.key]);
      requireData(!attrs.has(k),'器件属性重复');
      attrs.set(k,v.value);
    }
  }
  let standalone=0;
  for(const pad of b.features.filter(s=>s.kind==='PAD')){
    if(!pad.componentId){
      standalone++;
      if(pad.net)issues.push({kind:'STANDALONE_PAD',id:pad.id,net:pad.net});
      continue;
    }
    const k=JSON.stringify([pad.componentId,pad.pinNumber]);
    if(!pinIndex.has(k))pinIndex.set(k,[]);
    pinIndex.get(k).push(pad);
  }
  for(const doc of [schematic,pcb])requireData(doc.version==='2.0.0'&&dict(doc.components)&&Object.keys(doc.components).length,'网表缺失或格式不支持');
  // A PCB-only marker such as a QR footprint can have an empty Unique ID.
  // Preserve it as an issue, never assign a fictitious UID or omit a pin.
  for(const [id,v] of pending){
    const attr=k=>attrs.get(JSON.stringify([id,k])),ref=attr('Designator'),key='UNIQUE'+ref;
    const hits=pinlessReview.filter(c=>c.id===id||c.ref===ref),c=hits[0];
    const item=Object.hasOwn(pcb.components,key)&&pcb.components[key],props=item?.props;
    requireData(text(ref)&&hits.length===1&&c.id===id&&c.uid===''&&c.ref===ref&&Array.isArray(c.pads)&&!c.pads.length&&
      c.layer===v.layerId&&c.angle===v.angle&&c.x===v.x&&c.y===v.y&&c.fp===attr('Footprint')&&
      !b.features.some(f=>f.componentId===id&&f.kind==='PAD')&&props?.['Unique ID']===''&&
      ['Device','Designator','Footprint'].every(k=>text(attr(k))&&props[k]===attr(k))&&
      dict(item.pinInfoMap)&&!Object.keys(item.pinInfoMap).length&&!components.has(key)&&
      !Object.hasOwn(schematic.components,key)&&!Object.values(schematic.components).some(q=>q.props?.Designator===ref)&&
      Object.values(pcb.components).filter(q=>q.props?.Designator===ref).length===1,
      '无唯一标识的板上对象缺少无引脚证据 '+id);
    issues.push({kind:'PCB_ONLY_PINLESS',id,ref,uid:key,footprint:c.fp,name:props.FootprintName});
  }
  let pins=0,nc=0,physicalPads=0,sharedNumbers=0;
  const designators=new Set();
  const keys=new Set([...components.keys(),...Object.keys(schematic.components),...Object.keys(pcb.components)]);
  for(const uid of keys){
    if(pending.length&&issues.some(t=>t.kind==='PCB_ONLY_PINLESS'&&t.uid===uid))continue;
    const a=Object.hasOwn(schematic.components,uid)&&schematic.components[uid];
    const p=Object.hasOwn(pcb.components,uid)&&pcb.components[uid];
    const {id,channel}=components.get(uid)||{};
    if(!a||!p||!id){issues.push({kind:'COMPONENT',uid,schematic:!!a,pcb:!!p,source:!!id});continue;}
    const ref=a.props?.Designator;
    requireData(text(ref)&&!designators.has(ref),'缺少位号或位号重复');
    designators.add(ref);
    // A linked pinless part requires both native maps, the local footprint
    // and an explicit independent host pad census. Standard audits stay strict.
    const empty=pinlessReview&&[a,p].every(x=>dict(x.pinInfoMap)&&!Object.keys(x.pinInfoMap).length);
    if(empty){
      const hits=pinlessReview.filter(t=>t.uid===uid||t.id===id||t.ref===ref),c=hits[0];
      requireData(hits.length===1&&c.id===id&&c.uid===uid&&c.ref===ref&&c.fp===p.props.Footprint&&
        Array.isArray(c.pads)&&!c.pads.length&&!b.features.some(f=>f.kind==='PAD'&&f.componentId===id),
        '已关联的无引脚标记与焊盘清单不匹配 '+ref);
    }
    for(const x of [a,p])requireData(x.props?.['Unique ID']===uid&&dict(x.pinInfoMap)&&(empty||Object.keys(x.pinInfoMap).length),'引脚清单或元件标识异常 '+uid);
    if(p.props['Channel ID']!==channel)
      issues.push({kind:'STALE_CHANNEL',uid,ref,id,pcb:p.props['Channel ID'],source:channel});
    if(a.props['Channel ID']!==channel)
      channels.push({uid,ref,id,from:channel,to:a.props['Channel ID']});
    for(const key of ['Device','Designator','Footprint']){
      const actual=attrs.get(JSON.stringify([id,key]));
      if(!text(actual)||a.props[key]!==p.props[key]||actual!==a.props[key])
        issues.push({kind:'PROPERTY',uid,ref,key,schematic:a.props[key],pcb:p.props[key],source:actual});
    }
    for(const num of new Set([...Object.keys(a.pinInfoMap),...Object.keys(p.pinInfoMap)])){
      const left=a.pinInfoMap[num],right=p.pinInfoMap[num],k=JSON.stringify([id,num]);
      const pads=pinIndex.get(k)||[];
      pinIndex.delete(k);
      const net=left?.net;
      pins++;physicalPads+=pads.length;
      if(pads.length>1)sharedNumbers++;
      if(net==='')nc++;
      if(!pads.length||left?.number!==num||right?.number!==num||typeof net!=='string'||
        net!==right?.net||(net&&!b.nets.has(net))||pads.some(f=>!f.mapped||f.net!==net))
        issues.push({kind:'PIN_NET',ref,label:ref+'.'+num,schematic:net,pcb:right?.net,
          source:pads.map(f=>({id:f.id,net:f.net,mapped:f.mapped,atMil:f.center}))});
    }
  }
  for(const pads of pinIndex.values())for(const pad of pads)issues.push({kind:'EXTRA_PAD',label:pad.label,id:pad.id});
  return {pageCount:pair.pageCount,components:components.size,pins,nc,physicalPads,sharedNumbers,standalone,issues,channels};
}

// Only replace the existing Channel ID string token, never copy an entire
// schematic component or rebuild a library record. An editor sync may also
// refresh tickets and the document header, which we explicitly compare below.
export function channelRepair(source,pair,report,digest){
  requireData(digest===sha(source),'请使用与网表同时采集的板图指纹');
  const result=nativeAudit(source,pair,report);
  requireData(!result.issues.length&&!result.unsupported.length&&result.channels.length&&
    result.active==='active'&&!result.ratlines&&!result.passed&&result.violations.length===1&&
    result.violations[0].type==='Netlist Error'&&result.violations[0].category==='Netlist Error'&&
    result.violations[0].rule==='Import Changes','只在唯一原生告警为网表同步且引脚与器件已经吻合时修复');
  for(const list of [pair.value.schematic,pair.value.pcb]){
    const codes=Object.values(list.components).map(x=>x.props['Channel ID']);
    requireData(codes.every(x=>typeof x==='string'&&/^\$[a-zA-Z0-9]+$/.test(x))&&
      new Set(codes).size===codes.length,'通道标识缺失、重复或格式不支持');
  }
  const edits=new Map(result.channels.map(x=>[x.id,x]));
  const b=parseBoard(source),rows=b.rows.slice();
  let active=false;
  for(const [i,row] of rows.entries()){
    if(!row.trim())continue;
    const [h,v]=readRecord(row);
    if(h.type==='DOCHEAD')active=v.docType==='PCB';
    if(!active||!v||h.type!=='COMPONENT'||!edits.has(h.id))continue;
    const change=edits.get(h.id);
    requireData(change.uid===v.attrs?.['Unique ID']&&v.attrs['Channel ID']===change.from&&
      v.locked===false&&!v.groupId&&!v.partitionId&&!v.pinSwap,'元件锁定、分区、交换引脚或标识冲突 '+h.id);
    let count=0;
    rows[i]=row.replace(/("Channel ID"\s*:\s*)"\$[a-zA-Z0-9]+"/g,(_,key)=>{
      count++;return key+JSON.stringify(change.to);
    });
    const [header,next]=readRecord(rows[i]);
    requireData(count===1&&isDeepStrictEqual(h,header)&&
      isDeepStrictEqual(next,{...v,attrs:{...v.attrs,'Channel ID':change.to}}),'修改范围不明确');
    edits.delete(h.id);
  }
  requireData(!edits.size,'存在未匹配的器件实例');
  const candidate=rows.join('\n'),c=parseBoard(candidate);
  for(const key of ['features','items','nets','layers','ignored','specialNets','lockedLayers']){
    requireData(isDeepStrictEqual(b[key],c[key]),'器件通道修正意外修改了 '+key);
  }
  return {candidate,report:{status:'NEEDS_NATIVE_REVIEW',source:digest,sha256:c.digest,
    channels:result.channels,warning:'不得认定为已通过。须重新打开独立工程并复查两张网表、DRC、飞线和格式。'}};
}
