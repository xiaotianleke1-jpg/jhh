// Convert verified EasyEDA terminals and track gaps into a local
// routing problem. The solver has no access to the project or its raw data.
import {isDeepStrictEqual as eq} from 'node:util'
import {twoPinContext,signalFences,zoneCheck} from '../skills/routemind/scripts/wire-signals.mjs'
import {reviewCopper,verifyAdditions} from '../skills/routemind/scripts/plane.mjs'
import {checkTree,writeTrees} from '../skills/routemind/scripts/tree-route.mjs'
import {checkInterval} from '../skills/routemind/scripts/trace-gaps.mjs'
import {sha,lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {separation} from '../skills/routemind/scripts/features.mjs'
import {solve} from './run.mjs'
const check=(ok,msg)=>{if(!ok) throw Error(msg)}
const bounds=p=>({minX:p.left,minY:p.low,maxX:p.right,maxY:p.high})
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const round=p=>p.map(n=>+n.toFixed(4))
const body=l=>JSON.parse(l.split('||')[1].trim().replace(/\|$/,''))
function rect(p){
  return [[p.left,p.low],[p.right,p.low],[p.right,p.high],[p.left,p.high]]
}

// A bounding box needlessly closes diagonal corridors around mounting holes.
// Tangent edges keep the entire circular exclusion inside the polygon.
export function obstacleEnvelope(f,padding){
  if(!f.vertices&&f.r>0&&f.a&&eq(f.a,f.b)&&!f.guard&&f.type!=='ARC'){
    const n=64,r=(f.r+padding)/Math.cos(Math.PI/n)
    return Array.from({length:n},(_,i)=>{
      const a=2*Math.PI*i/n
      return [f.a[0]+r*Math.cos(a),f.a[1]+r*Math.sin(a)]
    })
  }
  return rect({left:f.left-padding,right:f.right+padding,low:f.low-padding,high:f.high+padding})
}

// A native ratline can originate at a track on the branch. Only route
// from the unique usable tip that was proven connected to its real pad.
export function terminals(j){
  if(!j.seed)return j.pads
  check(j.ports?.length===2&&j.pads.length===2,'需要两个独立分支')
  return j.pads.map(p=>{
    const port=j.ports.find(o=>o.labels.length===1&&o.labels[0]===p.label)
    check(port,'保留分支与焊盘不匹配')
    if(port.kind==='pad'){
      check(eq(port.at,p.center),'保留焊盘偏移')
      return p
    }
    const t=j.seed.find(t=>t.id===port.id),[x,y]=port.at
    check(t&&t.net===j.net&&(port.kind==='via'?t.via&&eq(t.a,port.at)&&port.radius===t.r:
      port.kind==='end'&&!t.via&&t.layer===1&&(eq(t.a,port.at)||eq(t.b,port.at))),'保留孔或线头无效')
    return {net:j.net,layer:t.via?12:1,center:port.at,left:x-t.r,right:x+t.r,low:y-t.r,high:y+t.r,tip:true}
  })
}

function sections(jobs){
  return jobs.flatMap(job=>job.breaks?job.breaks.map(cut=>({job,cut,ends:[cut.from,cut.to].map(p=>{
    const [x,y]=p.at,r=p.width/2
    return {net:job.net,center:p.at,left:x-r,right:x+r,low:y-r,high:y+r,layer:p.layer,tip:true,size:p.width}
  })})):[{job,ends:terminals(job)}])
}

export function problem(c,config){
  const {b,jobs,diameter,hole,rule}=c
  const {width,step,detour,layers,maxVias}=config
  const order=[1,...[...b.layers].filter(([,name])=>name==='SIGNAL').map(([l])=>l).sort((a,b)=>a-b),2]
  check(([4,6].includes(order.length)) && order.every((l,i)=>!b.lockedLayers.has(l)&&(i===0||i===order.length-1||l===14+i))
    && ![...b.layers.values()].some(name=>/PLANE/.test(name)),'需要明确的四层或六层信号叠层')
  const ground=new Set(b.rows.filter(t=>t.startsWith('{"type":"POUR"')&&!t.trim().endsWith('|||'))
    .map(body).filter(t=>/(?:^|[_-])[ADPS]?GND(?:$|[_-])/i.test(t.netName)).map(t=>t.layerId))
  // The general router cannot borrow a poured inner ground layer. A memory
  // repair is restricted to the existing measured signal layer at both ends.
  const memory=c.memory
  if(memory)check(maxVias===0&&jobs.every(j=>j.breaks?.length&&j.breaks.every(g=>
    g.layer===j.layer&&b.layers.get(g.layer)==='SIGNAL')),'内存线必须沿原信号层续接')
  const allowed=order.filter(l=>l===1||l===2||!ground.has(l)||memory&&jobs.some(j=>j.layer===l))
  check(Array.isArray(layers)&&layers.includes(1)&&layers.every(l=>allowed.includes(l))&&new Set(layers).size===layers.length,
    '指定层不在可布线层中，禁止占用内层地铜')
  check(c.widthList.includes(width)&&[2,3,4,5,6,8,10].includes(step)&&Number.isInteger(detour)&&detour>=0&&detour<=200&&
    Number.isInteger(maxVias)&&maxVias>=0&&maxVias<=4,'请核对线宽、步长、绕行范围或过孔上限')
  const features=memory?[...b.features,...b.guards,...b.arcs.map(a=>({...a,kind:'KEEP_OUT'}))]:b.features
  const edge=features.filter(f=>f.kind==='OUTLINE')
  check(edge.length===1&&edge[0].vertices?.length>=4&&eq(edge[0].vertices[0],edge[0].vertices.at(-1)),'需要单一闭合板框')
  const vertices=edge[0].vertices.slice(0,-1)
  const xs=vertices.map(t=>t[0]),ys=vertices.map(t=>t[1])
  const outline={source:'polygon',bbox:memory?{minX:Math.min(...xs),maxX:Math.max(...xs),
    minY:Math.min(...ys),maxY:Math.max(...ys)}:bounds(edge[0]),points:vertices}
  const stackup={copper:order.map(id=>({id,name:'L'+id,role:'signal'}))}
  const paths=sections(jobs),ends=paths.map(p=>p.ends),endpoints=ends.flat()
  const fences=signalFences(config.zones??[],layers,jobs.flatMap(j=>j.pads.map(p=>p.center)))
  const components=endpoints.map((p,i)=>({
    ref:'P'+i,side:1,anchor:p.center,locked:true,bbox:bounds(p),
    pads:[{padNumber:'1',net:p.net,layer:p.layer,center:p.center,shape:p.tip?'circle':'rect',width:p.size??(p.right-p.left),height:p.size??(p.high-p.low)}]
  }))
  const demands=paths.map(({job:j,cut},i)=>{
    if(cut){
      const chosen=config.netLayers?.find(([n])=>n===j.net)?.[1]??layers
      check(chosen.every(l=>layers.includes(l))&&chosen.includes(cut.layer)&&cut.width>=rule.stroMin&&cut.width<=rule.stroMax,
        '保留线头与指定层或板规不符 '+j.net)
      return {id:'d'+i,net:j.net,from:'P'+(2*i)+'.1',to:'P'+(2*i+1)+'.1',width:cut.width,layers:[cut.layer],
        maxVias:0,gap:{fromId:cut.from.id,toId:cut.to.id}}
    }
    const both=ends[i].every(p=>p.layer===12),defaultSet=both?layers.filter(l=>l!==1):layers
    const use=config.netLayers?.find(([n])=>n===j.net)?.[1]??defaultSet
    check(use.length&&use.every(l=>defaultSet.includes(l))&&(both||use.includes(1))&&(!j.viaRule||both),
      '端点与指定铜层不相接 '+j.net)
    return {id:'d'+i,net:j.net,from:'P'+(2*i)+'.1',to:'P'+(2*i+1)+'.1',width,layers:use,
      maxVias:j.viaRule?0:maxVias}
  })
  // Every legal segment lies inside its endpoint box expanded by maxDetour.
  // Filter by obstacle extents, with extra space for via radii and clearance.
  const extra=detour+Math.max(width,diameter,...demands.map(d=>d.width))/2+24
  const windows=ends.map(([a,z])=>[0,1].map(i=>[Math.min(a.center[i],z.center[i])-extra,Math.max(a.center[i],z.center[i])+extra]))
  const near=t=>windows.some(([[x0,x1],[y0,y1]])=>t.left<=x1&&t.right>=x0&&t.low<=y1&&t.high>=y0)
  const tracks=[],vias=[],regions=[]
  const active=new Set(demands.flatMap(t=>t.layers))
  const relevant=t=>(!memory||t.via||t.layer==null||active.has(t.layer))&&near(t)
  for(const t of b.shapes.filter(relevant)){
    if(t.via){
      check(t.value.viaType==='NORMAL'&&!t.value.unusedInnerLayers?.length,'不支持盲埋孔或不完整内层焊盘')
      vias.push({primitiveId:t.id,net:t.net,at:t.a,diameter:t.r*2,drill:t.value.holeDiameter,fromLayer:1,toLayer:2})
    }else tracks.push({primitiveId:t.id,net:t.net,layer:t.layer,width:t.r*2,points:[t.a,t.b]})
  }
  for(const f of features.filter(relevant)){
    if(endpoints.includes(f)||f.kind==='OUTLINE')continue
    check(['PAD','FP_VIA','KEEP_OUT'].includes(f.kind),'未支持的障碍物 '+f.kind)
    if(memory){
      const p=memory.padGap-memory.clearance
      regions.push({id:'keep'+regions.length,kind:'rule',layer:f.layer??12,rules:['no-wires','no-vias'],
        points:obstacleEnvelope(f,p)})
    }
    else if(jobs.some(j=>j.pads.includes(f)))regions.push({id:'pad'+regions.length,kind:'copper',net:f.net,layer:f.layer??12,points:rect(f)})
    else regions.push({id:'keep'+regions.length,kind:'rule',layer:f.layer??12,rules:['no-wires','no-vias'],points:rect(f)})
  }
  for(const f of fences){
    // Combined with the solver's clearance each rectangle reserves 12 mil.
    const p=12-(memory?.clearance??6)
    regions.push({id:f.id,kind:'rule',layer:f.layer??12,rules:['no-wires','no-vias'],
      points:rect({left:f.left-p,right:f.right+p,low:f.low-p,high:f.high+p})})
  }
  for(const g of c.guards){
    const [x,y]=g.at,r=g.radius+2
    regions.push({id:'guard'+regions.length,kind:'rule',layer:2,rules:['no-wires','no-vias'],
      points:rect({left:x-r,right:x+r,low:y-r,high:y+r})})
  }
  const rules={clearance:memory?.clearance??6,trackTrack:memory?.clearance??8,copperToEdge:memory?.edge??12,trackWidthMinimum:rule.stroMin,viaDiameter:diameter,viaDrill:hole,source:'live'}
  const board={schemaVersion:1,units:'mil',outline,stackup,rules,components,tracks,vias,regions,semanticHash:b.digest}
  const request={schemaVersion:1,units:'mil',maxStates:600000,maxCandidates:1,
    layout:{groups:[],fixedRefs:components.map(t=>t.ref),minGap:0,maxStates:10,maxCandidates:1},
    routing:{demands,step,maxDetour:detour,maxStates:580000}}
  return {board,request}
}

export function planMulti(exe,src,data,sch,config,review=reviewCopper(src,data,sch)){
  const c=twoPinContext(src,data,sch,review)
  validateConfig(config,c.b.digest)
  for(const [net] of config.netLayers??[])check(c.order.includes(net),'指定层的网络不在任务中 '+net)
  const job=problem(c,config)
  const report=solve(exe,job)
  check(report.status==='pass','未得到可验证解 '+(report.reason||report.firstAttempt?.reason))
  const result=report.candidates[0],fixed={...c.b,shapes:c.b.shapes.slice()}
  check(!result.moves?.length&&result.routes.length===job.request.routing.demands.length,'不接受器件移动或漏网')
  const spec={...config,diameter:c.diameter,hole:c.hole}
  const paths=sections(c.jobs)
  const routes=c.jobs.map(j=>{
    const {net,pads}=j
    const copper=[],cuts=[]
    for(const [i,path] of paths.entries()){
      if(path.job!==j)continue
      const route=result.routes.find(t=>t.demandId==='d'+i)
      const demand=job.request.routing.demands[i]
      check(route&&route.routes.length===(route.vias?.length??0)+1&&route.routes.length<=demand.maxVias+1,'缺少布线或层间连接')
      const segments=route.routes.flatMap(({points,layer,net:n,width})=>{
        check(n===net&&demand.layers.includes(layer)&&width===demand.width,'线路定义冲突')
        return points.slice(1).map((p,k)=>({a:round(points[k]),b:round(p),via:false,net,layer,r:width/2}))
      })
      if(path.cut){
        checkInterval(j,path.cut,segments,copper)
        cuts.push({...path.cut,demandId:route.demandId,start:copper.length,count:segments.length})
      }
      const [a,z]=path.ends
      check(eq(segments[0]?.a,round(a.center))&&eq(segments.at(-1)?.b,round(z.center)),'未接至指定分支 '+net)
      copper.push(...segments)
      for(const v of route.vias??[]){
        check(v.net===net&&v.fromLayer===1&&v.toLayer===2&&v.diameter===spec.diameter&&v.drill===spec.hole,'通孔不符')
        const a=round(v.at)
        copper.push({a,b:a,via:true,net,layer:null,r:spec.diameter/2,value:{holeDiameter:spec.hole}})
      }
    }
    for(const t of copper){
      if(!t.via)check(distance(t.a,t.b)>.0001,'舍入后存在退化线段')
      if(t.via||t.layer===2)for(const g of c.guards)
        check(lineDistance(t.a,t.b,g.at,g.at)-t.r-g.radius>=(t.via?6:8)-1e-7,'地铜保护间距不足')
    }
    for(const v of copper.filter(t=>t.via))for(const t of j.seed??[])if(!t.via)
      check(lineDistance(v.a,v.b,t.a,t.b)-t.r-v.r>=6-1e-7,'新孔侵入保留出线 '+net)
    const others=j.seed?{...fixed,shapes:fixed.shapes.filter(t=>t.net!==net)}:fixed
    // A pre-existing via-in-pad terminal needs a matching drill witness.
    // No existing pad/track/through-via record may be edited by this workflow.
    const retainedPads=new Set(j.breaks?pads.filter(p=>j.seed.some(v=>v.via&&
      separation({a:v.a,b:v.a,r:0},p,lineDistance)<-.0001&&
      c.audit.details.onPad.some(t=>t.land===p.label&&t.net===net&&t.id===v.id&&t.marginMil>=0))):[])
    checkTree(others,{...j,spec,witnessedLeads:true,retainedPads},copper)
    fixed.shapes.push(...copper)
    return {...j,pads,net,spec,copper,cuts}
  })
  const fences=signalFences(config.zones??[],config.layers,c.jobs.flatMap(j=>j.pads.map(p=>p.center)))
  const pack=t=>t.via?['via',t.a,t.r*2,t.value.holeDiameter]:[t.layer,t.a,t.b,t.r*2]
  const request={action:'wire-signals',engine:'jhh-multi-v2',sha256:c.b.digest,schematicHash:sch.digest,source:c.b.digest,
    gaps:zoneCheck(routes.flatMap(r=>r.copper),fences),
    schematic:sch.digest,config,jobHash:sha(JSON.stringify(job)),states:report.states,
    routes:routes.map(({net,pads,spec,copper,seed,ports,viaRule,cuts,islands})=>({net,pads:pads.map(({label,center})=>({label,center})),spec,
      ...(cuts.length?{cuts,islands,widths:copper.map(t=>2*t.r)}:{}),
      ...(seed?{...(ports?{ports}:{}),preserved:seed.map(t=>({id:t.id,locked:t.value.locked,shape:pack(t)})),
        keptMil:+seed.reduce((sum,t)=>sum+distance(t.a,t.b),0).toFixed(4)}:{}),
      ...(viaRule?{viaRule}:{}),
      after:copper.map(t=>[t.layer,t.a,t.b]),newMil:+copper.reduce((sum,t)=>sum+distance(t.a,t.b),0).toFixed(4)}))}
  return {...writeTrees(c.b,routes,request,c.audit.details),review,job,report}
}

export function validateConfig(config,digest){
  check(config&&typeof config==='object'&&!Array.isArray(config)&&Object.keys(config).every(k=>
    ['source','width','step','detour','layers','maxVias','zones','netLayers'].includes(k)),'含未支持的布线参数')
  check(config.source===undefined||config.source===digest,'避让条件来自另一个板图版本')
  const sets=config.netLayers??[]
  check(Array.isArray(sets)&&sets.length<=16&&sets.every(row=>Array.isArray(row)&&row.length===2&&
    typeof row[0]==='string'&&row[0]&&Array.isArray(row[1])&&row[1].length&&
    row[1].every(Number.isInteger)&&new Set(row[1]).size===row[1].length)&&
    new Set(sets.map(row=>row[0])).size===sets.length,'逐网铜层设置重复或无效')
  return config
}

export function verifyMulti(exe,src,data,sch,request,candidate,saved,raw,isolated,last){
  const plan=planMulti(exe,src,data,sch,request.config)
  check(eq(plan.request,request),'输入、叠层、端点或求解结果已变化')
  const result=verifyAdditions(plan,src,data,sch,request,candidate,saved,raw,isolated,last)
  const fences=signalFences(request.config.zones??[],request.config.layers,request.routes.flatMap(t=>t.pads.map(p=>p.center)))
  const gaps=zoneCheck(plan.ids.map(id=>result.review.b.items.get(id)),fences)
  check(eq(gaps,request.gaps),'重开后避让框间距变化')
  result.verified.zoneGaps=gaps
  result.verified.engine=request.engine
  result.verified.jobHash=request.jobHash
  result.verified.paths=request.routes.map(r=>{
    const reopened=plan.ids.map(id=>result.review.b.items.get(id)).filter(t=>t.net===r.net)
    check(eq(r.after,reopened.map(t=>[t.layer,t.a,t.b])),'原生重开后新增分段或层号不符 '+r.net)
    if(r.viaRule)check(!reopened.some(t=>t.via),'指定孔径的支路新增了孔 '+r.net)
    return {net:r.net,layers:[...new Set(reopened.filter(t=>!t.via).map(t=>t.layer))],
      kept:r.preserved?.length??0,viaRule:r.viaRule??null}
  })
  return {...result,plan}
}
