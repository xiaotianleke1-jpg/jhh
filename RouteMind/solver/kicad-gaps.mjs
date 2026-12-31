// Bounded KiCad 10 repair. Only an unambiguous pair of native dangling
// tracks can authorize a proposal. Native recheck is always required.
import {readKiCad,get,prop,xy,children,num,digest,distance,round,requireValue as check} from './kicad-stack.mjs'
import {checkPath,search} from './route-window.mjs'

const equal=(p,q)=>p[0]===q[0]&&p[1]===q[1]
const pos=p=>{
 check(Number.isFinite(p?.x)&&Number.isFinite(p?.y),'原生 DRC 坐标无效')
 return [p.x,p.y]
}
const pairs=(positions,point)=>positions.some(p=>distance(point,p)<.000002)
export const len=path=>path.slice(1).reduce((s,p,i)=>s+distance(p,path[i]),0)
export const orderByNet=(a,b)=>a.net.localeCompare(b.net,'en',{numeric:true})

function localPad(f,p){
 const origin=xy(f,'at'),angle=-num(get(f,'at')[3]??'0')*Math.PI/180
 const [x,y]=xy(p,'at')
 return [origin[0]+x*Math.cos(angle)-y*Math.sin(angle),origin[1]+x*Math.sin(angle)+y*Math.cos(angle)]
}

export function checkDrc(drc){
 check(drc?.coordinate_units==='mm'&&/^10\./.test(drc.kicad_version)&&Array.isArray(drc.ignored_checks)&&
  !drc.ignored_checks.length&&Array.isArray(drc.included_severities)&&
  ['error','warning'].every(v=>drc.included_severities.includes(v))&&
  ['schematic_parity','violations','unconnected_items'].every(k=>Array.isArray(drc[k]))&&!drc.schematic_parity.length,
  '缺少 KiCad 10 完整 DRC 和原理图一致性记录，或存在跳过项、原理图差异')
 return {violations:drc.violations.length,opens:drc.unconnected_items.length,parity:drc.schematic_parity.length}
}
export function nativeGaps(m,drc){
 const stats=checkDrc(drc)
 check(stats.opens>0&&stats.opens<=64&&stats.violations===2*stats.opens,'需要完整且仅含同层断线的 KiCad DRC 记录')
 const byId=new Map(m.segments.map(t=>[t.id,t])),terminals=[],nets=new Map()
 for(const t of m.segments.concat(m.vias))nets.set(t.id,{net:t.net,points:t.at?[t.at]:[t.a,t.z]})
 for(const f of m.footprints)for(const p of children(f,'pad')){
   const id=prop(p,'uuid')
   check(!nets.has(id),'焊盘 UUID 重复')
   nets.set(id,{net:prop(p,'net',true),points:[localPad(f,p)]})
 }
 for(const v of drc.violations){
   const item=v.items?.[0],t=byId.get(item?.uuid)
   check(v.type==='track_dangling'&&v.severity==='warning'&&v.items.length===1&&t&&t.net&&
     item.pos&&pairs([t.a,t.z],pos(item.pos))&&!prop(t.node,'locked',true),'断头需要未锁定且与原生坐标相符的走线')
   const joined=p=>m.segments.some(s=>s.id!==t.id&&s.layer===t.layer&&s.net===t.net&&(equal(s.a,p)||equal(s.z,p)))||
     m.vias.some(s=>s.net===t.net&&s.layers.includes(t.layer)&&equal(s.at,p))
   const a=joined(t.a),z=joined(t.z)
   check(a!==z,'无法确认唯一的保留端 '+t.net)
   terminals.push({id:t.id,at:a?t.z:t.a,prev:a?t.a:t.z,net:t.net,layer:t.layer,width:t.width})
 }
 const groups=Object.groupBy(terminals,t=>t.net),opened=new Set()
 for(const e of drc.unconnected_items){
   const names=e.items?.map(t=>{
    const item=nets.get(t.uuid)
    check(item?.net&&pairs(item.points,pos(t.pos)),'原生断路代表对象或坐标不符')
    return item.net
   }),net=names?.[0]
   check(e.type==='unconnected_items'&&e.severity==='error'&&names?.length===2&&net&&
    e.items[0].uuid!==e.items[1].uuid&&names[1]===net&&!opened.has(net)&&groups[net]?.length===2,
    '缺少唯一的原生断路或对应的两个线头')
   opened.add(net)
 }
 return [...opened].map(net=>{
   const [a,z]=groups[net].sort((p,q)=>p.at[0]-q.at[0]||p.at[1]-q.at[1])
   check(a.id!==z.id&&a.layer===z.layer&&a.width===z.width&&distance(a.at,z.at)>.2,'跨层、重合或线宽不一致的断点 '+net)
   return {net,layer:a.layer,width:a.width,a,z}
 }).sort(orderByNet)
}

export function boardRules(project){
 const settings=JSON.parse(project),d=settings.board?.design_settings,r=d?.rules
 const classes=settings.net_settings?.classes
 check(r&&Array.isArray(classes)&&classes.length&&d.drc_exclusions?.length===0&&
   d.rule_severities?.track_dangling==='warning'&&d.rule_severities?.unconnected_items==='error'&&
   !Object.values(d.rule_severities).includes('ignore')&&
   [r.min_clearance,r.min_hole_clearance,r.min_copper_edge_clearance,r.min_track_width].every(x=>Number.isFinite(x)&&x>0)&&
   classes.every(t=>Number.isFinite(t.clearance)&&t.clearance>0),'规则缺失、存在豁免或间距不可读')
 return {gap:Math.max(r.min_clearance,...classes.map(t=>t.clearance)),hole:r.min_hole_clearance,
    edge:r.min_copper_edge_clearance,minWidth:r.min_track_width}
}

// Only a rectangular interior surrounded by four straight edges and
// optional rounded corners is in scope. Exclude the entire corner bands.
function safeBox(m,rules){
 const edge=t=>prop(t,'layer',true)==='Edge.Cuts'
 const g=children(m.board,'gr_line').filter(edge)
 check(g.length===4&&children(m.board,'gr_arc').filter(edge).length<=4&&!m.board.some(t=>
    Array.isArray(t)&&t[0].startsWith('gr_')&&!['gr_line','gr_arc'].includes(t[0])&&edge(t)),'不支持该板框')
 const lines=g.map(t=>[xy(t,'start'),xy(t,'end')])
 const h=lines.filter(([a,z])=>a[1]===z[1]),v=lines.filter(([a,z])=>a[0]===z[0])
 check(h.length===2&&v.length===2&&lines.every(([a,z])=>distance(a,z)>0),'需要四条轴对齐的外边')
 const x=v.map(([p])=>p[0]).sort((a,b)=>a-b),y=h.map(([p])=>p[1]).sort((a,b)=>a-b)
 const bends=children(m.board,'gr_arc').filter(edge),used=new Set()
 for(const [i,a] of x.entries())for(const [j,b] of y.entries()){
  const p=h.find(([p])=>p[1]===b).toSorted((p,q)=>p[0]-q[0])[i]
  const q=v.find(([p])=>p[0]===a).toSorted((p,q)=>p[1]-q[1])[j]
  if(equal(p,q))continue
  const corner=bends.find(t=>!used.has(t)&&[p,q].every(s=>[xy(t,'start'),xy(t,'end')].some(u=>equal(s,u))))
  check(corner&&p[0]>=x[0]&&p[0]<=x[1]&&q[1]>=y[0]&&q[1]<=y[1]&&
    Math.abs(Math.abs(p[0]-a)-Math.abs(q[1]-b))<.001&&xy(corner,'mid').every((s,k)=>
     Math.abs(s-([a,b][k]+(k?q[1]-b:p[0]-a)*(1-Math.SQRT1_2)))<.001),'板框缺口或非直角圆弧')
  used.add(corner)
 }
 check(used.size===bends.length,'未核对所有板框弧段')
 const span=(lines,i)=>[Math.max(...lines.map(([a,z])=>Math.min(a[i],z[i])))+rules.edge,
   Math.min(...lines.map(([a,z])=>Math.max(a[i],z[i])))-rules.edge]
 return [span(h,0),span(v,1)]
}

function padObstacles(m,layer,rules){
 const result=[]
 for(const f of m.footprints){
   check(!get(f,'clearance',true)&&!f.some(s=>Array.isArray(s)&&s[0].startsWith('fp_')&&
    ['Edge.Cuts',layer].includes(prop(s,'layer',true))),'封装含布线层图形、开槽或自定义间距')
   for(const z of children(f,'zone')){
     const bands=get(z,'layers',true)?.slice(1)??[prop(z,'layer')]
     check(!bands.includes('*.Cu')&&!bands.includes(layer),'布线层含封装铜区或禁布区')
   }
   for(const p of children(f,'pad')){
     const ls=get(p,'layers')
     if(!ls.includes('*.Cu')&&!ls.includes(layer))continue
     check(['circle','rect','roundrect','oval'].includes(p[3])&&!get(p,'padstack',true)&&
       !get(p,'clearance',true),'存在未建模的焊盘或局部间距')
     const [w,h]=xy(p,'size'),at=localPad(f,p)
     check(w>0&&h>0,'焊盘尺寸无效')
     const drill=get(p,'drill',true)
     const pad=p[3]==='circle'?Math.max(w,h)/2:Math.hypot(w,h)/2
     const radius=drill?Math.max(...drill.slice(1).filter(v=>v!=='oval').map(num))/2:0
     check(!drill||radius>0,'焊盘钻孔尺寸无效')
     result.push({a:at,z:at,r:Math.max(pad+rules.gap,radius?radius+rules.hole:0)})
   }
 }
 return result
}

export function routingScene(m,gaps,project){
 const rules=boardRules(project),box=safeBox(m,rules)
 check(!m.arcs&&m.zones.every(z=>!get(z,'keepout',true))&&
  m.vias.every(t=>!get(t.node,'padstack',true)&&!get(t.node,'remove_unused_layers',true)),
  '圆弧走线、额外禁布区或非标准焊环需要人工复核')
 const layers=new Map()
 for(const t of gaps){
   check(t.width>=rules.minWidth&&t.width<=.5&&[t.a.at,t.z.at].every(p=>box.every(([lo,hi],i)=>
     p[i]>lo+t.width/2&&p[i]<hi-t.width/2)),'线宽或端点超出支持范围')
   if(layers.has(t.layer))continue
   check(!m.board.some(q=>Array.isArray(q)&&q[0].startsWith('gr_')&&prop(q,'layer',true)===t.layer)&&
    !m.zones.some(q=>prop(q,'net',true)===t.net),'目标网络存在铜区或布线层存在额外图形')
   const bars=m.vias.filter(v=>v.layers.includes(t.layer)).map(v=>({
      a:v.at,z:v.at,r:Math.max(v.size/2+rules.gap,v.drill/2+rules.hole),net:v.net,id:v.id,via:true}))
   const lines=m.segments.filter(e=>e.layer===t.layer).map(e=>({a:e.a,z:e.z,r:e.width/2+rules.gap,net:e.net,id:e.id}))
   const obs=[...bars,...lines,...padObstacles(m,t.layer,rules)]
   check(obs.every(s=>[...s.a,...s.z,s.r].every(Number.isFinite)&&s.r>0),'障碍物尺寸无效')
   layers.set(t.layer,obs)
 }
 return {box,rules,layers}
}

export function obstacles(scene,t,done=[]){
 const base=scene.layers.get(t.layer).filter(s=>s.id!==t.a.id&&s.id!==t.z.id)
 const existing=base.map(s=>({...s,r:s.r+t.width/2-(s.net===t.net?scene.rules.gap:0)}))
 for(const u of done)if(u.layer===t.layer){
   const r=scene.rules.gap+(t.width+u.width)/2
   for(let i=1;i<u.path.length;i++)existing.push({a:u.path[i-1],z:u.path[i],r,net:u.net})
 }
 return existing
}

const lengthOrder=(a,b)=>distance(a.a.at,a.z.at)-distance(b.a.at,b.z.at)||orderByNet(a,b)
const rev=t=>({...t,a:t.z,z:t.a})
const collapse=path=>{
 const out=[]
 for(const z of path){
  const [a,b]=out.slice(-2)
  if(a&&b&&Math.abs(distance(a,b)+distance(b,z)-distance(a,z))<1e-11)out.pop()
  out.push(z)
 }
 return out
}

// Rip up a whole layer on conflict. Prioritize each failed net in turn,
// including reverse searches whose grid is anchored at the opposite tip.
function routeLayer(tasks,scene,budget){
 const queue=[tasks.slice(),tasks.toSorted(lengthOrder),tasks.toReversed()]
 const seen=new Set()
 let best=[]
 const modes=[{step:.02,margin:3.8},{step:.0125,margin:3.8},{step:.01,margin:3.8,bend:.12}]
 const byID=new Map(tasks.map(t=>[t.net,t]))
 while(queue.length&&seen.size<24){
   const order=queue.shift()
   const key=JSON.stringify(order.map(t=>t.a.id))
   if(seen.has(key))continue
   seen.add(key)
   const done=[],blocked=[]
   for(const t of order){
     const o=obstacles(scene,t,done)
     let track
     for(const config of modes){
       const left=budget.limit-budget.states
       if(left<=0)return {routes:[],reason:'state-budget',tries:seen.size}
       const r=search(t,o,scene.box,{...config,budget:Math.min(850000,left)})
       budget.states+=r.states
       if(!r.path)continue
       const normal=byID.get(t.net),path=collapse(normal.a.id===t.a.id?r.path:r.path.toReversed())
       checkPath(normal,path,o,scene.box)
       track={net:t.net,layer:t.layer,width:t.width,path}
       break
     }
     if(track)done.push(track)
     else blocked.push(byID.get(t.net))
   }
   if(!blocked.length)return {routes:done,tries:seen.size}
   if(done.length>best.length)best=done
   for(const t of blocked){
     const others=tasks.filter(u=>u.net!==t.net)
     queue.push([rev(t),...others],[t,...others])
   }
   queue.push([...blocked,...tasks.filter(t=>!blocked.includes(t))])
 }
 return {routes:[],reason:'no-joint-path',tries:seen.size,blocked:tasks.filter(t=>!best.some(s=>s.net===t.net)).map(t=>t.net)}
}
export function solveKiCad(m,drc,project,{limit=30000000}={}){
 check(Number.isSafeInteger(limit)&&limit>0&&limit<=50000000,'搜索总预算无效')
 const gaps=nativeGaps(m,drc),scene=routingScene(m,gaps,project),budget={limit,states:0}
 const routes=[],trials=[]
 for(const [layer,group] of Object.entries(Object.groupBy(gaps,t=>t.layer))){
   const result=routeLayer(group,scene,budget)
   trials.push({layer,demands:group.length,tries:result.tries})
   if(result.reason)return {status:'incomplete',reason:result.reason,blocked:result.blocked,budget,trials}
   routes.push(...result.routes)
 }
 return {status:'HOLD',source:m.hash,rules:digest(project),routes:routes.sort(orderByNet),budget,trials}
}

function trackID(seed){
 const v=digest(seed)
 return [v.slice(0,8),v.slice(8,12),'4'+v.slice(13,16),'a'+v.slice(17,20),v.slice(20,32)].join('-')
}
export function serializeKiCad(src,drc,project,proposal){
 const m=readKiCad(src)
 check(proposal?.source===m.hash&&proposal.rules===digest(project)&&proposal.status==='HOLD','输入板、规则或候选不一致')
 const gaps=nativeGaps(m,drc),scene=routingScene(m,gaps,project)
 const {routes}=proposal
 check(routes.length===gaps.length,'缺少待补线路')
 const added=[],output=[],summary=[]
 for(const [i,gap] of gaps.entries()){
   const {net,layer,width,path}=routes[i]
   check(net===gap.net&&layer===gap.layer&&width===gap.width&&/^[\w+./{}-]+$/.test(net),'层、线宽或网络名不匹配')
   checkPath(gap,path,obstacles(scene,gap,routes.slice(0,i)),scene.box)
   for(let k=1;k<path.length;k++){
     const a=path[k-1],z=path[k],id=trackID(JSON.stringify([m.hash,net,layer,width,k,a,z]))
     check(!src.includes(id),'走线标识与原板冲突')
     output.push(['\t(segment','\t\t(start '+a.join(' ')+')','\t\t(end '+z.join(' ')+')','\t\t(width '+width+')',
       '\t\t(layer "'+layer+'")','\t\t(net "'+net+'")','\t\t(uuid "'+id+'")','\t)'].join('\n'))
     added.push({a,z,id,net,layer,width})
   }
   summary.push({net,layer,segments:path.length-1,addedMm:round(len(path))})
 }
 const at=m.board.end-1
 const result=src.slice(0,at)+'\n'+output.join('\n')+'\n'+src.slice(at)
 const saved=readKiCad(result),planned=new Map(added.map(s=>[s.id,s]))
 check(saved.segments.length===m.segments.length+added.length&&saved.vias.length===m.vias.length&&
  saved.segments.slice(m.segments.length).every(({id,net,a,z,width,layer})=>{
    const s=planned.get(id)
    return s&&net===s.net&&width===s.width&&layer===s.layer&&equal(a,s.a)&&equal(z,s.z)
  }),'新走线回读不符')
 return {text:result,added,summary,hash:saved.hash}
}
