// Analyse only positive-polarity, metric, absolute EasyEDA pour commands.
// One unit is 10 nm. Hold any other dialect, mixed geometry or branch change.
import {isDeepStrictEqual as eq} from 'node:util'
import {sha} from './copper.mjs'
import {plotStream} from './cam-files.mjs'
const check=(ok,m)=>{if(!ok)throw Error(m)}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const ceil=x=>Math.ceil(x*1e6)/1e6
const coord=/^G0([123])X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D0([12])\*$/
const cap=32
const samples=128
function segment(start,m){
 const type=+m[1],end=[+m[2],+m[3]]
 check(start&&end.every(Number.isSafeInteger)&&dist(start,end)>0&&(type===1)===(m[4]===undefined),'边界起止点或圆心不明')
 if(type===1)return {type,end,epsilon:0,at:t=>start.map((v,i)=>v+t*(end[i]-v))}
 const center=[start[0]+Number(m[4]),start[1]+Number(m[5])]
 const radius=dist(start,center),error=Math.abs(dist(end,center)-radius)
 check(center.every(Number.isSafeInteger)&&error<=1.5&&radius>2,'圆弧半径无法核实')
 const angle=p=>Math.atan2(p[1]-center[1],p[0]-center[0])
 const from=angle(start)
 let sweep=angle(end)-from
 if(type===3&&sweep<=0)sweep+=2*Math.PI
 if(type===2&&sweep>=0)sweep-=2*Math.PI
 check(Math.abs(sweep)<=Math.PI&&Math.abs(sweep)>1e-9,'仅复核半圈以内的局部弧段')
 // Linear interpolation of a radius-r circle has error <= r*theta^2/8
 // per subinterval. Also budget the full mismatch of endpoint radii.
 const epsilon=error+radius*(sweep/samples)**2/8
 return {type,end,epsilon,at:t=>[center[0]+radius*Math.cos(from+t*sweep),center[1]+radius*Math.sin(from+t*sweep)]}
}
function section(text){
 const lines=plotStream(text).commands.split('\n').filter(Boolean)
 const start=lines.indexOf('G04 Copper Start*'),end=lines.indexOf('G04 Copper End*')
 check(start>0&&end>start&&lines.lastIndexOf(lines[start])===start&&lines.lastIndexOf(lines[end])===end&&
  ['%MOMM*%','%FSLAX45Y45*%','G75*'].every(t=>lines.includes(t)&&lines.indexOf(t)<start)&&
  !lines.some(t=>t.startsWith('%LP')),'缺少唯一的绝对坐标正片铺铜段')
 return lines.slice(start+1,end)
}
function measure(left,right,origin,width){
 const n=left.type===1?1:samples,curves=[[],[]]
 let delta=0,distance=0
 for(let k=0;k<=n;k++){
  const pair=[left.at(k/n),right.at(k/n)]
  delta=Math.max(delta,dist(...pair))
  for(const [i,p] of pair.entries()){
   distance=Math.max(distance,dist(p,origin))
   if(n===1||k%8===0)curves[i].push(p.map((v,j)=>+((v-origin[j])/2540).toFixed(6)))
  }
 }
 // The norm of a linearly interpolated difference is no larger than
 // the largest endpoint norm. Both curves contribute chord error.
 const boundMicrons=ceil((delta+left.epsilon+right.epsilon+1e-6)/100)
 const extentMil=ceil((distance+Math.max(left.epsilon,right.epsilon)+width/2+1e-6)/2540)
 check(extentMil<=32&&boundMicrons<=.5,'变化超出局部复核范围')
 return {boundMicrons,extentMil,curves}
}
export function localBoundary(before,after,origin,changes){
 const a=section(before),b=section(after),segments=[],runs=[],edits=[]
 check(a.length===b.length&&origin.length===2&&origin.every(Number.isFinite),'无法逐段对齐光绘')
 let opened=false,aperture,prev,first,run
 const paired=()=>!prev||eq(prev[0],prev[1])
 for(let i=0;i<a.length;i++){
  const l=a[i],r=b[i]
  if(l==='G36*'||l==='G37*'||l.startsWith('SELECT ')){
   check(l===r&&paired()&&!run,'轮廓切换位置或光圈变化')
   if(l==='G36*'){check(!opened,'区域嵌套');opened=true}
   else if(l==='G37*'){
    check(opened&&first&&prev&&eq(first,prev[0]),'填充轮廓未闭合')
    opened=false
   }else{
    check(!opened&&/^SELECT C,\d+(?:\.\d+)?$/.test(l),'无法核实铺铜笔宽')
    aperture=Number(l.slice(9))*1e5
    check(Number.isFinite(aperture)&&aperture>0,'无效光圈')
   }
   first=prev=undefined
   continue
  }
  const x=coord.exec(l),y=coord.exec(r)
  check(x&&y&&x[1]===y[1]&&x[6]===y[6],'边界类型改变')
  if(x[6]==='2'){
   check(x[1]==='1'&&x[4]===undefined&&l===r&&paired()&&!run&&(!opened||!prev||eq(prev[0],first)),'移动坐标或区域边界改变')
   first=[+x[2],+x[3]]
   check(first.every(Number.isSafeInteger),'坐标越界')
   prev=[first,first]
   continue
  }
  check(prev&&(opened||aperture),'缺少轮廓起点或线宽')
  if(l===r&&paired()){prev=[[+x[2],+x[3]],[+y[2],+y[3]]];continue}
  if(l!==r)edits.push([l,r])
  const p=segment(prev[0],x),q=segment(prev[1],y),width=opened?0:aperture
  if(!run){run={start:prev[0],fill:opened};runs.push(run)}
  const stats=measure(p,q,origin.map(v=>v*2540),width)
  segments.push({...stats,kind:opened?'fill':'stroke',arc:x[1]!=='1',inherited:l===r,
   instruction:i+1,widthMil:+(width/2540).toFixed(6)})
  check(segments.length<=cap,'变化段过多')
  prev=[p.end,q.end]
  if(paired()){run.end=p.end;run=undefined}
 }
 check(!opened&&paired()&&!run&&runs.length===2&&runs[0].fill&&!runs[1].fill&&
  eq(runs[0].start,runs[1].start)&&eq(runs[0].end,runs[1].end)&&
  eq(edits,changes.map(t=>[t.before,t.after])),'须为共用起止点的一处填充和一处描边变化')
 const boundMicrons=Math.max(...segments.map(t=>t.boundMicrons))
 const extentMil=Math.max(...segments.map(t=>t.extentMil))
 const fingerprint=sha(JSON.stringify([origin,a,b]))
 return {fingerprint,boundMicrons,extentMil,segments}
}
