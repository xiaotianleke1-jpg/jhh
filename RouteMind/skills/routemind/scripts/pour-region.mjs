// Positive Gerber regions in EasyEDA's copper section. Only use centres
// strictly inside a contour as witnesses. Stroked borders are excluded.
import {plotStream} from './cam-files.mjs';
const check=(ok,message)=>{if(!ok)throw Error(message)};
const tau=2*Math.PI;
export function copperRegions(text,origin=[0,0]){
 return readRegions(text,origin,'Copper');
}
// A pad section can mix explicit area paths with simple flashes.
// The flash selection and the aperture sizes are verified separately.
export function padRegions(text,origin=[0,0]){
 return readRegions(text,origin,'Pad');
}
// For adjacent-plane review retain both the positive interiors and
// round boundary strokes. Other callers still use interiors alone.
export function copperArtwork(text,origin=[0,0]){
 const strokes=[]
 const regions=readRegions(text,origin,'Copper',strokes)
 return {regions,strokes}
}
function readRegions(text,origin,sectionName,strokes){
 const commands=plotStream(text).commands;
 const section=commands.split('G04 '+sectionName+' Start*'),tail=section[1]?.split('G04 '+sectionName+' End*');
 check(section.length===2&&tail?.length===2&&!commands.includes('%LP')&&section[0].includes('G75*')&&
  section[0].includes('G04 Scale: 100 percent, Rotated: No, Reflected: No*'),'铜区极性、比例或分段不支持');
 const regions=[];
 let path,at,tool,total=0;
 const add=p=>{
  check(++total<500000&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<1e6),'铜区路径过大');
  if(path)path.push(p)
  else{
   check(strokes&&at&&tool>0,'描边缺少起点或圆形光圈')
   strokes.push({a:at,b:p,r:tool})
   at=p
  }
 };
 for(const row of tail[0].split('\n')){
  if(row==='G36*'){check(!path,'铜区嵌套');path=[];at=null;continue}
  if(row==='G37*'){
   check(path?.length>3&&at[0]===path[0][0]&&at[1]===path[0][1],'铜区轮廓未闭合');
   const bounds=[Infinity,Infinity,-Infinity,-Infinity];
   for(const [x,y] of path){
    bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
    bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
   }
   regions.push({path,bounds});path=null;at=null;continue;
  }
  if(!path&&strokes){
   if(!row)continue
   const aperture=/^SELECT C,(\d+(?:\.\d+)?)$/.exec(row)
   if(aperture){
    tool=+aperture[1]/.0508
    check(Number.isFinite(tool)&&tool>0&&tool<1e4,'铜区描边光圈无效')
    continue
   }
   const move=/^G01X(-?\d+)Y(-?\d+)D02\*$/.exec(row)
   if(move){at=[move[1]/2540+origin[0],move[2]/2540+origin[1]];continue}
   check(at&&tool,'铜区描边缺少光圈或起点')
  }else if(!path){
   if(sectionName==='Pad')check(!row||/^SELECT (?:C,[\d.]+|[RO],[\d.]+X[\d.]+)$/.test(row)||
    /^G01X-?\d+Y-?\d+D03\*$/.test(row),'焊盘区域外存在未知指令');
   else check(!row||/^SELECT C,[\d.]+$/.test(row)||/^G0[123]X.*D0[12]\*$/.test(row),'铜区外存在未知指令');
   continue;
  }
  const m=/^G0([123])X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D0([12])\*$/.exec(row);
  check(m&&(at?m[6]==='1':m[6]==='2'&&m[1]==='1')&&((m[1]==='1')===(m[4]===undefined)),'不支持的多轮廓或光绘插补');
  const p=[+m[2]/2540+origin[0],+m[3]/2540+origin[1]];
  if(m[1]!=='1'){
   const x=at[0]+m[4]/2540,y=at[1]+m[5]/2540;
   const r=Math.hypot(x-at[0],y-at[1]),start=Math.atan2(at[1]-y,at[0]-x),sign=m[1]==='3'?1:-1;
   check(r>0&&Math.abs(r-Math.hypot(x-p[0],y-p[1]))<.002,'铜区圆弧半径不一致');
   const angle=((Math.atan2(p[1]-y,p[0]-x)-start)*sign+tau)%tau||tau;
   const n=Math.ceil(angle/(2*Math.acos(1-Math.min(.01/r,1))));
   for(let i=1;i<n;i++){
    const a=start+sign*angle*i/n;
    add([x+r*Math.cos(a),y+r*Math.sin(a)]);
   }
  }
  add(p);at=p;
 }
 check(!path,'铜区段缺少结束标记');
 return regions;
}
export function inside(region,point,margin=.025){
 return pointWithin(region,point,margin)
}
// Repeated queries against one immutable CAM snapshot. Store only edges
// that can cross a horizontal ray or enter the margin in that row. A long
// edge is never dropped, even if it spans the entire board.
export function regionLookup(margin=.15,pitch=32){
 check(Number.isFinite(margin)&&margin>=0&&Number.isFinite(pitch)&&pitch>0,'铜区查询参数异常')
 const cache=new WeakMap()
 return (region,point)=>{
  const {bounds,path}=region,y=point[1]
  if(y<bounds[1]+margin||y>bounds[3]-margin||point[0]<bounds[0]+margin||point[0]>bounds[2]-margin)return false
  if(path.length<96)return inside(region,point,margin)
  let rows=cache.get(region)
  if(rows===undefined){
   rows=new Map()
   let entries=0
   for(let i=1;i<path.length;i++){
    const a=path[i-1][1],b=path[i][1]
    const lo=Math.floor((Math.min(a,b)-margin)/pitch),hi=Math.floor((Math.max(a,b)+margin)/pitch)
    entries+=hi-lo+1
    if(!Number.isSafeInteger(lo)||!Number.isSafeInteger(hi)||entries>8*path.length){
     rows=null;break
    }
    for(let j=lo;j<=hi;j++){
     if(!rows.has(j))rows.set(j,[])
     rows.get(j).push(i)
    }
   }
   cache.set(region,rows)
  }
  if(!rows)return inside(region,point,margin)
  return pointWithin(region,point,margin,rows.get(Math.floor(y/pitch))||[])
 }
}
function pointWithin({bounds,path},[x,y],margin,edges){
 if(x<bounds[0]+margin||x>bounds[2]-margin||y<bounds[1]+margin||y>bounds[3]-margin)return false;
 let yes=false;
 for(let j=0,n=edges?edges.length:path.length-1;j<n;j++){
  const i=edges?edges[j]:j+1
  const [a,b]=path[i-1],[u,v]=path[i];
  if((y<b)!==(y<v)&&x<a+(u-a)*(y-b)/(v-b))yes=!yes;
  if(y<Math.min(b,v)-margin||y>Math.max(b,v)+margin||x<Math.min(a,u)-margin||x>Math.max(a,u)+margin)continue;
  const dx=u-a,dy=v-b,k=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
  if(Math.hypot(x-a-k*dx,y-b-k*dy)<=margin)return false;
 }
 return yes;
}
export function regionMap(b,files,origin){
 const vias=b.shapes.filter(t=>t.via).concat(b.features.filter(f=>f.kind==='FP_VIA'));
 const layers=new Map();
 for(const [layer,type] of b.layers){
  if(!['TOP','BOTTOM','SIGNAL'].includes(type))continue;
  const name=layer===1?'TopLayer.GTL':layer===2?'BottomLayer.GBL':'InnerLayer'+(layer-14)+'.G'+(layer-14);
  const regions=copperRegions(files.get('Gerber_'+name),origin);
  for(const region of regions){
   region.vias=vias.filter(t=>inside(region,t.a));
   const names=new Set(region.vias.map(t=>t.net));
   check(names.size<=1,'同一铜区包含异网过孔，须人工核对');
   region.net=region.vias[0]?.net;
  }
  layers.set(layer,regions);
 }
 return layers;
}
