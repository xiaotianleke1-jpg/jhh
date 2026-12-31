import {isDeepStrictEqual as same} from 'node:util';
import {sha} from './copper.mjs';
import {validDistribution} from './inner-scattered.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
const without=(value,keys)=>Object.fromEntries(Object.entries(value).filter(([k])=>!keys.includes(k)));
function index(text){
  const rows=text.split('\n'),items=new Map(),outlines=new Set(),groups=new Set();
  let pcb,doc;
  for(const [i,row] of rows.entries()){
    if(!row.trim())continue;
    const n=row.indexOf('||');
    check(n>0,'缺少记录分隔符');
    const h=JSON.parse(row.slice(0,n)),v=row.slice(n+2).trim().replace(/\|$/,'');
    if(h.type==='DOCHEAD'){
      const info=JSON.parse(v);
      check(info.uuid&&info.docType,'无效文档');
      doc=info.docType+'/'+info.uuid;
      if(info.docType==='PCB'){check(!pcb,'只能包含一张板图');pcb=doc}
    }
    const key=JSON.stringify([doc,h.type,h.id]);
    check(doc&&!items.has(key),'文档中存在重复记录');
    items.set(key,{doc,h,i,n,v});
    if(doc===pcb&&v){
      if(h.type==='POUR')outlines.add(h.id);
      if(h.type==='NET'&&JSON.parse(v).differentialName)groups.add(JSON.parse(v).differentialName);
      if(h.type==='DIFFERENTIAL_PAIR')groups.add(JSON.parse(h.id)[1]);
    }
  }
  check(pcb&&outlines.size,'无活跃铺铜');
  return {rows,items,pcb,outlines,groups};
}
// Isolate fill cache data. The only allowed host-only differences are
// document bookkeeping, display preferences, and empty obsolete selectors.
// None are ever copied to the output. Always require another native check.
// Some 4.1 hosts re-encode embedded symbol graphics while rebuilding a
// converted PCB. Only accept an exact coordinate conversion. Keep the input
// symbol bytes, and never import glyph caches from the rebuild.
export function mirroredSymbol(type,old,now){
  const fields=new Map([['CANVAS',[]],['ATTR',['y']],['PIN',['y']],['TEXT',['y']],
    ['RECT',['dotY1','dotY2']],['CIRCLE',['centerY']],['ARC',['startY','referY','endY']],['POLY',[]]]);
  if(!old||!now||Object.hasOwn(old,'yAxisDirection')||!fields.has(type))return false;
  const expected={...old,yAxisDirection:'up'};
  const neg=y=>y===0?0:-y;
  for(const k of fields.get(type)){
    if(type==='ATTR'&&old.x===null&&old.y===null)continue;
    if(!Number.isFinite(old[k]))return false;
    expected[k]=neg(old[k]);
  }
  if(type==='POLY'){
    if(!Array.isArray(old.points)||!old.points.every(p=>Number.isFinite(p?.y)))return false;
    expected.points=old.points.map(p=>({...p,y:neg(p.y)}));
  }
  return same(expected,now);
}
// An unmodified open-board control may be repoured for comparison only.
// Keep the normal candidate path strict even if callers supply extra arguments.
export function sameOpenByte(rats,expected){
  const indexed=rs=>rs.toSorted((a,b)=>a.net.localeCompare(b.net,'en'));
  if(!Array.isArray(expected)||![8,16,24,32,64].includes(expected.length)||
     !Array.isArray(rats)||rats.length!==expected.length||
     ![...rats,...expected].every(t=>typeof t?.net==='string'&&t.net.length&&t.net===t.net.trim()))return false;
  // A handful of lines from two different groups must not pass the
  // complete-byte check just because their combined count is eight.
  if(expected.length>8||expected.some(t=>t.net.startsWith('M_DATA_'))){
    const groups=new Set(),channels=new Set();
    for(const t of expected){
      const m=/^M_DATA_([A-Z])(0|[1-9]\d*)$/.exec(t.net);
      if(!m||!Number.isSafeInteger(+m[2])||expected.length===64&&+m[2]>=64)return false;
      channels.add(m[1]);
      groups.add(m[1]+'/'+Math.floor(+m[2]/8));
    }
    if(channels.size!==1||groups.size*8!==expected.length)return false;
  }
  return new Set(expected.map(t=>t.net)).size===expected.length&&
    expected.every(t=>t.startId&&t.endId&&t.start&&t.end&&t.locked===false)&&same(indexed(rats),indexed(expected));
}
// Partial controls require a single byte unless given the exact per-group
// roster reconstructed from the input board. A distributed set of exactly
// 8, 16 or 24 opens still needs the stricter per-endpoint checks.
export function sameInnerControl(rats,expected,byGroup){
 if(!Array.isArray(expected)||!Array.isArray(rats)||expected.length!==rats.length||!expected.length)return false
 const complete=byGroup===undefined&&expected.length>=8
 if(byGroup!==undefined){
  if(!validDistribution(byGroup,expected.map(t=>t?.net)))return false
 }else if(complete&&!sameOpenByte(rats,expected))return false
 const groups=new Set(),ids=new Set(),nets=new Set(),anchors=new Set()
 for(const t of expected){
  const m=typeof t?.net==='string'&&/^M_DATA_([A-Z])(0|[1-9]\d*)$/.exec(t.net)
  if(!m||!Number.isSafeInteger(+m[2])||t.locked!==false||
    ![t.primitiveId,t.startId,t.endId].every(v=>typeof v==='string'&&v.length&&v.trim()===v))return false
  groups.add(m[1]+'/'+Math.floor(+m[2]/8))
  ids.add(t.primitiveId);nets.add(t.net);anchors.add(t.startId);anchors.add(t.endId)
  const {start:a,end:b}=t
  if(![a?.x,a?.y,b?.x,b?.y,t.length].every(Number.isFinite)||t.length<=0||
    Math.abs(Math.hypot(a.x-b.x,a.y-b.y)-t.length)>1e-5)return false
 }
 const ordered=a=>a.toSorted((x,y)=>x.net.localeCompare(y.net,'en'))
 const count=complete?expected.length/8:byGroup?.length??1
 return groups.size===count&&ids.size===expected.length&&nets.size===expected.length&&anchors.size===2*expected.length&&
   rats.every(t=>typeof t?.net==='string')&&same(ordered(expected),ordered(rats))
}
// Control only. All pad-to-pad edges and native IDs must be preserved,
// including repetitions of a net along a row of devices.
export function sameOpenArray(rats,expected){
 if(!Array.isArray(expected)||expected.length<2||expected.length>1024||!Array.isArray(rats)||rats.length!==expected.length)return false
 const ids=new Set(),pads=new Map()
 for(const t of expected){
  if(!t?.net||!t.primitiveId||ids.has(t.primitiveId)||t.locked!==false||!t.startId||!t.endId||t.startId===t.endId)return false
  ids.add(t.primitiveId)
  for(const [id,p] of [[t.startId,t.start],[t.endId,t.end]]){
   if(!Number.isFinite(p?.x)||!Number.isFinite(p.y)||(pads.has(id)&&!same(pads.get(id),[t.net,p])))return false
   pads.set(id,[t.net,p])
  }
 }
 const order=a=>a.toSorted((s,t)=>s.primitiveId<t.primitiveId?-1:s.primitiveId>t.primitiveId?1:0)
 return rats.every(t=>t?.primitiveId)&&same(order(expected),order(rats))
}
export function isolateOpenArray(original,saved,raw,expected){
 check(sameOpenArray(raw?.value?.before?.ratlines,expected)&&sameOpenArray(raw?.value?.after?.ratlines,expected),
   '阵列对照组的飞线发生变化')
 return isolate(original,saved,raw,true,true,true,expected.length)
}
export function isolateOpenByte(original,saved,raw,expected,byGroup){
  check(sameInnerControl(raw?.value?.before?.ratlines,expected,byGroup)&&sameInnerControl(raw?.value?.after?.ratlines,expected,byGroup),
    '未布对照组的飞线发生变化');
  return isolate(original,saved,raw,true,true,true,expected.length);
}
export function isolatePours(original,saved,raw,preserveUnused=false,restoreCopyTitle=false,allowSymbolUpgrade=false){
  return isolate(original,saved,raw,preserveUnused,restoreCopyTitle,allowSymbolUpgrade,0);
}
function isolate(original,saved,raw,preserveUnused,restoreCopyTitle,allowSymbolUpgrade,openCount){
  const a=index(original),b=index(saved),v=raw?.value;
  check(a.pcb===b.pcb&&raw?.ok===true&&v?.action==='repour-copy'&&v.target?.documentType===3&&
    'PCB/'+v.target.uuid===a.pcb&&v.pours?.outlines===a.outlines.size&&v.pours.rebuilt===a.outlines.size&&
    v.before?.active==='active'&&v.after?.active==='active'&&v.after?.ratlines?.length===openCount,'重铺证据不完整或仍有飞线');
  const preservedSelectors=[],seen=new Set();
  let restoredTitle=false;
  const restored=new Set();
  if(preserveUnused===true){
    // The host may prune complete embedded library documents when saving.
    // Never accept a partial removal or the loss of a referenced definition.
    const retained=new Set(Array.from(b.items.values(),r=>r.doc));
    for(const {doc,h} of a.items.values())if(h.type==='DOCHEAD'&&!retained.has(doc)){
      check(/^(SYMBOL|FOOTPRINT|DEVICE)\/(?:[a-f0-9]{16}_)?(?:[a-f0-9]{16}|[a-f0-9]{32})$/.test(doc),
        '未知文档被移除 '+doc);
      restored.add(doc);
    }
    if(restored.size){
      const refs=Array.from(a.items.values(),r=>restored.has(r.doc)?'':a.rows[r.i]).join('\n')+'\n'+saved;
      const decoded=refs.replace(/\\u([A-Fa-f0-9]{4})/g,(_,v)=>String.fromCharCode(parseInt(v,16))).toLowerCase();
      for(const doc of restored){
        const id=doc.split('/')[1].split('_').at(-1);
        check(!decoded.includes(id),'被移除的库文档仍有引用 '+doc);
      }
    }
  }
  let skippedDisplay=0,changed=0,mirrored=0,glyphs=0,skippedFontUser=false;
  const newFont=allowSymbolUpgrade===true&&![...a.items.values()].some(t=>t.doc==='FONT/FONT');
  for(const key of new Set([...a.items.keys(),...b.items.keys()])){
    const old=a.items.get(key),now=b.items.get(key),{h,doc}=old??now;
    if(old&&!now&&restored.has(doc))continue;
    if(!old&&newFont&&doc==='FONT/FONT'){
      const font=JSON.parse(now.v);
      if(h.type==='DOCHEAD'&&font.docType==='FONT'&&font.uuid==='FONT')continue;
      check(h.type==='FONT'&&Array.isArray(JSON.parse(h.id))&&same(Object.keys(font).sort(),['height','path','width'])&&
        Number.isFinite(font.width)&&Number.isFinite(font.height)&&Array.isArray(font.path),'额外字体缓存异常');
      glyphs++;continue;
    }
    if(!old&&doc===a.pcb&&h.type==='PRIMITIVE'&&now.v){
      check(Object.keys(JSON.parse(now.v)).every(k=>['display','color'].includes(k)),'出现未知显示设置');
      skippedDisplay++;continue;
    }
    check(old&&now&&same(without(old.h,['ticket']),without(now.h,['ticket'])),'记录缺失或标识变化');
    if(doc===a.pcb&&h.type==='POURED'&&old.v){
      const id=JSON.parse(h.id);
      if(id.length===2&&id[0]==='POURED'&&a.outlines.has(id[1])){
        const q=JSON.parse(now.v),p=JSON.parse(old.v);
        check(!seen.has(id[1])&&Array.isArray(q.pourFill)&&same(without(q,['pourFill']),without(p,['pourFill'])),'铺铜归属或内容不符');
        seen.add(id[1]);
        if(old.v!==now.v){
          // A final record can have no pipe terminator. Adding a pipe at
          // EOF can make the editor drop that entire layer on the next open.
          const s=a.rows[old.i],payload=old.v.trim(),at=s.indexOf(payload,old.n+2);
          check(at>=old.n+2,'无法保留原铺铜记录分隔符');
          a.rows[old.i]=s.slice(0,at)+now.v.trim()+s.slice(at+payload.length);
          changed++;
        }
        continue;
      }
    }
    if(old.v===now.v)continue;
    // Saving a second time may append an editor identity to the FONT
    // header. Never copy it to the output or accept changes to glyphs.
    if(allowSymbolUpgrade===true&&doc==='FONT/FONT'&&h.type==='DOCHEAD'){
      const header=JSON.parse(old.v),after=JSON.parse(now.v),user=after.user;
      check(!Object.hasOwn(header,'user')&&user&&same(Object.keys(user).sort(),['nickname','username','uuid'])&&
        typeof user.uuid==='string'&&/^[a-f0-9]{32}$/i.test(user.uuid)&&
        [user.username,user.nickname].every(s=>typeof s==='string'&&s.trim()&&s.length<=128)&&
        same(header,without(after,['user'])),'字体文档属性变化');
      skippedFontUser=true;continue;
    }
    if(allowSymbolUpgrade===true&&doc.startsWith('SYMBOL/')&&old.v&&now.v&&
      mirroredSymbol(h.type,JSON.parse(old.v),JSON.parse(now.v))){mirrored++;continue}
    if(restoreCopyTitle===true&&doc===a.pcb&&h.type==='META'&&h.id==='META'&&old.v&&now.v){
      // The isolated desktop file is always PCB.epcb2. Some versions adopt
      // its basename on save. Never transfer that name into the output.
      const meta=JSON.parse(old.v),after=JSON.parse(now.v);
      check(typeof meta.title==='string'&&meta.title&&after.title==='PCB'&&
        same({...meta,title:'PCB'},after),'重铺副本有文件名以外的元数据变更');
      restoredTitle=meta.title!==after.title;continue;
    }
    if(doc===a.pcb&&h.type==='DOCHEAD'){
      const meta=['client','version','updateTime'];
      check(same(without(JSON.parse(old.v),meta),without(JSON.parse(now.v),meta)),'文档属性变化');continue;
    }
    if(doc===a.pcb&&h.type==='RULE_SELECTOR'&&old.v&&!now.v){
      const [kind,ref]=JSON.parse(h.id),rule=JSON.parse(old.v);
      check(kind==='RULE_SELECTOR'&&ref?.[0]==='DIFF_PAIR'&&typeof ref[1]==='string'&&!a.groups.has(ref[1])&&
        same(without(rule,['ruleOrder']),{ruleKeyValue:{},copperValue:{},innerPlaneValue:{}}),'有效规则选择器变化');
      preservedSelectors.push(ref[1]);continue;
    }
    check(old.v&&now.v&&same(JSON.parse(old.v),JSON.parse(now.v)),'存在其他内容变化 '+key);
  }
  check(seen.size===a.outlines.size,'未覆盖全部有效铺铜轮廓');
  const candidate=a.rows.join('\n');
  return {candidate,report:{status:'HOLD',source:sha(original),saved:sha(saved),candidateSha256:sha(candidate),
    ...(restoredTitle?{restoredTitle}:{}),...(restored.size?{preservedLibraryDocs:[...restored]}:{}),
    ...(skippedFontUser?{skippedFontUser}:{}),
    ...(mirrored||glyphs?{mirrored,glyphs}:{}),
    outlines:seen.size,changed,skippedDisplay,preservedSelectors,warning:'只提取了重铺后的 POURED 数据。须在新副本中复查飞线、原生 DRC 和格式。'}};
}
