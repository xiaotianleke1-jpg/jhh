// Additional conservative exclusions for the differential router.
// These are never electrical terminals and never replace native DRC.
import {arcGeometry,chords} from './arcs.mjs';
import {libraryOrigin,mount} from './mount.mjs';
const finite=Number.isFinite;
function check(ok){if(!ok)throw Error('不能建立避让轮廓');}
const copper=new Set(['TOP','BOTTOM','SIGNAL','PLANE','INTERNAL']);
function boundary(path){
  check(Array.isArray(path)&&path.length>=6&&path.slice(0,2).every(finite));
  const vertices=[path.slice(0,2)];
  let padding=0;
  for(let i=2;i<path.length;){
    const op=path[i];
    if(op==='L'||op==='ARC')i++;
    const angle=op==='ARC'?path[i++]:null;
    const p=[path[i++],path[i++]];
    check(p.every(finite));
    if(op==='ARC'){
      const {points,error}=chords(arcGeometry(vertices.at(-1),p,angle));
      padding=Math.max(padding,error);
      vertices.push(...points.slice(1));
    }else vertices.push(p);
  }
  check(vertices.length>=4&&vertices[0].every((x,i)=>x===vertices.at(-1)[i]));
  return {vertices,padding};
}
function guard(item,instance){
  const {type,v}=item;
  const local=p=>{
    check(p.every(finite));
    if(!instance)return p;
    return mount(p,instance,instance.origin);
  };
  if(type==='PAD'){
    const pad=v.defaultPad,h=v.hole,p=[v.centerX,v.centerY],a=local(p);
    check(pad&&!v.specialPad?.length);
    let r,profile;
    if(pad.padType==='POLYGON'){
      const {vertices,padding}=boundary(pad.path);
      if(instance&&v.layerId===1&&!h&&!v.padOffsetX&&!v.padOffsetY&&!v.plated)
        profile={vertices:vertices.map(local),padding};
      // An enclosing disk remains conservative regardless of pad rotation.
      r=padding+Math.max(...vertices.map(([x,y])=>Math.hypot(x-p[0],y-p[1])));
    }else{
      check(['RECT','OVAL','ELLIPSE'].includes(pad.padType)&&[pad.width,pad.height].every(x=>finite(x)&&x>0));
      r=Math.hypot(pad.width,pad.height)/2;
    }
    if(h){
      check(['ROUND','SLOT'].includes(h.holeType)&&[h.width,h.height].every(x=>finite(x)&&x>0));
      r=Math.max(r,Math.hypot(h.width,h.height)/2);
    }
    r+=Math.hypot(v.padOffsetX??0,v.padOffsetY??0);
    check(finite(r)&&r>0);
    return {a,b:a,r,...(profile?{profile}:{}),reason:pad.padType==='POLYGON'?'多边形焊盘包络':'焊盘和孔包络'};
  }
  const path=Array.isArray(v.path?.[0])?v.path[0]:v.path;
  check(Array.isArray(path)&&(!Array.isArray(v.path[0])||v.path.length===1));
  const extra=(v.width??0)/2;
  check(finite(extra)&&extra>=0);
  if(path[0]==='CIRCLE'&&path.length===4){
    const a=local(path.slice(1,3));check(finite(path[3])&&path[3]>0);
    return {a,b:a,r:path[3]+extra,reason:type==='REGION'?'封装区域':v.layerId===12?'槽孔':'圆形铜包络'};
  }
  let vertices,padding=0;
  if(path[0]==='R'){
    const [,x,y,w,h,angle,r]=path;
    check(angle===0&&r===0&&[x,y,w,h].every(finite)&&w>0&&h>0);
    vertices=[[x,y],[x+w,y],[x+w,y-h],[x,y-h]];
  }else ({vertices,padding}=boundary(path));
  vertices=vertices.map(local);
  return {a:vertices[0],b:vertices[1],r:0,vertices,padding:padding+extra,
    reason:type==='POLY'?'圆角板框':type==='REGION'?'约束区域':'实心铜区'};
}
export function routingGuards(docs,layers,unsupported){
  const pcb=docs.find(d=>d.type==='PCB'),missing=new Set(unsupported.map(u=>u.id));
  const guards=[],failed=[],library=new Map(),refs=new Map();
  for(const d of docs)if(d.type==='FOOTPRINT')library.set(d.uuid,d.records);
  for(const {type,v} of pcb.records)if(type==='ATTR'&&v.key==='Footprint')refs.set(v.parentId,v.value);
  const add=(item,id,instance)=>{
    const {type,v}=item;
    const outline=type==='POLY'&&v.polyType==='BOARD_OUTLINE';
    if(!outline&&v.layerId!==12&&!copper.has(layers.get(v.layerId)))return;
    if(type==='PAD'&&!missing.has(id))return;
    if(type==='REGION'&&!instance&&v.regionType!=='CONSTRAINT')return;
    if(outline&&!missing.has(id))return;
    if(!['POLY','FILL','PAD','REGION'].includes(type))return;
    try{
      if(type==='POLY'&&!outline)check(v.path?.[0]==='CIRCLE');
      const g=guard(item,instance);
      const points=g.vertices??[g.a],xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),m=g.r+(g.padding??0);
      guards.push({...g,id,layer:outline||v.layerId===12||v.hole?null:v.layerId,guard:true,
        kind:outline?'OUTLINE':'KEEP_OUT',track:true,via:true,
        left:Math.min(...xs)-m,right:Math.max(...xs)+m,low:Math.min(...ys)-m,high:Math.max(...ys)+m});
    }catch{failed.push(id);}
  };
  for(const item of pcb.records){
    if(item.type==='COMPONENT'){
      const {id,v}=item;
      if(v.layerId!==1||v.pinSwap||Object.keys(v.layerIdReplacements??{}).length)continue;
      const records=library.get(refs.get(id))??[];
      const instance={...v,origin:libraryOrigin(records)};
      for(const p of records)add(p,id+'/'+p.id,instance);
    }else add(item,item.id);
  }
  return {guards,guardFailures:failed};
}
