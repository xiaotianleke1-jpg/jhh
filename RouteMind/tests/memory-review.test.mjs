import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {aggregate} from '../overview.mjs'
import {memoryEvidence,memoryPage} from '../examples/memory-review.mjs'
import {acceptancePage} from '../examples/acceptance.mjs'
import {innerPage} from '../skills/routemind/scripts/inner-bank.mjs'
import {mountLengthPanel} from '../skills/routemind/scripts/inner-length-view.mjs'
import {included} from '../windows.mjs'

const sample=memoryEvidence()
test('eleven successful summaries and three refusals stay distinct, with no PCB in the public view',()=>{
 assert.deepEqual(sample.cases.map(t=>t.count),[1,2,3,6,7,8,16,32])
 assert.equal(sample.cases.flatMap(t=>t.variants).length,11)
 for(const item of sample.cases){
  const [a,b]=item.variants
  assert.deepEqual(a.ratlines,[item.count,0,0,0])
  assert.equal(a.unchanged,160-item.count)
  assert.equal(a.chart.groups.length,Math.ceil(item.count/8))
  if(!b)continue
  assert.equal(a.source,b.source)
  assert.notEqual(a.artifact,b.artifact)
  assert.ok(b.changed.length>0)
 }
 const manual=sample.cases.at(-1).variants[1]
 assert.deepEqual(manual.changed,['M_DATA_A6'])
 assert.equal(manual.chart.groups[0].items[6].changeMil,1.656854)
 assert.equal(manual.gapMil,13.9)
 assert.deepEqual(sample.refused.map(t=>t.key),[4,5,'blocked'])
 for(const v of sample.refused){
  assert.equal(v.overMil,8.556234)
  assert.equal(v.detour.bound.excessMil,4.795456)
  assert.equal(v.detour.bound.limitMil,v.targetMil+v.toleranceMil)
  assert.ok(v.detour.bound.lowerMil<v.lengthMil)
  assert.equal(v.detour.probes.length,8-v.count)
  assert.equal(v.detour.probes.reduce((n,p)=>n+p.locked,0),17)
  for(const key of ['variants','artifact','chart','candidate'])assert.ok(!Object.hasOwn(v,key))
 }
 assert.doesNotMatch(JSON.stringify(sample),/"(?:shapes|jobs|path|fanout|points|raw|context)"|\.epcb2/i)
})
test('the one-to-seven series keeps A7 fixed, starts at A6 and changes exactly one net at a time',()=>{
 const items=[...sample.cases,...sample.refused]
 for(let n=1;n<=7;n++){
  const entries=items.filter(t=>t.count===n&&t.key!=='blocked')
  assert.equal(entries.length,1)
  const {variants,missing}=entries[0]
  const expected=Array.from({length:n},(_,i)=>'M_DATA_A'+(7-n+i))
  assert.deepEqual(missing??variants[0].chart.groups[0].items.filter(t=>!t.retained).map(t=>t.net),expected)
 }
 assert.deepEqual(sample.refused.find(t=>t.key==='blocked').missing,['M_DATA_A3'])
})
test('reject inconsistent captures before offering the offline viewer',()=>{
 const mutations=[
  ['',r=>r.metrics.drc[1]++],
  ['-manual',r=>r.metrics.controlSha256='f'.repeat(64)],
  ['-a23',r=>r.metrics.plots[0].added++],
  ['-a23-manual',r=>r.paths[0].dest='DIMMA1.400'],
  ['-a23-manual',r=>r.metrics.groups[0].timing.targetMil+=1],
  ['-a23',r=>r.metrics.groups[1].nets.reverse().pop()],
  ['-a0123',r=>r.paths[1].net=r.paths[2].net],
  ['-a456',r=>r.metrics.partial.retained[1].net=r.metrics.partial.retained[0].net],
  ['-a6',r=>r.metrics.status='SAFE'],
  ['-a56',r=>r.metrics.partial.retained[0].lengthMil+=0.2],
  ['-a56',r=>r.metrics.source='1'.repeat(64)],
  ['-a123456',r=>r.metrics.toleranceMil=7],
  ['-a123456',r=>{r.metrics.stale++;r.metrics.drc[1]++}],
  ['-a0123456',r=>r.metrics.ratlines[3]=1],
  ['-a3456-blocked',r=>r.metrics.detour.probes[0].locked--],
  ['-a3456-blocked',r=>r.metrics.detour.bound.net='M_DATA_A1'],
  ['-a3456-blocked',r=>r.metrics.detour.bound.stepMil=1],
  ['-a3-blocked',r=>r.metrics.detour.bound.excessMil=8.556234],
  ['-a3-blocked',r=>r.metrics.detour.bound.lowerMil-=.01],
  ['-a3-blocked',r=>r.metrics.detour.bound.geometry=[]],
  ['-a23456-blocked',r=>delete r.metrics.detour.bound],
  ['-a23456-blocked',r=>r.metrics.detour.probes[1].shorterMil-=2],
  ['-a23456-blocked',r=>r.metrics.detour.probes[1].xy=[0,0]],
  ['-a3456-blocked',r=>r.metrics.missing.pop()],
  ['-a3456-blocked',r=>r.metrics.detour.probes[0].net='M_DATA_A9'],
  ['-a23456-blocked',r=>r.metrics.hash='1'.repeat(64)],
  ['-a23456-blocked',r=>r.paths=[]],
  ['-a3-blocked',r=>r.metrics.reason=r.metrics.reason.replace('3086.682105','3073.125871')],
  ['-a3-blocked',r=>r.metrics.candidate=true]
 ]
 for(const [name,mutate] of mutations){
  assert.throws(()=>memoryEvidence(key=>{
   const v=aggregate(key)
   if(key==='h610-inner'+name)mutate(v)
   return v
  }),name)
 }
})
test('self-contained summaries link from the full offline guide, not an isolated individual case',()=>{
 const injection='</script><script>alert(1)</script>'
 const s=structuredClone(sample)
 s.cases[0].variants[0].file=injection
 const raw=aggregate('h610-inner-a456')
 const inner=innerPage({...raw.metrics,jobs:raw.paths,untrusted:injection+'/*LENGTHS*/'},[])
 for(const html of [memoryPage(s),inner]){
  assert.equal((html.match(/<script>/g)||[]).length,1)
  assert.doesNotMatch(html,/fetch\(|<iframe|(?:https?|file):\/\/|[CD]:[\\/]|innerHTML\s*=/i)
  assert.ok(!html.includes(injection)&&html.includes(mountLengthPanel.toString()))
  assert.match(html,/id="lengthRows"/)
  new Function(html.split('<script>')[1].split('</script>')[0])
 }
 assert.match(inner,/\\u003c\/script>\/\*LENGTHS\*\//)
 assert.match(acceptancePage([],true),/href="memory\.html"/)
 assert.doesNotMatch(acceptancePage([]),/href="memory\.html"/)
 for(const name of ['examples/memory-review.html','examples/memory-review.mjs','examples/inner-series.mjs',
  'skills/routemind/scripts/inner-detour.mjs','skills/routemind/scripts/inner-detour.html','skills/routemind/scripts/inner-bound.mjs',
  'skills/routemind/scripts/inner-length.mjs','skills/routemind/scripts/inner-length-view.mjs',
  'skills/routemind/scripts/inner-length-panel.html'])assert.ok(included(name))
 const launch=readFileSync(new URL('../windows.mjs',import.meta.url),'utf8')
 assert.match(launch,/'demo','memory\.html'/)
})
test('the console rechecks all fourteen records without the CAD host and rejects unknown options',()=>{
 const run=arg=>spawnSync(process.execPath,[fileURLToPath(new URL('../examples/memory-review.mjs',import.meta.url)),arg],
  {windowsHide:true,encoding:'utf8'})
 const r=run('--check')
 assert.equal(r.status,0,r.stderr)
 assert.equal((r.stdout.match(/^PASS /gm)||[]).length,14)
 assert.equal((r.stdout.match(/无候选/g)||[]).length,3)
 assert.match(r.stdout,/超过上限 8\.556234 mil，无候选/)
 assert.equal((r.stdout.match(/至少超出 4\.795456 mil/g)||[]).length,3)
 assert.doesNotMatch(r.stdout,/memory\.html|打开线长/)
 assert.equal(run('--apply').status,1)
})

// Minimal host for the actual browser function. Changing the exploratory
// limit must never change the caller's data or silently authorize a route.
function view(onLocate){
 const nodes=new Map()
 const make=()=>({
  children:[],dataset:{},classList:{toggle(){}},style:{setProperty(){}},
  append(...children){this.children.push(...children)},replaceChildren(){this.children=[]},
  setAttribute(k,v){this[k]=v}
 })
 const getElementById=k=>{
  if(!nodes.has(k))nodes.set(k,make())
  return nodes.get(k)
 }
 const build=new Function('document','return ('+mountLengthPanel.toString()+')')({getElementById,createElement:make})
 return {chart:build(onLocate),get:getElementById}
}
test('tighter inspection highlights only new lines, selects a retained net and does not change any measurement',()=>{
 const trial=structuredClone(sample.cases.find(t=>t.count===3).variants[0].chart),copy=structuredClone(trial),seen=[]
 const {chart,get}=view((...args)=>seen.push(args))
 chart.load(trial)
 assert.match(get('lengthCount').textContent,/3 \/ 3/)
 const limit=get('lengthLimit')
 limit.value='0.5';limit.onchange()
 assert.match(get('lengthCount').textContent,/2 \/ 3/)
 const rows=get('lengthRows').children
 assert.equal(rows.filter(t=>t.children[1].textContent==='超出').length,1)
 assert.match(rows[5]['aria-label'],/超出/)
 assert.equal(rows[2].children[1].textContent,'保留')
 rows[2].onclick()
 get('lengthLocate').onclick()
 assert.deepEqual(seen,[['A/0','M_DATA_A2',true]])
 assert.deepEqual(trial,copy)
 chart.load(sample.cases.at(-1).variants[1].chart,'M_DATA_A6')
 assert.equal(limit.value,'5')
 assert.match(get('lengthDetail').textContent,/\+1\.656854/)
 chart.show('A/3','M_DATA_A30')
 get('lengthLocate').onclick()
 assert.deepEqual(seen[1],['A/3','M_DATA_A30',false])
 get('lengthGroups').children[1].onclick()
 assert.equal(get('lengthGroups').children[1]['aria-pressed'],'true')
 assert.equal(get('lengthRows').children.length,8)
})
