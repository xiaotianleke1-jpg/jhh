import {readFileSync} from 'node:fs'
export function cornerPage(plan,verified){
 const {bank,summary,plans,choices,env,selected}=plan
 const order=plans.map((_,i)=>i).sort((a,b)=>plans[a].offsets[0]-plans[b].offsets[0])
 const options=(verified?[selected]:order).map(i=>({
  offsets:plans[i].offsets,skews:plans[i].skews,added:plans[i].added,request:choices[i],best:i===0
 }))
 const lanes=bank.map(q=>({name:q.name,leads:q.legs.map(t=>[t.prev,t.from,t.to,t.next])}))
 const tracks=env.tracks.filter(t=>t.type!=='ARC').map(({a,b,r,via})=>[a,b,r,via])
 const obstacles=env.obstacles.filter(t=>t.kind!=='OUTLINE'&&t.layer!==null&&t.reason!=='圆角板框')
  .map(({left,right,low,high})=>[left,low,right-left,high-low]).filter(t=>t.every(Number.isFinite))
 const reference=plans[0].routes.map(t=>t.path)
 const payload={summary,reference,defaults:plans[0].offsets,lanes,options,tracks,obstacles,bounds:env.bounds,verified,index:verified?0:order.indexOf(selected)}
 return readFileSync(new URL('./corners.html',import.meta.url),'utf8')
  .replace('/*DATA*/',()=>JSON.stringify(payload).replaceAll('<','\\u003c'))
}
