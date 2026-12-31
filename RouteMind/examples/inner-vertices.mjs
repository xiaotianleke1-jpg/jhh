// The PCB shape IDs include the damaged board's hash. Even copying an
// identical route between exercises gives it new IDs. Use the ordered
// centre-line vertices checked by inner-bank-records.mjs instead.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

const manifests=new Map([
 ['split28','8ee98a44dcd13ca857ae925bb45b94088e9b21c73fa18f77b7ca6780ec2aeb7a'],
 ['split28-manual','28a1f0f803fc87eeaebed81f1839fee4b55c432659a360111fdddf5e77f96a0f'],
 ['mix31','26a3c5425d8e05799c2938e8099afa6057d891dc4a5f4a4a5a8943593c526c8c'],
 ['quad','0a6a8865332e05c087ae5582d95823fd7b55e5a0fc34cfb55479a08f22944728'],
 ['quad-manual','272f18659026f2b1146258debae8a2b2a1dec9f5198446a5faa3494b39529e78']
])

function proof(item){
 const {variant,metrics:m,paths,vertexSha256}=item
 const rows=paths.map(t=>[t.net,t.source,t.dest,t.beforeMil,t.lengthMil,t.segments,vertexSha256[t.net]])
 return createHash('sha256').update(JSON.stringify([variant,m.source,m.hash,rows])).digest('hex')
}

// Verify the binding between each path, its physical endpoints, and the
// source and candidate before using a digest to identify an equal path.
export function checkVertices(item){
 const {variant,paths,vertexSha256}=item
 assert.ok(manifests.has(variant))
 assert.deepEqual(Object.keys(vertexSha256).sort(),paths.map(t=>t.net).sort())
 for(const hash of Object.values(vertexSha256))assert.match(hash,/^[0-9a-f]{64}$/)
 assert.equal(new Set(Object.values(vertexSha256)).size,paths.length)
 assert.equal(proof(item),manifests.get(variant),variant+' 路径摘要与复检记录不一致')
}

// A route key has meaning only inside this set of observations. Omit
// coordinates and full digests from the inline page. Original copper is
// never assigned a route key, even when the same net was routed elsewhere.
export function bindVertices(samples,read,ref){
 const keys=new Map()
 const series=samples.filter(s=>s.count>=28).sort((a,b)=>a.count-b.count)
 for(const {count,variants} of series){
  for(const v of variants){
   const raw=read(v.file.slice(0,-5))
   checkVertices(raw)
   const rows=v.chart.groups.flatMap(g=>g.items)
   assert.deepEqual(raw.metrics.groups.map(g=>g.timing),ref.metrics.groups.map(g=>g.timing))
   assert.deepEqual(rows.map(t=>t.net),Array.from({length:32},(_,i)=>'M_DATA_A'+i))
   assert.deepEqual(rows.filter(t=>t.retained).map(t=>t.net),[7,15,23,31].slice(count-28).map(n=>'M_DATA_A'+n))
   for(const t of rows){
    if(t.retained)continue
    const hash=raw.vertexSha256[t.net]
    const path=raw.paths.find(p=>p.net===t.net)
    const identity=[t.net,t.lengthMil,path.segments]
    if(!keys.has(hash))keys.set(hash,{id:keys.size+1,identity})
    const hit=keys.get(hash)
    assert.deepEqual(hit.identity,identity)
    t.routeKey=hit.id
    t.segments=path.segments
   }
  }
  const [automatic,manual]=variants
  if(manual){
   const comparison=pathDifference(automatic,manual)
   assert.deepEqual(comparison.moved.map(t=>t.net),manual.changed)
   assert.equal(comparison.common,count)
  }
 }
}

// Also embedded verbatim in the standalone page. Both inputs have the
// same four byte groups and targets. Never compare raw hashes of whole
// boards or infer movement from a length or a segment count alone.
export function pathDifference(before,after){
 const rows=[],moved=[],opened=[],kept=[]
 let common=0
 for(const [i,g] of after.chart.groups.entries()){
  const base=before.chart.groups[i]
  if(g.group!==base.group||g.targetMil!==base.targetMil)throw Error('分组或推算目标不同')
  for(const [j,t] of g.items.entries()){
   const from=base.items[j],net=t.net
   if(from.net!==net)throw Error('内存网络不对应')
   const row={group:g.group,net,from,to:t,delta:+(t.lengthMil-from.lengthMil).toFixed(6)}
   rows.push(row)
   if(!from.retained&&!t.retained){
    common++
    if(!from.routeKey||!t.routeKey)throw Error('缺少路径对照信息')
    if(from.routeKey!==t.routeKey)moved.push(row)
   }else if(from.retained!==t.retained){
    if(t.retained)kept.push(row)
    else opened.push(row)
   }
  }
 }
 moved.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))
 return {rows,moved,opened,kept,common,equal:moved.filter(r=>!r.delta)}
}

// Machine-readable result for an agent. Use the same verified records
// and the same comparison as the offline UI. No user path is accepted.
export function publicDifference(samples,from,to){
 const find=name=>{
  const trial=samples.filter(s=>s.count>=28).flatMap(s=>s.variants).find((v)=>
   v.variant===name||String(v.count)===name&&!v.avoid.length)
  if(!trial)throw Error('仅支持已复检的四组路径对照，请检查练习编号')
  return trial
 }
 const a=find(from),b=find(to)
 if(a===b)throw Error('请选择两份不同的复检记录')
 const {moved,opened,kept,rows,common,equal}=pathDifference(a,b)
 const names=items=>items.map(t=>t.net)
 const describe=v=>({variant:v.variant,count:v.count,source:v.source,file:v.file,
  reopened:{ratlines:v.ratlines.at(-1),drc:v.drc.at(-1)}})
 return {status:'HOLD',from:describe(a),to:describe(b),sharedRoutes:common,sameVertices:common-moved.length,
  newlyRouted:names(opened),nowRetained:names(kept),retainedInBoth:names(rows.filter(t=>t.from.retained&&t.to.retained)),
  sameLengthDifferentVertices:names(equal),changed:moved.map(r=>({net:r.net,group:r.group,
   segments:[r.from.segments,r.to.segments],lengthMil:[r.from.lengthMil,r.to.lengthMil],deltaMil:r.delta}))}
}

// The selected row is shared with the length plot. A new comparison or
// a jump to the matching case keeps that physical net in view.
export function mountPathReview(samples,difference,load,select){
 const el=id=>document.getElementById(id)
 const root=el('pathReview'),picker=el('pathBase')
 const candidates=samples.filter(s=>s.variants[0].chart.groups.some(g=>g.items.some(t=>t.routeKey)))
  .sort((a,b)=>a.count-b.count)
 const label=net=>net.replace(/^M_DATA_/,'')
 const names=rows=>rows.map(t=>label(t.net)).join('、')
 const describe=t=>(t.retained?'原线':'新线')+' '+t.lengthMil.toFixed(6)+' mil'+(t.retained?'':'（'+t.segments+' 段）')
 let active,current,base,diff
 function detail(group,net){
  if(!diff)return
  active=diff.rows.find(t=>t.group===group&&t.net===net)
  const {from,to,delta}=active
  const shared=!from.retained&&!to.retained
  const result=shared?(from.routeKey===to.routeKey?'路径逐点相同':delta?'路径和线长均不同':'路径不同，线长读数相同'):
   from.retained===to.retained?'两份都保留这条原线':to.retained?'本例保留原线':'本例需要补线'
  el('pathDetail').textContent=label(net)+' · '+result+'。'+base.count+' 条时为 '+describe(from)+'，'+
   current.count+' 条时为 '+describe(to)+'。线长差 '+(delta>0?'+':'')+delta.toFixed(6)+' mil。'
  el('pathSwap').textContent='去 '+base.count+' 条方案看 '+label(net)+' ↗'
 }
 function cycle(id,rows,text){
  const button=el(id)
  button.hidden=!rows.length
  button.onclick=null
  if(!rows.length)return
  const next=rows[(rows.indexOf(active)+1)%rows.length]
  button.textContent=text+' · '+rows.length
  button.onclick=()=>select(next.group,next.net)
 }
 function update(group,net){
  if(!diff)return
  detail(group,net)
  cycle('pathMove',diff.moved,'依次看路径变化')
  cycle('pathEqual',diff.equal,'同长但路径不同')
  cycle('pathExtra',diff.opened.concat(diff.kept),'看补线范围差异')
 }
 function compare(other){
  base=other
  picker.value=String(other.count)
  diff=difference(base.variants[0],current.variants[0])
  const {moved,opened,kept,common,equal}=diff
  const intro=opened.length?'本例多补 '+names(opened):'本例保留 '+names(kept)
  el('pathSummary').textContent=intro+'。两次都补的 '+common+' 条中，'+(common-moved.length)+
   ' 条路径逐点相同，'+moved.length+' 条不同。'+(equal.length?'其中 '+equal.length+' 条线长读数相同。':'')
  if(active)update(active.group,active.net)
 }
 function show(sample,against){
  active=base=diff=undefined
  current=sample
  root.hidden=!candidates.includes(sample)
  picker.replaceChildren()
  if(root.hidden){
   for(const name of ['pathMove','pathEqual','pathExtra'])el(name).onclick=null
   return
  }
  for(const item of candidates)if(item!==sample){
   const option=document.createElement('option')
   option.value=String(item.count);option.textContent=item.count+' 条'
   picker.append(option)
  }
  const index=candidates.indexOf(sample)
  compare(against??candidates.at(index-1))
 }
 picker.onchange=()=>compare(candidates.find(s=>s.count===Number(picker.value)))
 el('pathSwap').onclick=()=>{if(active)load(base,current,active.net)}
 return {show,update}
}
