// Small launch grids between rows of fixed vias. A port is a temporary
// search target on the signal layer, never a pad or an additional hole.
import {channelGrid} from './bus-grid.mjs'
import {joinEscape} from './inner-channel.mjs'
import {lineDistance} from './copper.mjs'
import {fixedCopper,innerGap} from './inner-bound.mjs'

const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const point=p=>p.map(v=>+v.toFixed(4))
const eq=(a,b)=>a[0]===b[0]&&a[1]===b[1]
const offset=(p,q)=>[p[0]-q[0],p[1]-q[1]]
const move=(p,d,n)=>[p[0]+n*d[0],p[1]+n*d[1]]
const norm=d=>Math.hypot(...d)
const valid=(p,step)=>p.every(v=>Number.isFinite(v)&&Math.abs(v/step-Math.round(v/step))<1e-6)
export const strokes=(tracks,r)=>tracks.flatMap(({net,path})=>path.slice(1).map((b,i)=>({
 net,a:path[i],b,r:r.widthMil/2,layer:r.layer
})))

export function checkPorts(links,stage,box,finalStep){
 const {ports,order,stepMil:step,marginMil}=stage
 const n=links.length
 check(n>0&&n<=16&&ports.length===n&&order.length===n&&new Set(order).size===n&&
   order.every(i=>Number.isInteger(i)&&i>=0&&i<n),'局部过孔顺序与分组不符')
 check([.1,.2,.25,.5,1].includes(step)&&Number.isFinite(marginMil)&&marginMil>=12&&marginMil<=180,'局部网格范围不符')
 check(ports.every(p=>Array.isArray(p)&&p.length===2&&valid(p,step)&&(!finalStep||valid(p,finalStep))&&
   p.every((v,i)=>v>box[i]&&v<box[i+2]))&&new Set(ports.map(p=>p.join(','))).size===n,'临时出口不在网格内或存在重叠')
 const ends=links.map(t=>t.at).concat(ports)
 const dims=[0,1].map(i=>{
  const c=ends.map(p=>p[i])
  return Math.ceil((Math.max(...c)+marginMil)/step)-Math.floor((Math.min(...c)-marginMil)/step)+1
 })
 check(dims[0]*dims[1]<=3500000,'局部出口搜索范围过大')
}

const polishStyles=[
 {bend:3,bias:1.01},{bend:6,bias:.95,reverse:true},{bend:3,bias:1.11,reverse:true},
 {bend:9,bias:.98},{bend:1.3,bias:1.1},{bend:.8,bias:.98,reverse:true}
]
// Keep the first point at the exact drill center. An intermediate handoff
// must join exactly. It may not skip the previous stage to shorten a path.
function launchStage(links,prior,stage,scope,r,tools,last){
 const previous=new Map(prior.map(t=>[t.net,t]))
 const tasks=links.map((link,i)=>{
  const p=stage.ports[i],old=previous.get(link.net)
  return {...link,pad:{a:p,b:p,center:p,r:0},...(old?{at:old.path.at(-1),drill:{r:0}}:{})}
 })
 checkPorts(tasks,stage,scope.box,last?r.stepMil:0)
 if(prior.length)check(tasks.every(t=>!previous.has(t.net)||valid(t.at,stage.stepMil)),'两个局部网格不能衔接')
 const names=new Set(links.map(l=>l.net))
 const {db}=scope
 // All other launch vias and all real destination pads remain obstacles.
 const fixed=(scope.anchors??[]).filter(q=>previous.has(q.net)||!names.has(q.net))
 const clearanceMil=stage.clearanceMil??r.clearanceMil
 check(Number.isFinite(clearanceMil)&&clearanceMil>=innerGap&&clearanceMil<=10,'过孔区净距不能低于固定铜间距')
 const grid=channelGrid({...db,shapes:db.shapes.concat(fixed),features:db.features.concat(scope.contacts??[])},
  tasks,{...r,clearanceMil,stepMil:stage.stepMil,marginMil:stage.marginMil})
 const jobs=[]
 const combine=(path,i)=>{
  const link=links[i],old=previous.get(link.net)
  // Decimal sub-grids can give a nominally axial segment a tiny delta.
  // Normalise it before using signs to align it with the physical hole.
  path=path.map(point)
  if(old)return joinEscape(old.path,path)
  if(path.length>2)tools.snap(path,link.at)
  else if(!eq(path[0],link.at))return
  return path
 }
 for(const i of stage.order){
  const task=tasks[i],policy={bias:stage.bias,bend:stage.bend,reverse:stage.reverse,gain:stage.gain}
  if(stage.gain)policy.pull=jobs.length?strokes(jobs.slice(-1),r):tools.strobe(task.net)
  const obstacles=jobs.concat(prior.filter(t=>t.net!==task.net))
  const found=grid.solve(task,obstacles,policy)
  const path=previous.has(task.net)&&found.path?combine(found.path,i):found.path
  check(path,'无法通过局部过孔区 '+task.net)
  jobs.push({net:task.net,path,link:links[i]})
 }
 for(const t of jobs)if(!previous.has(t.net)){
  const path=combine(t.path,links.indexOf(t.link))
  check(path,'无法对齐局部孔心 '+t.net)
  t.path=path
 }
 if(stage.simplify)for(const t of jobs){
  const i=links.indexOf(t.link)
  for(const style of polishStyles){
   const v=grid.solve(tasks[i],jobs.filter(u=>u!==t),style)
   if(!v.path||v.path.length>=t.path.length)continue
   let alt
   try{alt=combine(v.path,i)}catch{continue}
   if(alt&&alt.length<t.path.length)t.path=alt
  }
 }
 return jobs
}

// Collapse tiny steps only when the new continuous copper is clear. The
// board-wide check below also tests contacts, guards, turns and self-touch.
function localClearance(t,jobs,fixed,r){
 const bounds=[0,1].map(k=>t.path.map(p=>p[k]))
 const near=fixed.concat(strokes(jobs,r)).filter(v=>v.net!==t.net&&bounds.every((values,i)=>
  Math.max(v.a[i],v.b[i])+v.r+12>=Math.min(...values)&&Math.min(v.a[i],v.b[i])-v.r-12<=Math.max(...values)))
 return (a,b)=>!near.some(q=>lineDistance(a,b,q.a,q.b)<q.r+innerGap+r.widthMil/2-1e-7)
}
function normalized(points){
 const path=[]
 for(const p of points){
  const prev=path.at(-1)
  if(prev){
   const v=offset(p,prev),size=norm(v)
   if(size<1e-6)continue
   if(size<=.1)return
   if(path.length>=2){
    const u=offset(prev,path.at(-2))
    if(u[0]*v[0]+u[1]*v[1]<norm(u)*size*Math.SQRT1_2-1e-7)return
    if(Math.abs(u[0]*v[1]-u[1]*v[0])<1e-7)path.pop()
   }
  }
  path.push(p)
 }
 return path
}
function *shortcuts(a,b,step){
 const v=offset(b,a),d=Math.min(...v.map(Math.abs)),c=Math.max(...v.map(Math.abs))-d
 const dir=v.map(Math.sign),axis=dir.map((s,i)=>Math.abs(v[i])>d?s:0)
 if(c<1e-5||d<1e-5){yield [a,b];return}
 yield [a,point(move(a,dir,d)),b]
 yield [a,point(move(a,axis,c)),b]
 for(const [u,z,n,m] of [[axis,dir,c,d],[dir,axis,d,c]]){
  const count=Math.min(80,Math.floor(n/step))
  for(let k=0;k<=count;k++){
   const x=k?k*Math.max(step,n/80):n/2
   if(x<.101||x>n-.101)continue
   const p=point(move(a,u,x))
   yield [a,p,point(move(p,z,m)),b]
  }
 }
}
function straighten(t,clear,step,forward){
 for(let attempt=0;attempt<40;attempt++){
  const path=t.path
  let shorter
  search:for(let n=path.length-1;n>=2;n--)for(let j=0;j+n<path.length;j++){
   const i=forward?j:path.length-1-n-j
   for(const q of shortcuts(path[i],path[i+n],step)){
    if(q.length>n+2)continue
    const alt=normalized([...path.slice(0,i),...q,...path.slice(i+n+1)])
    if(!alt||alt.length>=path.length)continue
    if(q.slice(1).every((b,k)=>clear(q[k],b))){shorter=alt;break search}
   }
  }
  if(!shorter)return
  t.path=shorter
 }
}

// A via and its neighbour can squeeze a vertical escape to a fraction
// of one grid cell. Replace a long staircase by two small 45° offsets.
// Search a bounded interval on each straight, then test the whole trace.
function squeeze(t,clear,legal){
 const old=t.path
 for(let i=0;i<old.length-7;i++)for(let j=old.length-1;j>=i+7;j--){
  const inDir=i?offset(old[i],old[i-1]):[0,0]
  const b=old[j]
  if(old[i][0]!==old[i+1][0]||b[0]!==old[j-1][0]||b[1]>=old[i][1]-3||
    Math.abs(old[i][0]-b[0])>4)continue
  const shift=inDir[0]&&inDir[1]?Math.min(24,Math.floor((Math.abs(inDir[0])-.1)/.02)):0
  for(let k=0;k<=shift;k++){
   const a=point(move(old[i],inDir.map(Math.sign),.02*k))
   if(i&&!clear(old[i-1],a))continue
   const sign=Math.sign(b[0]-a[0]),span=Math.abs(b[0]-a[0])
   if(span<.25||span>4)continue
   for(let d=.15;d<span-.101;d+=.025){
    const m=a[0]+sign*d
    for(let s=0;s<160;s++){
     const u=old[i+1][1]+2-s*.025
     const p=point([a[0],u]),q=point([m,u-d])
     if(u>=a[1]-.1||!clear(a,p)||!clear(p,q))continue
     for(let z=0;z<160;z++){
      const v=old[j-1][1]-2+z*.025
      const f=point([m,v+span-d]),e=point([b[0],v])
      if(v<b[1]+.1||f[1]>=q[1]-.1||!clear(f,e)||!clear(e,b)||!clear(q,f))continue
      const path=old.slice(0,i).concat([a,p,q,f,e],old.slice(j))
      if(!legal({...t,path}))continue
      t.path=path
      return
     }
    }
   }
  }
 }
}

export function escapeBundle(links,stages,scope,r,tools){
 check(stages.length>=1&&stages.length<=3&&new Set(links.map(l=>l.net)).size===links.length,
  '局部出口阶段或网络重复')
 let jobs=[]
 for(const [i,stage] of stages.entries()){
  const last=i===stages.length-1
  const indices=stage.members??links.map((_,j)=>j)
  check(Array.isArray(indices)&&indices.every((n,j)=>Number.isInteger(n)&&n>=0&&n<links.length&&
    (!j||n>indices[j-1]))&&(!last||indices.length===links.length),'过孔区分批顺序不符')
  const active=indices.map(j=>links[j])
  check(jobs.every(t=>active.includes(t.link)),'过孔区不能漏接上一批网络')
  jobs=launchStage(active,jobs,stage,scope,r,tools,last)
  check(jobs.every(t=>t.path.length<=256),'局部出口折点过多')
 }
 if(stages.some(s=>s.simplify)){
  const fixed=fixedCopper(scope,r.layer)
  for(const [pass,ordered] of [jobs,jobs.toReversed()].entries())for(const t of ordered)
   straighten(t,localClearance(t,jobs,fixed,r),stages[0].stepMil,!pass)
  const legal=t=>{
   try{tools.inspect([t]);return true}catch{return false}
  }
  for(const t of jobs)if(!legal(t))squeeze(t,localClearance(t,jobs,fixed,r),legal)
 }
 const ports=stages.at(-1).ports
 check(jobs.every(t=>eq(t.path[0],t.link.at)&&eq(t.path.at(-1),ports[links.indexOf(t.link)])),
  '局部优化改变了孔心或指定出口')
 tools.inspect(jobs)
 return jobs
}
