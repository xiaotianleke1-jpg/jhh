// Only plan an isolated board experiment. The part, model and symbol library
// are never edited. A replacement library part still needs physical review.
import {isDeepStrictEqual as equal} from 'node:util';
import {lineDistance,sha} from './copper.mjs';
import {camInspection} from './cam.mjs';
import {plotStream} from './cam-files.mjs';
import {matchSheets,comparePins} from './sense-link.mjs';
import {headerMirror} from './footprint-pages.mjs';

const check=(ok,m)=>{if(!ok)throw Error(m)};
const key=(...values)=>JSON.stringify(values);
const near=(a,b)=>Math.abs(a-b)<.001;
const free=v=>v?.locked===false&&!v.partitionId&&!v.groupId&&!v.groupID;
const xy=(a,b)=>a.every((v,i)=>near(v,b[i]));
function records(b,fp){
 const entries=[];
 let doc;
 for(const [i,row] of b.rows.entries()){
  const j=row.indexOf('||');
  if(j<0)continue;
  const h=JSON.parse(row.slice(0,j));
  if(!['DOCHEAD','FILL','PAD','PAD_NET','CANVAS','POURED','POUR','LAYER'].includes(h.type))continue;
  const s=row.slice(j+2).trim().replace(/\|$/,'');
  if(!s)continue;
  if(h.type==='DOCHEAD'){doc=JSON.parse(s).uuid;continue}
  if(doc===b.uuid||doc===fp)entries.push({i,h,v:JSON.parse(s),doc});
 }
 return entries;
}
function one(list,message){check(list.length===1,message);return list[0]}

export function coverage(points,a,b,radius){
 check(points.length>=4&&points.every(p=>p.length===2&&p.every(Number.isFinite))&&
  equal(points[0],points.at(-1))&&Number.isFinite(radius)&&radius>0,'电源区域轮廓未闭合');
 const edges=points.slice(1).map((p,i)=>[points[i],p]);
 let inside=false,min=Infinity;
 for(const [i,[u,v]] of edges.entries()){
  check(!equal(u,v),'电源轮廓含零长边');
  for(let j=i+2;j<edges.length;j++){
   if(i===0&&j===edges.length-1)continue;
   check(lineDistance(u,v,...edges[j])>.0001,'电源轮廓自交');
  }
  if((u[1]>a[1])!==(v[1]>a[1])&&a[0]<(v[0]-u[0])*(a[1]-u[1])/(v[1]-u[1])+u[0])inside=!inside;
  min=Math.min(min,lineDistance(u,v,a,b));
 }
 check(inside&&min>radius+.01,'现有电源实心铜未覆盖新焊盘与两脚间的连接区域');
 return Math.floor((min-radius)*1000)/1000;
}

function witness(fill,origin,gtl,head,radius){
 const path=fill.path?.[0];
 check(fill.layerId===1&&fill.fillStyle==='SOLID'&&fill.isBridgingCopper===false&&
  fill.path.length===1&&path?.[2]==='L'&&path.length%2===1&&path.length<=513,'需要单一顶层直边实心电源区');
 const values=path.filter((_,i)=>i!==2);
 check(values.every(Number.isFinite),'电源区含曲线或未识别指令');
 const pts=[];
 for(let i=0;i<values.length;i+=2)pts.push([values[i]-origin[0],values[i+1]-origin[1]]);
 const mm=pts.map(a=>a.map(v=>Math.round(v*2540)));
 const region=['G36*',...mm.map(([x,y],i)=>'G01X'+x+'Y'+y+(i?'D01*':'D02*')),'G37*'].join('\n');
 check(gtl.split(region).length===2&&!gtl.includes('%LPC*%'),'实心电源区未与实际顶层光绘唯一对应');
 return coverage(mm.map(p=>p.map(v=>v/2540)),head.sites[0].xy,head.missing,radius);
}

function patch(rows,rec,old,value){
 const token=JSON.stringify(old);
 check(rows[rec.i].split(token).length===2,'不能唯一定位孔位或引脚字段');
 rows[rec.i]=rows[rec.i].replace(token,()=>JSON.stringify(value));
}
export function validateSelection(req,preview){
 check(equal(req,{action:'rekey-headers',...preview,acceptFootprintChange:true,trialOnly:true}),
  '请按当前图纸、焊盘和全部共用实例逐个确认，禁止修改坐标或目标网络');
}
export function headerPlan(src,data,sch,req){
 const inspection=camInspection(src,data),{proof,index,report,files}=inspection;
 const {state:{b,host,idx}}=proof;
 check(sch&&data.pair&&!report.ratlines&&!report.unresolved&&!b.guardFailures.length&&
  ![1,2,12,15,16,47,50].some(k=>b.lockedLayers.has(k)),'缺少图纸、存在飞线或相关层已锁定');
 const sheets=matchSheets(data,sch,[],inspection);
 const heads=sheets.headers.sort((a,b)=>a.ref.localeCompare(b.ref,'en',{numeric:true}));
 check(heads.length>0,'没有匹配的双排插针差异');
 const fp=one(host.filter(c=>c.ref===heads[0].ref),'器件位号不唯一').fp;
 const users=host.filter(c=>c.fp===fp);
 check(users.length===heads.length&&users.every(c=>heads.some(h=>h.ref===c.ref)),'共用封装实例未全部匹配');
 const entries=records(b,fp),library=entries.filter(e=>e.doc===fp),board=entries.filter(e=>e.doc===b.uuid);
 const canvas=one(library.filter(e=>e.h.type==='CANVAS'),'封装原点不唯一').v;
 check(canvas.originX===0&&canvas.originY===0,'仅支持封装中心原点');
 const pads=library.filter(e=>e.h.type==='PAD'),markers=library.filter(e=>e.h.type==='FILL'&&e.v.layerId===50);
 check(pads.length===9&&markers.length===9&&library.some(e=>e.h.type==='LAYER'&&
  e.h.id===key('LAYER',50)&&e.v.layerType==='PIN_SOLDERING'&&!e.v.locked),'未识别完整焊接标记');
 for(const {v} of pads){
  const n=+v.num;
  check(free(v)&&v.layerId===12&&v.plated===true&&v.hole?.holeType==='ROUND'&&v.padAngle===0&&
   v.padOffsetX===0&&v.padOffsetY===0&&equal(v.specialPad,[])&&
   [1,3,4,5,6,7,8,9,10].includes(n)&&v.centerX===100*(Math.floor((n-1)/2)-2)&&
   v.centerY===(n%2?-50:50),'排针布局、孔形或锁定状态不支持');
  one(markers.filter(r=>r.v.path?.[0]?.[1]===v.centerX&&r.v.path[0][2]===v.centerY),'焊接标记缺失或重复');
 }
 const target=one(pads.filter(e=>e.v.num==='9'),'未找到唯一的 9 脚'),v=target.v;
 const adjacent=one(pads.filter(e=>e.v.num==='10'),'缺少邻接焊盘').v;
 const marker=one(markers.filter(e=>equal(e.v.path,[['CIRCLE',200,-50,e.v.path?.[0]?.[3]]])),'无法定位 9 脚标记');
 check(free(marker.v)&&marker.v.fillStyle==='SOLID'&&marker.v.path[0][3]>0&&v.hole.width===v.hole.height&&
  v.defaultPad.padType==='ELLIPSE'&&v.defaultPad.width===v.defaultPad.height&&v.defaultPad.width>v.hole.width&&
  v.defaultPad.width<100&&equal(v.defaultPad,adjacent.defaultPad)&&equal(v.hole,adjacent.hole)&&
  v.topSolderExpansion===adjacent.topSolderExpansion&&v.bottomSolderExpansion===adjacent.bottomSolderExpansion,
  '焊盘、孔径或标记与相邻孔不匹配');
 const rows=b.rows.slice();
 patch(rows,target,v,{...v,num:'2',centerX:-200,centerY:50});
 patch(rows,marker,marker.v.path,[['CIRCLE',-200,50,marker.v.path[0][3]]]);
 const expected=structuredClone(proof.netlist);
 const gtl=plotStream(files.get('Gerber_TopLayer.GTL')).commands;
 const items=heads.map(h=>{
  const c=one(users.filter(k=>k.ref===h.ref),'共用实例匹配失败');
  const part=idx.parts.get(c.id).v;
  const [x,y]=[part.x-index.origin[0],part.y-index.origin[1]];
  check(free(part)&&free(c)&&c.layer===1&&c.angle===0&&c.pads.length===9&&h.pitch===100&&
   xy(h.missing,[x-200,y+50])&&xy(h.extra,[x+200,y-50])&&near(h.sites[8].diameter,v.hole.height)&&
   !sheets.channelRefs.includes(h.ref),'孔位与器件变换、通道或锁定状态不符');
  const m=one(board.filter(e=>e.h.type==='PAD_NET'&&e.h.id===key('PAD_NET',c.id,'9',target.h.id)),'缺少旧脚映射');
  const next=key('PAD_NET',c.id,'2',target.h.id);
  check(m.v.padNet===''&&m.v.padLen===null&&!m.v.partitionId&&!board.some(e=>e.h.id===next),'原 9 脚不是空网或目标已占用');
  patch(rows,m,m.h,{...m.h,id:next});patch(rows,m,m.v,{...m.v,padNet:h.net});
  const pins=expected.components[c.uid].pinInfoMap;
  check(pins[9].net===''&&pins[1].net===h.net&&!pins[2],'原始逻辑引脚不匹配');
  pins[2]={...pins[9],number:'2',net:h.net};delete pins[9];
  const fill=one(board.filter(e=>e.h.type==='FILL'&&e.v.netName===h.net&&e.v.layerId===1),'需要唯一的同网电源铜区');
  return {ref:h.ref,id:c.id,uid:c.uid,from:h.extra,to:h.missing,net:h.net,schematic:h.sch,diameter:h.sites[8].diameter,
   firstDiameter:h.sites[0].diameter,copperMargin:witness(fill.v,index.origin,gtl,h,v.defaultPad.width/2)};
 });
 const comparison=comparePins(expected.components,data.pair.value.schematic.components);
 check(items.every(t=>comparison.names.get(t.net)===t.schematic&&!comparison.differences.some(x=>x.ref===t.ref))&&
  comparison.differences.length<sheets.differences.length,'试算后引脚或完整网络端点仍有冲突');
 const candidate=rows.join('\n');
 const preview={sha256:b.digest,schematicHash:sch.digest,candidateHash:sha(candidate),fp,local:target.h.id,items};
 const plan={preview,candidate,inspection,expected,sheets,comparison,board};
 if(req!==undefined){
  if(Object.hasOwn(req,'localLibrary')){
   const {localLibrary,...base}=req;
   validateSelection(base,preview);
   plan.mirror=headerMirror(sch,plan);
   check(equal(plan.mirror.approval,localLibrary),'本地封装图页或修订指纹变化');
  }else validateSelection(req,preview);
 }
 return plan;
}
