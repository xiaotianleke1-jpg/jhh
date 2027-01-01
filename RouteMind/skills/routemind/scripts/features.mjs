// Read component-local copper without treating library records as board instances.
import {trackDistance} from './arcs.mjs';
import {libraryOrigin,mount} from './mount.mjs';
const valid=n=>Number.isFinite(n);
const requireData=(ok,msg)=>{if(!ok)throw Error(msg);};
const xy=(x,y)=>{requireData(valid(x)&&valid(y),'坐标无效');return [x,y];};
const key=(...parts)=>JSON.stringify(parts);
const rotate=([x,y],angle)=>{
  requireData(valid(angle),'角度无效');
  const a=angle*Math.PI/180;
  return [x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)];
};
const plus=([x,y],[dx,dy])=>[x+dx,y+dy];
const circle=(a,r)=>({a,b:a,r});
// Minimum radius contained in a supported pad, about its nominal centre.
export function padRadius(pad){
  if(!pad.vertices)return pad.r;
  const [a,b,c]=pad.vertices;
  return Math.min(Math.hypot(b[0]-a[0],b[1]-a[1]),Math.hypot(c[0]-b[0],c[1]-b[1]))/2;
}
function bounds(s){
  const vertices=s.vertices||[s.a,s.b];
  let left=Infinity,right=-Infinity,low=Infinity,high=-Infinity;
  for(const [x,y] of vertices){
    left=Math.min(left,x-s.r);right=Math.max(right,x+s.r);
    low=Math.min(low,y-s.r);high=Math.max(high,y+s.r);
  }
  return {...s,left,right,low,high};
}
function polygon(vertices){
  requireData(vertices.length>=3,'多边形顶点不足');
  return {vertices,r:0,a:vertices[0],b:vertices[1]};
}

export function padGeometry(v,center,angle){
  const {padType,width:w,height:h,radius}=v.defaultPad||{};
  requireData(valid(w)&&valid(h)&&w>0&&h>0,'无效焊盘尺寸');
  requireData(!v.specialPad?.length&&!v.unusedInnerLayers?.length,'分层焊盘');
  // A round, hole-free top probe is a solid disk. Keep all other special pads out.
  const probe=v.padType==='TEST'&&v.layerId===1&&padType==='ELLIPSE'&&h===w&&
    v.hole===null&&v.padOffsetX===0&&v.padOffsetY===0;
  requireData(!v.padType||v.padType==='NORMAL'||probe,'特殊焊盘');
  // Offset holes or slots may extend outside the pad. Do not silently shrink the exclusion area.
  if(v.hole){
    const hole=v.hole;
    requireData(hole.holeType==='ROUND'&&valid(hole.width)&&hole.width>=0&&
      hole.width===hole.height&&hole.width+2*Math.hypot(v.padOffsetX??0,v.padOffsetY??0)<=Math.min(w,h)+1e-6,
      '槽孔或孔超出焊盘');
  }
  const pt=(x,y)=>plus(center,rotate([x,y],angle));
  if(padType==='RECT'&&!radius)
    return polygon([pt(-w/2,-h/2),pt(w/2,-h/2),pt(w/2,h/2),pt(-w/2,h/2)]);
  if(padType==='ELLIPSE'&&h===w)return circle(center,w/2);
  if(padType==='OVAL'){
    const r=Math.min(w,h)/2,x=w/2-r,y=h/2-r;
    return {a:pt(-x,-y),b:pt(x,y),r};
  }
  throw Error('未支持的焊盘形状 '+padType);
}
function pathShape(path){
  requireData(Array.isArray(path),'缺少边界路径');
  const [op,x,y,w,h,rot,r]=path;
  if(op==='CIRCLE'&&path.length===4&&valid(w)&&w>0)return circle(xy(x,y),w);
  if(op==='R'&&path.length===7&&rot===0&&r===0&&valid(w)&&valid(h)&&w>0&&h>0)
    return polygon([xy(x,y),xy(x+w,y),xy(x+w,y-h),xy(x,y-h)]);
  const points=[xy(op,x)];
  for(let i=2;i<path.length;){
    if(path[i]==='L')i++;
    points.push(xy(path[i++],path[i++]));
  }
  return polygon(points);
}

export function collectFeatures(docs,layers){
  const features=[],unsupported=[],resolved=new Set(),links=new Map(),refs=new Map(),footprints=new Map();
  const pcb=docs.find(d=>d.type==='PCB');
  const safely=(id,fn)=>{try{fn();}catch(e){unsupported.push({id,reason:e.message});}};
  for(const d of docs)if(d.type==='FOOTPRINT'){
    if(footprints.has(d.uuid))unsupported.push({id:d.uuid,reason:'重复封装'});
    footprints.set(d.uuid,d.records);
  }
  for(const {type,id,v} of pcb.records)safely(id,()=>{
    if(type==='ATTR'&&(v.key==='Footprint'||v.key==='Designator')){
      const entry=refs.get(v.parentId)||{};
      requireData(!Object.hasOwn(entry,v.key),'重复的封装或位号属性');
      entry[v.key]=v.value;refs.set(v.parentId,entry);
    }
    // On 4.1.140, a VIA with only FOOTPRINT_NET passes format validate
    // but loses its GND assignment in native DRC. Never equate the two mappings.
    if(type==='FOOTPRINT_NET')throw Error('封装图元网络须在原生编辑器核对，禁止当作过孔焊盘映射');
    if(type==='PAD_NET'){
      const a=JSON.parse(id);
      requireData(Array.isArray(a)&&a.length===4&&a[0]==='PAD_NET'&&!links.has(id),'无效焊盘映射');
      links.set(id,v.padNet??'');
    }
  });
  function addPad(item,instance){
    const {type,v,id}=item,via=type==='VIA';
    let center=xy(v.centerX,v.centerY),angle=v.padAngle??0,net=v.netName??'',name=id,label=v.num;
    if(instance){
      center=mount(center,instance,instance.origin);
      angle+=instance.angle;
      const link=key('PAD_NET',instance.id,via?id:String(v.num),id);
      net=links.get(link)??'';
      if(via)requireData(typeof net==='string'&&net.trim(),'缺少封装过孔网络');
      resolved.add(link);
      name=instance.id+'/'+id;label=instance.ref+'.'+(via?id:v.num);
    }
    const layer=via||v.layerId===12?null:v.layerId;
    requireData(layer===null||layer===1||layer===2,'未知焊盘层');
    if(via)requireData(v.viaType==='NORMAL'&&!v.unusedInnerLayers?.length&&valid(v.viaDiameter)&&v.viaDiameter>0,'特殊封装过孔');
    const geometry=via?circle(center,v.viaDiameter/2):padGeometry(v,center,angle);
    const sourcePin=instance&&!via?{componentId:instance.id,pinNumber:String(v.num),
      mapped:links.has(key('PAD_NET',instance.id,String(v.num),id))}:{};
    features.push(bounds({...geometry,kind:via?'FP_VIA':'PAD',id:name,net,label,layer,center,...sourcePin}));
  }
  for(const item of pcb.records)safely(item.id,()=>{
    const {type,v,id}=item;
    if(type==='PAD')addPad(item);
    if(type==='COMPONENT'){
      const ref=refs.get(id),parts=footprints.get(ref?.Footprint);
      requireData(parts,'未解析到封装');
      requireData(v.layerId===1&&!v.pinSwap&&!Object.keys(v.layerIdReplacements??{}).length,'底层、引脚交换或重映射封装需原生复核');
      const inst={id,x:v.x,y:v.y,angle:v.angle??0,origin:libraryOrigin(parts),ref:ref.Designator||id};
      for(const part of parts){
        if(['PAD','VIA'].includes(part.type))safely(id+'/'+part.id,()=>addPad(part,inst));
        else if(part.type==='REGION'||[1,2,12].includes(part.v.layerId)&&['LINE','POLY','ARC','FILL'].includes(part.type))
          unsupported.push({id:id+'/'+part.id,reason:'额外封装铜或区域'});
      }
    }
    if(type==='REGION'){
      requireData(v.regionType==='PROHIBIT'&&Array.isArray(v.prohibitType),'未知区域规则');
      const types=v.prohibitType;
      requireData(types.length&&types.every(t=>['TRACK','VIA','COPPER','COMPONENT','FILL','PLANE',1,2,3,4,5,6,7,8].includes(t)),'未知禁止类型');
      const track=types.some(t=>['TRACK',1,5].includes(t)),via=types.some(t=>['VIA',3].includes(t));
      // Unknown numeric prohibitions cannot be assumed open to placement.
      const component=types.some(t=>t==='COMPONENT'||typeof t==='number');
      if(!track&&!via&&!component)return;
      requireData(v.path?.length===1&&(v.layerId===12||layers.has(v.layerId)),'有内洞或图层不明的禁布区');
      features.push(bounds({...pathShape(v.path[0]),id,layer:v.layerId===12?null:v.layerId,track,via,component,kind:'KEEP_OUT'}));
    }
    if(type==='POLY'&&v.polyType==='BOARD_OUTLINE'){
      requireData(!features.some(f=>f.kind==='OUTLINE'),'多重板框');
      features.push(bounds({...pathShape(v.path),id,layer:null,kind:'OUTLINE'}));
    }else if(['POLY','ARC','FILL'].includes(type)&&[1,2,11,12].includes(v.layerId)){
      throw Error('额外铜或板框未解析');
    }
  });
  for(const id of links.keys())if(!resolved.has(id))unsupported.push({id,reason:'未匹配的焊盘网络'});
  return {features,unsupported};
}

function inside([x,y],vertices){
  let result=false;
  for(let i=0,j=vertices.length-1;i<vertices.length;j=i++){
    const [ax,ay]=vertices[i],[bx,by]=vertices[j];
    if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)result=!result;
  }
  return result;
}

// Signed edge separation in mil. For an outline the permitted side is inside.
export function separation(s,f,lineDistance){
  if(!f.vertices){
    if(f.kind==='OUTLINE')return f.r-s.r-Math.max(...[s.a,s.b].map(([x,y])=>Math.hypot(x-f.a[0],y-f.a[1])));
    return trackDistance(s,f,lineDistance)-s.r-f.r;
  }
  const polygon=f.vertices;
  let gap=Infinity;
  for(let i=0;i<polygon.length;i++)gap=Math.min(gap,trackDistance(s,{a:polygon[i],b:polygon[(i+1)%polygon.length]},lineDistance));
  const outsideAllowed=f.kind!=='OUTLINE';
  const wrong=[s.a,s.b].some(p=>inside(p,polygon)===outsideAllowed);
  return (wrong?-gap:gap)-s.r-(f.padding??0);
}

export function hit(s,f,rules,lineDistance,avoidSame=false){
  // A keep-out is already an exclusion envelope. Extra setback is its own rule.
  const clearance=f.guard?Math.max(rules.clearanceMil,rules.keepoutMarginMil,rules.edgeMarginMil):
    f.kind==='KEEP_OUT'?rules.keepoutMarginMil:
    f.kind==='OUTLINE'?rules.edgeMarginMil:rules.clearanceMil;
  if(f.layer!==null&&!s.via&&f.layer!==s.layer)return;
  if(f.kind==='KEEP_OUT'&&!(s.via?f.via:f.track))return;
  if(!avoidSame&&f.net&&f.net===s.net)return;
  if(f.kind!=='OUTLINE'){
    const r=s.r+clearance;
    if(s.type==='ARC'){
      if(s.right+clearance<f.left||s.left-clearance>f.right||s.high+clearance<f.low||s.low-clearance>f.high)return;
    }else if(Math.max(s.a[0],s.b[0])+r<f.left||Math.min(s.a[0],s.b[0])-r>f.right||
       Math.max(s.a[1],s.b[1])+r<f.low||Math.min(s.a[1],s.b[1])-r>f.high)return;
  }
  const gap=separation(s,f,lineDistance);
  if(gap<=1e-7||gap+1e-7<clearance)return gap;
}
