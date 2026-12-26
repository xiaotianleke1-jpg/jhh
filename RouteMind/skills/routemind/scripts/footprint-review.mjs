import {readFileSync} from 'node:fs';
import {sha} from './copper.mjs';
import {inspectedPCB} from './legacy.mjs';
import {libraryOrigin} from './mount.mjs';

const check=(v,msg)=>{if(!v)throw Error(msg);};
const finite=Number.isFinite;
const rounded=n=>Math.round(n*1e4)/1e4;
const key=(...v)=>JSON.stringify(v);
function polygon(path){
  // Interpolate circular arcs for display only. Keep authored vertices for exact rim witnesses.
  check(Array.isArray(path)&&path.length>=6,'缺少轮廓');
  const out=[path.slice(0,2)],vertices=[out[0]];
  for(let i=2;i<path.length;){
    const op=path[i];
    if(op==='ARC'||op==='L')i++;
    const sweep=op==='ARC'?path[i++]:0,x=path[i++],y=path[i++];
    check([x,y,sweep].every(finite)&&Math.abs(sweep)<360,'不支持的路径');
    if(sweep){
      const [a,b]=out.at(-1),theta=sweep*Math.PI/180,t=2*Math.tan(theta/2);
      const cx=(a+x)/2-(y-b)/t,cy=(b+y)/2+(x-a)/t,count=Math.ceil(Math.abs(sweep)/2);
      for(let j=1;j<count;j++){
        const u=theta*j/count,c=Math.cos(u),s=Math.sin(u);
        out.push([cx+(a-cx)*c-(b-cy)*s,cy+(a-cx)*s+(b-cy)*c]);
      }
    }
    out.push([x,y]);vertices.push([x,y]);
  }
  check(out.flat().every(finite)&&key(...vertices[0])===key(...vertices.at(-1)),'轮廓未闭合');
  return {points:out,vertices};
}
function shape({h,v},id,modern){
  if(h.type==='FILL'){
    const [op,x,y,r]=v.path?.[0]||[];
    check(v.layerId===12&&v.path.length===1&&op==='CIRCLE'&&[x,y,r].every(finite)&&r>0,'仅支持圆形槽');
    return {local:h.id,type:'slot',x,y,r};
  }
  const {centerX:x,centerY:y,num,padAngle:angle=0,defaultPad:p}=v;
  const net=modern.get(key(id,num,h.id))?.v.padNet;
  check(typeof net==='string'&&[x,y,angle].every(finite)&&v.layerId===1&&!v.hole&&!v.specialPad?.length&&
    !(v.padOffsetX??0)&&!(v.padOffsetY??0),'特殊焊盘需要人工检查');
  const data={local:h.id,num,net,x,y};
  if(p.padType==='POLYGON'&&angle===0)return {...data,type:'polygon',...polygon(p.path)};
  check(p.padType==='RECT'&&!p.radius&&angle%90===0&&[p.width,p.height].every(a=>finite(a)&&a>0),'需要直角矩形或多边形');
  const [w,hg]=angle%180?[p.height,p.width]:[p.width,p.height];
  return {...data,type:'rect',w,h:hg};
}
function witness(a,b){
  if(a.type==='rect'&&b.type==='rect'){
    const dx=Math.abs(a.x-b.x)-(a.w+b.w)/2,dy=Math.abs(a.y-b.y)-(a.h+b.h)/2;
    return {gap:rounded(Math.hypot(Math.max(0,dx),Math.max(0,dy))),overlap:rounded(Math.max(0,-Math.max(dx,dy)))};
  }
  if(a.type==='slot')[a,b]=[b,a];
  if(a.type==='polygon'&&b.type==='slot'){
    const distance=Math.min(...a.vertices.map(([x,y])=>Math.abs(Math.hypot(x-b.x,y-b.y)-b.r)));
    return {rimVertex:rounded(distance)};
  }
  return {};
}
function diagnosis(group){
  const {shapes,issues}=group;
  const bridge=shapes.find(p=>p.type==='rect'&&p.num===''&&p.net==='');
  const ends=shapes.filter(p=>p.type==='rect'&&p.num&&p.net);
  if(bridge&&ends.length===2&&shapes.length===3&&ends[0].net!==ends[1].net&&
    ends.every(p=>issues.some(i=>i.ids.includes(p.local)&&i.ids.includes(bridge.local)&&i.overlap>0&&i.gapMil===0)))
    return 'BRIDGE_REVIEW';
  if(issues.length&&issues.every(i=>i.rimVertex===0&&i.gapMil===0))return 'SLOT_REVIEW';
  return 'MANUAL';
}
export function footprintAudit(src,nets,drc){
  const {uuid,n,records,modern,rows,rats}=inspectedPCB(src,nets,drc);
  const library=new Map(),components=[],lookup=new Map(),groups=new Map(),unresolved=[];
  const errors=rows.filter(e=>e.errorType==='Clearance Error in the same footprint');
  const wanted=new Set(errors.flatMap(e=>e.objs||[]));
  for(const rec of records.values()){
    const {doc,h,v}=rec;
    if(doc.docType==='FOOTPRINT'){
      if(!library.has(doc.uuid))library.set(doc.uuid,{parts:[]});
      const f=library.get(doc.uuid);
      if(h.type==='META')f.title=v.title;
      if(h.type==='CANVAS')f.origin=libraryOrigin([rec]);
      if(h.type==='PAD'||h.type==='FILL'&&v.layerId===12)f.parts.push(rec);
    }else if(h.type==='COMPONENT')components.push(rec);
  }
  for(const {h,v} of components){
    const props=n.components[v.attrs['Unique ID']].props,fp=props.Footprint,f=library.get(fp);
    for(const {h:part} of f?.parts||[]){
      const k=h.id+part.id;
      if(!wanted.has(k))continue;
      lookup.set(k,lookup.has(k)?null:{id:h.id,v,fp,f,ref:props.Designator,local:part.id});
    }
  }
  for(const e of errors){
    try{
      const d=e.explanation.errData,[a,b]=(e.objs||[]).map(id=>lookup.get(id));
      check(a&&b&&a.id===b.id&&a.local!==b.local&&e.objs.length===2&&d?.isInSameComponent===true&&
        d.obj1===e.objs[0]&&d.obj2===e.objs[1]&&[d.minDistance,d.clearance].every(finite)&&
        d.minDistance>=0&&d.minDistance<d.clearance,'无法唯一确认原生对象或间距');
      const {id,v,fp,f,ref}=a;
      check(v.layerId===1&&[v.x,v.y,v.angle].every(finite),'只展示顶层封装的局部坐标');
      const g=groups.get(id)??{id,ref,fp,title:f.title||fp,x:v.x,y:v.y,angle:v.angle,shapes:f.parts.map(p=>shape(p,id,modern)),issues:[]};
      const [s,t]=[a,b].map(o=>g.shapes.find(p=>p.local===o.local));
      const evidence=witness(s,t),gapMil=rounded(10*d.minDistance),limitMil=rounded(10*d.clearance);
      const px=d.position?.x*10-v.x,py=d.position?.y*10-v.y,angle=-v.angle*Math.PI/180;
      const x=px*Math.cos(angle)-py*Math.sin(angle)+(f.origin?.[0]??0),y=px*Math.sin(angle)+py*Math.cos(angle)+(f.origin?.[1]??0);
      // The host may reuse a single slot or pad anchor for several violations.
      // Never infer the object pair or actual contact point from this marker.
      check([x,y].every(finite)&&[s,t].some(p=>{
        const radius=p.type==='slot'?p.r:p.type==='rect'?Math.hypot(p.w,p.h)/2:
          Math.max(...p.vertices.map(([a,b])=>Math.hypot(a-p.x,b-p.y)));
        return Math.hypot(x-p.x,y-p.y)<=radius+gapMil+0.001;
      }),'违规位置与封装范围不一致');
      check(evidence.gap===undefined||Math.abs(evidence.gap-gapMil)<0.001,'局部几何与原生间距不一致');
      g.issues.push({ids:[a.local,b.local],rule:e.ruleName,gapMil,limitMil,...evidence});
      groups.set(id,g);
    }catch(err){unresolved.push({objs:e.objs,reason:err.message});}
  }
  const items=[...groups.values()].map(g=>({...g,kind:diagnosis(g)})).sort((a,b)=>a.ref.localeCompare(b.ref,'en',{numeric:true}));
  const templates=new Set(items.map(g=>g.fp)).size;
  return {status:'HOLD',uuid,source:sha(src),violations:rows.length,ratlines:rats.length,clearances:errors.length,
    templates,items,unresolved,warning:'封装局部几何仅用于复核，未判断电气意图。不能据此豁免违规或直接修改铜形。'};
}
export function footprintPage(report){
  return readFileSync(new URL('./footprint-review.html',import.meta.url),'utf8')
    .replace('/*DATA*/',()=>JSON.stringify(report).replaceAll('<','\\u003c'));
}
