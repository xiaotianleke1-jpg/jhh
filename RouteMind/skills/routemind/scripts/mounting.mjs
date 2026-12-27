import {isDeepStrictEqual as equal} from 'node:util';
import {readFileSync} from 'node:fs';
import {sha} from './copper.mjs';
import {camInspection} from './cam.mjs';
import {inspected} from './legacy.mjs';
import {isolatePours} from './pair-pours.mjs';
import {recess} from './rim-geometry.mjs';
import {compareRims} from './rim-plots.mjs';

const check=(v,m)=>{if(!v)throw Error(m)};
const key=(...a)=>JSON.stringify(a);
const close=(a,b)=>Math.abs(a-b)<.0001;
const free=v=>v?.locked===false&&!v.groupID&&!v.groupId&&!v.partitionId;
const canonical=arr=>arr.map(e=>JSON.stringify(e,(k,v)=>k==='globalIndex'?undefined:v)).sort();
const detail=e=>e.explanation.errData;
function plans({proof:{state,errors},index,report}){
 const {b,host,idx}=state;
 check(!report.unresolved&&!report.ratlines&&!b.guardFailures.length&&![1,12,47].some(k=>b.lockedLayers.has(k)),
  '需先核对飞线、未知约束和锁定层');
 const groups=[];
 for(const {ref,count,limit:ruleMil,diameter,xy,nets} of report.cases.filter(c=>c.kind==='SLOT_REVIEW')){
  const found=host.filter(c=>c.ref===ref),c=found[0];
  check(found.length===1&&/^MH\d+$/.test(ref)&&count===4&&equal(nets,['GND'])&&ruleMil>0&&free(c)&&
   c.angle===0&&c.layer===1&&c.pads.length===4&&host.filter(o=>o.fp===c.fp).length===1&&free(idx.parts.get(c.id).v),
   '只支持独立、未锁定、无旋转的顶层四瓣接地安装孔');
  const {fp,id}=c,r=diameter/2,gapMil=ruleMil+1.5;
  const canvas=idx.footprints.get(fp).filter(o=>o.h.type==='CANVAS');
  check(canvas.length===1&&canvas[0].v.originX===0&&canvas[0].v.originY===0&&
   xy.every((v,i)=>close(v+index.origin[i],[c.x,c.y][i])),'封装原点与实际孔心不符');
  let slot;
  const pads=c.pads.map(o=>{
   const local=o.id.slice(id.length),{v,index:line}=index.pads.get(key(fp,local));
   const hits=errors.filter(e=>detail(e)?.obj1===o.id&&e.errorObjType==='SMD Pad to Slot Region');
   check(hits.length===1&&hits[0].errorType==='Clearance Error in the same footprint'&&hits[0].ruleName==='DEFAULT','焊盘未对应唯一的封装内间距违规');
   const q=detail(hits[0]);
   check(q.obj2.startsWith(id)&&q.obj1Type==='SMD Pad'&&q.obj2Type==='Slot Region'&&q.minDistance===0&&
    q.clearance*10===ruleMil&&q.isInSameComponent===true&&equal(q.layerIds,[1,12]),'孔与焊盘原生规则不符');
   slot??=q.obj2.slice(id.length);
   const cut=index.cuts.get(key(fp,slot));
   check(q.obj2===id+slot&&free(cut)&&cut.fillStyle==='SOLID'&&equal(cut.path,[['CIRCLE',0,0,r]]),'圆形非金属孔不符或已锁定');
   check(free(v)&&v.layerId===1&&v.num===o.num&&o.num&&o.net==='GND'&&v.padType==='NORMAL'&&v.padAngle===0&&
    v.hole===null&&v.padOffsetX===0&&v.padOffsetY===0&&equal(v.specialPad,[])&&v.defaultPad.padType==='POLYGON'&&
    v.topSolderExpansion===null&&v.topPasteExpansion===null,'只支持无孔且未覆盖膏层、阻焊扩展的贴片接地焊盘');
   const before=v.defaultPad.path,{path:after,...info}=recess(before,r,gapMil);
   const a=info.axis;
   check((a[0]===0||a[1]===0)&&[v.centerX,v.centerY].every((n,i)=>close(n,a[i]/r*(r+info.outer)/2)),
    '焊盘锚点偏离对称轴');
   return {local,num:o.num,line,before,after,...info};
  }).sort((a,b)=>a.line-b.line);
  check(new Set(pads.map(o=>o.num)).size===4&&new Set(pads.map(o=>key(o.axis))).size===4&&
   pads.every(o=>o.outer===pads[0].outer),'四瓣分区或编号异常');
  groups.push({ref,id,fp,slot,diameter,xy,ruleMil,gapMil,pads});
 }
 check(groups.length,'未发现受支持的安装孔');
 return {source:b.digest,groups:groups.sort((a,b)=>a.ref.localeCompare(b.ref))};
}
export const mountPreview=(src,data)=>plans(camInspection(src,data));
export function selectMounts(preview,req){
 check(Array.isArray(req?.groups)&&req.groups.length,'请先选择安装孔');
 const groups=preview.groups.filter(g=>req.groups.some(s=>s.ref===g.ref));
 check(equal(req,{action:'recess-mounts',sha256:preview.source,groups,acceptContactChange:true}),
  '需逐孔确认接触面变化，且请求必须与当前预览完全一致');
 return groups;
}
function build(src,data,req){
 const input=camInspection(src,data),groups=selectMounts(plans(input),req);
 const rows=[...input.proof.state.b.rows];
 for(const {pads} of groups)for(const {line,before,after} of pads){
  const path='"path":'+JSON.stringify(before);
  check(rows[line].split(path).length===2,'无法唯一定位扇形路径');
  rows[line]=rows[line].replace(path,'"path":'+JSON.stringify(after));
 }
 return {candidate:rows.join('\n'),input,groups};
}
export const mountPlan=(src,data,req)=>build(src,data,req).candidate;

// Verify world geometry before excluding the derived polygon size and synthetic API hole.
function native(state,groups,after){
 return state.host.map(c=>{
  const g=groups.find(g=>g.id===c.id);
  if(!g)return c;
  return {...c,pads:c.pads.map(o=>{
   const p=g.pads.find(p=>c.id+p.local===o.id),path=after?p.after:p.before;
   const world=path.slice();
   for(let i=0;i<world.length;){
    if(world[i]==='L')i++;
    if(world[i]==='ARC')i+=2;
    world[i++]+=c.x;world[i++]+=c.y;
   }
   const {pad,hole,...fixed}=o;
   check(pad[0]==='POLYGON'&&pad[1].length===world.length&&world.every((x,i)=>x===pad[1][i]||
    typeof x==='number'&&close(x,pad[1][i]))&&hole?.[0]==='ROUND'&&hole.length===2&&
    Number.isFinite(hole[1])&&hole[1]>0,'宿主多边形或推导孔径异常');
   return fixed;
  })};
 }).sort((x,y)=>x.id.localeCompare(y.id));
}
export function verifyMount(src,data,req,candidate,trial,saved,raw,board,last){
 const {candidate:expected,input,groups}=build(src,data,req);
 check(candidate===expected,'候选存在额外修改');
 const poured=isolatePours(candidate,saved,raw,true);
 check(board===poured.candidate,'重铺结果与隔离重算不同');
 const a=input.proof,t=camInspection(candidate,trial),z=camInspection(board,last);
 const ids=[a.projectId,t.proof.projectId,raw.value.target.parentProjectUuid,z.proof.projectId];
 check(ids.every(Boolean)&&new Set(ids).size===4,'需四个独立工程');
 const remain=a.errors.filter(e=>!groups.some(g=>detail(e)?.obj2===g.id+g.slot&&g.pads.some(p=>detail(e).obj1===g.id+p.local)));
 const removed=groups.length*4;
 check(remain.length===a.errors.length-removed,'目标违规计数异常');
 const sameErrors=(rows,rats)=>check(!rats.length&&equal(canonical(remain),canonical(rows)),'出现飞线或非目标违规变化');
 for(const before of [raw.value.before,raw.value.after]){
  const {rows,rats}=inspected({ok:raw.ok,value:{action:'inspect',target:raw.value.target,before}},raw.value.target);
  sameErrors(rows,rats);
 }
 const initial=native(a.state,groups,false);
 let plots;
 for(const {proof:q,files,report} of [t,z]){
  sameErrors(q.errors,q.rats);
  check(equal(a.netlist,q.netlist)&&equal(a.counts,q.counts)&&equal(initial,native(q.state,groups,true))&&
   equal(input.report.holes,report.holes)&&!report.unresolved&&equal(input.report.cases.filter(c=>!groups.some(g=>g.ref===c.ref)),report.cases),
   '网表、规则、格式、钻孔或其他焊盘出现变化');
  const result=compareRims(input.files,files,groups);
  check(!plots||equal(plots,result),'重铺前后光绘复核不一致');plots=result;
 }
 return {status:'HOLD',source:sha(src),hash:sha(candidate),items:groups.map(g=>g.ref),removed,
  files:z.files.size,holes:z.report.holes.total,drc:remain.length,ratlines:0,plots,
  poured:{hash:sha(board),outlines:poured.report.outlines,changed:poured.report.changed,drc:remain.length,ratlines:0},
  warning:'只验证安装孔退让和制版变化。接地接触面积减小，须确认螺钉、垫片、阻焊与钢网要求。其余违规仍需复核，禁止直接投产。'};
}
export function mountPage(preview,verified){
 return readFileSync(new URL('mounting.html',import.meta.url),'utf8').replace('/*DATA*/',()=>JSON.stringify({preview,verified}).replaceAll('<','\\u003c'));
}
