// Local human review of independently captured versions of a board.
// Does not launch the host or modify a project.
import {join,resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readdirSync,readFileSync} from 'node:fs';
import {project,json,write} from './agent-host.mjs';
import {reviewCopper} from './plane.mjs';
import {allPairs,fillGrid,boundaryDistance,pairStats} from './plane-width.mjs';
const check=(ok,m)=>{if(!ok)throw Error(m)};
function load(dir){
 const p=project(dir),data={};
 check(p.schematic?.digest,'缺少原理图');
 for(const name of readdirSync(dir))if(/^host-\w+\.json$/.test(name))data[name.slice(5,-5)]=json(join(dir,name));
 check(data.cam&&data.drc&&data.net&&data.pair&&data.pads,'请选含原生记录的 source 或 poured 目录');
 const review=reviewCopper(p.src,data,p.schematic);
 p.unchanged();
 return {p,review};
}
export function planeSample(regions,net,layer,ids){
 const set=regions.get(layer)?.filter(g=>g.net===net&&g.vias.length);
 check(set?.length===1,'需要唯一、可定位的同网覆铜区域。请检查分区、分离的铜岛或网络名称');
 const region=set[0],site=new Map(region.vias.map(t=>[t.id,t.a]));
 const keys=ids??[...site.keys()].sort();
 check(keys.length>=2&&keys.length<=96&&site.size===region.vias.length&&site.size===keys.length&&
  keys.every(k=>site.has(k)),'网内过孔标识或数量发生变化，或超出 2 至 96 个孔的范围');
 const xy=keys.map(k=>site.get(k));
 const matrices=[1,.8].map(step=>{
  const grid=fillGrid(region.path,step);
  boundaryDistance(grid);return allPairs(grid,xy);
 });
 return {keys,xy,matrices,path:region.path.map(t=>t.map(n=>+n.toFixed(4)))};
}
export function comparePlane(dirs,net,layer){
 check(dirs.length>=2&&dirs.length<=4&&net&&Number.isInteger(layer)&&layer>0,'需要网络、层号、基准版和一至三份待比较的记录');
 const sources=dirs.map(load),versions=[];
 const original=sources[0].p;
 let ids;
 for(const {p,review} of sources){
  check(p.b.uuid===original.b.uuid&&p.schematic.digest===original.schematic.digest&&
   p.b.layers.has(layer)&&p.b.layers.get(layer)===original.b.layers.get(layer),'工程、图页或层定义不一致');
  check(!versions.some(v=>v.hash===p.b.digest),'同一版板图重复输入');
  const {keys,xy,matrices,path}=planeSample(review.regions,net,layer,ids);
  ids=keys;
  const stats=matrices.map((m,i)=>pairStats(versions[0]?.matrices[i]??m,m));
  const {status}=review.audit;
  versions.push({hash:p.b.digest,path,xy,matrices,stats,drc:status.rows.length,ratlines:status.rats.length,
   diskOnly:review.report.diskOnly,format:review.report.format});
 }
 for(const {p} of sources)p.unchanged();
 return {status:'HOLD',net,layer,versions};
}
export function planePage(data){
 const s=JSON.stringify(data).replaceAll('<','\\u003c');
 return readFileSync(new URL('./compare-plane.html',import.meta.url),'utf8').replace('/*DATA*/',()=>s);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [out,net,layer,...dirs]=process.argv.slice(2);
  check(out&&extname(out).toLowerCase()==='.html','用法  node compare-plane.mjs 新页面.html 网络 层号 原始记录 版本一 [版本二] [版本三]');
  const result=comparePlane(dirs,net,Number(layer));
  write(out,planePage(result));
  for(const [i,v] of result.versions.entries())console.log(i,JSON.stringify(v.stats));
  console.log('HOLD · 供电对照 '+resolve(out));
 }catch(e){console.error(String(e.message??e).slice(0,360));process.exitCode=1}
}
