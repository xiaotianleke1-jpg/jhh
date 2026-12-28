// Exact EasyEDA 4.1 metric plots for rectangular 5 x 37 mil links.
// G36 regions and pad flashes have no clear polarity here. Outside the
// verified replacements, retain the order and aperture of every draw.
import {isDeepStrictEqual as equal} from 'node:util';
import {sha} from './copper.mjs';
import {plotStream,fileDigests} from './cam-files.mjs';

const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const mask='Gerber_TopSolderMaskLayer.GTS',paste='Gerber_TopPasteMaskLayer.GTP';
const layers=['Gerber_TopLayer.GTL',mask,paste],probe='FlyingProbeTesting.json';
const roundMacro='7404b6c314efc2d7eddec469b83981ef6858be2502c5835886ff5768b270d32e';
const xy=(x,y,d)=>'G01X'+x+'Y'+y+'D0'+d+'*';
function region(x,y,solder,horizontal){
 const w=horizontal?19050:solder?8890:6350,h=horizontal?6350:19050;
 return ['G36*',xy(x-w,y-h,2),xy(x-w,y+h,1),xy(x+w,y+h,1),xy(x+w,y-h,1),xy(x-w,y-h,1),'G37*'].join('\n');
}
function expected(items,solder,after){
 const pads=new Map(),regions=new Set();
 for(const {center,ref,horizontal} of items){
  check(!horizontal||!solder,'水平补片不支持圆角扩展');
  const [x,y]=center.map(n=>Math.round(n*2540));
  // 2 mil is the DIAMETER of the RoundRect strokes. The original
  // rounded opening is 7 x 39 with 1 mil corner radii. The replacement
  // strip overlaps both straight sides, strictly inside the two ends.
  for(const side of after?[-1,1]:[-1,0,1]){
   const h=!side?5:after?15:17;
   const delta=side*(after?11:10)*2540;
   const line=xy(x+(horizontal?delta:0),y+(horizontal?0:delta),3);
   const half=h*127/10000;
   const tool=solder?['RoundRect,0.0508X-0.0635X'+half+'X0.0635X'+half,
    'RoundRect,0.0508X-0.0635X-'+half+'X-0.0635X'+half]:[horizontal?'R,'+h*254/10000+'X0.127':'R,0.127X'+h*254/10000];
   check(!pads.has(line),'重复曝光位置 '+ref);
   pads.set(line,tool);
  }
  if(after)regions.add(region(x,y,solder,horizontal));
 }
 return {pads,regions};
}
// On large repours the editor may reorder independent positive straight
// strokes at the end of the pour block. Keep complete, absolute segments
// (including aperture and multiplicity). Never sort arcs or region paths.
export function orderedPourStrokes(lines){
 const end=lines.indexOf('G04 Copper End*'),start=lines.indexOf('G04 Copper Start*')
 if(start<0||end<=start||lines.lastIndexOf('G04 Copper End*')!==end)return lines
 let i=end
 const strokes=[]
 while(i>=start+4&&/^G01X-?\d+Y-?\d+D01\*$/.test(lines[i-1])&&/^C,\d+(?:\.\d+)?$/.test(lines[i-2])&&
       /^G01X-?\d+Y-?\d+D02\*$/.test(lines[i-3])){
  strokes.push(JSON.stringify(lines.slice(i-3,i)))
  i-=3
 }
 const next=lines.slice(end+1).find(t=>/^G0[123]X/.test(t))
 if(!strokes.length||next&&!next.endsWith('D02*')&&!next.endsWith('D03*'))return lines
 return [...lines.slice(0,i),...strokes.sort(),...lines.slice(end)]
}
export function compareLinkLayer(before,after,items,solder=false,repoured=false){
 function residual(text,changed){
  const {pads,regions}=expected(items,solder,changed);
  const lines=plotStream(text).commands.split('\n').filter(Boolean);
  const macros=lines.filter(l=>l.startsWith('%AMRoundRect*'));
  check(!solder||macros.length===1&&sha(macros[0])===roundMacro,'阻焊圆角宏未经确认');
  const rest=[];
  let tool,section,open=false,started=false,needMove=false;
  for(let i=0;i<lines.length;i++){
   const line=lines[i];
   check(!line.startsWith('%LP'),'有极性切换，无法核对桥接铜');
   if(line.startsWith('G04 ')){
    section=line;
    if(line==='G04 PolygonModel Start*')continue;
    if(/^G04 EasyEDA Pro v[\w.]+, \d{4}-\d\d-\d\d \d\d:\d\d:\d\d\*$/.test(line)){rest.push(line.split(',')[0]);continue}
   }
   if(line.startsWith('SELECT ')){tool=line.slice(7);continue}
   if(line==='G36*'){
    check(!open,'嵌套光绘区域');
    if(section==='G04 PolygonModel Start*'&&regions.delete(lines.slice(i,i+7).join('\n'))){i+=6;needMove=true;continue}
    open=true;started=false;
   }else if(line==='G37*'){
    check(open&&started,'未确认的光绘区域');open=false;
   }else if(/^G0[123]X/.test(line)){
    if(line.endsWith('D03*')&&pads.has(line)){
     check(!open&&section==='G04 Pad Start*'&&pads.get(line).includes(tool),'桥接焊盘光圈或位置异常');
     pads.delete(line);needMove=true;continue;
    }
    // After skipping a target exposure, do not inherit its endpoint for a stroke.
    check(!needMove||!line.endsWith('D01*'),'目标之后的走线依赖隐式起点');
    needMove=false;
    if(open){
     check((started||line.endsWith('D02*'))&&!line.endsWith('D03*'),'区域起点或操作不符');
     started=true;
    }else if(!line.endsWith('D02*')){
     check(tool,'缺少光圈');rest.push(tool);
    }
   }
   rest.push(line);
  }
  check(!open&&!pads.size&&!regions.size,'桥接光绘缺少预期的焊盘或矩形');
  return sha((repoured?orderedPourStrokes(rest):rest).join('\n'));
 }
 check(residual(before,false)===residual(after,true),'桥接之外的光绘内容发生变化');
}
const close=(a,b)=>Math.abs(a-b)<.001;
export function compareLinkProbe(before,after,items,numbered=false){
 const {pins:a,...p}=before,{pins:b,...q}=after;
 check(equal(p,q)&&equal(a.fields,b.fields)&&a.rows.length===b.rows.length+items.length,'飞针器件或行数变化');
 const links=new Map(items.map(t=>[t.ref,t])),seen=new Set(),names=new Map(),reverse=new Map();
 let j=0;
 for(const raw of a.rows){
  const x=raw.slice(1),m=(numbered?/^(.+)_(1|2|3)$/:/^(.+)_(1|2|999)$/).exec(x[0]),t=m&&links.get(m[1]);
  if(t){
   const mid=m[2]===(numbered?'3':'999'),at=t.horizontal?1:2,other=3-at;
   const h=(!!(x[12]%180)!==!!t.horizontal)?8:9,w=h===8?9:8;
   const dy=x[at]-t.center[at-1];
   if(numbered)check(/^NET_\d+$/.test(x[5])||!mid&&x[5]===t.nets[+m[2]-1],'飞针与采样网名不符 '+t.ref);
   check(!seen.has(x[0])&&x[3]==='T'&&x[4]==='SMD'&&x[7]==='R'&&x[12]%90===0&&
    close(x[other],t.center[other-1])&&close(Math.abs(dy),mid?0:10)&&x[h]===(mid?5:17)&&x[w]===5,'飞针原焊盘形状异常');
   seen.add(x[0]);
   if(mid)continue;
   x[h]=15;x[at]=+(x[at]+Math.sign(dy)).toFixed(5);
  }
  const y=b.rows[j++]?.slice(1);
  check(y,'飞针缺行');
  const old=x[5],next=y[5];
  if(/^NET_\d+$/.test(old)&&/^NET_\d+$/.test(next)){
   check((!names.has(old)||names.get(old)===next)&&(!reverse.has(next)||reverse.get(next)===old),'飞针自动编号发生合并或分裂');
   names.set(old,next);reverse.set(next,old);x[5]=next;
  }
  check(equal(x,y),'飞针编号、形状、网络或位置不符 '+x[0]);
 }
 check(j===b.rows.length&&seen.size===items.length*3,'飞针未覆盖全部铜桥');
 return j;
}
export function compareLinkFiles(before,after,items,numbered=false){
 const other=files=>fileDigests(new Map([...files].filter(([name])=>!layers.includes(name)&&name!==probe)),true);
 const keep=other(before);
 check(equal(keep,other(after)),'非目标制版文件变化');
 for(const name of layers){
  try{compareLinkLayer(before.get(name),after.get(name),items,!numbered&&name===mask,numbered&&name===layers[0])}
  catch(e){throw Error(name+' '+e.message)}
 }
 const rows=compareLinkProbe(JSON.parse(before.get(probe)),JSON.parse(after.get(probe)),items,numbered);
 return {regions:items.length*3,otherFiles:Object.keys(keep).length,probeRows:rows};
}
