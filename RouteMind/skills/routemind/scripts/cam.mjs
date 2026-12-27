import {isDeepStrictEqual as equal} from 'node:util';
import {sha} from './copper.mjs';
import {readEvidence} from './terminals.mjs';
import {footprintAudit,footprintPage} from './footprint-review.mjs';
import {camFiles,fileDigests,drillFile,topRects} from './cam-files.mjs';

const check=(v,msg)=>{if(!v)throw Error(msg)};
const close=(a,b,eps=.001)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=eps;
const round=n=>+n.toFixed(5);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const canonical=rows=>rows.map(r=>JSON.stringify(r,(k,v)=>k==='globalIndex'?undefined:v)).sort();
const key=(...a)=>JSON.stringify(a);
function table(b){
 const cuts=new Map(),pads=new Map(),origins=[];
 let doc;
 for(const [index,line] of b.rows.entries()){
  const cut=line.indexOf('||');
  if(cut<0)continue;
  const head=JSON.parse(line.slice(0,cut));
  if(!['DOCHEAD','CANVAS','FILL','PAD'].includes(head.type))continue;
  const payload=line.slice(cut+2).trim().replace(/\|$/,'');
  if(!payload)continue;
  const v=JSON.parse(payload);
  if(head.type==='DOCHEAD'){doc=v;continue}
  if(doc.docType==='PCB'&&head.type==='CANVAS')origins.push([v.originX,v.originY]);
  if(doc.docType!=='FOOTPRINT')continue;
  const k=key(doc.uuid,head.id);
  if(head.type==='PAD'){
   check(!pads.has(k),'重复封装焊盘');pads.set(k,{index,v});
  }else if(head.type==='FILL'&&v.layerId===12){
   check(!cuts.has(k),'重复封装槽孔');cuts.set(k,v);
  }
 }
 check(origins.length===1&&origins[0].every(Number.isFinite),'需要唯一 PCB 原点');
 return {origin:origins[0],pads,cuts};
}
// Match by board-relative positions, never by coincidental order or net aliases.
function lookup(items){
 const buckets=new Map(),cell=x=>Math.floor(x*100);
 for(const p of items){
  const k=key(...p.xy.map(cell));
  if(!buckets.has(k))buckets.set(k,[]);
  buckets.get(k).push(p);
 }
 return xy=>{
  const [x,y]=xy.map(cell),hits=[];
  for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)
   for(const p of buckets.get(key(i,j))??[])if(distance(p.xy,xy)<.001)hits.push(p);
  return hits;
 };
}
export function matchHoles(actual,expected,label){
 check(actual.length===expected.length,label+' 钻孔总数不符 '+actual.length+'/'+expected.length);
 const find=lookup(actual),used=new Set();
 for(const p of expected){
  const rows=find(p.xy),q=rows[0];
  check(rows.length===1&&!used.has(q)&&q.slot===p.slot&&close(q.diameter,p.diameter)&&close(q.length,p.length)&&
   (!p.slot||p.length===p.diameter||Math.abs(Math.sin((q.angle-p.angle)*Math.PI/180))<.0001),
   label+' 孔位、形状、尺寸或角度不符 '+p.id);
  used.add(q);
 }
}
export function pinTable(probe,state,rel){
 check(probe.lengthUnit==='mil'&&equal(probe.components.fields,
  ['COMPONENT_NO','COMPONENT_NAME','LAYER','X_COORDINATE','Y_COORDINATE','ANGLE'])&&equal(probe.pins.fields,
  ['PIN_NO','PIN_NAME','PIN_X','PIN_Y','LAYER','PIN_TYPE','NET_NAME','NET_TYPE','PAD_SHAPE','PAD_SIZEX','PAD_SIZEY','HOLE_SIZE','HOLE_LEN','PAD_ANGLE']),
  '不支持的飞针文件');
 const parts=new Map(probe.components.rows.map(p=>[p[1],p]));
 check(parts.size===state.host.length&&parts.size===probe.components.rows.length,'飞针器件总数不符');
 for(const c of state.host){
  const p=parts.get(c.ref);
  check(p?.[2]==='T'&&distance(rel([c.x,c.y]),p.slice(3,5))<.001&&
   close((p[5]-c.angle)/360,Math.round((p[5]-c.angle)/360),1e-6),'飞针器件位置或方向不符 '+c.ref);
  parts.delete(c.ref);
 }
 const pins=probe.pins.rows.map(p=>({xy:p.slice(2,4),p})),find=lookup(pins),used=new Set();
 const link=new Map();
 for(const row of state.rows){
  const list=find(rel(row.xy)),pin=list[0]?.p;
  check(list.length===(row.hole?2:1)&&list.every(o=>!used.has(o)&&equal(o.p.slice(1),pin.slice(1)))&&
   pin[1]===row.ref+'_'+(row.num||'999')&&pin[4]==='T'&&pin[5]===(row.hole?'DIP':'SMD'),
    '飞针焊盘位置或标识不匹配 '+row.ref+'.'+row.num);
  for(const o of list)used.add(o);
  link.set(row.hostId,pin);
 }
 check(used.size===pins.length,'额外飞针记录');
 return link;
}
function compareDrills(state,index,files,rel,pins){
 const through=[],np=[],vias=[],rounds=[],polygons=[];
 const host=new Map(state.host.map(c=>[c.id,c])),pads=new Map(state.host.flatMap(c=>c.pads.map(p=>[p.id,p])));
 const via=(xy,id,diameter)=>({xy,id,diameter,length:diameter,slot:false});
 for(const s of state.b.shapes.filter(o=>o.via)){
  check(s.value.viaType==='NORMAL','不支持盲埋孔');
  vias.push(via(rel(s.a),s.id,s.value.holeDiameter));
 }
 for(const row of state.rows){
  const pin=pins.get(row.hostId),pad=pads.get(row.hostId),id=row.ref+'.'+row.num,xy=rel(row.xy);
  if(!row.hole){
   check(pin[11]===0&&pin[12]===0,'飞针文件多出孔 '+id);
   if(row.kind==='POLYGON'&&pad.hole)polygons.push({id,xy,api:pad.hole[1]});
   continue;
  }
  const [kind,d,len=d]=pad.hole;
  check(!pad.dx&&!pad.dy&&d>0&&len>=d&&close(d,pin[11])&&close(len,pin[12]),'飞针孔径或偏移不匹配 '+id);
  (pad.plated?through:np).push({id,xy,diameter:d,length:len,slot:kind==='SLOT',angle:pad.angle+pad.holeAngle});
  if(kind!=='ROUND')continue;
  const c=host.get(pad.parent),local=pad.id.slice(c.id.length),rec=index.pads.get(key(c.fp,local));
  const h=rec.v.hole;
  if(h.width!==h.height)rounds.push({id,ref:c.ref,num:row.num,fp:c.fp,local,net:row.net,xy,width:h.width,height:h.height,diameter:d});
 }
 const cuts=[];
 for(const g of state.b.guards.filter(g=>g.reason==='槽孔')){
  const [cid,pid]=g.id.split('/'),c=host.get(cid),v=index.cuts.get(key(c?.fp,pid));
  const path=Array.isArray(v?.path?.[0])?v.path[0]:v?.path;
  check(c&&v?.fillStyle==='SOLID'&&path?.[0]==='CIRCLE'&&path[3]>0&&close(path[3]+(v.width??0)/2,g.r),'未确认的圆形挖空');
  const hole=via(rel(g.a),c.ref,path[3]*2);
  np.push(hole);cuts.push(hole);
 }
 const read=k=>drillFile(files.get('Drill_'+k+'.DRL'),k);
 const metal=read('PTH_Through'),other=read('NPTH_Through');
 matchHoles(metal,[...through,...vias],'PTH');
 matchHoles(read('PTH_Through_Via'),vias,'VIA');
 matchHoles(other,np,'NPTH');
 const find=lookup([...metal,...other]);
 for(const p of polygons)check(!find(p.xy).length,'多边形焊盘中心存在钻孔 '+p.id);
 return {rounds,cuts,polygons,holes:{platedPads:through.length,slots:through.filter(h=>h.slot).length,
  vias:vias.length,nonPlatedPads:np.length-cuts.length,cutouts:cuts.length,total:metal.length+other.length}};
}
function footprintFindings(src,data,state,files,rel,cuts,pins){
 const audit=footprintAudit(src,data.net,data.drc);
 const flashes=lookup(topRects(files.get('Gerber_TopLayer.GTL')));
 const cases=[];
 for(const g of audit.items){
  const base={ref:g.ref,kind:g.kind,count:g.issues.length,limit:Math.max(...g.issues.map(i=>i.limitMil))};
  if(g.kind==='BRIDGE_REVIEW'){
   const pads=g.shapes.map(s=>{
    const row=state.rows.find(r=>r.id===g.id+'/'+s.local),xy=rel(row.xy);
    const f=flashes(xy),pin=pins.get(row.hostId);
    const [w,h]=pin[13]%180?[pin[10],pin[9]]:[pin[9],pin[10]];
    const [u,v]=g.angle%180?[s.h,s.w]:[s.w,s.h];
    check(pin[8]==='R'&&pin[13]%90===0&&g.angle%90===0&&f.length===1&&close(w,u)&&close(h,v)&&
     close(w,f[0].w)&&close(h,f[0].h),'顶层光绘焊盘与飞针尺寸不符 '+g.ref);
    return {num:s.num,net:s.net,...f[0]};
   });
   const bridge=pads.find(s=>!s.num),ends=pads.filter(p=>p.num);
   const overlap=ends.map(p=>Math.min(...p.xy.map((v,i)=>
    ((i?p.h:p.w)+(i?bridge.h:bridge.w))/2-Math.abs(v-bridge.xy[i]))));
   check(overlap.every(v=>v>.001),'顶层未验证三处曝光相连 '+g.ref);
   cases.push({...base,pads,overlaps:overlap.map(round)});
  }else if(g.kind==='SLOT_REVIEW'){
   const cut=cuts.filter(o=>o.id===g.ref);
   check(cut.length===1,'安装孔数量不符 '+g.ref);
   cases.push({...base,diameter:cut[0].diameter,xy:cut[0].xy,
    nets:[...new Set(g.shapes.filter(p=>p.net).map(p=>p.net))]});
  }else cases.push(base);
 }
 return {cases,unresolved:audit.unresolved.length,clearances:audit.clearances};
}
function inspect(src,data){
 const proof=readEvidence(src,data,true),{state}=proof;
 const files=camFiles(data.cam,state.target),index=table(state.b);
 const rel=xy=>xy.map((v,i)=>v-index.origin[i]);
 const pins=pinTable(JSON.parse(files.get('FlyingProbeTesting.json')),state,rel);
 const {holes,rounds,cuts,polygons}=compareDrills(state,index,files,rel,pins);
 const issues=footprintFindings(src,data,state,files,rel,cuts,pins);
 const report={status:'HOLD',source:state.b.digest,archive:sha(Buffer.from(data.cam.value.archive,'base64')),
  origin:index.origin,files:files.size,pads:pins.size,holes,rounds,polygons,...issues,
  drc:proof.errors.length,ratlines:proof.rats.length,
  warning:'已核对钻孔、飞针位置和局部顶层曝光。未判断跨网连接意图、孔壁工艺、装配和电气性能。不得自动豁免。'};
 return {proof,files,index,report};
}
export {inspect as camInspection};
export function camAudit(src,data){return inspect(src,data).report}
function normalize(src,data,req){
 check(req&&req.sha256===sha(src)&&Object.keys(req).sort().join(',')==='pins,sha256'&&Array.isArray(req.pins)&&
  req.pins.length&&req.pins.every(p=>typeof p==='string'&&p.trim()),'需要正确板图指纹和明确的引脚列表');
 const input=inspect(src,data),{proof:{state},report,index}=input;
 check(!state.b.guardFailures.length&&!state.b.lockedLayers.has(12)&&!state.b.lockedLayers.has(47),
  '存在未建模的避障对象或孔层已锁定');
 const targets=report.rounds.filter(t=>req.pins.includes(t.id));
 check(targets.length===req.pins.length&&new Set(targets.map(t=>t.id)).size===req.pins.length,'引脚重复或圆孔不匹配');
 check(targets.every(t=>state.rows.filter(p=>p.ref+'.'+p.num===t.id).length===1),'引脚编号不唯一');
 const rows=[...state.b.rows],changed=new Set();
 for(const t of targets){
  const rec=index.pads.get(key(t.fp,t.local)),{v}=rec;
  const users=state.host.filter(c=>c.fp===t.fp);
  check(users.length===targets.filter(o=>o.fp===t.fp&&o.local===t.local).length&&users.every(c=>{
   const p=state.idx.parts.get(c.id).v;
   return !c.locked&&!p.groupId&&!p.partitionId&&targets.some(o=>o.ref===c.ref&&o.fp===t.fp&&o.local===t.local);
  }),'必须覆盖共享封装的全部未锁定实例');
  check(v.locked===false&&!v.groupId&&!v.groupID&&!v.partitionId&&v.plated===true&&v.layerId===12&&v.num&&
   t.width>t.height&&t.height>0&&close(t.diameter,t.height,1e-7)&&
   equal(v.hole,{holeType:'ROUND',width:t.width,height:t.height}),'圆孔直径、封装锁定或属性不满足规范化条件');
  if(changed.has(rec.index))continue;
  const before='"hole":'+JSON.stringify(v.hole),after='"hole":'+JSON.stringify({...v.hole,width:t.height});
  check(rows[rec.index].split(before).length===2,'孔记录无法唯一替换');
  rows[rec.index]=rows[rec.index].replace(before,after);changed.add(rec.index);
 }
 const candidate=rows.join('\n');
 return {input,candidate,report:{status:'HOLD',source:report.source,candidateSha256:sha(candidate),records:changed.size,
  affected:targets,warning:'仅统一孔径字段。必须在另一个工程重开并比较实际输出，不能推断连接器的推荐钻孔。'}};
}
export function normalizeRounds(src,data,req){
 const {candidate,report}=normalize(src,data,req);
 return {candidate,report};
}
export function recheckRounds(src,data,req,candidate,last){
 const {input,candidate:expected,report}=normalize(src,data,req);
 check(candidate===expected,'候选与逐字段重算结果不同');
 const final=inspect(candidate,last),a=input.proof,b=final.proof;
 const sort=host=>[...host].sort((x,y)=>x.id.localeCompare(y.id));
 check(a.projectId!==b.projectId&&equal(a.netlist,b.netlist)&&equal(sort(a.state.host),sort(b.state.host))&&equal(a.counts,b.counts),
  '需要独立副本，保持网表、规则、格式与物理焊盘一致');
 check(equal(canonical(a.rats),canonical(b.rats))&&equal(canonical(a.errors),canonical(b.errors)),'飞线或 DRC 异常变化');
 check(equal(input.report.rounds.filter(p=>!req.pins.includes(p.id)),final.report.rounds)&&
  ['cases','unresolved','holes','polygons'].every(k=>equal(input.report[k],final.report[k])),'孔属性或局部曝光出现额外变化');
 const x=fileDigests(input.files),y=fileDigests(final.files);
 check(equal(fileDigests(input.files,true),fileDigests(final.files,true)),'制版包绘图、钻孔、飞针或其他文件内容发生变化');
 return {...report,matchedFiles:input.files.size,normalizedLayers:Object.keys(x).filter(k=>x[k]!==y[k]),
  holes:final.report.holes,remaining:final.report.rounds.length,polygons:final.report.polygons.length,
  drc:final.report.drc,ratlines:final.report.ratlines,
  warning:'两次导出的有效绘图指令、钻孔和飞针数据一致。原有违规未消除，仍需原理图、器件和工艺复核。'};
}
export function camPage(src,data,report){
 check(report.source===sha(src),'复核页板图不符');
 const audit=footprintAudit(src,data.net,data.drc);
 return footprintPage({...audit,cam:report});
}
