// Optional bridge loaded by the local jhh agent. The executable location
// comes only from the installed bundle or the command line, never a job.
import {twoPinContext} from '../skills/routemind/scripts/wire-signals.mjs'
import {planMulti,verifyMulti,validateConfig} from './bridge.mjs'
import {reviewPage,snapshot} from './review.mjs'
export {verifyMulti,validateConfig}

export function profiles(c){
  // Do not automatically narrow a retained trace to get past congestion.
  // Track gaps carry their own measured widths, independent of the
  // fallback width for any remaining unconnected pads in a mixed job.
  if(c.jobs.length&&c.jobs.every(j=>j.breaks)){
    return [4,5].map(step=>({width:c.widthList.includes(8)?8:c.widthList[0],step,detour:32,maxVias:0,layers:c.layers,zones:[]}))
  }
  const floor=Math.max(8,...c.jobs.filter(j=>!j.breaks).flatMap(j=>(j.seed??[]).filter(t=>!t.via).map(t=>2*t.r)))
  const widths=c.widthList.filter(w=>w>=floor).sort((a,b)=>b-a).slice(0,2)
  if(!widths.length)throw Error('没有满足原有线宽及 8 mil 自动下限的选项，请人工指定布线条件')
  const [top,bottom,...inner]=c.layers
  const orders=inner.length?[[top,bottom,...inner],[top,...inner,bottom]]:[c.layers]
  return widths.flatMap(width=>orders.map((layers,i)=>({width,step:i?5:4,detour:32,maxVias:2,layers,zones:[]})))
}

export function searchProfiles(profiles,run){
  const plans=[],failures=[],seen=new Set()
  for(const config of profiles){
    let p
    try{p=run(config)}catch(e){
      failures.push({width:config.width,step:config.step,reason:String(e.message).slice(0,180)})
      continue
    }
    if(seen.has(p.candidate))continue
    seen.add(p.candidate)
    plans.push(p)
  }
  if(!plans.length)throw Error(failures.map(f=>f.step+' mil 网格 · '+f.reason).join(' / ')||'没有候选条件')
  const metrics=p=>p.report.candidates[0].metrics
  plans.sort((a,b)=>metrics(a).newVias-metrics(b).newVias||
    b.request.config.width-a.request.config.width||
    metrics(a).routeLength-metrics(b).routeLength||metrics(a).bends-metrics(b).bends)
  return {plans,failures}
}

export function multiOptions(exe,src,data,sch,review,config){
  const c=twoPinContext(src,data,sch,review)
  const choices=config?[validateConfig(config,c.b.digest)]:profiles(c)
  return searchProfiles(choices,opt=>planMulti(exe,src,data,sch,opt,review))
}
export function multiPage(plans,verified){
  return reviewPage(plans.map(p=>snapshot(p,verified)))
}
