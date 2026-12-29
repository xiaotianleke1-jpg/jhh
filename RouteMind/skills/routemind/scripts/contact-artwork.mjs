// Audit positive copper output separately from via flashes. The report
// describes command deltas, never certifies electrical equivalence.
import {isDeepStrictEqual as eq} from 'node:util'
import {plotStream} from './cam-files.mjs'
import {sha} from './copper.mjs'
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
function parts(plot){
 const stream=plotStream(plot).commands.replace(/^(G04 EasyEDA Pro v[\w.]+, )\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\*$/gm,'$1*')
 check(!stream.includes('%LP')&&stream.includes('G04 Scale: 100 percent, Rotated: No, Reflected: No*')&&
  stream.includes('G75*'),'扩展移孔只支持正片原比例铜层')
 const a=stream.split('G04 Via Start*'),b=a[1]?.split('G04 Via End*')
 check(a.length===2&&b?.length===2,'缺少独立过孔曝光段')
 const c=(a[0]+'G04 Via*\n'+b[1]).split('G04 Copper Start*'),d=c[1]?.split('G04 Copper End*')
 check(c.length===2&&d?.length===2,'缺少独立铺铜段')
 return {fixed:[sha(c[0]),sha(d[1])],body:d[0]}
}
function read(rows,add){
 let tool,at,first,fill=false,repeats=0
 for(const row of rows.split('\n')){
  if(!row)continue
  if(row==='G36*'){check(!fill,'铺铜区域重叠指令');fill=true;at=first=null;continue}
  if(row==='G37*'){check(fill&&at&&eq(first,at),'铺铜路径未闭合');fill=false;at=first=null;continue}
  const aperture=/^SELECT C,([\d.]+)$/.exec(row)
  if(aperture){tool=+aperture[1];check(!fill&&Number.isFinite(tool)&&tool>0,'轮廓光圈直径无效');at=first=null;continue}
  const v=/^G0([123])X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D0([12])\*$/.exec(row)
  check(v&&(v[1]==='1')===(v[4]===undefined),'无法识别铺铜指令')
  const end=[+v[2],+v[3]]
  if(v[6]==='2'){check(v[1]==='1'&&(!fill||!at),'铺铜移动指令不完整');at=first=end;continue}
  check(at&&(fill||tool),'缺少铺铜起点或描边宽度')
  if(fill&&v[1]==='1'&&at[0]===end[0]&&at[1]===end[1])repeats++
  else add((fill?'f':tool)+' '+at+' '+row)
  at=end
 }
 check(!fill,'铺铜轮廓未结束')
 return repeats
}
function segment(key,origin){
 const [kind,start,row]=key.split(' ')
 const raw=start.split(',').map(Number)
 const v=/^G0([123])X(-?\d+)Y(-?\d+)(?:I(-?\d+)J(-?\d+))?D01\*$/.exec(row)
 const relative=p=>p.map((x,i)=>x/2540+origin[i])
 const a=relative(raw),b=relative([+v[2],+v[3]])
 const arc=v[1]!=='1',c=arc&&relative([raw[0]+Number(v[4]),raw[1]+Number(v[5])])
 const width=kind==='f'?0:Number(kind)/.0254
 return {a,b,width,...(arc?{c,cw:v[1]==='2'}:{})}
}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
export function contactLayer(before,after,origin,changes){
 check(origin.length===2&&origin.every(Number.isFinite)&&changes.length&&
  changes.every(c=>[c.from,c.to].every(p=>p.length===2&&p.every(Number.isFinite))),'缺少原点或移孔位置')
 const l=parts(before),r=parts(after)
 check(eq(l.fixed,r.fixed),'过孔和铺铜段以外的铜层制版记录变化')
 const edges=new Map()
 const compare=sign=>key=>{
  const n=(edges.get(key)||0)+sign
  if(n)edges.set(key,n);else edges.delete(key)
 }
 const repeats=[read(l.body,compare(-1)),read(r.body,compare(1))]
 const count=()=>({removed:0,added:0,outside:0})
 const fill=count(),stroke=count(),outside=[]
 const sites=changes.flatMap(c=>[c.from,c.to])
 let bound=0
 for(const [key,n] of edges){
  const s=segment(key,origin),group=s.width?stroke:fill
  const {a,b,c}=s
  group[n<0?'removed':'added']+=Math.abs(n)
  let near=Infinity
  for(const p of sites){
   const d=(c?dist(c,p)+Math.max(dist(c,a),dist(c,b)):Math.max(dist(p,a),dist(p,b)))+s.width/2
   near=Math.min(near,d)
  }
  bound=Math.max(bound,near)
  if(near>40){
   group.outside+=Math.abs(n)
   if(outside.length<8)outside.push({widthMil:+s.width.toFixed(5),at:a.map(x=>+x.toFixed(5)),to:b.map(x=>+x.toFixed(5)),
    ...(c?{center:c.map(x=>+x.toFixed(5)),clockwise:s.cw}:{}),delta:n})
  }
 }
 return {changed:l.body!==r.body,repeats,fill,stroke,extent:Math.ceil(bound*1000)/1000,outside}
}
export function contactArtwork(left,right,changes){
 const layers=[]
 check(eq(left.origin,right.origin)&&eq([...left.layers.keys()],[...right.layers.keys()]),'光绘原点或层序不同')
 for(const [id,text] of left.layers){
  const delta=contactLayer(text,right.layers.get(id),left.origin,changes)
  if(delta.changed)layers.push({id,...delta})
 }
 return {radiusMil:40,layers,outside:layers.reduce((n,q)=>n+q.fill.outside+q.stroke.outside,0)}
}
