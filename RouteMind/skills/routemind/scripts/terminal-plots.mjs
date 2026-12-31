// Independent manufacturing evidence for local repairs. Accept only the specific
// metric, absolute, positive polarity format whose geometry is parsed here.
import {isDeepStrictEqual as equal} from 'node:util';
import {camFiles,drillFile,plotStream,fileDigests} from './cam-files.mjs';
import {camAudit} from './cam.mjs';
import {sha} from './copper.mjs';

const check=(ok,m)=>{if(!ok)throw Error(m)};
const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.001;
const keys=['Gerber_TopLayer.GTL','Gerber_BottomLayer.GBL'];
function commands(s){
 const c=plotStream(s).commands;
 check(!c.includes('%LP')&&c.includes('G04 Scale: 100 percent, Rotated: No, Reflected: No*'),'不支持的极性、缩放或旋转');
 return c;
}
function section(c,key){
 const a=c.split('G04 '+key+' Start*'),b=c.split('G04 '+key+' End*');
 check(a.length===2&&b.length===2&&a[1].includes('G04 '+key+' End*'),'光绘区段不唯一 '+key);
 return a[1].split('G04 '+key+' End*')[0].trim().split('\n');
}
// Match one complete constructive outline, including closure, order and rotation.
// Do not infer pad shape from its bounding box or from the macro name.
export function polygonFlash(text,xy,vertices){
 const c=commands(text);
 const found=[];
 let tool;
 for(const line of section(c,'Pad')){
  if(line.startsWith('SELECT ')){tool=line.slice(7);continue}
  if(!line.endsWith('D03*'))continue;
  const m=/^G01X(-?\d+)Y(-?\d+)D03\*$/.exec(line);
  check(m&&tool,'无法定位焊盘闪光');
  if(near([+m[1]/2540,+m[2]/2540],xy))found.push(tool);
 }
 check(found.length===1&&/^PolygonMacro\d+$/.test(found[0]),'缺少唯一多边形曝光');
 const prefix='%AM'+found[0]+'*';
 const macros=c.split('\n').filter(l=>l.startsWith(prefix));
 check(macros.length===1&&macros[0].endsWith('*%'),'多边形光圈定义不唯一');
 const fields=macros[0].slice(prefix.length,-2).split(',');
 check(fields.every(f=>/^-?\d+(?:\.\d+)?$/.test(f)),'非固定参数光圈');
 const [type,on,n,...coords]=fields.map(Number);
 check(type===4&&on===1&&n>=3&&n<=512&&n===vertices.length-1&&coords.pop()===0&&coords.length===2*(n+1)&&
  near(vertices[0],vertices[n]),'多边形参数、极性或闭合异常');
 const points=vertices.map((_,i)=>coords.slice(i*2,i*2+2).map(v=>v/.0254));
 check(near(points[n],points[0])&&points.slice(0,n).some((_,i)=>vertices.slice(0,n).every((v,k)=>near(v,points[(k+i)%n]))),
  '多边形焊盘与顶层铜形不符');
 return n;
}
export function drillMargin(xy,vertices,drills){
 const radius=Math.max(...vertices.map(p=>Math.hypot(...p)));
 // Circumscribe each swept slot and the entire pad. A positive lower bound
 // excludes off-center or angled holes too.
 let margin=Infinity;
 for(const d of drills)margin=Math.min(margin,Math.hypot(xy[0]-d.xy[0],xy[1]-d.xy[1])-d.length/2-radius);
 check(Number.isFinite(margin)&&margin>.002,'钻孔或槽孔可能侵入多边形焊盘');
 return Math.floor((margin-.002)*1000)/1000;
}
export function plotEvidence(src,data,targets,report=camAudit(src,data)){
 check(report.source===sha(src)&&report.archive===sha(Buffer.from(data.cam.value.archive,'base64')),'制版包与板图不符');
 const files=camFiles(data.cam,data.net.value.target);
 const drills=['PTH_Through','NPTH_Through'].flatMap(k=>drillFile(files.get('Drill_'+k+'.DRL'),k));
 const entries=JSON.parse(files.get('FlyingProbeTesting.json')).pins.rows;
 const contacts=new Map(),issues=new Map();
 for(const p of data.pads.value.components)for(const pad of p.pads){
  if(!targets.has(pad.id)||pad.pad[0]!=='POLYGON'||!pad.hole)continue;
  const label=p.ref+'.'+pad.num;
  try{
   const xy=[pad.x-report.origin[0],pad.y-report.origin[1]];
   const matches=report.polygons.filter(t=>t.id===label&&near(t.xy,xy));
   check(matches.length===1&&pad.layer===1&&!pad.plated&&pad.angle===0&&pad.hole[0]==='ROUND'&&
    pad.hole[1]>0&&matches[0].api===pad.hole[1],'焊盘层或孔属性不明确');
   const pins=entries.filter(e=>e[1]===p.ref+'_'+pad.num);
   check(pins.length===1&&near(pins[0].slice(2,4),xy)&&pins[0][4]==='T'&&pins[0][5]==='SMD'&&
    pins[0][8]==='P'&&pins[0][11]===0&&pins[0][12]===0,'飞针记录未确认无孔贴片');
   const flat=pad.pad[1].filter(v=>v!=='L');
   check(flat.length>=8&&flat.length<=1026&&flat.length%2===0&&flat.every(Number.isFinite),'焊盘轮廓不支持');
   const poly=[];
   for(let i=0;i<flat.length;i+=2)poly.push([flat[i]-pad.x,flat[i+1]-pad.y]);
   const marginMil=drillMargin(xy,poly,drills);
   const sides=polygonFlash(files.get(keys[0]),xy,poly);
   contacts.set(pad.id,{label,net:pad.net,sides,marginMil,apiMil:pad.hole[1]});
  }catch(e){issues.set(pad.id,e.message)}
 }
 return {files,report,contacts,issues};
}
export function drawnTracks(s){
 const list=[];
 const stream=commands(s),lines=section(stream,'Track');
 // Gerber keeps the active aperture across section comments. Some inner
 // layers start with an explicit move using the last circular via tool.
 const prior=stream.split('G04 Track Start*')[0].split('\n').findLast(s=>s.startsWith('SELECT '));
 const inherited=/^SELECT C,(\d+(?:\.\d+)?)$/.exec(prior);
 let tool=inherited&&+inherited[1],at;
 for(const line of lines){
  if(line.startsWith('SELECT ')){
   const t=/^SELECT C,(\d+(?:\.\d+)?)$/.exec(line);
   check(t&&+t[1]>0,'不支持的走线光圈');
   tool=+t[1];at=null;continue;
  }
  const m=/^G0([123])X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D0([12])\*$/.exec(line);
  check(m&&tool&&(m[1]==='1')===(m[4]===undefined),'走线指令无法识别');
  const to=[+m[2],+m[3]];
  if(m[6]==='1'){
   check(at,'走线起点缺失');
   list.push({tool,at,to,arc:m[1]==='1'?null:[m[1],+m[4],+m[5]]});
  }else check(m[1]==='1','不支持的移动');
  at=to;
 }
 return list;
}
export function matchTracks(before,after,expected){
 const known=new Map();
 for(const t of before){
  const k=JSON.stringify(t);
  known.set(k,(known.get(k)??0)+1);
 }
 const added=[];
 for(const t of after){
  const k=JSON.stringify(t);
  if(known.get(k))known.set(k,known.get(k)-1);else added.push(t);
 }
 check([...known.values()].every(v=>v===0)&&added.length===expected.length,'原有走线曝光改变或新增数量不符');
 // Index both orientations. The bucket is much wider than the 0.001
 // mil comparison window. Neighbour lookups keep boundary matches.
 // Index by occurrence, never object identity: duplicate strokes count.
 const bins=new Map(),active=new Set(),key=(x,y)=>x+','+y;
 const point=v=>v.map(n=>n/2540);
 const strokes=added.map((t,i)=>{
  const a=point(t.at),b=point(t.to);
  for(const [x,y] of [a,b]){
   const p=key(Math.floor(x),Math.floor(y));
   if(!bins.has(p))bins.set(p,[]);
   bins.get(p).push(i);
  }
  active.add(i);
  return {a,b,width:t.tool/.0254,arc:t.arc};
 });
 for(const e of expected){
  const x=Math.floor(e.a[0]),y=Math.floor(e.a[1]),hits=new Set();
  for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
   const ids=bins.get(key(x+dx,y+dy));
   if(!ids)continue;
   for(const i of ids){
    if(!active.has(i))continue;
    const t=strokes[i];
    if(!t.arc&&Math.abs(t.width-e.width)<.001&&
      (near(e.a,t.a)&&near(e.b,t.b)||near(e.a,t.b)&&near(e.b,t.a)))hits.add(i);
   }
  }
  check(hits.size===1,'新增走线的铜层、宽度或位置不符');
  active.delete(hits.values().next().value);
 }
 return expected.length;
}
export function compareProbe(a,b,ratlines){
 const clean=(s,n)=>{
  const {remark,...content}=JSON.parse(s);
  check(equal(remark,n?['fly_line']:[]),'飞针文件的飞线标记与原生报告不符');
  return content;
 };
 check(equal(clean(a,ratlines[0]),clean(b,ratlines[1])),'飞针器件或焊盘信息改变');
}
export function verifyPlots(first,candidate,final,result){
 const last=plotEvidence(candidate,final,new Set(result.jobs.map(j=>j.pad)));
 check(first.report.source===result.source&&result.candidateSha256===sha(candidate)&&equal(first.report.origin,last.report.origin),
  '补线制版文件与工程或原点不符');
 const from=fileDigests(first.files),to=fileDigests(last.files);
 for(const name of ['Drill_PTH_Through.DRL','Drill_NPTH_Through.DRL','Drill_PTH_Through_Via.DRL'])
  check(from[name]&&from[name]===to[name],'钻孔或飞针文件改变 '+name);
 compareProbe(first.files.get('FlyingProbeTesting.json'),last.files.get('FlyingProbeTesting.json'),result.ratlines);
 const contacts=[],segments=[[],[]],rel=p=>p.map((x,i)=>x-first.report.origin[i]);
 for(const j of result.jobs){
  check(j.layer===1||j.layer===2,'当前仅能复核外层补线');
  if(j.holeNote){
   const contact=first.contacts.get(j.pad);
   check(contact&&contact.net===j.net&&contact.label===j.label&&equal(contact,last.contacts.get(j.pad)),'未能复核特殊焊盘 '+j.label);
   contacts.push(contact);
  }
  j.path.slice(1).forEach((v,i)=>segments[j.layer-1].push({a:rel(j.path[i]),b:rel(v),width:j.widthMil}));
 }
 const [top,bottom]=keys.map((k,i)=>matchTracks(drawnTracks(first.files.get(k)),drawnTracks(last.files.get(k)),segments[i]));
 check(top+bottom===result.added,'复核线段总数不符');
 return {top,bottom,contacts,drills:first.report.holes.total,probePads:first.report.pads};
}
