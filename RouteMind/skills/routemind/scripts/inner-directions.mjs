// Only constrained search instructions are accepted. There are no fields
// for copper segments, replacement endpoints, vias, or relaxed board rules.
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const list=(a,min,max)=>Array.isArray(a)&&a.length>=min&&a.length<=max&&Object.keys(a).length===a.length
const unique=a=>new Set(a).size===a.length
const finite=(v,lo=-1e6,hi=1e6)=>Number.isFinite(v)&&v>=lo&&v<=hi
const point=p=>list(p,2,2)&&p.every(v=>finite(v))
const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n
const names=(a,n)=>list(a,1,n)&&unique(a)&&a.every(x=>typeof x==='string'&&x.length<=160&&x.length&&!/[\x00-\x1f]/.test(x))
const known=(v,fields)=>check(v&&Object.getPrototypeOf(v)===Object.prototype&&
 Object.keys(v).every(k=>fields.includes(k)&&v[k]!==undefined),'走廊约束含未知字段或格式不符')
const permutation=(a,n)=>list(a,n,n)&&unique(a)&&a.every(i=>index(i,n))
const layer=n=>Number.isInteger(n)&&n>=15&&n<=46
const knobs=['gain','bend','bias','reverse']
function searchPolicy(v){
 check(finite(v.bias,1,1.5)&&finite(v.bend,0,10)&&
  (v.gain===undefined||finite(v.gain,0,1))&&
  (v.reverse===undefined||typeof v.reverse==='boolean'),'寻路参数不符')
}
function launch(stage,n,last){
 known(stage,['stepMil','marginMil','members','ports','order','simplify','clearanceMil',...knobs])
 if(stage.members!==undefined)check(list(stage.members,1,n)&&stage.members.every((m,i,a)=>index(m,n)&&
  (i===0||a[i-1]<m))&&(!last||stage.members.length===n),'过孔区阶段网络不符')
 const k=stage.members?.length??n
 check(list(stage.ports,k,k)&&stage.ports.every(point)&&permutation(stage.order,k)&&
  [.1,.2,.25,.5,1].includes(stage.stepMil)&&finite(stage.marginMil,12,180)&&
  (stage.simplify===undefined||typeof stage.simplify==='boolean')&&
  (stage.clearanceMil===undefined||finite(stage.clearanceMil,4,10)),'过孔区的端口、顺序或尺寸不符')
 searchPolicy(stage)
}
const fields={
 escape:['stages'],terminal:['rows','order','using'],bank:[],
 route:['using','start','end','caps','divider','reserve','search','compact'],
 alternate:['layer','search','compact']
}
export function checkCorridors(guide,links){
 known(guide,['version','layer','widthMil','steps','slots','avoid','minimumMil','autoSlot'])
 if(guide.minimumMil!==undefined)check(finite(guide.minimumMil,4.001,4.3)&&
  +guide.minimumMil.toFixed(4)===guide.minimumMil,'额外净距应为 4.001 至 4.3 mil，最多四位小数')
 if(guide.avoid!==undefined){
  check(list(guide.avoid,0,4)&&guide.avoid.every(a=>list(a,4,4)&&a.every(n=>finite(n))&&
   a[0]<a[2]&&a[1]<a[3])&&unique(guide.avoid.map(a=>a.join(','))),'走廊避让框重复或尺寸无效')
 }
 check(guide.version===1&&layer(guide.layer)&&finite(guide.widthMil,3.5,8)&&
  list(guide.steps,1,72)&&list(guide.slots,0,8),'走廊版本、内层、线宽或步骤数量不符')
 const prior=new Map(),owners=new Map(),used=new Set(),alternate=new Map()
 for(const step of guide.steps){
  const {id,kind,nets}=step??{}
  check(typeof kind==='string'&&Object.hasOwn(fields,kind)&&typeof id==='string'&&
    /^[a-z][a-z0-9-]{0,39}$/.test(id)&&!prior.has(id)&&names(nets,kind==='escape'?16:8),'走廊步骤编号、类型或网络重复')
  known(step,['id','kind','nets',...fields[kind]])
  const using=step.using
  if(using!==undefined)check(names(using,48)&&using.every(k=>prior.has(k)&&prior.get(k).kind!=='alternate'),'未找到之前的同层障碍')
  if(kind==='escape'){
   check(list(step.stages,1,3),'过孔区阶段数量不符')
   step.stages.forEach((v,i)=>launch(v,nets.length,i===step.stages.length-1))
  }else if(kind==='terminal'){
   check(permutation(step.order,nets.length)&&list(step.rows,2,12)&&step.rows.every(row=>
    list(row,nets.length+1,nets.length+1)&&row.every(v=>Number.isInteger(v)&&finite(v))),'连接器关口尺寸或次序不符')
  }else{
   for(const net of nets){
    check(!owners.has(net),'同一网络重复补线 '+net)
    owners.set(net,id)
   }
   if(kind!=='bank'){
    known(step.search,knobs)
    searchPolicy(step.search)
    check(finite(step.compact,0,1),'补长权重不符')
   }
   if(kind==='alternate'){
    check(layer(step.layer)&&step.layer!==guide.layer&&nets.length+alternate.size<=4&&
      (!alternate.size||alternate.values().next().value===step.layer),'备用信号层不符或总数超出四条')
    for(const net of nets)alternate.set(net,step.layer)
   }
   if(kind==='route'){
    if(step.start!==undefined){
     const head=prior.get(step.start)
     check(head?.kind==='escape'&&nets.every(n=>head.nets.includes(n)),'缺少匹配的过孔区出口')
     used.add(step.start)
    }
    if(step.end!==undefined){
     const tail=prior.get(step.end)
     check(step.start&&tail?.kind==='terminal'&&tail.nets.length===nets.length&&nets.every(n=>tail.nets.includes(n)),
       '缺少匹配的连接器入口')
     used.add(step.end)
    }
    if(step.caps!==undefined)check(names(step.caps,3)&&step.caps.every(v=>['up','down','left','right'].includes(v)),'选通端点约束不符')
    if(step.divider!==undefined)check(typeof step.divider==='boolean','分隔选项无效')
    if(step.reserve!==undefined)check(list(step.reserve,2,10)&&step.reserve.every(point),'预留区域坐标不符')
   }
  }
  prior.set(id,step)
 }
 check(owners.size===64&&(!links||links.length===64&&links.every(t=>owners.has(t.net))),'走廊方案需覆盖当前完整的 64 条数据网络')
 for(const {id,nets,kind} of prior.values())if(['escape','terminal'].includes(kind)){
  const end=kind==='escape'?'start':'end'
  check(used.has(id)&&nets.every(n=>prior.get(owners.get(n))?.[end]===id),'存在未使用或错配的临时出口')
 }
 const taken=new Set()
 for(const v of guide.slots){
  known(v,['nets','cutX','firstY','pitchMil','startX','riseMil'])
  check(names(v.nets,16)&&v.nets.length>=2&&v.nets.every(n=>owners.has(n)&&!alternate.has(n)&&!taken.has(n))&&
    [v.cutX,v.firstY,v.pitchMil,v.startX,v.riseMil].every(n=>finite(n)),'并行通道分组或位置不符')
  for(const net of v.nets)taken.add(net)
 }
 if(guide.autoSlot!==undefined)check(guide.autoSlot===true&&guide.minimumMil!==undefined&&
   guide.slots.length===0&&!prior.has('relief')&&guide.steps.length<72&&alternate.size>0&&alternate.size<4,
   '自动窄口需要明确的额外净距、已指定的备用层和未分配的并行截面')
 return alternate
}

// Reconstruct the assignment from the input, independently of the
// generated job list. No nearest-neighbour test may compare two layers.
export function checkLayerRecord(report){
 const guide=report.targets?.corridors
 check(!guide?.autoSlot,'复检记录必须使用已展开的窄口分配')
 const map=guide?checkCorridors(guide,report.jobs):new Map()
 const rows=report.routingLayers
 if(guide)check(report.layer===guide.layer&&report.widthMil===guide.widthMil&&
   JSON.stringify(report.avoid)===JSON.stringify(guide.avoid??[]),'复检走廊版本与输入不符')
 check(report.jobs.every(j=>j.layer===map.get(j.net)),'逐网分层记录与指定层不符')
 if(guide?.minimumMil!==undefined)check(report.gaps.toExistingMil>=guide.minimumMil&&
   report.gaps.betweenMil>=guide.minimumMil,'联合净距低于指定目标')
 if(!map.size){check(rows===undefined,'单层结果带有额外分层数据');return}
 check(list(rows,2,2)&&rows[0].layer===report.layer&&rows[1].layer===[...map.values()][0]&&
   unique(report.jobs.map(t=>t.net)),'主层或备用层统计不符')
 const min=k=>Math.min(...rows.map(s=>s.gaps[k]).filter(Number.isFinite))
 for(const row of rows){
  const wires=report.jobs.filter(t=>(t.layer??report.layer)===row.layer)
  check(row.nets===wires.length&&row.lines===wires.reduce((m,t)=>m+t.added.length,0)&&
   finite(row.gaps.toExistingMil,4-1e-6)&&
   (row.nets>1?finite(row.gaps.betweenMil,4-1e-6):row.gaps.betweenMil===null),
   '分层线数、段数或净距不符')
 }
 check(rows[0].lines+rows[1].lines===report.lines&&report.gaps.toExistingMil===min('toExistingMil')&&
   report.gaps.betweenMil===min('betweenMil'),'合计线段或最小净距不符')
}
