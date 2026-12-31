// Native, offline EasyEDA Pro copper preflight. All geometry is in mil.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {collectFeatures,hit,separation,padRadius} from './features.mjs';
import {copperArc,trackDistance} from './arcs.mjs';
import {routingGuards} from './guards.mjs';

export const sha = text => createHash('sha256').update(text).digest('hex');
const epsilon = 1e-7;
const copper = new Set(['TOP', 'BOTTOM', 'SIGNAL', 'PLANE', 'INTERNAL']);
const finite = Number.isFinite;
const positive = n => finite(n) && n > 0;
const insist = (condition, message) => { if (!condition) throw Error(message); };
const allowed = (obj, keys) => {
  insist(obj && typeof obj === 'object' && !Array.isArray(obj), '需要 JSON 对象');
  for (const key of Object.keys(obj)) insist(keys.includes(key), '未知字段 ' + key);
};

export function validateRules(rules) {
  allowed(rules, ['clearanceMil','maxGapMil','minWidthMil','minRingMil','maxRepairViaMil','protectNets','matchGroups','returnVia','edgeMarginMil','keepoutMarginMil','checkNets','expectedPads']);
  if('expectedPads' in rules){
    const map=rules.expectedPads;
    insist(map&&typeof map==='object'&&!Array.isArray(map)&&Object.keys(map).length>0&&
      Object.entries(map).every(([pin,net])=>pin.trim()&&typeof net==='string'&&net.trim()),'expectedPads 需要位号引脚到预期网络的映射');
  }
  if('maxRepairViaMil' in rules)insist(positive(rules.maxRepairViaMil)&&positive(rules.minRingMil),'修改过孔需要明确的环宽及最大盘径');
  for (const key of ['clearanceMil','maxGapMil','minRingMil','edgeMarginMil','keepoutMarginMil']) {
    if (key in rules) insist(finite(rules[key]) && rules[key] >= 0, key + ' 必须为非负数');
  }
  const {minWidthMil:widths={}}=rules;
  insist(widths && typeof widths === 'object' && !Array.isArray(widths), 'minWidthMil 需要按网络给出');
  for (const [net,n] of Object.entries(widths)) insist(net.trim() && positive(n), '线宽规则无效');
  const {protectNets=[],matchGroups=[],returnVia=[]}=rules;
  const names=a=>Array.isArray(a)&&a.every(x=>typeof x==='string'&&x.trim())&&new Set(a).size===a.length;
  insist(names(protectNets),'protectNets 必须是网络名称数组');
  insist(rules.checkNets===undefined||names(rules.checkNets),'checkNets 必须是网络名称数组');
  insist(Array.isArray(matchGroups)&&Array.isArray(returnVia),'高速约束必须为数组');
  const protectedSet=new Set(protectNets);
  for(const g of matchGroups){
    allowed(g,['nets','maxSkewMil']);
    insist(names(g.nets)&&g.nets.length>=2&&finite(g.maxSkewMil)&&g.maxSkewMil>=0,'等长组参数无效');
    g.nets.forEach(n=>protectedSet.add(n));
  }
  for(const g of returnVia){
    allowed(g,['nets','reference','maxDistanceMil']);
    insist(names(g.nets)&&g.nets.length&&names([g.reference,...g.nets])&&positive(g.maxDistanceMil),'回流孔参数无效');
    for(const n of [g.reference,...g.nets])protectedSet.add(n);
  }
  return {clearanceMil:0,maxGapMil:0,minRingMil:0,minWidthMil:{},edgeMarginMil:0,keepoutMarginMil:0,...rules,matchGroups,returnVia,protectNets:[...protectedSet]};
}

export function parseBoard(text) {
  insist(!text.includes('\uFFFD'), '文件解码异常，请使用 UTF-8');
  const rows = text.split('\n');
  const docs=[];
  let section;
  const items = new Map(), layers = new Map(), nets = new Map(), inventory = {};
  const physical=[],layerUse=new Map();
  const lockedLayers=new Set(), specialNets=new Set(), allLayers=new Set(),pairs=[],lengthGroups=[];
  let active=false, uuid, version, deleted=0,routeIndex;
  for (const [index,raw] of rows.entries()) {
    const line = raw.trim();
    if (!line) continue;
    const sep = line.indexOf('||');
    insist(sep>0,'不是支持的 .epcb2 行记录，第 '+(index+1)+' 行');
    const head = JSON.parse(line.slice(0,sep));
    const payload = line.slice(sep+2).replace(/\|$/, '');
    if (head.type === 'DOCHEAD') {
      const doc=JSON.parse(payload);
      section=null;
      if(['FOOTPRINT','PCB'].includes(doc.docType)){
        section={type:doc.docType,uuid:doc.uuid,records:[]};
        docs.push(section);
      }
      active=doc.docType==='PCB';
      if (active) {
        insist(!uuid && typeof doc.uuid==='string' && doc.uuid, '每次只接受一个带 UUID 的 PCB 文档');
        uuid=doc.uuid; version=doc.editVersion;
      }
      continue;
    }
    if(section&&payload&&(['COMPONENT','PAD','PAD_NET','FOOTPRINT_NET','REGION','ATTR','POLY','ARC','FILL'].includes(head.type)||
       (!active&&['VIA','LINE','CANVAS'].includes(head.type)))){
      section.records.push({type:head.type,id:head.id,v:JSON.parse(payload)});
    }
    if (!active) continue;
    routeIndex=index;
    if (!payload) { deleted++; continue; }
    const type=head.type;
    insist(typeof type==='string' && /^[A-Z0-9_]+$/.test(type), '异常记录类型');
    inventory[type]=(inventory[type]||0)+1;
    if(type==='LAYER_PHYS'){
      // IDs and z positions belong to the PCB, never to an embedded footprint.
      let key;
      try{key=JSON.parse(head.id)}catch{}
      const id=Array.isArray(key)&&key.length===2&&key[0]===type?key[1]:undefined;
      const {thickness,zIndex}=JSON.parse(payload);
      physical.push({id,zIndex,thickness});
      continue;
    }
    if (!['LINE','VIA','LAYER','NET','DIFFERENTIAL_PAIR','EQL_NET_GRP'].includes(type)) continue;
    const value=JSON.parse(payload);
    if(type==='DIFFERENTIAL_PAIR'||type==='EQL_NET_GRP'){
      const names=type==='DIFFERENTIAL_PAIR'?[value.positiveNet,value.negativeNet]:value.nets;
      insist(Array.isArray(names)&&names.every(n=>typeof n==='string'),'无法解析差分或等长组');
      if(type==='DIFFERENTIAL_PAIR'){
        let key;
        try{key=JSON.parse(head.id);}catch{}
        const valid=Array.isArray(key)&&[2,3].includes(key.length)&&key[0]===type&&
          key.slice(1).every(s=>typeof s==='string'&&s.trim());
        if(names.some(Boolean))pairs.push({name:valid?key[1]:null,group:valid?key[2]:undefined,
          positive:names[0],negative:names[1],id:head.id});
      }else lengthGroups.push({id:head.id,nets:names});
      for(const n of names)if(n)specialNets.add(n);
    } else if(type==='LAYER') {
      const key=head.id?.startsWith('[')?JSON.parse(head.id):null;
      const id=value.layerId??key?.[1];
      insist(Number.isInteger(id)&&(!key||(key[0]==='LAYER'&&key[1]===id))&&!allLayers.has(id),'图层编号缺失、冲突或重复');
      allLayers.add(id);
      layerUse.set(id,value.use);
      if(value.locked)lockedLayers.add(id);
      if (value.use !== false) layers.set(id,value.layerType);
    } else if (type==='NET') {
      const key=JSON.parse(head.id);
      insist(Array.isArray(key) && key[0]==='NET' && typeof key[1]==='string' && !nets.has(key[1]),'网络定义异常');
      nets.set(key[1],value);
      if(value.differentialName||value.equalLengthGroupName)specialNets.add(key[1]);
    } else {
      insist(typeof head.id==='string' && head.id && !items.has(head.id),'铜对象 ID 缺失或重复');
      items.set(head.id,{id:head.id,type,value,index});
    }
  }
  insist(uuid && layers.size,'未找到有效 PCB 文档和图层');
  const shapes=[], ignored=[];
  for (const o of items.values()) {
    const v=o.value, via=o.type==='VIA';
    if(!via && !copper.has(layers.get(v.layerId))) {ignored.push(o.id);continue;}
    if(via && (v.viaType!=='NORMAL' || v.unusedInnerLayers?.length || v.ruleName)) {ignored.push(o.id);continue;}
    const a=via?[v.centerX,v.centerY]:[v.startX,v.startY];
    const b=via?a:[v.endX,v.endY];
    const w=via?v.viaDiameter:v.width;
    insist([...a,...b].every(finite) && positive(w) && (!via || positive(v.holeDiameter)), '几何无效 '+o.id);
    const r=w/2;
    shapes.push(Object.assign(o,{a,b,r,via,layer:via?null:v.layerId,net:v.netName||'',
      left:Math.min(a[0],b[0])-r,right:Math.max(a[0],b[0])+r,
      low:Math.min(a[1],b[1])-r,high:Math.max(a[1],b[1])+r}));
  }
  const {features,unsupported}=collectFeatures(docs,layers);
  // Keep curved copper out of the editable LINE/VIA index. Preserve the
  // existing unsupported inventory for commands that cannot rewrite arcs.
  const arcs=[],arcIds=new Set(),unsupportedArcNets=new Set();
  for(const {type,id,v} of docs.find(d=>d.type==='PCB').records){
    if(type!=='ARC'||!copper.has(layers.get(v.layerId)))continue;
    insist(typeof id==='string'&&id&&!items.has(id)&&!arcIds.has(id),'重复圆弧 ID');
    arcIds.add(id);specialNets.add(v.netName);
    if(!unsupported.some(u=>u.id===id))unsupported.push({id,reason:'内部信号层圆弧须单独复核'});
    try{arcs.push(copperArc(id,v));}
    catch(e){unsupportedArcNets.add(v.netName);unsupported.find(u=>u.id===id).reason=e.message;}
  }
  insist(shapes.length||features.filter(f=>f.kind==='PAD').length>=2,'没有支持的活跃铜对象或可布线焊盘');
  ignored.push(...unsupported.map(u=>u.id));
  return {rows,items,shapes,arcs,unsupportedArcNets,nets,uuid,version,inventory,layers,physical,layerUse,ignored,lockedLayers,specialNets,pairs,lengthGroups,deleted,digest:sha(text),features,unsupported,routeIndex,
    ...routingGuards(docs,layers,unsupported)};
}

export function protectedRoute(board,shape,rules){
  return !shape.net||!board.nets.has(shape.net)||board.specialNets.has(shape.net)||
    rules.protectNets.includes(shape.net)||board.lockedLayers.has(shape.layer)||
    (shape.via&&[...board.lockedLayers].some(n=>copper.has(board.layers.get(n))));
}

const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const dist=(a,b)=>Math.hypot(...sub(a,b));
function pointDist(p,a,b){
  const v=sub(b,a), len=dot(v,v);
  const t=len?Math.max(0,Math.min(1,dot(sub(p,a),v)/len)):0;
  return Math.hypot(p[0]-a[0]-t*v[0],p[1]-a[1]-t*v[1]);
}
// Minimum distance for two closed segments. A through via is a zero-length segment.
export function lineDistance(a,b,c,d){
  const ab=sub(b,a),cd=sub(d,c);
  if(cross(ab,sub(c,a))*cross(ab,sub(d,a))<0 && cross(cd,sub(a,c))*cross(cd,sub(b,c))<0) return 0;
  return Math.min(pointDist(a,c,d),pointDist(b,c,d),pointDist(c,a,b),pointDist(d,a,b));
}
function gapPair(x,y,limit){
  if(x.type==='ARC'||y.type==='ARC')return;
  if(!limit || x.via || y.via || x.layer!==y.layer || !x.net || x.net!==y.net ||
      x.r!==y.r || dist(x.a,x.b)===0 || dist(y.a,y.b)===0) return;
  for(const axis of [0,1]){
    const other=1-axis;
    if(![x.b,y.a,y.b].every(p=>p[other]===x.a[other]))continue;
    const ending=o=>o.a[axis]>o.b[axis]?'a':'b';
    const start=o=>ending(o)==='a'?'b':'a';
    const [l,r]=x[start(x)][axis]<y[start(y)][axis]?[x,y]:[y,x];
    const p=l[ending(l)],q=r[start(r)],gap=q[axis]-p[axis];
    if(gap>epsilon && gap<=limit) return {l,r,p,q,gap,endpoint:ending(l)};
  }
}
function blocked(board,g,rules){
  const {l,r,p,q}=g;
  if(protectedRoute(board,l,rules))return '缺少网络声明、受保护网络或锁定层';
  if([l,r].some(t=>t.value.locked!==false || t.value.groupId || t.value.partitionId))return '锁定、分组或分区对象';
  if(board.ignored.length)return '存在未解析的线或过孔';
  for(const f of board.features){
    if(hit({...l,a:p,b:q},f,rules,lineDistance,true)!==undefined)return '断口附近有焊盘或边界 '+f.id;
  }
  for(const z of board.shapes){
    if(z===l || z===r || (!z.via && z.layer!==l.layer))continue;
    const d=lineDistance(p,q,z.a,z.b)-z.r-l.r;
    if(d<=epsilon || d+epsilon<rules.clearanceMil)return '断口附近已有铜 '+z.id;
  }
  return null;
}
// Union same-net primitives using actual layer overlap. A through pad can tie
// separate layers. This model excludes plane/pour connections.
export function topology(board,net){
  const tracks=board.shapes.filter(s=>s.net===net).concat((board.arcs??[]).filter(s=>s.net===net));
  const pads=board.features.filter(f=>f.net===net);
  const parent=new Map([...tracks,...pads].map(s=>[s,s]));
  function root(s){
    while(parent.get(s)!==s){
      parent.set(s,parent.get(parent.get(s)));
      s=parent.get(s);
    }
    return s;
  }
  const join=(a,b)=>parent.set(root(a),root(b));
  const ends=[];
  for(const s of tracks){
    const neighbors=tracks.filter(t=>t!==s&&(t.via||s.via||t.layer===s.layer)&&
      trackDistance(s,t,lineDistance)<=s.r+t.r+epsilon);
    const attached=pads.filter(f=>(s.via||f.layer===null||s.layer===f.layer)&&separation(s,f,lineDistance)<=epsilon);
    for(const t of [...neighbors,...attached])join(s,t);
    if(!s.via)for(const end of ['a','b']){
      const p=s[end];
      const endpoint={a:p,b:p,r:s.r};
      if(neighbors.some(t=>trackDistance(endpoint,t,lineDistance)<=s.r+t.r+epsilon))continue;
      if(attached.some(f=>separation(endpoint,f,lineDistance)<=epsilon))continue;
      ends.push([s.id,end]);
    }
  }
  return {ends,tracks,pads,parts:new Set([...parent.keys()].map(root)).size,
    connected:(a,b)=>parent.has(a)&&parent.has(b)&&root(a)===root(b)};
}

// Use a separately approved pin map. Do not infer design intent from nearby copper.
export function padConflicts(board,rules){
  if(!rules.expectedPads)return [];
  const byLabel=new Map(),out=[];
  for(const f of board.features)if(f.kind==='PAD'){
    const key=String(f.label);
    if(!byLabel.has(key))byLabel.set(key,[]);
    byLabel.get(key).push(f);
  }
  for(const [label,net] of Object.entries(rules.expectedPads)){
    const pads=byLabel.get(label)||[],f=pads.length===1?pads[0]:undefined;
    if(f?.net===net&&board.nets.has(net))continue;
    out.push({kind:'PIN_NET',net,label,id:f?.id,atMil:f?.center,layer:f?.layer,otherNet:f?.net,
      reason:!pads.length?'找不到焊盘':!f?'焊盘标识重复':!board.nets.has(net)?'工程未声明预期网络':'焊盘网络与预期不符'});
  }
  return out;
}

export function audit(board,input={}){
  const rules=validateRules(input), issues=[], shapes=[...board.shapes,...(board.arcs??[])].sort((a,b)=>a.left-b.left);
  issues.push(...padConflicts(board,rules));
  const add=(kind,x,detail)=>issues.push({kind,net:x.net,layer:x.layer,id:x.id,atMil:x.a,...detail});
  const range=Math.max(rules.clearanceMil,rules.maxGapMil);
  for(let i=0;i<shapes.length;i++){
    const x=shapes[i], width=rules.minWidthMil[x.net];
    for(const f of board.features){
      const gap=hit(x,f,rules,lineDistance);
      if(gap===undefined)continue;
      const kind=f.kind==='OUTLINE'?'BOARD_EDGE':f.kind==='KEEP_OUT'?(gap<=epsilon?'KEEP_OUT':'KEEP_OUT_MARGIN'):gap<=epsilon?'PAD_CONTACT':'PAD_CLEARANCE';
      add(kind,x,{otherId:f.id,otherNet:f.net,label:f.label,otherAtMil:f.center??f.a,edgeGapMil:+gap.toFixed(6)});
    }
    if(x.via){
      const ring=x.r-x.value.holeDiameter/2;
      if(ring<=0 || ring+epsilon<rules.minRingMil){
        const target=ringTarget(x,rules);
        add('VIA_RING',x,{ringMil:ring,minRingMil:rules.minRingMil,
          ...(target?{targetDiameterMil:target,...newPadContact(board,x,target)}:{})});
      }
    }else{
      if(dist(x.a,x.b)<epsilon)add('ZERO_LENGTH',x,{});
      if(positive(width)&&x.r*2+epsilon<width)add('THIN',x,{actualMil:x.r*2,minMil:width});
    }
    for(let j=i+1;j<shapes.length;j++){
      const y=shapes[j];
      if(y.left>x.right+range+epsilon)break;
      if(y.low>x.high+range+epsilon||x.low>y.high+range+epsilon||(!x.via&&!y.via&&x.layer!==y.layer))continue;
      if(x.net && x.net===y.net){
        const g=gapPair(x,y,rules.maxGapMil);
        if(g && g.gap>2*x.r+epsilon&&!shapes.some(z=>z.layer===x.layer&&z.net===x.net&&
          trackDistance({a:g.p,b:g.p},z,lineDistance)<epsilon&&trackDistance({a:g.q,b:g.q},z,lineDistance)<epsilon))add('GAP_HINT',g.l,{otherId:g.r.id,atMil:g.p,toMil:g.q,
          centerGapMil:g.gap,blocked:blocked(board,g,rules)});
        continue;
      }
      const d=trackDistance(x,y,lineDistance)-x.r-y.r;
      if(d<=epsilon||d+epsilon<rules.clearanceMil)
        add(!x.net||!y.net?'UNKNOWN_NET':d<=epsilon?'CONTACT':'CLEARANCE',x,
         {otherId:y.id,otherNet:y.net,layer:x.layer??y.layer,edgeGapMil:+d.toFixed(7),otherAtMil:y.a});
    }
  }
  const measurements=[],connectivity=[];
  for(const net of rules.checkNets??[]){
    const {parts,ends,tracks,pads}=topology(board,net);
    connectivity.push({net,parts,ends,pads:pads.length});
    if(!tracks.length){
      const anchors=pads.filter(f=>f.kind==='PAD');
      if(anchors.length>=2)issues.push({kind:'UNROUTED',net,id:anchors[0].id,atMil:anchors[0].center,
        parts,labels:anchors.map(p=>p.label),padIds:anchors.map(p=>p.id)});
      else issues.push({kind:'NO_TRACE_DATA',net});
      continue;
    }
    if(parts<=1)continue;
    const [a,b]=ends.map(([id,end])=>({s:board.items.get(id)??tracks.find(s=>s.id===id),end}));
    const first=a?.s??tracks[0];
    add('OPEN_HINT',first,{atMil:a?first[a.end]:first.a,otherId:b?.s.id,toMil:b?.s[b.end],parts,
      ends,net,reason:'有分离的铜对象，须复核铺铜、飞线和原理图'});
  }
  for(const g of rules.matchGroups){
    const traces=g.nets.map(net=>shapes.filter(s=>s.net===net&&!s.via));
    const lengths=traces.map(a=>a.reduce((sum,s)=>sum+(s.arcLength??dist(s.a,s.b)),0));
    const skew=Math.max(...lengths)-Math.min(...lengths);
    const missing=g.nets.filter((_,i)=>!traces[i].length);
    const result={nets:g.nets,traceMil:lengths,skewMil:missing.length?null:skew,maxSkewMil:g.maxSkewMil,missing};
    measurements.push(result);
    if(missing.length)issues.push({kind:'NO_TRACE_DATA',net:missing[0],...result});
    else if(skew>g.maxSkewMil+epsilon)add('LENGTH_HINT',traces[lengths.indexOf(Math.max(...lengths))][0],result);
  }
  for(const g of rules.returnVia){
    const refs=shapes.filter(s=>s.via&&s.net===g.reference);
    for(const net of g.nets){
      const members=shapes.filter(s=>s.net===net);
      if(!members.length)issues.push({kind:'NO_TRACE_DATA',net});
      for(const x of members.filter(s=>s.via)){
        let nearest=null,d=Infinity;
        for(const y of refs){
          const gap=dist(x.a,y.a);
          if(gap<d){nearest=y;d=gap;}
        }
        if(d>g.maxDistanceMil+epsilon)add('RETURN_VIA_HINT',x,{reference:g.reference,nearestId:nearest?.id??null,
          distanceMil:nearest?d:null,maxDistanceMil:g.maxDistanceMil});
      }
    }
  }
  const counts={};for(const x of issues)counts[x.kind]=(counts[x.kind]||0)+1;
  return {uuid:board.uuid,version:board.version,sha256:board.digest,lines:shapes.filter(x=>x.type==='LINE').length,arcs:board.arcs?.length??0,
    vias:shapes.filter(x=>x.via).length,ignored:board.ignored,emptyRecords:board.deleted,counts,issues,
    features:board.features.reduce((m,f)=>{m[f.kind]=(m[f.kind]??0)+1;return m;},{}),unsupported:board.unsupported,
    routingGuards:board.guards?.length??0,guardFailures:board.guardFailures??[],
    connectivity,measurements,status:'OFFLINE_ONLY',warning:'线长包含直线、可识别的两点圆弧和分支，不含焊盘和换层延迟。孔距不能证明回流连续。仅检查支持的焊盘、区域和板框，未检查覆铜、完整连通性及高速性能。HINT 仅为几何疑点。'};
}

function writeRecord(board,x,fields){
  const row=board.rows[x.index], sep=row.indexOf('||')+2;
  const suffix=row.match(/\|?\s*$/)[0];
  // Only replace numeric tokens at top level in a simple native LINE or VIA.
  const body=row.slice(sep,row.length-suffix.length);
  const wanted={...x.value,...fields};
  let edited=body;
  for(const [field,n] of Object.entries(fields)){
    const token=new RegExp('("'+field+'"\\s*:\\s*)-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?','g');
    insist([...edited.matchAll(token)].length===1,'字段缺失或重复');
    edited=edited.replace(token,(_,prefix)=>prefix+String(n));
  }
  insist(isDeepStrictEqual(wanted,JSON.parse(edited)),'写回校验失败');
  const rows=board.rows.slice();rows[x.index]=row.slice(0,sep)+edited+suffix;
  return rows.join('\n');
}

function ringTarget(x,rules){
  if(!x.via||!rules.maxRepairViaMil||x.r*2<=x.value.holeDiameter)return;
  const target=Number((x.value.holeDiameter+2*rules.minRingMil).toFixed(7));
  if(target<=rules.maxRepairViaMil&&target>2*x.r+epsilon)return target;
}

function newPadContact(board,x,diameter){
  const trial={...x,r:diameter/2};
  for(const f of board.features){
    if(f.net!==x.net)continue;
    const before=separation(x,f,lineDistance),after=separation(trial,f,lineDistance);
    if(before>epsilon&&after<=epsilon)return {blockingPad:f.label||f.id,
      beforeMil:+before.toFixed(6),afterMil:+after.toFixed(6)};
  }
}

export function propose(text,input,request){
  const rules=validateRules(input),board=parseBoard(text);
  allowed(request,['sha256','id','kind','otherId']);
  insist(request.sha256===board.digest,'工程指纹不匹配，请重新扫描');
  insist(positive(rules.clearanceMil),'创建候选必须给出正数 clearanceMil');
  const before=audit(board,rules);
  insist(!before.counts.PIN_NET,'请先核对引脚与预期网络');
  const f=before.issues.find(x=>x.id===request.id && x.kind===request.kind && x.otherId===request.otherId);
  insist(f && ['THIN','GAP_HINT','VIA_RING'].includes(f.kind),'没有匹配的线宽、孔环或断口疑点');
  const x=board.items.get(f.id);
  insist(x,'圆弧等只读对象不能自动修改');
  const v=x.value;
  insist(!protectedRoute(board,x,rules),'受保护网络、锁定层或未声明网络');
  insist(v.locked===false && !v.groupId && !v.partitionId && !board.ignored.length,'锁定、分组、分区或未解析对象');
  insist(x.via||dist(x.a,x.b)>epsilon,'零长线不可自动修改');
  let edits;
  if(f.kind==='VIA_RING'){
    const viaDiameter=ringTarget(x,rules);
    insist(viaDiameter,'孔环不可修复，须明确 maxRepairViaMil 且不可超出盘径上限');
    insist(!f.blockingPad,'扩大后会接触同网焊盘 '+f.blockingPad);
    edits={viaDiameter};
  }else if(f.kind==='THIN'){
    edits={width:f.minMil};
  }else{
    insist(!f.blocked,'不能修补：'+f.blocked);
    const g=gapPair(x,board.items.get(f.otherId),rules.maxGapMil);
    const key=g.endpoint==='a'?'start':'end';
    edits={[key+'X']:g.q[0],[key+'Y']:g.q[1]};
  }
  const candidate=writeRecord(board,x,edits);
  const after=audit(parseBoard(candidate),rules);
  const related=after.issues.filter(t=>t.id===x.id||t.otherId===x.id);
  insist(!related.some(t=>['CONTACT','CLEARANCE','UNKNOWN_NET','ZERO_LENGTH','KEEP_OUT','KEEP_OUT_MARGIN','BOARD_EDGE','PAD_CONTACT','PAD_CLEARANCE'].includes(t.kind)),'目标走线仍有接触或间距风险');
  insist(!related.some(t=>t.kind===f.kind && t.id===f.id && t.otherId===f.otherId),'修改后原疑点未消失');
  return {candidate,report:{status:'NEEDS_NATIVE_REVIEW',id:x.id,net:x.net,
    old:Object.fromEntries(Object.keys(edits).map(k=>[k,v[k]])),edits,
    before:before.counts,after:after.counts,source:board.digest,sha256:after.sha256,warning:after.warning}};
}

// Post-generation gate: the caller explicitly scopes edits to selected nets.
// No implicit permission for deleted / renamed / locked routes or substrate changes.
export function compare(baseText,variantText,input,netList) {
  const rules=validateRules(input);
  insist(positive(rules.clearanceMil),'需要正数 clearanceMil');
  insist(Array.isArray(netList)&&netList.length&&netList.every(n=>typeof n==='string'&&n.trim()),'未指定允许编辑的网络');
  const old=parseBoard(baseText), next=parseBoard(variantText);
  const before=audit(old,rules), after=audit(next,rules), reasons=[],changed=[];
  const fixed=b=>{
    const routes=new Set([...b.items.values()].map(x=>x.index));
    return b.rows.filter((_,i)=>!routes.has(i));
  };
  if(!isDeepStrictEqual(fixed(old),fixed(next)))reasons.push('非走线记录变化，须检查器件、网络、规则或覆铜');
  if(old.ignored.length || next.ignored.length)reasons.push('存在未解析对象');
  for(const id of new Set([...old.items.keys(),...next.items.keys()])){
    const x=old.items.get(id),y=next.items.get(id);
    if(x&&y&&old.rows[x.index]===next.rows[y.index])continue;
    changed.push(id);
    if(!y){reasons.push('移除已有铜 '+id);continue;}
    const meta=old.nets.get(y.net);
    if(!netList.includes(y.net)||!meta||protectedRoute(old,y,rules)||
      [x,y].some(s=>s&&(s.value.locked!==false||s.value.groupId||s.value.partitionId))||
      (x&&(x.type!==y.type||x.net!==y.net||x.layer!==y.layer)))reasons.push('越界修改 '+id);
    if(meta?.differentialName||meta?.equalLengthGroupName)reasons.push('差分或等长需专门验证 '+id);
    if(x&&y.via){
      const target=ringTarget(x,rules);
      if(!target||newPadContact(old,x,target)||!isDeepStrictEqual({...x.value,viaDiameter:target},y.value)||
        old.rows[x.index].split('||')[0]!==next.rows[y.index].split('||')[0])reasons.push('已有过孔变化 '+id);
    }
    if(x&&!y.via&&x.r>y.r)reasons.push('已有走线缩窄 '+id);
  }
  // New through vias must join copper at their exact centre on distinct layers.
  // Do not waive dangling endpoints just because they are near a via.
  const junctions=new Set();
  for(const id of changed){
    const via=next.items.get(id);
    if(!via?.via||old.items.has(id))continue;
    const joined=new Set();
    for(const s of next.shapes){
      if(s.via||s.net!==via.net||(!isDeepStrictEqual(s.a,via.a)&&!isDeepStrictEqual(s.b,via.a)))continue;
      joined.add(s.layer);
    }
    if(joined.size<2)reasons.push('新增过孔未连接两个不同铜层 '+id);
    else for(const layer of joined)junctions.add(JSON.stringify([via.net,layer,...via.a]));
  }
  function terminals(board) {
    const counts=new Map();
    for(const s of board.shapes){
      if(s.via||!netList.includes(s.net))continue;
      for(const p of [s.a,s.b]){
        const key=JSON.stringify([s.net,s.layer,...p]);
        counts.set(key,(counts.get(key)||0)+1);
      }
    }
    return new Set([...counts].filter(([,n])=>n===1).map(([k])=>k));
  }
  const prior=terminals(old);
  for(const via of old.shapes){
    if(!via.via||!netList.includes(via.net)||!isDeepStrictEqual(via.value,next.items.get(via.id)?.value))continue;
    const inPad=old.features.some(p=>p.kind==='PAD'&&p.mapped&&p.net===via.net&&
      separation({...via,r:0},p,lineDistance)<=epsilon);
    const used=new Set(old.shapes.filter(s=>!s.via&&s.net===via.net&&
      (dist(s.a,via.a)<=epsilon||dist(s.b,via.a)<=epsilon)&&
      old.rows[s.index]===next.rows[next.items.get(s.id)?.index]).map(s=>s.layer));
    const usable=used.size===1&&via.value.locked===false&&!via.value.groupId&&!via.value.partitionId&&
      !protectedRoute(old,via,rules);
    for(const [layer,type] of next.layers)if(copper.has(type)&&(inPad||usable&&!used.has(layer)))
      junctions.add(JSON.stringify([via.net,layer,...via.a]));
  }
  for(const pad of next.features){
    if(pad.kind!=='PAD'||!pad.net||!netList.includes(pad.net)||pad.mapped===false)continue;
    for(const [layer,type] of next.layers){
      if(!copper.has(type)||pad.layer!==null&&pad.layer!==layer)continue;
      junctions.add(JSON.stringify([pad.net,layer,...pad.center]));
      if(pad.layer===null)for(const id of changed){
        const s=next.items.get(id);
        if(!s||s.via||s.net!==pad.net||s.layer!==layer||padRadius(pad)<s.r+0.01)continue;
        for(const p of [s.a,s.b])if(dist(p,pad.center)<=0.01000001)
          junctions.add(JSON.stringify([pad.net,layer,...p]));
      }
    }
  }
  for(const key of terminals(next))if(!prior.has(key)&&!junctions.has(key))reasons.push('新增独立端点 '+key);
  if(!changed.length)reasons.push('没有几何修改');
  const scopeIntact=!reasons.length;
  if(after.issues.length)reasons.push('仍有离线检查项，请逐项复核');
  return {status:reasons.length?'HOLD':'NEEDS_NATIVE_REVIEW',scopeIntact,reasons,changed,
    before:before.counts,after:after.counts,source:old.digest,sha256:next.digest,warning:after.warning};
}

// Shift an existing horizontal or vertical middle run, keeping the outer endpoints
// and directions of the two incident straight legs. Never synthesize native IDs.
export function detour(text,input,request){
  allowed(request,['sha256','ids','stepMil','maxShiftMil']);
  const {ids,stepMil,maxShiftMil}=request,rules=validateRules(input);
  const board=parseBoard(text);
  insist(board.digest===request.sha256,'工程指纹不匹配');
  insist(!board.ignored.length && positive(rules.clearanceMil),'存在未解析对象或缺少间距');
  insist(positive(stepMil)&&positive(maxShiftMil)&&maxShiftMil>=stepMil&&maxShiftMil/stepMil<=64,'每侧允许搜索 1 到 64 步');
  insist(Array.isArray(ids)&&ids.length===3&&new Set(ids).size===3,'需要三个不同的连续线段 ID');
  const [left,m,right]=ids.map(id=>board.items.get(id));
  const net=m?.net;
  insist(net&&!protectedRoute(board,m,rules),'受保护网络、锁定层或未声明网络');
  insist([left,m,right].every(s=>s&&!s.via&&s.net===net&&s.layer===m.layer&&s.r===m.r&&
    s.value.locked===false&&!s.value.groupId&&!s.value.partitionId&&dist(s.a,s.b)>epsilon),'线段不符、已锁定或分组');
  const axis=m.a[0]===m.b[0]?0:m.a[1]===m.b[1]?1:-1;
  insist(axis>=0,'中段必须为水平或竖直');
  const other=1-axis,legs=[left,right].map((s,i)=>{
    const ends=['a','b'].filter(k=>dist(s[k],m[i?'b':'a'])<epsilon);
    insist(ends.length===1,'请按中段起点、终点顺序指定两侧支线');
    const k=ends[0],p=s[k],outer=s[k==='a'?'b':'a'],v=sub(p,outer);
    insist(v[axis]!==0 && (v[other]===0 || Math.abs(Math.abs(v[other])-Math.abs(v[axis]))<epsilon),'支线只支持正交或 45 度');
    return {s,k,p,outer,v};
  });
  const before=audit(board,rules);
  insist(!before.counts.PIN_NET,'请先核对引脚与预期网络');
  const touched=z=>ids.includes(z.id)||ids.includes(z.otherId);
  insist(before.issues.some(z=>touched(z)&&['CONTACT','CLEARANCE','PAD_CONTACT','PAD_CLEARANCE','BOARD_EDGE','KEEP_OUT','KEEP_OUT_MARGIN'].includes(z.kind)),'局部没有走线或过孔冲突');
  const remaining=board.shapes.filter(s=>!ids.includes(s.id)&&(s.via||s.layer===m.layer));
  for(const s of remaining.filter(s=>s.net===net)){
    // Reject branches at a moving joint, including vias on the same network.
    insist(lineDistance(m.a,m.b,s.a,s.b)>m.r+s.r+epsilon,'中段存在同网分叉或过孔');
    for(const leg of legs){
      if(dist(leg.outer,s.a)<epsilon||dist(leg.outer,s.b)<epsilon)continue;
      insist(lineDistance(leg.outer,leg.p,s.a,s.b)>s.r+m.r+epsilon,'支线存在同网分叉');
    }
  }
  const fields=(k,p)=>({[k==='a'?'startX':'endX']:p[0],[k==='a'?'startY':'endY']:p[1]});
  const candidates=[];
  for(let i=1;i*stepMil<=maxShiftMil+epsilon && i<=64;i++)for(const sign of [1,-1]){
    const delta=i*stepMil*sign;
    const [a,b]=legs.map(({p,v})=>p.map((u,d)=>Number((u+delta*v[d]/v[axis]).toFixed(7))));
    if((a[other]-b[other])*(m.a[other]-m.b[other])<=0)continue;
    if(legs.some(({outer,v},j)=>dot(sub(j?b:a,outer),v)<=0))continue;
    const runs=[[legs[0].outer,a],[a,b],[b,legs[1].outer]];
    // Never detach a same-net pad or create a new unintended same-net pad contact.
    if(board.features.some(f=>runs.some(([start,end],idx)=>{
      if(f.layer!==null&&f.layer!==m.layer)return false;
      const trial={...m,a:start,b:end};
      if(f.net===net)return (separation([left,m,right][idx],f,lineDistance)<=epsilon)!==
        (separation(trial,f,lineDistance)<=epsilon);
      return hit(trial,f,rules,lineDistance)!==undefined;
    })))continue;
    if(lineDistance(...runs[0],...runs[2])<=2*m.r+epsilon)continue;
    if(remaining.some(z=>runs.some(([p,q],idx)=>{
      const space=lineDistance(p,q,z.a,z.b)-m.r-z.r;
      if(z.net!==net)return space+epsilon<rules.clearanceMil;
      if(idx!==1){const e=legs[idx===0?0:1].outer;
        if(dist(e,z.a)<epsilon||dist(e,z.b)<epsilon)return false;}
      return space<=epsilon;
    })))continue;
    const length=runs.reduce((s,[p,q])=>s+dist(p,q),0);
    candidates.push({delta,length,edits:[fields(legs[0].k,a),{...fields('a',a),...fields('b',b)},fields(legs[1].k,b)]});
  }
  candidates.sort((a,b)=>Math.abs(a.delta)-Math.abs(b.delta)||a.length-b.length);
  for(const trial of candidates){
    const copy={rows:board.rows.slice()};
    for(const [j,s] of [left,m,right].entries()){
      copy.rows[s.index]=writeRecord(copy,s,trial.edits[j]).split('\n')[s.index];
    }
    const candidate=copy.rows.join('\n'),after=audit(parseBoard(candidate),rules);
    if(after.issues.some(touched))continue;
    return {candidate,report:{status:'NEEDS_NATIVE_REVIEW',net,ids,source:board.digest,sha256:after.sha256,
      shiftMil:trial.delta,candidates:candidates.length,before:before.counts,after:after.counts,
      edits:trial.edits,warning:after.warning}};
  }
  throw Error('限定步长和移动范围内未找到合格候选，保留原板');
}

