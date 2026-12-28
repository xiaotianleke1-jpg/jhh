// Correlate geometric free ends with the native editor. A guard is never
// promoted to conductive copper. Only explicit ratline IDs can authorize a bridge.
import {isDeepStrictEqual as equal} from 'node:util';
import {readFileSync} from 'node:fs';
import {parseBoard,sha,lineDistance,topology} from './copper.mjs';
import {hit,separation} from './features.mjs';
import {trackDistance} from './arcs.mjs';
import {pairScan} from './pairs.mjs';
import {physicalState} from './pad-proof.mjs';
import {formatData,inspected} from './legacy.mjs';
import {verifyNativeTracks} from './native-copper.mjs';
import {isolatePours} from './pair-pours.mjs';

const check=(c,m)=>{if(!c)throw Error(m)};
const dist=(p,q)=>Math.hypot(q[0]-p[0],q[1]-p[1]);
const near=(a,b)=>Math.abs(a-b)<1e-6;
const match=(xy,p)=>xy&&near(xy[0],p?.x)&&near(xy[1],p?.y);
const round=n=>+n.toFixed(6);
const empty=o=>o&&Object.keys(o).length===0;
const positive=n=>Number.isFinite(n)&&n>0;
const layerOK=(p,l)=>p.layer===l||p.layer===12&&p.plated;
const editable=v=>v.locked===false&&!v.groupId&&!v.groupID&&!v.partitionId;
const fields=(o,keys)=>check(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k)),'未知字段或格式错误');
const canonical=rows=>rows.map(r=>JSON.stringify(r,(k,v)=>k==='globalIndex'?undefined:v)).sort();

export function readEvidence(src,data,full){
  const state=physicalState(src,data.net,data.pads);
  const {b,target}=state,{rows:errors,rats}=inspected(data.drc,target);
  const {counts,problems}=formatData(src,b,data.fmt);
  check(!counts.error&&!counts.warning&&problems.every(p=>p.type==='META'&&p.field==='board'&&p.code==='REF_UNVERIFIABLE'),'存在其他格式问题');
  const lengths=full?verifyNativeTracks(b,data.lines,data.lengths,target):null;
  const {projectId,...netlist}=data.net.value.netlist;
  const scan=pairScan(b);
  const padsByHost=new Map(state.rows.map(p=>[p.hostId,p]));
  const native=new Map(state.host.flatMap(c=>c.pads.map(p=>[p.id,{p,c}])));
  const guarded=new Set(b.guards.map(g=>g.id));
  const loose=[];
  for(const pair of scan.pairs)for(const leg of pair.legs){
    const net=leg.net,opens=rats.filter(r=>r.net===net);
    const errorsOnNet=errors.filter(e=>e.errorType==='Connection Error'&&e.net===net);
    for(const [id,end] of leg.looseEnds??[]){
      const s=b.items.get(id)??b.arcs.find(a=>a.id===id),at=s[end];
      const info={name:pair.name,net,id,end,at,layer:s.layer,widthMil:s.r*2,status:'REVIEW'};
      const adjacent=state.rows.filter(p=>p.net===net&&layerOK(p,s.layer)&&dist(p.xy,at)<1e-6);
      let pad;
      if(!opens.length&&!errorsOnNet.length&&adjacent.length===1){
        pad=adjacent[0];info.status='AT_PAD';
      }else if(opens.length===1&&errorsOnNet.length===2&&leg.looseEnds.length===1&&s.type==='LINE'){
        const r=opens[0],a=r.startId===id?'start':'end',q=a==='start'?'end':'start';
        const p=padsByHost.get(r[q+'Id']);
        const confirms=(object,type,layer)=>errorsOnNet.some(e=>{
          const d=e.explanation.errData;
          return e.errorObjType===type&&e.objs?.length===1&&e.objs[0]===object&&e.explanation.param?.type==='ConnectError'&&
            d?.obj1===object&&d.net===net&&d.obj1Type===type&&d.layerIds?.includes(layer);
        });
        if(p&&p.net===net&&layerOK(p,s.layer)&&!adjacent.length&&r.locked===false&&r[a+'Id']===id&&
          match(at,r[a])&&match(p.xy,r[q])&&positive(r.length)&&near(dist(p.xy,at),r.length)&&
          confirms(id,'Track',s.layer)&&confirms(p.hostId,p.layer===12?'TH Pad':'SMD Pad',p.layer)){
          pad=p;info.status='OPEN';info.distanceMil=round(r.length);
        }
      }
      if(pad)Object.assign(info,{pad:pad.hostId,label:pad.ref+'.'+pad.num,to:pad.xy,guard:guarded.has(pad.id),
        kind:pad.kind,hole:pad.hole??null,holeNote:state.report.notes.find(n=>n.id===pad.hostId)?.reason??null});
      loose.push(info);
    }
  }
  const countsByType=Object.fromEntries(['OPEN','AT_PAD','REVIEW'].map(k=>[k,loose.filter(e=>e.status===k).length]));
  return {state,scan,netlist,projectId,errors,rats,counts,lengths,padsByHost,native,
    report:{status:'HOLD',source:b.digest,ignored:b.ignored.length,deleted:b.deleted,counts:countsByType,loose,
      drc:errors.length,ratlines:rats.length,warning:'仅筛查声明差分对的自由线头。AT_PAD 表示中心重合且未报断路。不能替代电气、覆铜和制造验证。'}};
}
export function terminalScan(src,data,full=false){return readEvidence(src,data,full).report;}

// Only a reviewed spacing selector is eligible. Prohibit areas, ambiguous
// region references and other selectors always remain obstacles.
export function boardRules(b){
  const regions=new Map(),selectors=new Map(),rules=new Map();
  let active=false;
  for(const s of b.rows){
    if(!s.trim())continue;
    const j=s.indexOf('||'),h=JSON.parse(s.slice(0,j));
    if(h.type!=='DOCHEAD'&&(!active||!['REGION','RULE','RULE_SELECTOR'].includes(h.type)))continue;
    const raw=s.slice(j+2).trim().replace(/\|$/,'');
    if(!raw)continue;
    const v=JSON.parse(raw);
    if(h.type==='DOCHEAD'){active=v.docType==='PCB';continue;}
    if(h.type==='REGION')regions.set(h.id,v);
    if(h.type==='RULE_SELECTOR')selectors.set(h.id,v);
    if(h.type==='RULE')rules.set(h.id,v);
  }
  return {regions,selectors,rules};
}
const ruleKey=(type,name)=>JSON.stringify(['RULE',type,name]);
const selectKey=(type,id)=>JSON.stringify(['RULE_SELECTOR',[type,id]]);
function validateRegion(index,region){
  fields(region,['id','safeRule','clearanceMil']);
  const v=index.regions.get(region.id),s=index.selectors.get(selectKey('REGION',region.id));
  const rule=index.rules.get(ruleKey('SAFE',region.safeRule)),c=rule?.ruleContext;
  check(v?.regionType==='CONSTRAINT'&&editable(v)&&Array.isArray(v.prohibitType)&&!v.prohibitType.length&&
    equal(s?.ruleKeyValue,{SAFE:region.safeRule})&&empty(s.copperValue)&&empty(s.innerPlaneValue)&&
    rule?.ruleState==='NORMAL'&&c.unit==='mil'&&c.isForAll==='ALL'&&c.safeSpacing?.length===1&&
    c.safeSpacing[0].isOpen===true&&positive(region.clearanceMil),'无法验证已复核的间距区');
  const matrix=c.safeSpacing[0].content;
  // The two boundary classes in the 13-row layout omit their diagonal.
  check(Array.isArray(matrix)&&matrix.length===13&&matrix.every((row,i)=>Array.isArray(row)&&row.length===(i<11?i+1:i)&&
    row.every(n=>Number.isFinite(n)&&n>=0))&&region.clearanceMil>=matrix[0][0],'间距区规则缺失或小于线间距');
  return {id:region.id,layer:v.layerId,clearanceMil:region.clearanceMil,otherMil:Math.max(...matrix.flat())};
}
export function limits(index,proof,job,tip,emptyPair=false){
  const {state:{b},netlist}=proof;
  const pair=proof.scan.pairs.find(p=>p.name===tip.name),p=netlist.differentialPair[tip.name];
  check(p&&p.name===tip.name&&p.positiveNet===pair.positive&&p.negativeNet===pair.negative&&
    (emptyPair?equal(pair.issues,['MISSING_TRACK'])&&pair.legs.every(t=>!t.lines&&!t.vias&&!t.arcs):
     pair.issues.every(k=>['FREE_END','ENDPOINT_REVIEW','DISCONNECTED'].includes(k))),'差分对声明、走线或极性不明确');
  check(!b.nets.get(tip.net)?.equalLengthGroupName&&!b.lengthGroups.some(g=>g.nets.includes(tip.net)),'不自动修改等长组');
  const selectors=[index.selectors.get(selectKey('NET',tip.net)),index.selectors.get(selectKey('DIFF_PAIR',tip.name))];
  check(selectors.every(v=>v&&empty(v.ruleKeyValue)&&empty(v.copperValue)&&empty(v.innerPlaneValue)),'存在独立选择规则或缺少默认选择器');
  const rule=index.rules.get(ruleKey('DIFFER_ENTAIL',job.rule)),c=rule?.ruleContext;
  const defaults=[...index.rules].filter(([key,v])=>JSON.parse(key)[1]==='DIFFER_ENTAIL'&&v.ruleState==='DEFAULT');
  check(rule?.ruleState==='DEFAULT'&&defaults.length===1&&c.unit==='mil'&&c.stroWidth?.isOpen&&c.spacing?.isOpen,'需要唯一的默认差分规则');
  const width=c.stroWidth.content.filter(r=>r.layerId===tip.layer),gap=c.spacing.content.filter(r=>r.layerId===tip.layer);
  const design=netlist.designRule,tracks=Object.values(design.trackPhysics).filter(v=>v.isDefault);
  const track=tracks[0]?.strokeValue?.[tip.layer];
  check(tracks.length===1&&tracks[0].unit==='mil'&&design.netRule[tip.net]?.ruleMap?.TrackPhysics===''&&
    width.length===1&&gap.length===1&&track&&track.min<=tip.widthMil&&tip.widthMil<=track.max&&
    width[0].stroMin<=tip.widthMil&&tip.widthMil<=width[0].stroMax&&job.clearanceMil>=gap[0].spacMin&&
    positive(c.differPairLenTolerMax)&&job.maxSkewMil<=c.differPairLenTolerMax,'线宽、差分间距或长度差超出规则');
}

// Equal-axis plated slots and simple convex SMD polygons are allowed
// only as destinations of proven open connections. No pad is rewritten.
function contactPad(proof,t,job){
  const {state,padsByHost,native}=proof,{p,c}=native.get(t.pad),row=padsByHost.get(t.pad);
  const part=state.idx.parts.get(c.id).v;
  const local=state.idx.footprints.get(c.fp).find(r=>r.h.type==='PAD'&&c.id+r.h.id===p.id)?.v;
  check(c.locked===false&&editable(part)&&local?.locked===false&&!local.unusedInnerLayers?.length&&
    !local.padOffsetX&&!local.padOffsetY&&local.padType==='NORMAL'&&p.dx===0&&p.dy===0&&
    t.guard&&!state.b.lockedLayers.has(1)&&state.rows.filter(x=>x.ref+'.'+x.num===t.label).length===1,
    '焊盘不唯一、被锁定或存在分层及偏移');
  if(row.layer===12){
    const h=local.hole,shape=local.defaultPad;
    check(!t.holeNote&&row.kind==='OVAL'&&p.plated===true&&h?.holeType==='SLOT'&&positive(h.width)&&
      h.width===h.height&&Math.min(shape.width,shape.height)-h.width>=t.widthMil,'仅支持有足够铜环的等轴金属化槽孔');
  }else{
    check(row.layer===t.layer&&row.kind==='POLYGON'&&!local.hole&&!p.plated&&
      (!t.holeNote||t.holeNote==='POLYGON_HOLE_API'&&job.reviewPolygonHole===true&&positive(p.hole?.[1])),
      '多边形孔属性需要独立复核');
    const path=p.pad[1].filter(v=>v!=='L'),poly=[];
    check(path.every(Number.isFinite)&&path.length>=8&&path.length%2===0,'仅支持直边多边形');
    for(let i=0;i<path.length;i+=2)poly.push(path.slice(i,i+2));
    check(dist(poly[0],poly.pop())<1e-6,'未闭合焊盘');
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length];
      const cross=q=>(b[0]-a[0])*(q[1]-a[1])-(b[1]-a[1])*(q[0]-a[0]);
      const side=cross(row.xy),r=Math.max(t.widthMil,p.hole?.[1]??0)/2;
      check(dist(a,b)>1e-6&&Math.abs(side)>r*dist(a,b)&&poly.every(q=>cross(q)*Math.sign(side)>=-1e-6),
        '多边形非凸或中心余量不足');
    }
  }
  return row.id;
}
const step=(a,b)=>b.map((x,i)=>x-a[i]);
const norm=a=>Math.hypot(...a);
function forward(a,b,c){
  const u=step(a,b),v=step(b,c);
  return u[0]*v[0]+u[1]*v[1]>=norm(u)*norm(v)*Math.SQRT1_2-1e-6;
}
function paths(a,b){
  const [x,y]=step(a,b),d=Math.min(Math.abs(x),Math.abs(y));
  if(d<1e-7||near(Math.abs(x),Math.abs(y)))return [[a,b]];
  const diag=[Math.sign(x)*d,Math.sign(y)*d];
  return [[a,a.map((v,i)=>round(v+diag[i])),b],[a,b.map((v,i)=>round(v-diag[i])),b]];
}
function pathCheck(proof,t,job,padId,regions,placed,path){
  const {b}=proof.state,anchor=b.items.get(t.id),segments=[],zones=new Set();
  let length=0,nearest=Infinity;
  const prev=anchor[t.end==='a'?'b':'a'];
  if(!forward(prev,path[0],path[1]))return;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],q=path[i],len=dist(a,q),last=i===path.length-1;
    if(len<t.widthMil-1e-7||i>1&&!forward(path[i-2],a,q))return;
    length+=len;
    if(length>job.maxLengthMil+1e-7)return;
    const s={a,b:q,r:t.widthMil/2,layer:t.layer,net:t.net};
    let clearance=job.clearanceMil,other=clearance;
    for(const region of regions){
      const g=b.guards.find(f=>f.id===region.id);
      if(g?.reason!=='约束区域'||region.layer!==g.layer)return;
      if(g.layer===s.layer&&separation(s,g,lineDistance)<=region.otherMil){
        zones.add(g.id);
        clearance=Math.max(clearance,region.clearanceMil);
        other=Math.max(other,region.otherMil,clearance);
      }
    }
    for(const o of [...b.shapes,...b.arcs,...placed]){
      if(o.layer!==s.layer&&!o.via)continue;
      if(i===1&&o===anchor)continue;
      const gap=trackDistance(s,o,lineDistance)-o.r-s.r;
      if(gap<=1e-7||o.net!==s.net&&gap+1e-7<(o.via?other:Math.max(clearance,o.clearance??0)))return;
      if(o.net!==s.net)nearest=Math.min(nearest,gap);
    }
    const cfg={clearanceMil:other,keepoutMarginMil:other,edgeMarginMil:other};
    for(const f of [...b.features,...b.guards]){
      if(last&&f.guard&&f.id===padId)continue;
      if(f.guard&&f.reason==='约束区域'&&zones.has(f.id))continue;
      if(hit(s,f,cfg,lineDistance,true)!==undefined)return;
    }
    segments.push({...s,clearance});
  }
  return {segments,path,lengthMil:round(length),regions:[...zones],minOtherTrackMil:Number.isFinite(nearest)?round(nearest):null};
}
function plan(proof,req){
  const {state:{b},report}=proof;
  fields(req,['sha256','acceptIgnored','acceptDeleted','jobs','regions']);
  check(req.sha256===b.digest&&req.acceptIgnored===b.ignored.length&&req.acceptDeleted===b.deleted,'核对原件摘要和未解析记录');
  const guarded=new Set([...b.guards,...b.arcs].map(g=>g.id));
  check(b.ignored.every(id=>guarded.has(id))&&!b.guardFailures.length&&!b.unsupportedArcNets.size,'存在未建立避让的对象');
  const index=boardRules(b);
  check(Array.isArray(req.regions)&&new Set(req.regions.map(r=>r.id)).size===req.regions.length,'区域重复或缺失');
  const regions=req.regions.map(r=>validateRegion(index,r));
  check(Array.isArray(req.jobs)&&req.jobs.length&&req.jobs.length<=16&&
    new Set(req.jobs.map(j=>j.net)).size===req.jobs.length,'需要 1 至 16 项不重复的网络');
  const jobs=[],placed=[];
  for(const job of req.jobs){
    fields(job,['net','pad','label','rule','widthMil','clearanceMil','maxLengthMil','maxSkewMil','reviewPolygonHole']);
    const ts=report.loose.filter(t=>t.net===job.net),t=ts[0];
    check(ts.length===1&&t.status==='OPEN'&&job.pad===t.pad&&job.label===t.label&&job.widthMil===t.widthMil&&
      [job.clearanceMil,job.maxLengthMil,job.maxSkewMil].every(positive),'缺少断路证据或端点授权不符 '+job.net);
    const pair=proof.scan.pairs.find(p=>p.name===t.name);
    check(!proof.rats.some(r=>[pair.positive,pair.negative].includes(r.net)&&!req.jobs.some(j=>j.net===r.net)),
      '同一差分对的开路必须一起处理');
    check(!b.lockedLayers.has(t.layer)&&['TOP','BOTTOM','SIGNAL'].includes(b.layers.get(t.layer))&&
      editable(b.items.get(t.id).value)&&topology(b,t.net).parts===1,'线头被锁定、分组或另有断路');
    limits(index,proof,job,t);
    const padId=contactPad(proof,t,job);
    const route=paths(t.at,t.to).map(path=>pathCheck(proof,t,job,padId,regions,placed,path))
      .filter(Boolean).sort((a,b)=>a.lengthMil-b.lengthMil)[0];
    check(route,'未找到满足转角、范围、间距与避让条件的末端路径 '+t.net);
    const {segments,...stats}=route;
    placed.push(...segments);
    jobs.push({...t,...stats,rule:job.rule,ids:[]});
  }
  return {jobs,placed};
}
function generate(src,req,proof){
  const {jobs,placed}=plan(proof,req),{b,idx}=proof.state;
  const used=new Set(idx.used),rows=[...b.rows],index=Math.min(...jobs.map(t=>b.items.get(t.id).index));
  const cr=rows[index].endsWith('\r')?'\r':'';
  const insert=placed.map(({a,b:q,net,r,layer},i)=>{
    const value={partitionId:'',groupId:0,netName:net,layerId:layer,startX:a[0],startY:a[1],
      endX:q[0],endY:q[1],width:2*r,locked:false,zIndex:-1};
    const id=sha(JSON.stringify(['terminal',b.digest,i,value])).slice(0,16);
    check(!used.has(id),'新线编号冲突');
    used.add(id);
    jobs.find(j=>j.net===net).ids.push(id);
    return JSON.stringify({type:'LINE',ticket:1,id})+'||'+JSON.stringify(value)+'|'+cr;
  });
  rows.splice(index,0,...insert);
  const candidate=rows.join('\n'),next=parseBoard(candidate),scan=pairScan(next);
  check(next.shapes.length===b.shapes.length+insert.length&&equal(next.ignored,b.ignored)&&next.deleted===b.deleted,'回读对象清单不一致');
  for(const t of jobs){
    const pair=scan.pairs.find(p=>p.name===t.name),leg=pair.legs.find(l=>l.net===t.net);
    const limit=req.jobs.find(j=>j.net===t.net).maxSkewMil;
    check(pair.issues.every(k=>['ENDPOINT_REVIEW','FREE_END'].includes(k))&&Number.isFinite(pair.skewMil)&&
      pair.skewMil<=limit&&leg.parts===1&&equal(leg.looseEnds,[[t.ids.at(-1),'b']]),'补线后端点或差分长度不合格 '+t.net);
    t.skewMil=pair.skewMil;
  }
  return {candidate,report:{status:'HOLD',source:sha(src),candidateSha256:next.digest,jobs,added:insert.length,
    warning:'仅生成试验副本。未重铺或复核原理图。保留特殊焊盘、孔信息和自由端点提示，须独立重开核对。'}};
}
// Only infer an isolated rectangular region whose sole selector is SAFE.
// The same rule validator and guard geometry are used again for every segment.
export function spacingRegions(index,b,ends,jobs){
  const proposed=[];
  for(const [id,v] of index.regions){
    if(v.regionType!=='CONSTRAINT'||!Array.isArray(v.path)||v.path.length!==1||v.path[0]?.[0]!=='R')continue;
    const [,x,y,w,h,angle,r]=v.path[0];
    if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0||angle!==0||r!==0)continue;
    const guards=b.guards.filter(g=>g.id===id&&g.reason==='约束区域'&&g.layer===v.layerId);
    if(guards.length!==1||!equal(guards[0].vertices,[[x,y],[x+w,y],[x+w,y-h],[x,y-h]]))continue;
    const local=ends.filter(t=>t.layer===v.layerId&&t.to[0]>x&&t.to[0]<x+w&&t.to[1]<y&&t.to[1]>y-h);
    if(!local.length)continue;
    const safeRule=index.selectors.get(selectKey('REGION',id))?.ruleKeyValue?.SAFE;
    if(typeof safeRule!=='string'||!safeRule.trim())continue;
    const region={id,safeRule,clearanceMil:Math.max(...jobs.map(j=>j.clearanceMil))};
    try{validateRegion(index,region)}catch{continue}
    proposed.push(region);
  }
  return proposed.length===1?proposed:[];
}
export function suggestTerminals(src,data,plots){
  const proof=readEvidence(src,data,true),{report,state:{b}}=proof;
  const index=boardRules(b),blocked=[];
  const defaults=type=>[...index.rules].filter(([k,v])=>JSON.parse(k)[1]===type&&v.ruleState==='DEFAULT');
  const diff=defaults('DIFFER_ENTAIL'),safe=defaults('SAFE');
  const context=diff[0]?.[1]?.ruleContext,spacing=safe[0]?.[1]?.ruleContext;
  let request={sha256:b.digest,acceptIgnored:b.ignored.length,acceptDeleted:b.deleted,regions:[],jobs:[]},preview;
  const groups=Object.groupBy(report.loose.filter(t=>t.status==='OPEN'),t=>t.name);
  let trials=0;
  for(const [name,ends] of Object.entries(groups)){
    try{
      for(const t of ends.filter(t=>t.holeNote)){
        const p=plots?.contacts.get(t.pad);
        check(p&&p.net===t.net&&p.label===t.label&&t.holeNote==='POLYGON_HOLE_API',
          plots?.issues.get(t.pad)||'特殊孔属性需人工复核');
      }
      check(diff.length===1&&safe.length===1&&spacing.unit==='mil'&&spacing.isForAll==='ALL'&&
        spacing.safeSpacing?.length===1&&spacing.safeSpacing[0].isOpen===true,'需要唯一的默认差分与全层间距规则');
      const minimum=spacing.safeSpacing[0].content?.[0]?.[0];
      const next=ends.map(({net,pad,label,widthMil,layer,holeNote})=>{
        const gap=context.spacing.content.find(r=>r.layerId===layer);
        check(positive(gap?.spacDef)&&positive(gap.spacMin)&&positive(minimum),'缺少默认线距');
        return {net,pad,label,widthMil,rule:JSON.parse(diff[0][0])[2],clearanceMil:Math.max(gap.spacDef,gap.spacMin,minimum),
          maxLengthMil:60,maxSkewMil:context.differPairLenTolerMax,...(holeNote?{reviewPolygonHole:true}:{})};
      });
      check(++trials<=8,'超出单轮自动试算范围');
      const proposed={...request,jobs:[...request.jobs,...next]};
      let trial;
      try{trial=generate(src,proposed,proof)}
      catch(e){
        if(!plots||!e.message.startsWith('未找到满足转角'))throw e;
        const regions=spacingRegions(index,b,ends,next).filter(r=>!request.regions.some(g=>g.id===r.id));
        if(!regions.length)throw e;
        proposed.regions=[...request.regions,...regions];
        trial=generate(src,proposed,proof);
        check(trial.report.jobs.some(t=>t.regions.includes(regions[0].id)),'间距区未用于补线');
      }
      preview=trial;
      request=proposed;
    }catch(e){blocked.push({name,reason:e.message})}
  }
  return {report,blocked,...(preview?{request,preview}:{})};
}
export function repairTerminals(src,data,req){
  check(sha(src)===req.sha256,'原件指纹不符');
  return generate(src,req,readEvidence(src,data,true));
}

// The editor generates display names like "(NET): e123" by record order.
// Account only for the exact insertion shift on an otherwise identical track.
function alignDisplay(row,a,b,added){
  const id=row.objs?.[0],err=row.explanation?.errData;
  if(row.errorType!=='Connection Error'||row.errorObjType!=='Track'||row.objs?.length!==1||
    row.obj1?.typeName!=='Track'||err?.obj1!==id||err?.obj1Type!=='Track'||err.net!==row.net||
    err.obj1Suffix!==row.obj1.suffix||typeof err.obj1Suffix!=='string')return row;
  const before=a.state.b.items.get(id),after=b.state.b.items.get(id);
  if(before?.type!=='LINE'||after?.type!=='LINE'||before.net!==row.net||after.index-before.index!==added||
    a.state.b.rows[before.index]!==b.state.b.rows[after.index])return row;
  const prefix='('+row.net+'): e',suffix=err.obj1Suffix;
  if(!suffix.startsWith(prefix)||!/^\d+$/.test(suffix.slice(prefix.length)))return row;
  const n=Number(suffix.slice(prefix.length));
  if(!Number.isSafeInteger(n)||suffix!==prefix+n||n<=added)return row;
  const old=prefix+(n-added);
  if(!a.errors.some(e=>e.net===row.net&&e.objs?.[0]===id&&e.obj1?.suffix===old&&e.explanation.errData?.obj1Suffix===old))return row;
  const copy=structuredClone(row);
  copy.obj1.suffix=copy.explanation.errData.obj1Suffix=old;
  return copy;
}
export function recheckTerminals(src,data,req,candidate,final){
  const a=readEvidence(src,data,true),trial=generate(src,req,a);
  check(trial.candidate===candidate,'候选与按同一输入重算的补线不符');
  const b=readEvidence(candidate,final,true),jobs=trial.report.jobs;
  const sort=host=>[...host].sort((x,y)=>x.id.localeCompare(y.id));
  check(a.projectId!==b.projectId&&equal(a.netlist,b.netlist)&&equal(sort(a.state.host),sort(b.state.host))&&
    equal(a.counts,b.counts),'需要独立工程，网表、焊盘、格式与规则必须一致');
  const target=new Set(jobs.map(t=>t.net));
  const relevant=e=>{
    if(e.errorType==='Connection Error')return target.has(e.net);
    if(e.errorType!=='Differential Pair Error'||e.explanation.param?.type!=='DifferentPairLengthError')return false;
    const d=e.explanation.errData;
    return jobs.some(j=>{
      const p=a.netlist.differentialPair[j.name];
      return d?.net_P===p.positiveNet&&d.net_N===p.negativeNet&&d.name===j.rule&&equal(e.objs,[d.net_P,d.net_N]);
    });
  };
  const aligned=b.errors.map(row=>alignDisplay(row,a,b,trial.report.added));
  check(!b.errors.some(relevant)&&equal(canonical(a.errors.filter(e=>!relevant(e))),canonical(aligned))&&
    equal(canonical(a.rats.filter(r=>!target.has(r.net))),canonical(b.rats)),'仍有断路、差分长度错误或其他 DRC 和飞线发生变化');
  for(const j of jobs){
    const after=b.report.loose.filter(t=>t.net===j.net);
    check(after.length===1&&after[0].status==='AT_PAD'&&after[0].pad===j.pad&&after[0].id===j.ids.at(-1),
      '新增端点位置或身份不符');
  }
  return {...trial.report,ratlines:[a.rats.length,b.rats.length],drc:[a.errors.length,b.errors.length],
    resolved:canonical(a.errors.filter(relevant)).map(s=>JSON.parse(s).errorType),
    nativeLengths:[a.lengths.matched,b.lengths.matched],nativeLines:[data.lines.value.ids.length,final.lines.value.ids.length],
    pads:a.state.rows.length,format:b.counts,before:a.report.counts,after:b.report.counts,
    warning:'独立重开核对已完成。保留复核状态，未重铺或验证实际钻孔、回流路径、时序和电气性能。'};
}

// Visualize only evaluated paths and local copper. Export a subset of the
// original request by pair, never a partially modified board.
export function terminalPage(src,data,request,report,contacts){
  check(sha(src)===report.source,'复核页面与输入不匹配');
  const b=parseBoard(src),pads=new Map(data.pads.value.components.flatMap(c=>c.pads.map(p=>[p.id,p])));
  const selection=[...new Set(report.jobs.map(t=>t.name))].map(name=>{
    const jobs=report.jobs.filter(t=>t.name===name);
    const traces=jobs.map(t=>{
      const p=pads.get(t.pad),bounds=[0,1].map(i=>[Math.min(t.at[i],t.to[i])-70,Math.max(t.at[i],t.to[i])+70]);
      const nearby=o=>o.right>=bounds[0][0]&&o.left<=bounds[0][1]&&o.high>=bounds[1][0]&&o.low<=bounds[1][1];
      const tracks=[...b.shapes,...b.arcs].filter(o=>(o.via||o.layer===t.layer)&&nearby(o))
        .map(o=>({points:o.points??[o.a,o.b],width:o.r*2,net:o.net,id:o.id}));
      const areas=b.guards.filter(o=>o.reason==='约束区域'&&o.layer===t.layer&&nearby(o)&&o.vertices).map(o=>o.vertices);
      return {...t,tracks,areas,contact:contacts?.get(t.pad),padShape:p.pad,angle:p.angle,aperture:t.hole?p.hole:null};
    });
    return {name,traces};
  });
  const payload={selection,request,verified:!!report.after,ratlines:report.ratlines,drc:report.drc};
  return readFileSync(new URL('./terminal.html',import.meta.url),'utf8')
    .replace('/*DATA*/',()=>JSON.stringify(payload).replaceAll('<','\\u003c'));
}

// Reopen the isolated copper cache and compare it to the verified routing
// candidate. Saved editor metadata and library pruning never enter the result.
export function recheckTerminalPours(src,first,saved,repour,isolated,last,preserveUnused=false){
  const {candidate,report}=isolatePours(src,saved,repour,preserveUnused);
  check(candidate===isolated,'重铺副本与按原文件提取的缓存不符');
  const a=readEvidence(src,first,true),b=readEvidence(isolated,last,true);
  const {target,before,after}=repour.value;
  check(new Set([target.parentProjectUuid,a.projectId,b.projectId]).size===3&&target.parentProjectUuid&&
    target.documentType===3&&target.uuid===a.state.b.uuid&&equal(a.netlist,b.netlist)&&equal(a.counts,b.counts),
    '重铺前后需要独立工程且网表、规则和格式一致');
  const ordered=host=>[...host].sort((x,y)=>x.id.localeCompare(y.id));
  check(equal(ordered(a.state.host),ordered(b.state.host))&&equal(a.report.loose,b.report.loose),'焊盘或线头发生变化');
  const snapshot=before=>inspected({ok:true,value:{target,action:'inspect',before}},target);
  for(const step of [snapshot(before),snapshot(after),{rats:b.rats,rows:b.errors}]){
    check(!a.rats.length&&!step.rats.length&&equal(canonical(a.errors),canonical(step.rows)),'重铺出现飞线或 DRC 变化');
  }
  return {...report,matchedLengths:b.lengths.matched,pads:b.state.rows.length,nativeLines:last.lines.value.ids.length,
    ratlines:0,unchangedDRC:b.errors.length,format:b.counts,warning:'已核对重铺前、重铺后及提取缓存后重开的 PCB。仍需复核封装、孔属性、原理图及电气性能。'};
}
