// Read the specific non-ZIP64, deflated archives written by the local editor.
// No archive entries are ever extracted to the file system.
import {inflateRawSync,crc32} from 'node:zlib';
import {sha} from './copper.mjs';
const check=(v,m)=>{if(!v)throw Error(m)};
export function readArchive(cam,target){
 const v=cam?.value;
 check(cam?.ok===true&&['uuid','parentProjectUuid','tabId','documentType'].every(k=>target[k]&&v.target?.[k]===target[k]),
  '制版包与当前 PCB 不属于同一图页');
 check(typeof v.archive==='string'&&v.archive.length<=90e6,'制版包过大或无效');
 const z=Buffer.from(v.archive,'base64'),end=z.length-22,u=i=>z.readUInt16LE(i),n=i=>z.readUInt32LE(i);
 check(end>0&&z.length===v.size&&z.toString('base64')===v.archive&&n(end)===0x06054b50&&!n(end+4)&&
  u(end+8)===u(end+10)&&u(end+8)<=80&&!u(end+20)&&n(end+16)+n(end+12)===end,'制版包目录不完整');
 const files=new Map(),decode=b=>new TextDecoder('utf8',{fatal:true}).decode(b);
 let i=n(end+16),p=0,total=0;
 for(let j=0;j<u(end+8);j++){
  check(i+46<=end&&n(i)===0x02014b50&&[0,2048].includes(u(i+8))&&u(i+10)===8&&!u(i+34)&&
   n(i+42)===p&&n(p)===0x04034b50&&u(p+6)===u(i+8)&&u(p+8)===8&&
   [0,4,8].every(k=>n(p+14+k)===n(i+16+k))&&u(p+26)===u(i+28),'不支持的 ZIP 条目');
  const name=decode(z.subarray(i+46,i+46+u(i+28)));
  check(/^[\p{L}\d_-]+\.[A-Za-z\d]+$/u.test(name)&&!files.has(name)&&
   name===decode(z.subarray(p+30,p+30+u(p+26))),'重复或无效制版文件名');
  const start=p+30+u(p+26)+u(p+28),size=n(i+24);
  p=start+n(i+20);total+=size;
  check(size>0&&size<=40e6&&total<=150e6&&p<=n(end+16),'制版包条目越界');
  const buf=inflateRawSync(z.subarray(start,p),{maxOutputLength:size});
  check(buf.length===size&&crc32(buf)===n(i+16),'制版文件校验失败 '+name);
  files.set(name,decode(buf));
  i+=46+u(i+28)+u(i+30)+u(i+32);
 }
 check(p===n(end+16)&&i===end,'制版包尾部异常');
 return files;
}
export function camFiles(cam,target){
 const files=readArchive(cam,target);
 for(const k of ['Gerber_TopLayer.GTL','Gerber_BottomLayer.GBL','Gerber_BoardOutlineLayer.GKO',
  'Drill_PTH_Through.DRL','Drill_PTH_Through_Via.DRL','Drill_NPTH_Through.DRL','FlyingProbeTesting.json'])
  check(files.has(k),'缺少 '+k);
 return files;
}
// Aperture numbers vary between exports. Resolve each use in order, retaining
// all macro bodies and all drawing operations, including layer polarity.
export function plotStream(s){
 const shapes=new Map(),used=new Set(),commands=[];
 let drawing=false;
 for(const l of s.split(/\r?\n/)){
  const add=/^%ADD([1-9]\d+)([A-Za-z][\w]*(?:,[^*%]+)?)\*%$/.exec(l);
  if(add){
   check(!drawing&&!shapes.has(add[1]),'光圈定义异常');
   shapes.set(add[1],add[2]);continue;
  }
  const t=/^G54D(\d+)\*$/.exec(l);
  if(t){
   check(shapes.has(t[1]),'光圈未定义');
   drawing=true;used.add(t[1]);commands.push('SELECT '+shapes.get(t[1]));continue;
  }
  if(/^G0[123]X/.test(l))drawing=true;
  check(!l||/^(?:G04 [^*]*\*|G(?:36|37|75)\*|G0[123]X-?\d+Y-?\d+(?:I-?\d+J-?\d+)?D0[123]\*|%AM[^%]+%|%(?:FSLAX45Y45|MOMM|LP[DC])\*%|M02\*)$/.test(l),
    '未知光绘指令 '+l.slice(0,60));
  commands.push(l);
 }
 check(commands.filter(Boolean).at(-1)==='M02*'&&['M02*','%MOMM*%','%FSLAX45Y45*%'].every(s=>commands.filter(l=>l===s).length===1),'光绘不完整');
 return {commands:commands.join('\n'),unused:shapes.size-used.size};
}
// In absolute metric track strokes EasyEDA sometimes moves to the point
// just reached. Only fold that exact no-op. Never alter regions, flashes,
// tool switches, polarity, arcs or a move with different coordinates.
export function redundantTrackMoves(stream){
 const lines=stream.split('\n')
 if(lines.filter(l=>l==='%FSLAX45Y45*%').length!==1)return stream
 let track=false,absolute=false
 return lines.filter((line,i)=>{
  if(line==='%FSLAX45Y45*%')absolute=true
  if(line==='G04 Track Start*')track=absolute
  // An explicit circular draw stays in the track section. It is never
  // folded, and only a following pair of absolute G01 commands can match.
  else if(track&&!/^(?:SELECT C,[\d.]+|G01X-?\d+Y-?\d+D0[12]\*|G0[23]X-?\d+Y-?\d+I-?\d+J-?\d+D01\*)$/.test(line))track=false
  return !track||!line.endsWith('D02*')||lines[i-1]!==line.slice(0,-2)+'1*'
 }).join('\n')
}
export function fileDigests(files,resolve=false){
 return Object.fromEntries([...files].map(([name,s])=>[name,sha((resolve&&name.startsWith('Gerber_')?redundantTrackMoves(plotStream(s).commands):s).replace(
  /^(G04 EasyEDA Pro v[\w.]+, |;EasyEDA Pro Client v[\w.]+, )\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?=\*?\r?$)/gm,'$1'))]));
}
const pos='(-?\\d+\\.\\d{1,5})';
const point=new RegExp('^X'+pos+'Y'+pos+'(?:G85X'+pos+'Y'+pos+')?$');
// Only the explicit-decimal, absolute metric round and G85 output is supported.
export function drillFile(text,layer){
 const rows=text.split(/\r?\n/).filter(Boolean);
 const data=rows.filter(s=>!s.startsWith(';')),tools=new Map(),result=[];
 check(rows[0]===';TYPE='+(layer.startsWith('NPTH')?'NON_PLATED':'PLATED')&&rows[1]===';Layer: '+layer&&
  data.shift()==='M48'&&data.shift()==='METRIC,LZ,0000.00000'&&data.pop()==='M30','不支持的钻孔文件或单位');
 while(data[0]?.startsWith('T')){
  const m=/^(T\d+)C(\d+\.\d{1,5})$/.exec(data.shift());
  check(m&&+m[2]>0&&!tools.has(m[1]),'钻头表无效');
  tools.set(m[1],+m[2]/.0254);
 }
 check(data.shift()==='%'&&data.shift()==='G05'&&data.shift()==='G90','钻孔坐标模式不明');
 let tool;
 for(const s of data){
  if(tools.has(s)){tool=tools.get(s);continue}
  const m=point.exec(s);
  check(tool&&m,'无法核对钻孔行 '+s.slice(0,48));
  const slot=m[3]!==undefined,[x,y,u=x,v=y]=m.slice(1).map(x=>x===undefined?undefined:+x/.0254);
  check([x,y,u,v].every(x=>Math.abs(x)<1e6),'钻孔坐标异常');
  result.push({xy:[(x+u)/2,(y+v)/2],diameter:tool,length:tool+Math.hypot(u-x,v-y),
    angle:Math.atan2(v-y,u-x)*180/Math.PI,slot});
 }
 return result;
}
// Positive rectangular and obround flashes, plus optional circles. Reject polarity changes, transformations
// or unsupported commands rather than silently rendering an incomplete bridge.
export function topRects(text){return topPadFlashes(text).filter(p=>p.kind==='RECT').map(({kind,...p})=>p)}
export function topPadFlashes(text,includeRound=false){
 plotStream(text);
 const rows=text.split(/\r?\n/).filter(Boolean);
 check(rows.includes('%FSLAX45Y45*%')&&rows.includes('%MOMM*%')&&rows.at(-1)==='M02*'&&
  rows.filter(l=>l.startsWith('%')).every(l=>/^%(?:AM|ADD)/.test(l)||l==='%FSLAX45Y45*%'||l==='%MOMM*%')&&
  rows.every(l=>/^(?:%|G(?:04 |75\*|36\*|37\*|0[123]X|54D)|M02\*)/.test(l)),'不支持的顶层光绘格式或极性');
 const shapes=new Map(),seen=new Set(),flashes=[];
 let active=false,tool,sections=0;
 for(const l of rows){
  const a=/^%ADD(\d+)(.+)\*%$/.exec(l);
  if(a){
   check(!seen.has(a[1]),'光圈重复');seen.add(a[1]);
   const r=/^([RO]),([\d.]+)X([\d.]+)$/.exec(a[2]);
   if(r)shapes.set(a[1],[+r[2]/.0254,+r[3]/.0254,r[1]==='R'?'RECT':'OVAL']);
   const c=includeRound&&/^C,(\d+(?:\.\d+)?)$/.exec(a[2]);
   if(c)shapes.set(a[1],[+c[1]/.0254,+c[1]/.0254,'ELLIPSE']);
  }
  if(l==='G04 Pad Start*'){active=true;sections++;tool=undefined}
  if(l==='G04 Pad End*'){check(active,'焊盘段不完整');active=false}
  if(!active)continue;
  const t=/^G54D(\d+)\*$/.exec(l);
  if(t){tool=t[1];check(seen.has(tool),'未定义的光圈');continue}
  if(!l.includes('D03'))continue;
  const m=/^G01X(-?\d+)Y(-?\d+)D03\*$/.exec(l);
  check(tool&&m,'不支持的焊盘曝光');
  if(shapes.has(tool)){
   const [w,h,kind]=shapes.get(tool);
   flashes.push({kind,xy:[+m[1]/2540,+m[2]/2540],w,h});
  }
 }
 check(!active&&sections===1,'顶层焊盘段缺失');
 return flashes;
}
