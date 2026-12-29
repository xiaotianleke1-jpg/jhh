// Read only the shareable aggregates. Do not embed any user's board in the guide.
import assert from 'node:assert/strict'
import {readFileSync,statSync,writeFileSync} from 'node:fs'
import {resolve,dirname,sep} from 'node:path'
import {fileURLToPath} from 'node:url'

export const aggregate=name=>JSON.parse(readFileSync(new URL('./evidence/'+name+'.json',import.meta.url),'utf8'))
export function checkpoints(read=aggregate){
 const numbered=read('h610-numbered-links'),end=read('h610-end-boundary')
 const nested=read('h610-nested').metrics,contacts=read('h610-contacts').metrics
 const sequence=[numbered.links,numbered.spacing.result,read('h610-locked-vias').result,end.metrics,
  read('h610-via-field').metrics,nested,contacts]
 assert.equal(end.strictRejected,true)
 assert.equal(end.metrics.repeat.files,21)
 assert.equal(end.metrics.repeat.errors,end.metrics.drc[1])
 assert.equal(end.metrics.repeat.ratlines,0)
 for(const [index,v] of sequence.entries()){
  assert.equal(v.status,'HOLD')
  assert.deepEqual(v.ratlines,[0,0])
  assert.match(v.hash,/^[a-f0-9]{64}$/)
  if(index){
   const prev=sequence[index-1]
   // The repeat of the explicitly reviewed five-command change, not the
   // original blocked trial, is the actual input to the next step.
   assert.equal(v.source,prev===end.metrics?prev.repeat.hash:prev.hash)
   assert.equal(v.drc[0],prev.drc[1])
  }
 }
 const steps=[sequence[0].drc[0],...sequence.map(t=>t.drc[1])]
 assert.deepEqual(steps,[1064,1000,993,838,837,777,773,570])
 assert.equal(nested.proofCopy,'retained')
 assert.equal(nested.repourCheck.rejected,true)
 assert.equal(nested.holes[1],772)
 assert.equal(nested.formatErrors,1380)
 assert.equal(contacts.reviewOnly,true)
 assert.equal(contacts.artwork.outside,1897)
 assert.equal(contacts.changed,145)
 const full=read('prompt-badge-full'),holes=read('prompt-badge-holes'),selection=read('selection')
 assert.deepEqual([full.components,full.networks,full.groups],[295,74,48])
 assert.equal(full.baselineWithoutGuidesOrKeepouts.drc,holes.errors)
 for(const sample of [full,holes]){
  assert.equal(sample.status,'HOLD')
  assert.equal(sample.electricalSignoff,false)
  assert.equal(sample.hardwareTested,false)
 }
 for(const mode of ['automatic','manual']){
  assert.deepEqual(full[mode].drc,[695,0])
  assert.deepEqual(full[mode].ratlines,[621,0])
  assert.deepEqual(holes[mode].drc,[3,0])
  assert.deepEqual(holes[mode].ratlines,[0,0])
 }
 const inner=read('h610-inner-a23'),manual=read('h610-inner-a23-manual')
 const quad=read('h610-inner-a0123'),q=quad.metrics
 assert.equal(quad.original,numbered.links.source)
 assert.equal(quad.removed,2718)
 assert.equal(q.status,'HOLD')
 assert.deepEqual(q.ratlines,[32,0,0,0])
 assert.deepEqual(q.drc,[1128,1180,1064,1064])
 assert.deepEqual(q.routeChanged,[15])
 assert.deepEqual([q.lines,q.vias,q.netsChecked,q.unchanged,q.stale],[1590,0,160,128,116])
 assert.equal(q.groups.length,4)
 assert.equal(q.boundaries.length,6)
 assert.equal(new Set(quad.paths.map(t=>t.net)).size,32)
 const deviations=q.groups.flatMap(g=>{
  const members=quad.paths.filter(t=>g.nets.includes(t.net))
  assert.equal(members.length,8)
  assert.equal(members.reduce((n,t)=>n+t.segments,0),g.lines)
  return members.map(t=>Math.abs(t.lengthMil-g.timing.targetMil))
 })
 assert.equal(q.maxDeviationMil,+Math.max(...deviations).toFixed(6))
 assert.ok(q.maxDeviationMil<=5&&q.gaps.betweenMil>=4&&q.gaps.toExistingMil>=4)
 const avoided=read('h610-inner-a0123-manual'),m=avoided.metrics
 assert.equal(avoided.variant,'quad-manual')
 assert.equal(avoided.original,quad.original)
 assert.equal(avoided.removed,quad.removed)
 for(const k of ['status','source','sheets','controlSha256','transitions','drc','ratlines','routeChanged',
  'formatErrors','netsChecked','unchanged','files','stale','vias','gaps','maxDeviationMil','spreadMil'])
  assert.deepEqual(m[k],q[k],k)
 assert.deepEqual([m.files,m.lines,m.formatErrors],[21,1592,1380])
 assert.notEqual(m.isolatedSha256,q.isolatedSha256)
 assert.deepEqual(m.avoid,[[8730,-10249,8770,-10225]])
 assert.deepEqual(m.review,{changed:['M_DATA_A6'],zones:[{net:'M_DATA_A6',part:33,gapMil:13.9}]})
 assert.equal(avoided.paths.length,32)
 assert.equal(avoided.paths.reduce((sum,t)=>sum+t.segments,0),m.lines)
 for(const [i,t] of quad.paths.entries()){
  const match=avoided.paths[i]
  if(t.net!=='M_DATA_A6')assert.deepEqual(match,t)
  else{
   assert.deepEqual(match,{...t,segments:t.segments+2,lengthMil:3071.594854})
   assert.equal(t.lengthMil,3069.938)
  }
 }
 assert.equal(inner.original,numbered.links.source)
 const a6=read('h610-inner-a6'),trio=read('h610-inner-a456'),denied=read('h610-inner-a3-blocked')
 for(const [item,ids,cut,added,spread] of [[a6,[6],78,47,123.798533],[trio,[4,5,6],226,159,81.453861]]){
  const v=item.metrics,number=ids.length,nets=ids.map(i=>'M_DATA_A'+i)
  assert.equal(item.original,quad.original)
  assert.equal(v.sheets,q.sheets)
  assert.deepEqual([item.removed,v.lines,v.vias,v.files,v.status],[cut,added,0,21,'HOLD'])
  assert.deepEqual(v.ratlines,[number,0,0,0])
  assert.deepEqual(v.drc,number===1?[1066,1064,1064,1064]:[1070,1067,1064,1064])
  assert.deepEqual(v.routeChanged,[15])
  assert.equal(v.netsChecked,160)
  assert.equal(v.unchanged,160-number)
  assert.equal(v.formatErrors,1380)
  assert.deepEqual(v.partial.routed,nets)
  assert.deepEqual(item.paths.map(t=>t.net),nets)
  assert.deepEqual(v.partial.retained.map(t=>t.net),Array.from({length:8},(_,i)=>'M_DATA_A'+i).filter(n=>!nets.includes(n)))
  assert.equal(item.paths.reduce((n,t)=>n+t.segments,0),added)
  assert.equal(v.maxDeviationMil,+Math.max(...item.paths.map(t=>Math.abs(t.lengthMil-v.timing.targetMil))).toFixed(6))
  assert.ok(v.maxDeviationMil<=5&&v.gaps.toExistingMil>=4&&(number===1?v.gaps.betweenMil===null:v.gaps.betweenMil>=4))
  const lens=[...v.partial.retained,...item.paths].map(t=>t.lengthMil)
  assert.equal(v.spreadMil,+(Math.max(...lens)-Math.min(...lens)).toFixed(6))
  assert.equal(v.spreadMil,spread)
 }
 const held=denied.metrics
 assert.equal(denied.original,quad.original)
 assert.equal(denied.removed,18)
 assert.equal(held.sheets,q.sheets)
 assert.deepEqual(held.missing,['M_DATA_A3'])
 assert.deepEqual([held.status,held.candidate,held.ratlines,held.drc],['HOLD',false,1,1066])
 assert.match(held.reason,/长度未达要求 M_DATA_A3/)
 assert.equal(new Set([a6.metrics.source,trio.metrics.source,held.source,q.source]).size,4)
 assert.equal(inner.metrics.source,manual.metrics.source)
 assert.equal(inner.metrics.avoid.length,0)
 assert.equal(manual.metrics.avoid.length,1)
 for(const sample of [inner,manual]){
  assert.equal(sample.metrics.status,'HOLD')
  assert.deepEqual(sample.metrics.ratlines,[16,0,0,0])
  assert.deepEqual(sample.metrics.drc,[1096,1150,1064,1064])
  assert.equal(sample.metrics.vias,0)
 }
 const [b,h]=selection.samples,w=selection.visible
 assert.equal(b.board,holes.source)
 assert.equal(h.board,nested.hash)
 assert.equal(h.total,nested.drc[1])
 assert.deepEqual([h.issues,b.issues,w.issues],[6,3,3])
 assert.equal(w.board,b.board)
 assert.deepEqual([w.headless,w.listed,w.sameSelection,w.reportMatches,w.headlessMatches],[false,true,true,true,true])
 return steps
}
const reports={
 badge:'badge-full/live/matrix-board-checked.html',near:'badge-holes/live/hole-detour-checked.html',
 h610:'h610-nested/verified/checked/nested-checked.html',stop:'h610-contacts/recorded/index.html',
 inner:'bank-review-quad/inner-checked.html',manual:'bank-review-quad-manual/inner-checked.html',
 preview:'bank-review-quad/inner-bank.html',trySingle:'bank-review-single/inner-bank.html',tryTrio:'bank-review-trio/inner-bank.html',
 single:'bank-review-single/inner-checked.html',trio:'bank-review-trio/inner-checked.html',held:'bank-review-blocked/index.html',
 pick:'selection-badge-visible/guide/index.html',vias:'selection-h610-precise/guide/index.html'
}
const demos={accept:'acceptance.html',memory:'memory.html',pair:'pair.html',repair:'repair.html',four:'4-layers.html',six:'6-layers.html',gaps:'trace-gaps.html'}
export function overview(commit,local=false){
 assert.match(commit,/^[a-f0-9]{40}$/)
 const build=commit.slice(0,10),label='jhh-windows-x64-'+build
 const pack=local?'packages/'+label+'/':''
 const names={build,folder:local?pack:'.',archive:'packages/'+label+'.zip',log:'evidence/selection.json'}
 for(const [key,page] of Object.entries(reports))names[key]='replay/'+page
 for(const [key,page] of Object.entries(demos))names[key]=pack+'demo/'+page
 const summary=checkpoints()
 const titles=['已导入样板','模拟确认采样短接','调整未锁定孔','模拟确认锁定孔','复核一处线端','调整过孔阵列','保留原铺铜的复核副本','已拦截的移孔试验']
 names.steps=summary.map((n,i)=>'<li><b>'+n.toLocaleString('en-US')+'</b>'+titles[i]+'</li>').join('')
 const template=readFileSync(new URL('overview.html',import.meta.url),'utf8')
 const page=template.replace(/<!--local-->([\s\S]*?)<!--end-->/g,(_,v)=>local?v:'')
  .replace(/<!--package-->([\s\S]*?)<!--end-->/g,(_,v)=>local?'':v)
  .replace(/\{\{(\w+)\}\}/g,(_,key)=>{assert.ok(Object.hasOwn(names,key),key);return names[key]})
 assert.ok(!page.includes('{{')&&!page.includes('<!--local-->')&&!page.includes('<!--package-->'))
 return page
}
export function writeOverview(dest,commit,local=false){
 const base=dirname(resolve(dest)),page=overview(commit,local)
 const links=[...page.matchAll(/href="([^"#][^"]*)"/g)].map(m=>m[1])
 for(const link of links){
  const path=resolve(base,link)
  assert.ok(path.startsWith(base+sep),'Unexpected path '+link)
  assert.ok(statSync(path).isFile(),link)
 }
 writeFileSync(dest,page,{flag:'wx'})
 return links.length
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [dest,commit,mode]=process.argv.slice(2)
 assert.ok(dest&&commit&&['--local','--package'].includes(mode),'node overview.mjs <new.html> <commit> --local|--package')
 console.log(writeOverview(dest,commit,mode==='--local'),'local links checked')
}
