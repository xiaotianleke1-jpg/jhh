import {guideBands,inspectorScript} from './spine-page.mjs'
import {readFileSync} from 'node:fs'
export function linkedPage(plan,verified){
 const {choice,head,tail,solver,summary}=plan
 const {selection,corner,routes,...base}=choice
 const selected=verified?selection.map(()=>0):selection
 const options=solver.options.map((arr,i)=>(verified?[arr[selection[i]]]:arr).map(o=>
  ({routes:o.routes,skew:o.skew,change:o.change,parallel:o.coverage.share,nominal:o.pitch.share,bands:guideBands(o,head.rule)})))
 const turns=(verified?[tail.plans[corner]]:tail.plans).map(({offsets,routes})=>({offsets,routes}))
 const cfg=(env,tracks)=>({
  tracks:tracks.filter(t=>t.type!=='ARC').map(t=>[t.a,t.b,t.r,!!t.via]),
  pads:env.obstacles.filter(t=>t.kind==='PAD').map(t=>[t.center,t.right-t.left,t.high-t.low,
   t.r>0,t.layer===null,t.net,t.label])
 })
 const payload={base,summary,verified,selected,gap:head.rule.gap,prior:solver.priorSet,turn:verified?0:corner,options,turns,
  conflicts:solver.conflicts,recommended:solver.defaultSet,local:solver.localSet,
  boards:[cfg(head.env,head.env.copper),cfg(tail.env,tail.env.tracks)]}
 return readFileSync(new URL('./linked.html',import.meta.url),'utf8')
  .replace('/*INSPECTOR*/',()=>inspectorScript).replace('/*DATA*/',()=>JSON.stringify(payload).replaceAll('<','\\u003c'))
}
