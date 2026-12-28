// Pure review: if the rule is fixed, resolving a pair requires changing
// at least one of its objects. A minimum vertex cover is a lower bound on
// touched holes, never evidence a geometrically feasible move exists.
const compare=(a,b)=>a<b?-1:a>b?1:0
const check=(ok,m)=>{if(!ok)throw Error(m)}
export function minimumReview(pairs,budget=24000){
 const ids=[...new Set(pairs.flat())].sort(compare)
 if(ids.length>40)return null
 const graph=new Map(ids.map(id=>[id,new Set()]))
 for(const [a,b] of pairs){
  check(a&&b&&a!==b,'孔对编号重复')
  graph.get(a).add(b);graph.get(b).add(a)
 }
 const cache=new Map()
 function solve(left){
  if(!left.length)return []
  const key=JSON.stringify(left)
  if(cache.has(key))return cache.get(key)
  if(--budget<0)return null
  let best=[],first
  for(const id of left){
   const next=left.filter(q=>graph.get(id).has(q))
   if(next.length>best.length){best=next;first=id}
  }
  if(!first)return []
  // Any cover contains this vertex or every one of its neighbours.
  const a=solve(left.filter(q=>q!==first))
  const b=solve(left.filter(q=>q!==first&&!graph.get(first).has(q)))
  if(!a||!b)return null
  const result=a.length+1<=b.length+best.length?[first,...a]:[...best,...b]
  cache.set(key,result)
  return result
 }
 const cover=solve(ids)
 if(cover)check(pairs.every(p=>p.some(id=>cover.includes(id))),'孔对覆盖复核失败')
 return cover?.sort(compare)??null
}
export function lockedGroups(b,rows,rule){
 const edges=[],byId=new Map(),seen=new Set()
 let unverified=0
 for(const row of rows){
  if(row.errorObjType!=='Hole to Hole')continue
  const [a,c]=row.objs.map(id=>b.items.get(id))
  if(!a?.via||!c?.via||!a.net||a.net!==c.net||!a.value.locked||!c.value.locked)continue
  const key=JSON.stringify(row.objs.toSorted()),d=row.explanation?.errData
  const gap=Math.hypot(a.a[0]-c.a[0],a.a[1]-c.a[1])-(a.value.holeDiameter+c.value.holeDiameter)/2
  if(row.objs.length!==2||a.id===c.id||seen.has(key)||row.errorType!=='Clearance Error'||
    row.ruleName!==rule.name||d?.name!==rule.name||d.obj1Type!=='Hole'||d.obj2Type!=='Hole'||d.obj1!==a.id||d.obj2!==c.id||
    !(Math.abs(d.minDistance*10-Math.max(0,gap))<.002&&Math.abs(d.clearance*10-rule.gap)<.00001&&gap<rule.gap)){
   unverified++;continue
  }
  seen.add(key)
  const e={ids:row.objs,net:a.net,gap}
  edges.push(e)
  for(const id of e.ids){if(!byId.has(id))byId.set(id,[]);byId.get(id).push(e)}
 }
 const todo=new Set(edges),groups=[]
 for(const start of todo){
  const ids=new Set(start.ids),pairs=[]
  for(const id of ids)for(const e of byId.get(id))if(todo.delete(e)){
   e.ids.forEach(q=>ids.add(q));pairs.push(e)
  }
  pairs.sort((a,b)=>a.gap-b.gap||compare(a.ids.join('/'),b.ids.join('/')))
  const review=minimumReview(pairs.map(t=>t.ids))
  groups.push({net:start.net,ids:[...ids].sort(compare),count:pairs.length,worst:pairs[0].ids,
   margin:+pairs[0].gap.toFixed(4),overlaps:pairs.filter(t=>t.gap<0).length,review})
 }
 groups.sort((a,b)=>b.overlaps-a.overlaps||b.count-a.count||a.margin-b.margin||compare(a.net,b.net))
 const total=groups.every(g=>g.review)?groups.reduce((s,g)=>s+g.review.length,0):null
 return {verified:edges.length,unverified,objects:byId.size,nets:new Set(groups.map(t=>t.net)).size,total,groups}
}
