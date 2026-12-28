import {guideBands,inspectorScript} from './spine-page.mjs'
import {readFileSync} from 'node:fs'
export function chainPage(plan,verified){
 const {choice,bank,options,conflicts,defaultSet,shortSet,env,summary}=plan
 const {selection,routes,...base}=choice
 const pads=env.obstacles.filter(t=>t.kind==='PAD').map(t=>({
  at:t.center,label:t.label,w:t.right-t.left,h:t.high-t.low,round:t.r>0,th:t.layer===null,net:t.net
 }))
 const tracks=env.copper.filter(t=>t.type!=='ARC').map(t=>[t.a,t.b,t.r,!!t.via])
 const payload={base,pads,tracks,summary,bounds:env.bounds,verified,names:bank.map(t=>t.name),
  options:options.map((arr,i)=>(verified?[arr[selection[i]]]:arr).map(o=>({...o,bands:guideBands(o,env.rule)}))),
  prior:plan.priorSet,
  selection:verified?selection.map(()=>0):selection,conflicts:verified?[]:conflicts,defaultSet,shortSet}
 return readFileSync(new URL('./chains.html',import.meta.url),'utf8').replace('/*INSPECTOR*/',()=>inspectorScript).replace('/*DATA*/',()=>JSON.stringify(payload).replaceAll('<','\\u003c'))
}
