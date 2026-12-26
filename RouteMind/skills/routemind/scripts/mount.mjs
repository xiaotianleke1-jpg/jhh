// Footprint coordinates are absolute within their own canvas. Placement
// rotates around that canvas origin, independently of the PCB canvas origin.
export function libraryOrigin(records){
  const canvases=records.filter(r=>(r.type??r.h?.type)==='CANVAS');
  if(canvases.length>1)throw Error('封装画布重复，无法确定原点');
  const origin=canvases[0]?.v;
  if(!origin||origin.originX===undefined&&origin.originY===undefined)return [0,0];
  if(![origin.originX,origin.originY].every(Number.isFinite))throw Error('封装原点不完整');
  return [origin.originX,origin.originY];
}
export function mount([x,y],instance,origin){
  const {x:tx,y:ty,angle=0}=instance;
  if(![x,y,tx,ty,angle,...origin].every(Number.isFinite))throw Error('封装放置坐标异常');
  const a=angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a),dx=x-origin[0],dy=y-origin[1];
  return [tx+(dx*c-dy*s),ty+(dx*s+dy*c)];
}
