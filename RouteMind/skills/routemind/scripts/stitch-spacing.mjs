// Repair complete, independent clusters of plane-stitching vias only.
// Native DRC supplies the hole edges, never use the rounded text labels.
import {isDeepStrictEqual as eq} from 'node:util'
import {readFileSync} from 'node:fs'
import {parseBoard,lineDistance,sha} from './copper.mjs'
import {verifyNativeStack} from './layer-stack.mjs'
import {inspected,formatData,stableFindings} from './legacy.mjs'
import {camFiles,drillFile,plotStream,fileDigests} from './cam-files.mjs'
import {hostVias,viaFlashes} from './via-verify.mjs'
import {matchHoles} from './cam.mjs'
import {inside,regionLookup} from './pour-region.mjs'
import {viaRegions,viaStatic} from './via-planes.mjs'
import {isolatePours} from './pair-pours.mjs'
import {schematicCheck} from './schematic.mjs'
import {polygonFlashes} from './pad-profile.mjs'
import {separation} from './features.mjs'
import {lockedGroups} from './locked-groups.mjs'
import {fieldLimit} from './via-field.mjs'
const check=(v,m)=>{if(!v)throw Error(m)}
const dist=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
const offset=(p,q)=>p.map((x,i)=>x-q[i])
const radius=v=>v.value.holeDiameter/2
const body=row=>JSON.parse(row.slice(row.indexOf('||')+2).trim().replace(/\|$/,''))
const r4=x=>+x.toFixed(4)
const nameKey=ids=>JSON.stringify(ids.toSorted())
const stage=(target,before)=>inspected({ok:true,value:{action:'inspect',target,before}},target)
const sameTab=(u,t)=>['uuid','tabId','parentProjectUuid','documentType'].every(k=>t[k]&&t[k]===u?.[k])
const copper=(b,files)=>{
 const out=new Map()
 for(const [layer,type] of b.layers){
  check(type!=='PLANE','暂不支持负片内电层')
  if(!['TOP','BOTTOM','SIGNAL'].includes(type))continue
  check(!b.lockedLayers.has(layer),'铜层已锁定')
  const name=layer===1?'TopLayer.GTL':layer===2?'BottomLayer.GBL':'InnerLayer'+(layer-14)+'.G'+(layer-14)
  const t=files.get('Gerber_'+name)
  check(t,'缺少铜层 '+name)
  out.set(layer,t)
 }
 check(out.size>=2&&out.size===[...files.keys()].filter(k=>/\.(GTL|GBL|G\d+)$/.test(k)).length,'层数不符')
 return out
}
// Exact coincident, locked holes exist in imported projects. Keep every
// occurrence, compare multiplicity separately and forbid moving any of them.
export function matchViaCopies(actual,expected,label){
 const buckets=items=>{
  const map=new Map()
  for(const p of items){
   const k=p.xy.join(',')
   if(!map.has(k))map.set(k,[])
   map.get(k).push(p)
  }
  const result=new Map()
  for(const g of map.values()){
   check(g.every(p=>p.diameter===g[0].diameter&&!p.slot&&p.length===p.diameter),'重合孔径不一致')
   if(!result.has(g.length))result.set(g.length,[])
   result.get(g.length).push(g[0])
  }
  return result
 }
 const a=buckets(actual),e=buckets(expected)
 check(a.size===e.size&&actual.length===expected.length,'曝光或钻孔重数不符')
 for(const [n,group] of e)matchHoles(a.get(n)??[],group,label+' ×'+n)
}
function snapshot(b,data,expectedRats){
 const target=data.net.value.target
 const stack=verifyNativeStack(b,data.lines?.value)
 if(stack)check(data.lines?.ok&&sameTab(data.lines.value.target,target),'叠层与网表不是同一会话')
 check(target.uuid===b.uuid&&sameTab(data.pads?.value?.target,target)&&data.pads?.ok,'焊盘与过孔并非同一图页')
 const {rows,rats}=inspected(data.drc,target)
 if(expectedRats===undefined)check(!rats.length,'现有飞线需先复核')
 else check(expectedRats.length&&eq(rats.map(t=>t.net).sort(),expectedRats.toSorted()),'飞线清单与选定网络不符')
 const vias=b.shapes.filter(v=>v.via)
 hostVias(b,data,{embedded:[]},new Set(data.bus.value.lengths.map(t=>t.net)))
 const canvas=body(b.rows.filter(l=>l.startsWith('{"type":"CANVAS"')).at(-1))
 const origin=[canvas.originX,canvas.originY]
 check(origin.every(Number.isFinite),'无法定位制版原点')
 const files=camFiles(data.cam,target)
 const read=n=>drillFile(files.get('Drill_'+n+'.DRL'),n)
 const holes=read('PTH_Through'),np=read('NPTH_Through')
 const expected=(v,d)=>({id:v.id,xy:offset(v.a,origin),diameter:d,length:d,slot:false})
 const drills=vias.map(v=>expected(v,2*radius(v)))
 matchViaCopies(read('PTH_Through_Via'),drills,'过孔')
 const flashes=vias.map(v=>expected(v,2*v.r)),layers=copper(b,files)
 for(const [layer,t] of layers)matchViaCopies(viaFlashes(t),flashes,'过孔铜层 '+layer)
 const components=data.pads.value.components,pads=components.flatMap(c=>c.pads)
 check(components.length===b.inventory.COMPONENT&&pads.length===b.inventory.PAD_NET,'原生焊盘清单不完整')
 return {b,rows,rats,vias,files,layers,origin,holes,np,pads,drills,...(stack?{stack}:{})}
}
export const verifiedCopperSnapshot=(b,data)=>snapshot(b,data)
export const openCopperSnapshot=(b,data,nets)=>snapshot(b,data,nets)
function polygons(s){
 return new Map([...s.layers].map(([layer])=>[layer,viaRegions(s,layer)]))
}
function containing(regions,p,hit=inside){
 return [...regions].filter(([,rs])=>rs.some(r=>hit(r,p,.15))).map(([layer])=>layer)
}
function viaEdge(v,w){return dist(v.a,w.a)-radius(v)-radius(w)}
function holeRules(b){
 const last=b.rows.findLastIndex(l=>l.startsWith('{"type":"DOCHEAD"')&&body(l).docType==='PCB')
 const rules=[]
 for(const line of b.rows.slice(last+1)){
  if(line.startsWith('{"type":"DOCHEAD"'))break
  if(!line.startsWith('{"type":"RULE"'))continue
  const h=JSON.parse(line.slice(0,line.indexOf('||'))),r=body(line)
  if(!r?.ruleContext||!Object.hasOwn(r.ruleContext,'holeClearance'))continue
  rules.push({name:JSON.parse(h.id)[2],state:r.ruleState,gap:r.ruleContext.holeClearance})
 }
 check(rules.length===1&&rules[0].state==='DEFAULT'&&Number.isFinite(rules[0].gap)&&rules[0].gap>0,'需要唯一明确的孔间距规则')
 return rules[0]
}
function edges(s,rule){
 const hits=[],protectedIds=new Set()
 let locked=0,other=0
 for(const row of s.rows){
  const skip=()=>{for(const id of row.objs??[])protectedIds.add(id)}
  if(row.errorObjType!=='Hole to Hole'){skip();continue}
  const [a,b]=row.objs.map(id=>s.b.items.get(id)),r=row.explanation?.errData
  if(!a?.via||!b?.via||a.net!==b.net||!a.net){other++;skip();continue}
  if(a.value.locked&&b.value.locked){locked++;continue}
  check(row.errorType==='Clearance Error'&&row.ruleName===rule.name&&r?.name===rule.name&&r.obj1Type==='Hole'&&r.obj2Type==='Hole'&&
   row.objs.length===2&&r.obj1===a.id&&r.obj2===b.id&&a.id!==b.id&&Math.abs(r.clearance*10-rule.gap)<.00001&&
   Math.abs(r.minDistance*10-viaEdge(a,b))<.002&&viaEdge(a,b)<rule.gap,'原生孔间距与钻孔不一致')
  hits.push({a,b,key:nameKey(row.objs)})
 }
 check(new Set(hits.map(q=>q.key)).size===hits.length,'重复的孔对')
 return {hits,locked,other,protectedIds}
}
function clusters(hits){
 const remaining=new Set(hits),all=[]
 for(const start of remaining){
  const group=[],members=new Set([start.a,start.b])
  for(const v of members)for(const e of remaining)if(v===e.a||v===e.b){
   members.add(e.a);members.add(e.b);group.push(e);remaining.delete(e)
  }
  all.push({members:[...members].sort((a,b)=>a.id.localeCompare(b.id,'en')),group})
 }
 return all
}
// Project pair distances onto feasible half spaces along the original
// centre vectors. Fixed holes never move. Reject nonconvergence on the
// rounded board coordinates instead of accepting an approximate solution.
export function spread(members,fixed,gap){
 const pts=[...members,...fixed].map((v,i)=>({v,p:[...v.a],mobile:i<members.length&&!v.value.locked}))
 const limits=[]
 for(const [i,a] of pts.entries())for(const b of pts.slice(i+1)){
  if(!a.mobile&&!b.mobile)continue
  const d=dist(a.p,b.p),min=gap+.2+radius(a.v)+radius(b.v)
  check(d>0,'重叠孔不作微调')
  if(d>min+10)continue
  const unit=offset(a.p,b.p).map(x=>x/d)
  limits.push({a,b,unit,min})
 }
 for(let i=0;i<160;i++){
  let worst=0
  for(const {a,b,unit,min} of limits){
   const d=offset(a.p,b.p),short=min-d.reduce((s,x,k)=>s+x*unit[k],0)
   if(short<=0)continue
   worst=Math.max(worst,short)
   const step=short/(+a.mobile + +b.mobile)
   for(let j=0;j<2;j++){
    if(a.mobile)a.p[j]+=step*unit[j]
    if(b.mobile)b.p[j]-=step*unit[j]
   }
  }
  if(worst<.00001)break
 }
 for(const q of pts)if(q.mobile){
  q.p=q.p.map(r4)
  check(dist(q.p,q.v.a)<=5,'需要移动超过 5 mil')
 }
 check(limits.every(({a,b,min})=>dist(a.p,b.p)>=min-.001),'没有满足相邻孔距的位置')
 return pts.slice(0,members.length).map(q=>q.p)
}
// The radius of a rounded corner is not an inset along the entire side.
// Require the actual mill path, including all four arcs, the start point
// and its stroke. A cutout or extra stroke disables this shortcut.
export function roundedOutline(outline,width,origin,plot){
 const [shape,left,top,w,h,angle,r]=outline
 if(!plot||shape!=='R'||outline.length!==7||angle!==0||!origin?.every(Number.isFinite)||
  ![left,top,w,h,r,width].every(Number.isFinite)||width<=0||r<=0||2*r>=Math.min(w,h))return
 const t=plotStream(plot).commands
 if(!t.includes('G04 Scale: 100 percent, Rotated: No, Reflected: No*'))return
 const rows=t.split('\n').filter(l=>l&&!l.startsWith('G04 '))
 const [x,y]=offset([left,top],origin),a=x+w,c=y-h,n=u=>Math.round(u*2540)
 const line=(x,y,d=1)=>'G01X'+n(x)+'Y'+n(y)+'D0'+d+'*'
 const arc=(x,y,i,j)=>'G02X'+n(x)+'Y'+n(y)+'I'+n(i)+'J'+n(j)+'D01*'
 const tool=/^SELECT C,(\d+(?:\.\d+)?)$/.exec(rows[3])
 if(!tool||Math.abs(+tool[1]/.0254-width)>.0001||!eq(rows,[
  '%FSLAX45Y45*%','%MOMM*%','G75*',tool[0],line(x,c+r,2),line(x,y-r),arc(x+r,y,r,0),
  line(a-r,y),arc(a,y-r,0,-r),line(a,c+r),arc(a-r,c,-r,0),line(x+r,c),arc(x,c+r,0,r),'M02*'
 ]))return
 return p=>{
  const dx=Math.abs(p[0]-left-w/2)-w/2+r,dy=Math.abs(p[1]-top+h/2)-h/2+r
  return r-Math.hypot(Math.max(dx,0),Math.max(dy,0))-Math.min(0,Math.max(dx,dy))-width/2-.001
 }
}
function ranges(b,board){
 const start=b.rows.findLastIndex(l=>l.startsWith('{"type":"DOCHEAD"')&&body(l).docType==='PCB')
 const extras=[],outline=[],covered=new Set()
 for(const row of b.rows.slice(start+1)){
  if(row.startsWith('{"type":"DOCHEAD"'))break
  if(!row.startsWith('{"type":"POLY"')&&!row.startsWith('{"type":"FILL"'))continue
  const h=JSON.parse(row.split('||')[0]),v=body(row)
  if(!v)continue
  if(v.layerId===11){
   check(v.polyType==='BOARD_OUTLINE','板框存在未解析的开槽')
   outline.push({path:v.path,width:v.width})
   covered.add(h.id)
  }else if(b.guardFailures.includes(h.id)){
   check(v.path?.length===1&&v.path[0][0]==='R','未识别的铜区')
   const [,x,y,w,height]=v.path[0]
   check([x,y,w,height,v.width].every(Number.isFinite)&&v.width>=0,'未知旋转铜区')
   extras.push({p:[x,y],r:Math.hypot(w,height)+v.width})
   covered.add(h.id)
  }
 }
 const rect=outline[0]?.path
 check(outline.length===1&&rect[0]==='R'&&rect[5]===0&&rect.slice(1).every(Number.isFinite)&&
  b.guardFailures.every(id=>covered.has(id))&&!b.inventory.ARC&&!b.arcs.length,'需要具有明确矩形板框及避让边界的工程')
 const [,x,y,w,h,,r=0]=rect
 const clearance=board&&roundedOutline(rect,outline[0].width,board.origin,board.files.get('Gerber_BoardOutlineLayer.GKO'))
 return (p,margin)=>(clearance?clearance(p)>margin:
  p[0]>x+r+margin&&p[0]<x+w-r-margin&&p[1]<y-r-margin&&p[1]>y-h+r+margin)&&extras.every(t=>dist(p,t.p)>margin+t.r)
}
// Conservative bounds include bottom and rotated parts. A polygon pad may
// have arc segments: enclose each by its full circle about the chord region.
export function padBound(p){
 const pos=[p.x,p.y], [type,w,h]=p.pad
 check(pos.every(Number.isFinite),'焊盘坐标不完整')
 if(type!=='POLYGON'){
  check(['ELLIPSE','RECT','OVAL'].includes(type)&&w>0&&h>0,'未知焊盘轮廓')
  const rect=type==='RECT'&&!p.hole&&!p.dx&&!p.dy&&Number.isFinite(p.angle)&&p.angle%90===0
  return {pos,r:Math.hypot(w,h)/2,...(rect?{box:p.angle%180===0?[w,h]:[h,w]}:{})}
 }
 let r=0,prev,arc=0
 for(let i=0;i<w.length;){
  if(w[i]==='L'){i++;continue}
  if(w[i]==='ARC'){
   arc=Math.abs(w[i+1]);i+=2
   check(prev&&arc>0&&arc<360,'无法界定焊盘圆弧')
  }
  const q=[w[i++],w[i++]]
  check(q.every(Number.isFinite),'多边形焊盘未解析')
  r=Math.max(r,dist(q,pos)+(arc?dist(q,prev)/Math.sin(arc*Math.PI/360):0))
  prev=q;arc=0
 }
 check(r>0,'空焊盘')
 return {pos,r}
}
export function outsidePad(p,t,margin){
 if(dist(p,t.pos)>=margin+t.r)return true
 if(!t.box)return false
 return Math.hypot(...p.map((x,i)=>Math.max(0,Math.abs(x-t.pos[i])-t.box[i]/2)))>=margin
}
// Some hosts report a non-plated round hole for a solid rectangular or
// polygonal SMD pad. Never infer the copper contour from that diameter.
// Here all three independent polygons must agree, including concavities.
export function samePolygon(a,b,eps=.001){
 const ring=p=>p.length&&dist(p[0],p.at(-1))<1e-6?p.slice(0,-1):p
 const x=ring(a),y=ring(b)
 if(x.length<3||x.length!==y.length||x.length>256)return false
 return y.some((q,i)=>dist(x[0],q)<=eps&&[1,-1].some(sign=>
  x.every((p,k)=>dist(p,y[(i+sign*k+y.length)%y.length])<=eps)))
}
function verifiedProfiles(s){
 const profiles=new Map(),flashes=polygonFlashes(s.layers.get(1),s.origin)
 for(const g of s.b.guards){
  if(!g.profile||g.profile.padding!==0||g.layer!==1||g.reason!=='多边形焊盘包络')continue
  const matches=s.pads.filter(t=>t.id===g.id.replace('/','')&&t.parent===g.id.split('/')[0]&&
   t.layer===1&&t.pad[0]==='POLYGON'&&!t.plated&&!t.dx&&!t.dy&&t.net&&dist([t.x,t.y],g.a)<.001)
  if(matches.length!==1)continue
  const pad=matches[0],path=pad.pad[1],points=[]
  if(!Array.isArray(path)||path.some(v=>v!=='L'&&!Number.isFinite(v)))continue
  const numbers=path.filter(v=>v!=='L')
  if(numbers.length%2)continue
  for(let i=0;i<numbers.length;i+=2)points.push(numbers.slice(i,i+2))
  if(!samePolygon(g.profile.vertices,points))continue
  const hits=flashes.filter(f=>dist(f.at,g.a)<=g.r&&samePolygon(g.profile.vertices,f.vertices))
  if(hits.length!==1)continue
  // No physical drill can occupy the reported center. Require the full
  // untreated disk to be free of any matching non-plated drill as well.
  const center=offset(g.a,s.origin)
  if(s.np.some(h=>dist(h.xy,center)<=g.r+h.length/2)||s.holes.some(h=>dist(h.xy,center)<.01))continue
  profiles.set(g,{pad,polygon:{...g,...g.profile,padding:.001,kind:'PAD'}})
 }
 return profiles
}
export function outwardClearance(v,q,polygon){
 const before=separation(v,polygon,lineDistance)
 const after=separation({...v,a:q,b:q},polygon,lineDistance)
 const along=separation({...v,b:q,via:false},polygon,lineDistance)
 if(before<.1||after<4||after<before||along<before-.0001)return
 return {before:r4(before),after:r4(after)}
}
// Locked stitching vias on a broad power trace may slide only when the
// old and new drill retain copper coverage on the very same trace. Each
// nearby track must keep the same contact state. No edits to tracks.
// For a fixed trace that crosses a plated via, a centered disk inside
// its annular ring is direct evidence of shared top-view copper. Require
// the centerline to enter the bore and reach beyond the outside of the
// ring on BOTH placements. No inferred/rounded segment extensions.
export function annularContact(v,q,t){
 const bore=radius(v),outer=v.r,mid=(bore+outer)/2
 const witness=Math.min((outer-bore)/2,t.r)-.15
 check(witness>=1&&bore>0&&v.net&&t.net===v.net&&t.type==='LINE'&&t.layer,'铜环或固定走线余量不足')
 const [a,b]=[t.a,t.b],length=dist(a,b)
 check(length>0&&Number.isFinite(length),'缺少固定引线长度')
 const u=b.map((x,i)=>(x-a[i])/length)
 const hit=p=>{
  const projection=(p[0]-a[0])*u[0]+(p[1]-a[1])*u[1]
  const at=x=>a.map((n,i)=>n+u[i]*x)
  const near=at(Math.max(0,Math.min(length,projection)))
  const far=Math.max(dist(a,p),dist(b,p))
  check(dist(near,p)<=bore-.15&&far>=outer+.15,'引线中心线未贯穿孔环')
  const offset=dist(p,at(projection)),step=Math.sqrt(mid*mid-offset*offset)
  const roots=[projection-step,projection+step].filter(z=>z>=0&&z<=length)
  check(roots.length>0,'引线与孔环缺少交点')
  const center=at(roots[0]).map(r4)
  check(Math.abs(dist(center,p)-mid)<.001&&lineDistance(a,b,center,center)<.001,'引线与孔环交点不确定')
  return {via:p,center,inside:r4(bore-dist(near,p)),outside:r4(far-outer)}
 }
 // Same evidence when verifying the move backwards after reopening.
 const sites=[hit(v.a),hit(q)].sort((x,y)=>x.via[0]-y.via[0]||x.via[1]-y.via[1])
 return {radius:Math.floor(witness*10000)/10000,sites}
}
export function viaTraceProof(v,q,lines,rings=false){
 const tracks=[],layers=new Set()
 for(const t of lines){
  const ds=[v.a,q].map(p=>lineDistance(t.a,t.b,p,p))
  if(Math.min(...ds)>=t.r+v.r+4)continue
  check(t.net===v.net&&t.type==='LINE'&&t.layer&&v.net,'靠近异网或未知走线')
  const clearance=Math.min(...ds)-t.r-v.r
  if(clearance>=1)continue
  const max=Math.max(...ds)
  check(max<=t.r+v.r-1,'移动前后引线接触余量不足')
  const cover=t.r-max-radius(v)
  if(cover>=1)layers.add(t.layer)
  tracks.push({id:t.id,layer:t.layer,cover:r4(cover),width:2*t.r,a:t.a,b:t.b})
 }
 for(const t of tracks)if(!layers.has(t.layer)){
  check(rings,'同层无完整覆盖钻孔的宽线')
  t.ring=annularContact(v,q,lines.find(z=>z.id===t.id))
 }
 return tracks.sort((a,b)=>a.id.localeCompare(b.id,'en'))
}
export function spacingScope(s,{allowLocked=false,solids,traceProof=false,rings=false}={}){
 const {b}=s,within=ranges(b,rings?s:null),pads=s.pads.map(padBound)
 const regions=polygons(s),hit=traceProof&&rings?regionLookup(.15):inside
 const near=new WeakMap()
 let profiles
 return (v,q,edgeCheck)=>{
  const n=b.nets.get(v.net)
  check((v.value.locked===false||allowLocked&&v.value.locked===true)&&!v.value.groupId&&!v.value.partitionId&&!v.value.ruleName&&
   !v.value.unusedInnerLayers?.length&&v.value.viaType==='NORMAL'&&n&&!n.differentialName&&!n.equalLengthGroupName&&
   !b.specialNets.has(v.net),'非普通自由过孔或有专用约束')
  const margin=v.r+4
  if(traceProof)check(allowLocked&&solids&&v.value.locked&&dist(v.a,q)<=fieldLimit(v,rings)+1e-6,'只支持锁定过孔小范围试移')
  let local=near.get(v)
  if(traceProof&&!local){
   const reach=margin+fieldLimit(v,rings)+.001
   local={
    tracks:b.shapes.filter(t=>!t.via&&lineDistance(t.a,t.b,v.a,v.a)<t.r+reach),
    pads:pads.filter(t=>!outsidePad(v.a,t,reach)),
    guards:b.guards.filter(g=>g.left<=v.a[0]+reach&&g.right>=v.a[0]-reach&&g.low<=v.a[1]+reach&&g.high>=v.a[1]-reach)
   }
   near.set(v,local)
  }
  const tracks=traceProof?viaTraceProof(v,q,local.tracks,rings):[]
  const accepted=new Set(),ignored=new Set(),extra=[]
  // A solid fill is only a witness for the same net when both via
  // annuli fit inside its independently checked Gerber contour.
  if(solids)for(const [guard,t] of solids){
   if(traceProof&&!local.guards.includes(guard))continue
   if(t.net!==v.net||![v.a,q].every(p=>inside(t,p,v.r+.15)))continue
   accepted.add(guard);extra.push([guard.id,t.layer])
  }
  if(edgeCheck){
   profiles??=verifiedProfiles(s)
   for(const [g,t] of profiles){
    if(t.pad.net!==v.net||dist(v.a,g.a)>g.r+margin+5)continue
    const gap=outwardClearance(v,q,t.polygon)
    if(!gap)continue
    const center=offset(q,s.origin)
    // The snapshot includes the via list in PTH_Through. Other holes,
    // including footprints, must clear the moved drill.
    if(s.holes.some(h=>dist(h.xy,offset(v.a,s.origin))>.001&&
     dist(h.xy,center)<h.length/2+radius(v)+edgeCheck.rule+.1))continue
    edgeCheck.proof.push({pad:t.pad.id,...gap})
    accepted.add(g);ignored.add(s.pads.indexOf(t.pad))
   }
   check(accepted.size,'未核实同网多边形焊盘的真实外缘')
  }
  for(const p of [v.a,q]){
   check(within(p,margin+12),'板边或附加铜区')
   check(!(local?.guards??b.guards).some(g=>!accepted.has(g)&&g.left<=p[0]+margin&&g.right>=p[0]-margin&&g.low<=p[1]+margin&&g.high>=p[1]-margin),'靠近避让区或固定铜皮')
   check((local?.pads??pads).every((t,i)=>ignored.has(i)||outsidePad(p,t,margin)),'邻近焊盘')
   check(traceProof||!b.shapes.some(t=>!t.via&&lineDistance(t.a,t.b,p,p)<t.r+margin),'过孔有引线或靠近走线')
   check(!s.np.some(h=>dist(offset(p,s.origin),h.xy)<h.length/2+margin+8),'靠近非金属化孔')
  }
  const layers=local?(local.layers??=containing(regions,v.a,hit)):containing(regions,v.a)
  check(new Set([...layers,...extra.map(t=>t[1]),...tracks.map(t=>t.layer)]).size>=2&&eq(layers,containing(regions,q,hit))&&layers.every(id=>regions.get(id).some(r=>
   hit(r,v.a,.15)&&hit(r,q,.15))),'新旧位置缺少相同的跨层铜区证据')
  return solids?{layers,extra,...(traceProof?{tracks}:{})}:layers
 }
}
// DRC may treat coincident holes on a single net as one object. Audit the
// physical drill centers independently, including exact multiplicities.
export function drillOverlaps(vias){
 const sorted=vias.toSorted((a,b)=>a.a[0]-b.a[0]||a.id.localeCompare(b.id,'en'))
 const wide=vias.reduce((max,v)=>Math.max(max,radius(v)),0),hits=[]
 for(const [i,a] of sorted.entries()){
  for(let j=i+1;j<sorted.length;j++){
   const b=sorted[j]
   if(b.a[0]-a.a[0]>=radius(a)+wide)break
   if(viaEdge(a,b)>=0)continue
   hits.push({ids:[a.id,b.id],nets:[a.net,b.net],xy:a.a,centersMil:r4(dist(a.a,b.a)),exact:eq(a.a,b.a),
    locked:a.value.locked&&b.value.locked})
  }
 }
 return hits
}
export function spacingPlan(src,data,sch){
 check(sch?.digest,'孔距试修需要关联原理图')
 const b=parseBoard(src),rule=holeRules(b),s=snapshot(b,data)
 const {hits,locked,other,protectedIds}=edges(s,rule)
 const overlaps=drillOverlaps(s.vias)
 for(const c of overlaps)for(const id of c.ids)protectedIds.add(id)
 const jobs=[],skipped=[],checkMove=hits.length?spacingScope(s):null
 for(const {members,group} of clusters(hits)){
  const ids=members.map(v=>v.id),net=members[0].net,key=ids.join('/'),pairs=group.map(g=>g.key).sort()
  try{
   check(members.length<=32&&members.every(v=>!protectedIds.has(v.id)),'涉及其他违规或群组过大')
   const fixed=s.vias.filter(v=>!members.includes(v)&&members.some(w=>dist(v.a,w.a)<=radius(v)+radius(w)+rule.gap+12))
   const attempt=(points,oneSide=false)=>{
    const changes=[]
    for(const [i,v] of members.entries()){
     const p=points[i]
     if(eq(p,v.a))continue
     const edgeCheck=oneSide?{rule:rule.gap,proof:[]}:null
     const layers=checkMove(v,p,edgeCheck)
     for(const old of jobs)for(const t of old.changes){
      check(dist(t.to,p)-radius(v)-t.hole/2>=rule.gap+.1,'与其他移孔冲突')
     }
     changes.push({id:v.id,from:v.a,to:p,hole:radius(v)*2,width:v.r*2,layers,...(oneSide?{profiles:edgeCheck.proof}:{})})
    }
    const details=group.map(({a,b})=>({ids:[a.id,b.id],before:r4(viaEdge(a,b)),
     after:r4(dist(points[members.indexOf(a)],points[members.indexOf(b)])-radius(a)-radius(b))}))
    check(changes.length&&details.every(e=>e.after>rule.gap),'孔距未改善')
    const anchors=members.filter(t=>!changes.some(o=>o.id===t.id)).map(t=>({id:t.id,from:t.a,to:t.a,width:t.r*2,hole:radius(t)*2}))
    return {key,pairs,net,changes,details,...(anchors.length?{anchors}:{})}
   }
   try{jobs.push(attempt(spread(members,fixed,rule.gap)))}
   catch(original){
    if(members.length!==2||group.length!==1)throw original
    let alt
    for(const v of members){
     if(v.value.locked)continue
     const anchor=members.find(t=>t!==v)
     try{
      const [q]=spread([v],[anchor,...fixed],rule.gap)
      alt=attempt(members.map(t=>t===v?q:t.a),true)
      break
     }catch{ /* keep the initial diagnosis when no one-sided move is verified */ }
    }
    if(!alt)throw original
    jobs.push(alt)
   }
  }catch(e){skipped.push({key,net,count:pairs.length,reason:e.message})}
 }
 const total=hits.length+locked+other
 const findings=s.rows.filter(q=>q.errorObjType==='Hole to Hole').map(q=>{
  const ids=q.objs,items=ids.map(id=>b.items.get(id)),k=nameKey(ids)
  const job=jobs.find(g=>g.pairs.includes(k)),skip=skipped.find(g=>ids.every(id=>g.key.split('/').includes(id)))
  return {ids,nets:items.map((v,i)=>v?.net??q['obj'+(i+1)].suffix),gap:r4(q.explanation.errData.minDistance*10),
   xy:items.find(v=>v?.via)?.a,job:job?.key,reason:job?'可试移':skip?.reason??(items.every(v=>v?.via&&v.value.locked)?'均已锁定':'封装孔或异网')}
 })
 const locations=s.vias.map(v=>[v.id,...v.a,v.r,radius(v),v.net,v.value.locked])
 const review=lockedGroups(b,s.rows,rule)
 check(review.verified+review.unverified===locked,'锁定孔对复核数量不符')
 return {sha256:b.digest,sheets:sch.digest,rule,total,locked,other,jobs,skipped,overlaps,findings,locations,review,
  count:s.rows.length,ratlines:0,eligible:hits.length}
}
export function chooseSpacing(src,plan,selection){
 const keys=plan.jobs.map(j=>j.key)
 const request={action:'space-stitches',sha256:sha(src),sheets:plan.sheets,selected:keys}
 check(plan.sha256===request.sha256&&keys.length,'没有可核实的移孔方案')
 if(selection!==undefined){
  check(Array.isArray(selection?.selected),'请选择孔组')
  request.selected=keys.filter(k=>selection.selected.includes(k))
  check(request.selected.length&&eq(request,selection),'孔组、图纸或顺序不匹配')
 }
 const jobs=plan.jobs.filter(j=>request.selected.includes(j.key)),b=parseBoard(src)
 const rows=b.rows.slice()
 for(const job of jobs)for(const t of job.changes){
  const v=b.items.get(t.id),s=rows[v.index]
  check(v.via&&v.value.locked===false&&v.net===job.net&&eq(t.from,v.a)&&dist(t.from,t.to)<=5,'原过孔已变更或锁定')
  rows[v.index]=s.slice(0,s.indexOf('||')+2)+JSON.stringify({...v.value,centerX:t.to[0],centerY:t.to[1]})+'|'+(s.endsWith('\r')?'\r':'')
 }
 return {jobs,request,candidate:rows.join('\n')}
}

// Check a lossless edit against the selected clusters, including the
// unrounded clearance data for every finding that should have remained.
const strip=({projectId,...rest})=>rest
const byId=xs=>xs.toSorted((a,b)=>a.id.localeCompare(b.id,'en'))
function verifyDrills(left,right,changes,drop){
 const next=left.holes.map(t=>({...t})),used=new Set()
 for(const v of drop){
  const old=offset(v.from,left.origin)
  const i=next.findIndex(q=>!q.slot&&dist(q.xy,old)<.0005&&Math.abs(q.diameter-v.hole)<.001)
  check(i>=0,'缺少要合并的原始 PTH 记录 '+v.id)
  next.splice(i,1)
 }
 for(const t of changes){
  const old=offset(t.from,left.origin),p=next.filter(q=>dist(q.xy,old)<.001)
  check(p.length===1&&!used.has(p[0])&&!p[0].slot&&Math.abs(p[0].diameter-t.hole)<.001,'无法核对 PTH 原孔 '+t.id)
  p[0].xy=offset(t.to,left.origin);used.add(p[0])
 }
 // Compare remaining PTH drill and G85 slot instructions including
 // multiplicities. Moved holes must have matching raw metric coordinates.
 const key=h=>JSON.stringify([h.xy.map(x=>Math.round(x*2540)),h.diameter,h.length,h.slot,h.angle])
 const unique=items=>items.map(key).sort()
 const nmoves=new Set()
 for(const t of changes){
  const p=right.holes.filter(q=>dist(q.xy,offset(t.to,right.origin))<.001)
  check(p.length===1&&!nmoves.has(p[0])&&!p[0].slot&&Math.abs(p[0].diameter-t.hole)<.001,'PTH 新孔不匹配 '+t.id)
  nmoves.add(p[0])
 }
 check(eq(unique(next.filter(q=>!used.has(q))),unique(right.holes.filter(q=>!nmoves.has(q))))&&
  eq(unique(left.np),unique(right.np)),'未选孔或非金属化孔变化')
}
function verifyPlanes(left,right,changes){
 const before=polygons(left),after=polygons(right)
 let links=0
 for(const q of changes){
  check(eq(containing(before,q.from),q.layers)&&eq(containing(after,q.to),q.layers),'重铺后铜区层别有变化 '+q.id)
  for(const layer of q.layers){
   const covers=map=>map.get(layer).filter(r=>inside(r,q.from,.15)&&inside(r,q.to,.15))
   const a=covers(before),b=covers(after)
   check(a.length&&b.length,'重铺后原孔中心和新孔中心不在同一铜区 '+q.id)
   links++
  }
 }
 return links
}
// Earlier removals can change native display numbers while the persistent
// IDs stay the same. Bind both printed fields to the verified source rows
// for the same holes, never infer a label from the new error list.
export function fieldLabels(b,rows,changes){
 const required=new Set(changes.map(t=>t.id)),labels=new Map(),owners=new Map()
 for(const row of rows){
  if(row.errorObjType!=='Hole to Hole')continue
  for(const [i,id] of row.objs.entries()){
   const v=b.items.get(id)
   if(!v?.via)continue
   const k='obj'+(i+1),r=row.explanation?.errData,label=row[k]?.suffix,tag='('+v.net+'): '
   check(r?.[k]===id&&r[k+'Type']==='Hole'&&r[k+'Suffix']===label&&label?.startsWith(tag)&&
    /^e[1-9]\d*$/.test(label.slice(tag.length))&&(!labels.has(id)||labels.get(id)===label)&&
    (!owners.has(label)||owners.get(label)===id),'孔距记录的显示编号不一致 '+id)
   labels.set(id,label);owners.set(label,id)
  }
 }
 check([...required].every(id=>labels.has(id)),'缺少移动过孔的原始显示编号')
 return labels
}
// A host presentation number can differ from the persistent object ID
// after an earlier removal. Learn it only from the prior independent
// hole-to-hole report. Nothing in the candidate may supply the mapping.
export function originalViaLabels(b,rows,changes){
 const affected=new Set(changes.map(c=>c.id))
 const hasAlias=rows.some(row=>row.errorObjType==='Hole to Hole'&&row.objs.some(id=>affected.has(id))&&
  row.objs.some((id,i)=>{
   const k='obj'+(i+1),item=b.items.get(id)
   const suffix='('+item?.net+'): '+id
   return item?.via&&(row[k]?.suffix!==suffix||row.explanation?.errData?.[k+'Suffix']!==suffix)
  }))
 if(!hasAlias)return null
 check(changes.every(c=>b.items.get(c.id)?.value?.locked===false),'普通移孔不能使用锁定对象')
 return fieldLabels(b,rows,changes)
}

// With serial labels, also require the exact original fill block, layer
// and net. A new hole clearance or a wrong object is never temporary here.
function originalPourBlocks(b){
 const owners=new Map(),blocks=new Map()
 for(const line of b.rows){
  if(!line.startsWith('{"type":"POUR",')&&!line.startsWith('{"type":"POURED",'))continue
  const h=JSON.parse(line.slice(0,line.indexOf('||')))
  if(h.type==='POUR'){
   const {layerId,netName}=body(line)
   check(h.id&&!owners.has(h.id),'重复铺铜图元')
   owners.set(h.id,{layerId,netName})
   continue
  }
  const ref=JSON.parse(h.id)
  check(Array.isArray(ref)&&ref.length===2&&ref[0]==='POURED','铺铜与填充标识不匹配')
  for(const {id} of body(line).pourFill){
   check(id&&!blocks.has(id),'填充块不唯一')
   blocks.set(id,ref[1])
  }
 }
 return id=>owners.get(blocks.get(id))
}

export function beforeRepour(b,pre,remaining,changes,knownLayers,labels,ordinaryAlias=false){
 const lookup=ordinaryAlias&&originalPourBlocks(b)
 if(ordinaryAlias)check(labels&&knownLayers,'缺少移孔前的显示编号或铜层')
 const fills=new Set(b.rows.filter(l=>l.startsWith('{"type":"POURED"')).flatMap(l=>
  body(l)?.pourFill?.map(f=>f.id).filter(Boolean)??[]))
 const old=new Set(stableFindings(remaining)),seen=new Set()
 const keep=pre.rows.filter(e=>{
  if(old.has(stableFindings([e])[0]))return true
  const r=e.explanation?.errData,change=changes.find(q=>q.id===r?.obj2)
  const key=JSON.stringify([e.objs,r?.layerIds])
  const hole=knownLayers&&e.errorObjType==='Copper Region(Filled) to Hole'&&r?.obj2Type==='Hole'&&
   r.layerIds?.length===2&&knownLayers.has(r.layerIds[0])&&r.layerIds[1]===12
  check(change&&e.errorType==='Clearance Error'&&(hole||e.errorObjType==='Copper Region(Filled) to Via'&&r.obj2Type==='Via')&&
   r.obj1Type==='Copper Region(Filled)'&&fills.has(r.obj1)&&eq(e.objs,[r.obj1,r.obj2])&&
   (labels?r.obj2Suffix===labels.get(change.id)&&e.obj2?.suffix===r.obj2Suffix&&
    knownLayers.has(r.layerIds?.[0])&&(hole||r.layerIds.length===1):
    r.obj2Suffix==='('+b.items.get(change.id)?.net+'): '+change.id)&&r.errorType==='Safe Spacing'&&
   Number.isFinite(r.minDistance)&&Number.isFinite(r.clearance)&&r.minDistance>=0&&r.minDistance<r.clearance&&
   !seen.has(key),'旧铺铜与移动过孔以外的额外变化')
  if(lookup){
   const owner=lookup(r.obj1)
   check(!hole&&owner&&r.layerIds[0]===owner.layerId&&e.obj1?.suffix===r.obj1Suffix&&
    typeof owner.netName==='string'&&owner.netName&&r.obj1Suffix?.startsWith('('+owner.netName+'): ')&&
    e.obj2?.typeName==='Via'&&e.obj1?.typeName===r.obj1Type&&e.ruleTypeName===r.errorType&&
    e.ruleName===r.name&&r.isInSameComponent===false,'旧铺铜的原始层、网络或规则不一致')
  }
  seen.add(key);return false
 })
 check(!pre.rats.length&&eq(stableFindings(keep),stableFindings(remaining)),'重铺前原有问题与选定修复不符')
 return seen.size
}
// A later spacing run must not disturb previously confirmed bridge fills.
// Copper pours can legitimately change around moved vias. The independent
// solid fill block, stencil, mask and retained probe records must not.
export function verifyPriorLinks(left,right){
 const bridges=left.b.rows.filter(l=>l.startsWith('{"type":"FILL"')&&body(l)?.isBridgingCopper)
 if(!bridges.length)return
 const names=['Gerber_TopSolderMaskLayer.GTS','Gerber_TopPasteMaskLayer.GTP','FlyingProbeTesting.json']
 const fixed=s=>{
  const files=new Map()
  for(const name of names){
   const text=s.files.get(name)
   check(text,'缺少桥接制版对照文件 '+name)
   files.set(name,text)
  }
  return fileDigests(files,true)
 }
 check(eq(fixed(left),fixed(right)),'移孔改变了桥接板的阻焊、钢网或飞针文件')
 for(const layer of new Set(bridges.map(l=>body(l).layerId))){
  const section=s=>{
   const plot=s.layers.get(layer)
   check(plot,'缺少桥接铜层')
   const blocks=plotStream(plot).commands.split('G04 PolygonModel Start*')
   check(blocks.length===2&&blocks[1].includes('G04 '),'固体铜区曝光不完整')
   return blocks[1].split('G04 ')[0]
  }
  check(section(left)===section(right),'移孔改变了桥接铜曝光')
 }
}
export function verifySpacing(src,data,sch,request,saved,raw,isolated,last){
 const plan=spacingPlan(src,data,sch)
 const selection=chooseSpacing(src,plan,request)
 return verifyHoleTrial(src,data,sch,plan,selection,saved,raw,isolated,last)
}
// Some imported projects show serial labels tied to the position of a
// VIA record. The persistent ID, rule, geometry and both label fields
// must match the predicted shift. Never discard labels to compare DRC.
export function viaSerialRows(rows,b,drop,originalLabels){
 if(!drop.length)return rows
 const indexes=drop.map(t=>b.items.get(t.id).index)
 return rows.map(row=>{
  const d=row.explanation?.errData
  if(!d)return row
  let copy
  for(const k of ['obj1','obj2']){
   const v=b.items.get(d[k])
   if(!v?.via)continue
   check(!drop.some(t=>t.id===v.id)&&/^e[1-9]\d*$/.test(v.id)&&Number.isSafeInteger(Number(v.id.slice(1))),'无法核实过孔显示编号')
   const offset=indexes.filter(i=>i<v.index).length
   // Earlier approved deletions may already have shifted the printed
   // number. Only use labels independently read from the original DRC.
   const tag='('+v.net+'): ',original=originalLabels?originalLabels.get(v.id):tag+v.id
   const prior=original?.slice(tag.length)
   check(original?.startsWith(tag)&&/^e[1-9]\d*$/.test(prior)&&Number.isSafeInteger(+prior.slice(1))&&
    +prior.slice(1)>offset,'缺少过孔显示编号依据 '+v.id)
   const label=tag+'e'+(+prior.slice(1)-offset)
   check(row[k]?.suffix===label&&d[k+'Suffix']===label,'孔距报错显示编号变化不符 '+v.id)
   if(!offset)continue
   copy??=structuredClone(row)
   copy[k].suffix=original
   copy.explanation.errData[k+'Suffix']=original
  }
  return copy??row
 })
}
// The caller reconstructs the proposal from the original host capture.
// Ordinary spacing and separately acknowledged locked proposals share
// the same native DRC, connectivity, drill and CAM checks.
export function verifyHoleTrial(src,data,sch,plan,{jobs,candidate},saved,raw,isolated,last,extraCheck,retained){
 const cache=isolatePours(candidate,saved,raw,true,true,true)
 check(cache.report.changed&&cache.candidate===isolated,'复检副本不是预期移孔和铺铜结果')
 const copies=[data.net.value.target,raw.value.target,last.net.value.target]
 if(retained){
  check(jobs.length&&jobs.every(j=>j.kind==='nested'&&j.drop.length&&!j.changes.length),'仅焊盘内省孔支持保留铺铜对照')
  copies.push(retained.net.value.target)
 }
 const ids=copies.map(u=>u.parentProjectUuid)
 check(ids.every(Boolean)&&new Set(ids).size===ids.length,'原板、重铺和重开必须是独立副本')
 const before=snapshot(parseBoard(src),data)
 const verify=(text,capture,rebuilt)=>checkHoleCopy(src,data,sch,plan,jobs,before,text,capture,extraCheck,
  rebuilt?{...raw.value,outlines:cache.report.outlines}:null)
 const checked=verify(isolated,last,true)
 if(!retained)return checked
 return {poured:checked,retained:verify(candidate,retained,false)}
}
function checkHoleCopy(src,data,sch,plan,jobs,left,isolated,last,extraCheck,repour){
 const changes=jobs.flatMap(j=>j.changes)
 const drop=jobs.flatMap(j=>j.drop??[])
 check(!drop.length||extraCheck,'未经复核不得合并重叠孔')
 const removed=new Set(jobs.flatMap(j=>j.pairs))
 const right=snapshot(parseBoard(isolated),last)
 verifyPriorLinks(left,right)
 if(changes.some(t=>t.profiles)){
  const verified=verifiedProfiles(right)
  for(const t of changes)for(const expected of t.profiles??[]){
   const matches=[...verified.values()].filter(q=>q.pad.id===expected.pad)
   const v=left.b.items.get(t.id)
   check(matches.length===1&&matches[0].pad.net===v.net&&
    eq({pad:expected.pad,...outwardClearance(v,t.to,matches[0].polygon)},expected),'重开后多边形外缘或间距变化')
  }
 }
 const remaining=left.rows.filter(r=>r.errorObjType!=='Hole to Hole'||!removed.has(nameKey(r.objs)))
 check(remaining.length+removed.size===left.rows.length,'选中孔距数量不符')
 const nested=jobs.length>0&&jobs.every(j=>j.kind==='nested')
 const previous=nested?fieldLabels(left.b,left.rows,drop):undefined
 const normalize=rows=>viaSerialRows(rows,left.b,drop,previous)
 const original=repour&&!extraCheck&&!drop.length?originalViaLabels(left.b,left.rows,changes):null
 const labels=jobs.some(j=>j.method==='field')?fieldLabels(left.b,left.rows,changes):original
 const stages=[right]
 let transient=0
 if(repour){
  const pre=stage(repour.target,repour.before)
  transient=beforeRepour(left.b,{...pre,rows:normalize(pre.rows)},remaining,changes,
   (extraCheck||original)&&left.layers,labels,!!original)
  stages.push(stage(repour.target,repour.after))
 }
 for(const s of stages){
  check(!s.rats?.length&&eq(stableFindings(normalize(s.rows)),stableFindings(remaining)),'未消除全部选定冲突或其他规则检查结果有变化')
 }
 const one=schematicCheck(src,data,sch),two=schematicCheck(isolated,last,sch)
 check(eq(one.rows,two.rows)&&eq(one.summary,two.summary)&&eq(one.issues,two.issues)&&
  eq(strip(data.pair.value.schematic),strip(last.pair.value.schematic))&&
  eq(strip(data.pair.value.pcb),strip(last.pair.value.pcb))&&
  eq(strip(data.net.value.netlist),strip(last.net.value.netlist)),'逻辑网表或原理图检查结果变化')
 const format=(s,b,f)=>formatData(s,b,f).problems.map(({offset,...p})=>p)
 const removedRows=drop.map(t=>left.b.items.get(t.id).index)
 const fmt=format(src,left.b,data.fmt).map(p=>{
  if(!removedRows.length)return p
  const n=removedRows.filter(i=>i<p.fileLine-1).length
  check(!removedRows.includes(p.fileLine-1)&&Number.isInteger(p.recordIndex),'合并涉及格式问题或行号不完整')
  return {...p,fileLine:p.fileLine-n,recordIndex:p.recordIndex-n}
 })
 check(eq(fmt,format(isolated,right.b,last.fmt)),'原有格式问题发生变化')
 check(sameTab(data.lines?.value?.target,data.net.value.target)&&sameTab(last.lines?.value?.target,last.net.value.target)&&
  data.lines.ok&&last.lines.ok&&data.lines.value.source===left.b.digest&&last.lines.value.source===right.b.digest&&
  !data.lines.value.absent.length&&!last.lines.value.absent.length&&eq(data.lines.value.shapes,last.lines.value.shapes)&&
  eq(byId(left.pads),byId(right.pads))&&eq(left.origin,right.origin),'原生焊盘、走线或原点有变化')
 const keys=[...left.layers.keys()]
 check(eq(keys,[...right.layers.keys()])&&keys.every(k=>eq(viaStatic(left,k),viaStatic(right,k))),'铜层走线或焊盘曝光有变化')
 verifyDrills(left,right,changes,drop)
 const links=verifyPlanes(left,right,changes)
 const count=right.vias.length
 const min=changes.length?Math.min(...jobs.flatMap(j=>j.details?.map(d=>d.after)??[])):null
 const additional=extraCheck?.(left,right,jobs,last,isolated,!!repour)
 if(labels||nested){
  const lengths=(d,b)=>{
   const c=d.pair.value.comparison
   check(c&&!c.error&&c.pcbUuid===b.uuid&&eq(c.self,[])&&Array.isArray(c.diff)&&
    d.lines.value.shapes.length===b.inventory.LINE,'密集孔组缺少网表对照或完整走线')
   const read=(k,prop)=>{
    const capture=d[k]
    check(capture?.ok&&sameTab(capture.value.target,d.net.value.target)&&
     Array.isArray(capture.value[prop]),'密集孔组缺少原生长度 '+k)
    return capture.value[prop]
   }
   return [c,read('lengths','pairs'),read('bus','lengths')]
  }
  check(eq(lengths(data,left.b),lengths(last,right.b)),'密集孔组原生网表对照或长度有变化')
 }
 return {type:'space-stitches',status:'HOLD',source:plan.sha256,hash:right.b.digest,items:jobs.map(j=>j.key),changed:changes.length,
  holes:[plan.total,plan.total-removed.size],drc:[left.rows.length,right.rows.length],ratlines:[0,0],minimumMil:min,ruleMil:plan.rule.gap,
  maxTravelMil:r4(Math.max(0,...changes.map(t=>dist(t.from,t.to)))),overlaps:plan.overlaps.length,
  fixed:plan.locked,other:plan.other,layers:keys.length,drills:count,viaFlashes:count*keys.length,links,
  transient,pours:repour?.outlines??0,formatErrors:fmt.filter(p=>p.severity==='error').length,
  ...(original?{verifiedAliases:changes.filter(t=>original.get(t.id)!=='('+left.b.items.get(t.id).net+'): '+t.id).length}:{}),
  warning:'只复核指定孔距、制版文件和连接。保留原板其余问题，载流、回流、散热与实物尚未验证。',...additional}
}

export function spacingPage(plan,verified){
 const text=JSON.stringify({...plan,verified}).replaceAll('<','\\u003c')
 return readFileSync(new URL('./stitch-spacing.html',import.meta.url),'utf8').replace('/*DATA*/',()=>text)
}
