// Convert unconnected 2-pad nets in a verified EasyEDA copy into a local
// routing problem. The solver has no access to the project or its raw data.
import {isDeepStrictEqual as eq} from 'node:util'
import {twoPinContext,signalFences,zoneCheck} from '../skills/routemind/scripts/wire-signals.mjs'
import {reviewCopper,verifyAdditions} from '../skills/routemind/scripts/plane.mjs'
import {checkTree,writeTrees} from '../skills/routemind/scripts/tree-route.mjs'
import {sha,lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {solve} from './run.mjs'
const check=(ok,msg)=>{if(!ok) throw Error(msg)}
const bounds=p=>({minX:p.left,minY:p.low,maxX:p.right,maxY:p.high})
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const round=p=>p.map(n=>+n.toFixed(4))
const body=l=>JSON.parse(l.split('||')[1].trim().replace(/\|$/,''))
function rect(p){
  return [[p.left,p.low],[p.right,p.low],[p.right,p.high],[p.left,p.high]]
}

export function problem(c,config){
  const {b,jobs,diameter,hole,rule}=c
  const {width,step,detour,layers,maxVias}=config
  const order=[1,...[...b.layers].filter(([,name])=>name==='SIGNAL').map(([l])=>l).sort((a,b)=>a-b),2]
  check(([4,6].includes(order.length)) && order.every((l,i)=>!b.lockedLayers.has(l)&&(i===0||i===order.length-1||l===14+i))
    && ![...b.layers.values()].some(name=>/PLANE/.test(name)),'需要明确的四层或六层信号叠层')
  const ground=new Set(b.rows.filter(t=>t.startsWith('{"type":"POUR"')&&!t.trim().endsWith('|||'))
    .map(body).filter(t=>/(?:^|_)GND$/i.test(t.netName)).map(t=>t.layerId))
  const allowed=order.filter(l=>l===1||l===2||!ground.has(l))
  check(Array.isArray(layers)&&layers.includes(1)&&layers.every(l=>allowed.includes(l))&&new Set(layers).size===layers.length,
    '指定层不在可布线层中，禁止占用内层地铜')
  check(c.widthList.includes(width)&&[2,3,4,5,6,8,10].includes(step)&&Number.isInteger(detour)&&detour>=0&&detour<=200&&
    Number.isInteger(maxVias)&&maxVias>=0&&maxVias<=4,'请核对线宽、步长、绕行范围或过孔上限')
  const edge=b.features.filter(f=>f.kind==='OUTLINE')
  check(edge.length===1&&edge[0].vertices?.length>=4&&eq(edge[0].vertices[0],edge[0].vertices.at(-1)),'需要单一闭合板框')
  const outline={source:'polygon',bbox:bounds(edge[0]),points:edge[0].vertices.slice(0,-1)}
  const stackup={copper:order.map(id=>({id,name:'L'+id,role:'signal'}))}
  const endpoints=jobs.flatMap(j=>j.pads)
  const fences=signalFences(config.zones??[],layers,endpoints.map(p=>p.center))
  const components=endpoints.map((p,i)=>({
    ref:'P'+i,side:1,anchor:p.center,locked:true,bbox:bounds(p),
    pads:[{padNumber:'1',net:p.net,layer:p.layer,center:p.center,shape:'rect',width:p.right-p.left,height:p.high-p.low}]
  }))
  const demands=jobs.map((j,i)=>({id:'d'+i,net:j.net,from:'P'+(2*i)+'.1',to:'P'+(2*i+1)+'.1',width,layers,maxVias}))
  // Every legal segment lies inside its endpoint box expanded by maxDetour.
  // Filter by obstacle extents, with extra space for via radii and clearance.
  const extra=detour+Math.max(width,diameter)/2+24
  const windows=jobs.map(({pads:[a,z]})=>[0,1].map(i=>[Math.min(a.center[i],z.center[i])-extra,Math.max(a.center[i],z.center[i])+extra]))
  const near=t=>windows.some(([[x0,x1],[y0,y1]])=>t.left<=x1&&t.right>=x0&&t.low<=y1&&t.high>=y0)
  const tracks=[],vias=[],regions=[]
  for(const t of b.shapes.filter(near)){
    if(t.via){
      check(t.value.viaType==='NORMAL'&&!t.value.unusedInnerLayers?.length,'不支持盲埋孔或不完整内层焊盘')
      vias.push({primitiveId:t.id,net:t.net,at:t.a,diameter:t.r*2,drill:t.value.holeDiameter,fromLayer:1,toLayer:2})
    }else tracks.push({primitiveId:t.id,net:t.net,layer:t.layer,width:t.r*2,points:[t.a,t.b]})
  }
  for(const f of b.features.filter(near)){
    if(endpoints.includes(f)||f.kind==='OUTLINE')continue
    check(['PAD','FP_VIA','KEEP_OUT'].includes(f.kind),'未支持的障碍物 '+f.kind)
    regions.push({id:'keep'+regions.length,kind:'rule',layer:f.layer??12,rules:['no-wires','no-vias'],points:rect(f)})
  }
  for(const f of fences){
    // The solver adds 6 mil. Inflate each side by another 6 for a
    // conservative 12 mil reserve around the user's original rectangle.
    regions.push({id:f.id,kind:'rule',layer:f.layer??12,rules:['no-wires','no-vias'],
      points:rect({left:f.left-6,right:f.right+6,low:f.low-6,high:f.high+6})})
  }
  for(const g of c.guards){
    const [x,y]=g.at,r=g.radius+2
    regions.push({id:'guard'+regions.length,kind:'rule',layer:2,rules:['no-wires','no-vias'],
      points:rect({left:x-r,right:x+r,low:y-r,high:y+r})})
  }
  const rules={clearance:6,trackTrack:8,copperToEdge:12,trackWidthMinimum:rule.stroMin,viaDiameter:diameter,viaDrill:hole,source:'live'}
  const board={schemaVersion:1,units:'mil',outline,stackup,rules,components,tracks,vias,regions,semanticHash:b.digest}
  const request={schemaVersion:1,units:'mil',maxStates:600000,maxCandidates:1,
    layout:{groups:[],fixedRefs:components.map(t=>t.ref),minGap:0,maxStates:10,maxCandidates:1},
    routing:{demands,step,maxDetour:detour,maxStates:580000}}
  return {board,request}
}

export function planMulti(exe,src,data,sch,config,review=reviewCopper(src,data,sch)){
  const c=twoPinContext(src,data,sch,review)
  const job=problem(c,config)
  const report=solve(exe,job)
  check(report.status==='pass','未得到可验证解 '+(report.reason||report.firstAttempt?.reason))
  const result=report.candidates[0],fixed={...c.b,shapes:c.b.shapes.slice()}
  check(!result.moves?.length&&result.routes.length===c.jobs.length,'不接受器件移动或漏网')
  const spec={...config,diameter:c.diameter,hole:c.hole}
  const routes=c.jobs.map((j,i)=>{
    const {net,pads}=j,route=result.routes.find(t=>t.demandId==='d'+i)
    check(route&&route.routes.length===(route.vias?.length??0)+1,'缺少布线或层间连接')
    const copper=route.routes.flatMap(({points,layer,net:n,width})=>{
      check(n===net&&config.layers.includes(layer)&&width===spec.width,'线路定义冲突')
      return points.slice(1).map((p,k)=>({a:round(points[k]),b:round(p),via:false,net,layer,r:width/2}))
    })
    for(const v of route.vias??[]){
      check(v.net===net&&v.fromLayer===1&&v.toLayer===2&&v.diameter===spec.diameter&&v.drill===spec.hole,'通孔不符')
      const a=round(v.at)
      copper.push({a,b:a,via:true,net,layer:null,r:spec.diameter/2,value:{holeDiameter:spec.hole}})
    }
    for(const t of copper){
      if(!t.via)check(distance(t.a,t.b)>.0001,'舍入后存在退化线段')
      if(t.via||t.layer===2)for(const g of c.guards)
        check(lineDistance(t.a,t.b,g.at,g.at)-t.r-g.radius>=(t.via?6:8)-1e-7,'地铜保护间距不足')
    }
    checkTree(fixed,{...j,spec},copper)
    fixed.shapes.push(...copper)
    return {...j,pads,net,spec,copper}
  })
  const fences=signalFences(config.zones??[],config.layers,c.jobs.flatMap(j=>j.pads.map(p=>p.center)))
  const request={action:'wire-signals',engine:'jhh-multi-v1',source:c.b.digest,
    gaps:zoneCheck(routes.flatMap(r=>r.copper),fences),
    schematic:sch.digest,config,jobHash:sha(JSON.stringify(job)),states:report.states,
    routes:routes.map(({net,pads,spec,copper})=>({net,pads:pads.map(({label,center})=>({label,center})),spec,
      after:copper.map(t=>[t.layer,t.a,t.b]),newMil:+copper.reduce((sum,t)=>sum+distance(t.a,t.b),0).toFixed(4)}))}
  return {...writeTrees(c.b,routes,request,c.audit.details),review,job,report}
}

export function verifyMulti(exe,src,data,sch,request,candidate,saved,raw,isolated,last){
  const plan=planMulti(exe,src,data,sch,request.config)
  check(eq(plan.request,request),'输入、叠层、端点或求解结果已变化')
  const result=verifyAdditions(plan,src,data,sch,request,candidate,saved,raw,isolated,last)
  const fences=signalFences(request.config.zones??[],request.config.layers,request.routes.flatMap(t=>t.pads.map(p=>p.center)))
  const gaps=zoneCheck(plan.ids.map(id=>result.review.b.items.get(id)),fences)
  check(eq(gaps,request.gaps),'重开后避让框间距变化')
  result.verified.zoneGaps=gaps
  return result
}
