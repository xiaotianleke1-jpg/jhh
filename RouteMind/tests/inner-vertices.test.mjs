import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {aggregate} from '../overview.mjs'
import {memoryEvidence} from '../examples/memory-review.mjs'
import {mountPathReview,pathDifference} from '../examples/inner-vertices.mjs'

const data=memoryEvidence()
const samples=data.cases.concat(data.scattered)
const trial=count=>samples.find(s=>s.count===count)
const auto=count=>trial(count).variants[0]

test('an agent can obtain the same read-only delta without an editor, a project path or a browser',()=>{
 const run=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../examples/memory-review.mjs',import.meta.url)),
  '--compare',...args],{windowsHide:true,encoding:'utf8'})
 const result=run('28','32')
 assert.equal(result.status,0,result.stderr)
 const info=JSON.parse(result.stdout)
 assert.equal(info.status,'HOLD')
 assert.deepEqual(info.to.reopened,{ratlines:0,drc:1064})
 assert.equal(info.from.variant,'split28')
 assert.equal(info.sharedRoutes,28)
 assert.equal(info.sameVertices,4)
 assert.deepEqual(info.sameLengthDifferentVertices,['M_DATA_A10'])
 assert.equal(info.changed[0].deltaMil,-3.941125)
 assert.deepEqual(info.changed.map(t=>t.net),pathDifference(auto(28),auto(32)).moved.map(t=>t.net))
 assert.doesNotMatch(result.stdout,/"(?:jobs|path|via|points|raw|context|routeKey)"|\.epcb2|[CD]:[\\/]/i)
 const manual=JSON.parse(run('split28','split28-manual').stdout)
 assert.deepEqual(manual.sameLengthDifferentVertices,['M_DATA_A9'])
 assert.equal(manual.sameVertices,27)
 for(const args of [['28','split28'],['16','32'],['28','--apply'],['32'],['28','32','--check']]){
  const f=run(...args)
  assert.equal(f.status,1)
  assert.equal(f.stdout,'')
 }
})

test('a different path can have the same reported length, including when the segment count also matches',()=>{
 const diff=pathDifference(auto(28),auto(32))
 assert.equal(diff.common,28)
 assert.equal(diff.moved.length,24)
 assert.equal(diff.kept.length,0)
 assert.deepEqual(diff.opened.map(t=>t.net),[7,15,23,31].map(i=>'M_DATA_A'+i))
 assert.equal(diff.equal.length,1)
 const [line]=diff.equal
 assert.deepEqual([line.net,line.from.segments,line.to.segments,line.from.lengthMil,line.to.lengthMil],
  ['M_DATA_A10',28,26,2569.82173,2569.82173])
 assert.deepEqual([diff.moved[0].net,diff.moved[0].delta],['M_DATA_A11',-3.941125])
 const manual=pathDifference(...trial(28).variants)
 assert.deepEqual(manual.moved.map(t=>t.net),['M_DATA_A9'])
 assert.equal(manual.equal.length,1)
 assert.equal(manual.equal[0].from.segments,manual.equal[0].to.segments)
 assert.notEqual(manual.equal[0].from.routeKey,manual.equal[0].to.routeKey)
})

test('the 31-wire input keeps A31 and changes only that original network relative to the complete exercise',()=>{
 const v=auto(31),q=pathDifference(v,auto(32))
 assert.equal(trial(32).cut-trial(31).cut,99)
 assert.deepEqual(trial(31).parts,[8,8,8,7])
 assert.deepEqual(v.ratlines,[31,0,0,0])
 assert.deepEqual(v.drc,[1126,1199,1064,1064])
 assert.equal(v.unchanged,129)
 assert.equal(v.chart.maxDeviationMil,4.524834)
 assert.equal(v.chart.spreadMil,19.195653)
 assert.deepEqual(q.opened.map(t=>t.net),['M_DATA_A31'])
 assert.equal(q.common,31)
 assert.equal(q.moved.length,11)
 assert.deepEqual([q.moved[0].net,q.moved[0].delta],['M_DATA_A21',2.386479])
 assert.equal(q.equal.length,0)
})

test('one additional missing track per step changes a measured subset of the other paths',()=>{
 const points=[
  [28,7,66,20,[10,13],9,1.302352],
  [29,15,105,17,[10,17],11,-4.083261],
  [30,23,196,19,[24,25],21,-2.519769],
  [31,31,99,20,[],21,2.386479]
 ]
 const n=i=>'M_DATA_A'+i
 assert.deepEqual(data.scattered.filter(v=>v.count>=28).map(t=>t.count),[28,29,30,31])
 for(const [i,[small,extra,cut,unchanged,tied,largest,delta]] of points.entries()){
  const q=pathDifference(auto(small),auto(small+1))
  assert.equal(trial(small+1).cut-trial(small).cut,cut)
  assert.deepEqual(q.opened.map(t=>t.net),[n(extra)])
  assert.deepEqual(q.kept,[])
  assert.equal(q.common,small)
  assert.equal(q.common-q.moved.length,unchanged)
  assert.deepEqual(q.equal.map(t=>t.net),tied.map(n))
  assert.deepEqual(q.rows.filter(r=>r.from.retained&&r.to.retained).map(t=>t.net),[7,15,23,31].slice(i+1).map(n))
  assert.deepEqual([q.moved[0].net,q.moved[0].delta],[n(largest),delta])
 }
})

test('dense mixed plans use the original four timing targets, retain the other traces and add no vias',()=>{
 for(const [count,parts,drc,lines,max] of [[29,[8,7,7,7],1204,1590,4.693882],[30,[8,8,7,7],1201,1710,4.524834]]){
  const v=auto(count),m=aggregate('h610-inner-mix'+count).metrics
  assert.deepEqual(trial(count).parts,parts)
  assert.deepEqual(v.ratlines,[count,0,0,0])
  assert.deepEqual(v.drc,[1064+count*2,drc,1064,1064])
  assert.equal(v.unchanged,160-count)
  assert.equal(v.chart.maxDeviationMil,max)
  assert.equal(v.chart.spreadMil,19.195653)
  assert.deepEqual(v.chart.groups.map(t=>t.targetMil),auto(28).chart.groups.map(t=>t.targetMil))
  assert.deepEqual([m.lines,m.vias,m.files,m.formatErrors,m.routeChanged],[lines,0,21,1380,[15]])
  assert.deepEqual(m.gaps,{toExistingMil:4.072597,betweenMil:4.285281})
  assert.equal(m.status,'HOLD')
 }
})

test('comparing two independent exercises is reversible and preserves both inputs',()=>{
 const rows=samples.filter(s=>s.count>=28).map(t=>t.variants[0])
 const original=structuredClone(rows)
 for(const a of rows)for(const b of rows){
  const ab=pathDifference(a,b),ba=pathDifference(b,a)
  assert.equal(ab.common,Math.min(a.count,b.count))
  assert.equal(ab.rows.length,32)
  assert.equal(ab.opened.length,Math.max(0,b.count-a.count))
  assert.deepEqual(ab.opened.map(t=>t.net),ba.kept.map(t=>t.net))
  assert.deepEqual(ab.moved.map(t=>t.net),ba.moved.map(t=>t.net))
  for(const [i,t] of ab.rows.entries())assert.equal(t.delta+ba.rows[i].delta,0)
  if(a===b)assert.equal(ab.moved.length,0)
 }
 assert.deepEqual(original,rows)
})

test('reject unverified digests, a swapped net or a mismatched plan before generating a public page',()=>{
 for(const [file,change] of [
  ['a0123',r=>{delete r.vertexSha256.M_DATA_A5}],
  ['a0123-manual',r=>{r.vertexSha256.M_DATA_A6='a'.repeat(64)}],
  ['split28',r=>{r.vertexSha256.M_DATA_A7='a'.repeat(64)}],
  ['mix29',r=>{r.vertexSha256.M_DATA_A7=aggregate('h610-inner-mix30').vertexSha256.M_DATA_A10}],
  ['mix30',r=>{r.paths[1].source=r.paths[0].source}],
  ['split28-manual',r=>{r.vertexSha256.M_DATA_A9=aggregate('h610-inner-split28').vertexSha256.M_DATA_A9}],
  ['a0123',r=>{const x=r.vertexSha256;[x.M_DATA_A4,x.M_DATA_A12]=[x.M_DATA_A12,x.M_DATA_A4]}],
  ['split28',r=>{r.paths[0].segments++;r.paths[1].segments--}]
 ])assert.throws(()=>memoryEvidence(name=>{
  const item=aggregate(name)
  if(name==='h610-inner-'+file)change(item)
  return item
 }))
 for(const change of [
  g=>{g.targetMil++},
  g=>{g.items[0].net='M_DATA_BAD'},
  g=>{delete g.items[0].routeKey}
 ]){
  const copy=structuredClone(auto(32))
  change(copy.chart.groups[0])
  assert.throws(()=>pathDifference(auto(28),copy))
 }
})

test('the actual offline controls keep the same net when swapping, then disconnect hidden shortcuts',()=>{
 const nodes=new Map()
 const make=()=>({children:[],append(c){this.children.push(c)},replaceChildren(){this.children=[]}})
 const getElementById=id=>{
  if(!nodes.has(id))nodes.set(id,make())
  return nodes.get(id)
 }
 const mount=new Function('document','return ('+mountPathReview.toString()+')')({getElementById,createElement:make})
 const diff=new Function('return ('+pathDifference.toString()+')')()
 const get=getElementById,selected=[]
 const api=mount(samples,diff,(other,previous,net)=>{
  selected.push([other.count,previous.count,net])
  api.show(other,previous)
  api.update('A/1',net)
 },apiSelect)
 function apiSelect(group,net){api.update(group,net)}
 api.show(trial(28))
 api.update('A/0','M_DATA_A0')
 assert.equal(get('pathBase').value,'32')
 get('pathEqual').onclick()
 assert.match(get('pathDetail').textContent,/A10 · 路径不同，线长读数相同.*26 段.*28 段/)
 get('pathSwap').onclick()
 assert.deepEqual(selected,[[32,28,'M_DATA_A10']])
 assert.match(get('pathDetail').textContent,/28 段.*26 段/)
 get('pathExtra').onclick()
 assert.match(get('pathDetail').textContent,/A7 · 本例需要补线/)
 get('pathMove').onclick()
 assert.match(get('pathDetail').textContent,/A11 .*线长差 -3\.941125/)
 api.show(trial(16))
 assert.equal(get('pathReview').hidden,true)
 assert.equal(get('pathMove').onclick,null)
 get('pathSwap').onclick()
 assert.equal(selected.length,1)
})
