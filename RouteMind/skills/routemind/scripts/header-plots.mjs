import {isDeepStrictEqual as equal} from 'node:util';
import {lineDistance} from './copper.mjs';
import {drillFile,fileDigests,plotStream} from './cam-files.mjs';
import {matchHoles} from './cam.mjs';

const check=(ok,m)=>{if(!ok)throw Error(m)};
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const close=(a,b)=>Math.abs(a-b)<.001;
const flash=([x,y])=>'G01X'+Math.round(x*2540)+'Y'+Math.round(y*2540)+'D03*';
const stamp=/^(G04 EasyEDA Pro v[\w.]+, )\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\*$/gm;
const commands=(files,n)=>plotStream(files.get(n)).commands.replace(stamp,'$1*');

function probes(a,b,items){
 const {pins:p,...x}=JSON.parse(a),{pins:q,...y}=JSON.parse(b);
 check(equal(x,y)&&equal(p.fields,q.fields)&&p.rows.length===q.rows.length,'飞针器件或引脚数量发生变化');
 const ordered=rows=>rows.map(r=>r.slice(1)).sort((a,b)=>a[0].localeCompare(b[0])||a[1]-b[1]||a[2]-b[2]);
 const old=structuredClone(p.rows);
 for(const t of items){
  const find=(m,n)=>m.filter(r=>r[1]===t.ref+'_'+n);
  const first=find(old,1),from=find(old,9),to=find(q.rows,2);
  check([first,from,to].every(z=>z.length===2&&equal(z[0].slice(1),z[1].slice(1)))&&
   !find(old,2).length&&!find(q.rows,9).length&&first[0][6]===t.net&&/^NET_\d+$/.test(from[0][6])&&
   dist(from[0].slice(2,4),t.from)<.001&&dist(to[0].slice(2,4),t.to)<.001&&
   to[0][6]===t.net&&to[0][8]==='C'&&close(t.diameter,to[0][11]),'移孔飞针位置、网络或尺寸不符');
  for(const r of from){r[1]=t.ref+'_2';r[2]=to[0][2];r[3]=to[0][3];r[6]=t.net}
 }
 const next=ordered(q.rows),map=new Map(),back=new Map();
 for(const [i,r] of ordered(old).entries()){
  const s=next[i],a=r[5],b=s[5];
  if(/^NET_\d+$/.test(a)&&/^NET_\d+$/.test(b)){
   check((!map.has(a)||map.get(a)===b)&&(!back.has(b)||back.get(b)===a),'飞针自动网络发生合并或分裂');
   map.set(a,b);back.set(b,a);r[5]=b;
  }
  check(equal(r,s),'非目标飞针引脚、位置或网络变化');
 }
 return p.rows.length;
}

// Keep non-region commands in order. Resolve the exporter’s aperture
// numbers and permit one round exposure to move per target on each layer.
function relocated(text,items,aperture){
 const rows=text.split('\n');
 let tool;
 const hits=new Set();
 for(const [i,line] of rows.entries()){
  if(line.startsWith('SELECT '))tool=line.slice(7);
  if(!line.endsWith('D03*'))continue;
  for(const t of items){
   check(line!==flash(t.to),'新孔位置已有曝光');
   if(line!==flash(t.from))continue;
   check(tool===aperture&&!hits.has(t.ref),'曝光尺寸或数量异常');
   hits.add(t.ref);rows[i]=flash(t.to);
  }
 }
 check(hits.size===items.length,'未找到全部旧孔曝光');
 return rows.join('\n');
}
function drawing(text){
 // The drill drawing sorts flashes by coordinates within a tool run.
 return text.replace(/(?:^G01X-?\d+Y-?\d+D03\*\n)+/gm,m=>m.trim().split('\n').sort().join('\n')+'\n');
}
function region(text){
 const points=text.trim().split('\n').map((l,i)=>{
  const m=/^G01X(-?\d+)Y(-?\d+)D0([12])\*$/.exec(l);
  check(m&&m[3]===(i?'1':'2'),'仅支持单轮廓直线铺铜光绘');
  return [m[1]/2540,m[2]/2540];
 });
 check(points.length>=4&&equal(points[0],points.at(-1)),'铺铜轮廓未闭合');
 return points.slice(1).flatMap((b,i)=>equal(points[i],b)?[]:[[points[i],b]]);
}
function cancel(edges){
 const map=new Map();
 for(const [a,b] of edges){
  const key=a+'|'+b,reverse=b+'|'+a;
  if(map.get(reverse)?.length)map.get(reverse).pop();
  else {if(!map.has(key))map.set(key,[]);map.get(key).push([a,b])}
 }
 return [...map.values()].flat();
}
// Compare oriented boundaries. Exporters cut paths to interior holes and
// retrace those cuts, sometimes splitting a diagonal into two segments.
export function localChanges(before,after,sites){
 const diff=cancel([...before,...after.map(([a,b])=>[b,a])]);
 check(diff.length<=2500,'内层轮廓变化过多');
 const outside=p=>sites.every(site=>dist(p,site)>40);
 const split=[];
 for(const [a,b] of diff){
  if(sites.some(p=>dist(a,p)<=40&&dist(b,p)<=40))continue;
  const cuts=new Map([[a.toString(),a],[b.toString(),b]]);
  for(const e of diff)for(const p of e)if(lineDistance(p,p,a,b)<.001)cuts.set(p.toString(),p);
  const pts=[...cuts.values()].sort((x,y)=>dist(x,a)-dist(y,a));
  for(let i=1;i<pts.length;i++)split.push([pts[i-1],pts[i]]);
 }
 for(const [a,b] of cancel(split))check(!outside(a)&&!outside(b)&&sites.some(p=>dist(a,p)<=40&&dist(b,p)<=40),
  '移孔区域外出现额外铜面变化');
}
// EasyEDA also draws an outline stroke on the edge of each filled
// polygon. Include its half-width in the clearance, not just the fill.
function outline(text,items,after){
 const chunks=text.split('G04 Copper Start*'),tail=chunks[1]?.split('G04 Copper End*');
 check(chunks.length===2&&tail?.length===2,'内层铺铜段不唯一');
 const pass=[],constant=[],lines=[],arcs=items.map(()=>[]);
 let prev,tool,min=Infinity;
 for(const s of tail[0].split('\n')){
  if(s.startsWith('SELECT ')){tool=s;prev=null}
  const m=/^G0([123])X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D0([12])\*$/.exec(s);
  if(!m){check(!/^G0[123]X/.test(s),'未知内层曝光');pass.push(s);continue}
  const p=[m[2]/2540,m[3]/2540],start=prev;prev=p;
  if(m[6]==='2'){check(m[1]==='1','意外的弧起点');continue}
  const t=/^SELECT C,([\d.]+)$/.exec(tool);
  check(start&&t&&Number(t[1])>0,'缺少描边起点或圆形光圈');
  const width=Number(t[1])/.0254;
  if(m[1]==='1'){
   check(m[4]===undefined,'直线含圆心');
   lines.push({tool,start,p});
   if(after)for(const site of items)min=Math.min(min,lineDistance(site.to,site.to,start,p)-width/2);
   continue;
  }
  const c=[start[0]+m[4]/2540,start[1]+m[5]/2540],radius=dist(c,start);
  const id=items.findIndex(q=>dist(c,after?q.to:q.from)<.001);
  if(id<0){constant.push([tool,start,s]);continue}
  check(m[1]==='3'&&close(radius,dist(c,p))&&radius<40&&radius-width/2>34.53,'避让圆弧尺寸异常');
  if(after){
   check(close(dist(start,p),radius*2),'避让开口不是半圆');
   min=Math.min(min,radius-width/2-dist(c,items[id].to));
  }
  arcs[id].push({start,p,tool});
 }
 check(arcs.every(pair=>pair.length===2&&pair[0].tool===pair[1].tool&&equal(pair[0].p,pair[1].start)&&
  (!after||equal(pair[1].p,pair[0].start))),'缺少新旧孔位避让描边');
 return {rest:[chunks[0],pass,constant,tail[1]],lines,min,tools:arcs.map(q=>q[0].tool)};
}
function plane(before,after,items){
 const read=s=>{
  const blocks=[];
  check(!s.includes('%LPC*%'),'不支持负极性内层');
  const other=s.replace(/G36\*\n([\s\S]*?)G37\*/g,(_,body)=>{blocks.push(region(body));return 'REGION'});
  return {blocks,other};
 };
 const x=read(before),y=read(after);
 const a=outline(x.other,items,false),b=outline(y.other,items,true);
 check(equal(a.rest,b.rest)&&equal(a.tools,b.tools)&&x.blocks.length===y.blocks.length,'重铺改变了内层非目标指令');
 const sites=items.flatMap(t=>[t.from,t.to]);
 for(const tool of new Set([...a.lines,...b.lines].map(l=>l.tool))){
  const selected=q=>q.lines.filter(l=>l.tool===tool).map(l=>[l.start,l.p]);
  if(a.tools.includes(tool))localChanges(selected(a),selected(b),sites);
  else check(equal(selected(a),selected(b)),'其他描边发生变化');
 }
 let min=b.min;
 const rings=new Map(items.map(t=>[t,0]));
 for(const [i,edges] of y.blocks.entries()){
  localChanges(x.blocks[i],edges,sites);
  const remaining=cancel(edges);
  for(const t of items){
   const p=t.to;
   let filled=false;
   for(const [a,b] of remaining){
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])filled=!filled;
    if(Math.max(dist(a,p),dist(b,p))<=40)rings.set(t,rings.get(t)+1);
    min=Math.min(min,lineDistance(p,p,a,b));
   }
   check(!filled,'移孔后内层铜面仍覆盖孔心');
  }
 }
 const gap=min-.75/.0254;
 check(gap>=5&&[...rings.values()].every(n=>n>=24),'新孔内层避让不足或无法定位开口');
 return Math.floor(gap*1000)/1000;
}

export function headerPlots(a,b,items,poured){
 const x=fileDigests(a,true),y=fileDigests(b,true);
 check(equal(Object.keys(x).sort(),Object.keys(y).sort()),'制版文件清单变化');
 const layers={'Gerber_TopLayer.GTL':'C,1.5','Gerber_BottomLayer.GBL':'C,1.5',
  'Gerber_BottomSolderMaskLayer.GBS':'C,1.6016','Gerber_DrillDrawingLayer.GDD':'CharV',
  'Gerber_InnerLayer1.G1':'C,1.5','Gerber_InnerLayer2.G2':'C,1.5'};
 const holes='Drill_PTH_Through.DRL',probe='FlyingProbeTesting.json';
 for(const k of Object.keys(x))if(!Object.hasOwn(layers,k)&&k!==holes&&k!==probe)
  check(x[k]===y[k],'其他制版文件变化 '+k);
 const gaps=[];
 for(const [k,tool] of Object.entries(layers)){
  const next=commands(b,k),expected=relocated(commands(a,k),items,tool);
  if(poured&&k.startsWith('Gerber_InnerLayer'))gaps.push(plane(expected,next,items));
  else if(k.endsWith('.GDD'))check(drawing(expected)===drawing(next),'钻孔图曝光有额外变化');
  else check(expected===next,'曝光存在非预期变化 '+k);
 }
 const original=drillFile(a.get(holes),'PTH_Through'),final=drillFile(b.get(holes),'PTH_Through');
 for(const t of items){
  const hits=original.filter(h=>dist(h.xy,t.from)<.001);
  check(hits.length===1&&!hits[0].slot&&close(hits[0].diameter,t.diameter)&&
   !final.some(h=>dist(h.xy,t.from)<.001),'原钻孔未移动或孔形异常');
  hits[0].xy=t.to;
 }
 matchHoles(final,original,'移孔后 PTH');
 return {gaps,pins:probes(a.get(probe),b.get(probe),items),files:b.size,plated:final.length};
}
