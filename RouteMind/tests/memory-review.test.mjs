import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {aggregate} from '../overview.mjs'
import {memoryEvidence,memoryPage} from '../examples/memory-review.mjs'
import {memoryCount} from '../examples/inner-record.mjs'
import {offsetReading,mountOffset} from '../examples/inner-offset.mjs'
import {acceptancePage} from '../examples/acceptance.mjs'
import {innerPage} from '../skills/routemind/scripts/inner-bank.mjs'
import {mountLengthPanel} from '../skills/routemind/scripts/inner-length-view.mjs'
import {included} from '../windows.mjs'

const sample=memoryEvidence()
test('single-byte and multi-byte refusals stay distinct, with no PCB in the public view',()=>{
 const original=sample.cases.filter(t=>!t.withNet)
 assert.deepEqual(original.map(t=>t.count),[1,2,3,6,7,8,16,32])
 assert.equal(original.flatMap(t=>t.variants).length,11)
 assert.equal(sample.cases.concat(sample.scattered).flatMap(t=>t.variants).length+sample.refused.length,memoryCount)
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
 assert.deepEqual(sample.refused.map(t=>t.key),[4,5,'blocked','pair23-blocked','split2-blocked'])
 for(const v of sample.refused){
  const across=v.key==='split2-blocked'
  assert.equal(v.overMil,across?5.754937:8.556234)
  assert.equal(v.detour.bound.excessMil,across?1.994159:4.795456)
  assert.equal(v.detour.bound.limitMil,v.targetMil+v.toleranceMil)
  assert.ok(v.detour.bound.lowerMil<v.lengthMil)
  assert.equal(v.detour.probes.length,across?7:8-v.count)
  assert.equal(v.detour.probes.reduce((n,p)=>n+p.locked,0),17)
  for(const key of ['variants','artifact','chart','candidate'])assert.ok(!Object.hasOwn(v,key))
 }
 assert.doesNotMatch(JSON.stringify(sample),/"(?:shapes|jobs|path|fanout|points|raw|context)"|\.epcb2/i)
})
test('the retained-line test keeps whole networks, even where only a few segments were highlighted',()=>{
 for(const v of sample.refused){
  const {reduced,bound,probes}=v.detour
  assert.deepEqual(reduced.fixed,[{net:'M_DATA_A0',segments:28},{net:'M_DATA_A1',segments:61}])
  assert.deepEqual(reduced.ignored.map(t=>t.net),probes.filter(t=>!t.segments).map(t=>t.net))
  assert.equal(reduced.excessMil,bound.excessMil)
  assert.equal(reduced.lowerMil,bound.lowerMil)
 }
 const single=sample.refused.find(v=>v.key==='blocked')
 assert.equal(single.detour.reduced.ignored.reduce((s,t)=>s+t.segments,0),338)
 const pair=sample.refused.find(v=>v.withNet)
 assert.deepEqual(pair.missing,['M_DATA_A2','M_DATA_A3'])
 assert.deepEqual([pair.ratlines,pair.drc,pair.detour.reduced.ignored.length],[2,1068,4])
 const [v]=sample.cases.find(s=>s.key==='pair03').variants
 assert.deepEqual(v.ratlines,[2,0,0,0])
 assert.deepEqual(v.drc,[1068,1074,1064,1064])
 assert.equal(v.chart.groups[0].targetMil,pair.targetMil)
 const fresh=v.chart.groups[0].items.filter(t=>!t.retained)
 assert.deepEqual(fresh.map(t=>[t.net,t.lengthMil]),[['M_DATA_A0',3072.66108],['M_DATA_A3',3071.510532]])
 assert.notEqual(pair.source,v.source)
 const partners=sample.cases.filter(t=>t.withNet)
 assert.deepEqual(partners.map(t=>t.key),['pair03','pair13'])
 const [alt]=partners[1].variants
 assert.deepEqual(alt.drc,[1068,1069,1064,1064])
 assert.deepEqual(alt.ratlines,[2,0,0,0])
 assert.equal(new Set([single.source,pair.source,v.source,alt.source]).size,4)
 assert.equal(alt.chart.groups[0].targetMil,pair.targetMil)
 assert.deepEqual(alt.chart.groups[0].items.filter(t=>!t.retained).map(t=>[t.net,t.lengthMil]),
  [['M_DATA_A1',3072.914991],['M_DATA_A3',3071.468901]])
 for(const x of [v,alt]){
  assert.equal(x.chart.groups[0].items.filter(t=>t.retained).length,6)
  assert.equal(x.unchanged,158)
 }
})
test('the same A22 open and same target give different outcomes when A3 replaces A6',()=>{
 const [ok]=sample.scattered.find(t=>t.key==='split2').variants
 const stop=sample.refused.find(t=>t.key==='split2-blocked')
 assert.notEqual(ok.source,stop.source)
 assert.deepEqual(ok.chart.groups.flatMap(g=>g.items.filter(t=>!t.retained).map(t=>t.net)),['M_DATA_A6','M_DATA_A22'])
 assert.deepEqual(stop.detour.byGroup,[{group:'A/0',routed:['M_DATA_A3']},{group:'A/2',routed:['M_DATA_A22']}])
 assert.deepEqual(stop.missing,['M_DATA_A3','M_DATA_A22'])
 assert.deepEqual([stop.ratlines,stop.drc],[2,1068])
 assert.deepEqual(ok.ratlines,[2,0,0,0])
 assert.equal(stop.targetMil,ok.chart.groups[0].targetMil)
 assert.deepEqual(stop.detour.probes.map(t=>t.net),[0,1,2,4,5,6,7].map(i=>'M_DATA_A'+i))
 assert.equal(stop.detour.bound.lowerMil,3082.921327)
 assert.doesNotMatch(JSON.stringify(stop),/window|anchors|coordinates|obstacles|geometry/)
})
test('the 28-route exercise separates the worst new length from the longer retained nets',()=>{
 const s=sample.scattered.find(t=>t.key==='split28')
 assert.deepEqual(s.parts,[7,7,7,7])
 const [v]=s.variants
 assert.deepEqual(v.ratlines,[28,0,0,0])
 assert.deepEqual(v.drc,[1120,1205,1064,1064])
 assert.equal(v.lines,1554)
 assert.equal(v.unchanged,132)
 assert.equal(v.chart.spreadMil,19.195653)
 const data=v.chart.groups.flatMap(g=>g.items)
 assert.deepEqual(data.filter(t=>t.retained).map(t=>t.net),[7,15,23,31].map(i=>'M_DATA_A'+i))
 const outside=data.filter(t=>!t.retained&&Math.abs(t.deltaMil)>2)
 assert.deepEqual(outside.map(t=>[t.net,t.deltaMil]),[['M_DATA_A13',-4.693882]])
 assert.equal(data.find(t=>t.net==='M_DATA_A31').deltaMil,17.784527)
})

test('same lengths do not hide a verified two-corner edit in the 28-wire exercise',()=>{
 const [a,b]=sample.scattered.find(t=>t.count===28).variants
 assert.equal(a.source,b.source)
 assert.notEqual(a.artifact,b.artifact)
 assert.deepEqual(b.changed,['M_DATA_A9'])
 assert.equal(b.gapMil,12.749242)
 assert.deepEqual(b.avoid,[[8730,-10249,8770,-10225]])
 assert.equal(b.local.shiftMil,42)
 assert.equal(b.chart.groups.flatMap(g=>g.items).filter(t=>t.changeMil===0).length,28)
 assert.equal(b.chart.groups.flatMap(g=>g.items).filter(t=>t.retained&&t.changeMil===undefined).length,4)
 assert.deepEqual(a.ratlines,b.ratlines)
 const local=structuredClone(b.local)
 const legal=[],checked=[]
 for(let i=0;i<=50;i++){
  const v=offsetReading(local,i)
  if(v.boxOK&&v.wireOK)legal.push(i)
  if(v.measured)checked.push(i)
 }
 assert.deepEqual(legal,[41,42,43])
 assert.deepEqual(checked,[42])
 assert.equal(+offsetReading(local,42).wireGap.toFixed(6),4.992388)
 assert.equal(+offsetReading(local,42).boxGap.toFixed(6),12.749242)
 for(const i of [NaN,-1,50.1,51,41.5,'42'])assert.throws(()=>offsetReading(local,i))
 assert.deepEqual(local,b.local)
})
test('the slider marks only the actual result as checked and resets when returning to the case',()=>{
 const {local}=sample.scattered.find(t=>t.count===28).variants[1]
 const nodes=new Map()
 const getElementById=id=>{
  if(!nodes.has(id))nodes.set(id,{parentNode:{dataset:{}},setAttribute(k,v){this[k]=v}})
  return nodes.get(id)
 }
 const build=new Function('document','return ('+mountOffset.toString()+')')({getElementById})
 const show=build(offsetReading),get=getElementById
 show(local)
 assert.equal(get('offsetRange').value,'42')
 assert.match(get('offsetOutcome').textContent,/人工复核/)
 const diagram=get('offsetDiagram')
 diagram.getBoundingClientRect=()=>({width:528})
 diagram.setPointerCapture=id=>{diagram.captured=id}
 diagram.onpointerdown({clientX:64,pointerId:7,button:0})
 assert.equal(diagram.captured,7)
 diagram.onpointermove({clientX:48,pointerId:8})
 assert.equal(get('offsetRange').value,'42')
 diagram.onpointermove({clientX:48,pointerId:7})
 assert.equal(get('offsetRange').value,'34')
 diagram.onpointercancel({pointerId:7})
 assert.equal(get('offsetRange').value,'42')
 diagram.onpointerdown({clientX:64,pointerId:9,button:0})
 diagram.onpointerup({clientX:112,pointerId:9})
 assert.equal(get('offsetRange').value,'50')
 diagram.onlostpointercapture({pointerId:9})
 assert.equal(get('offsetRange').value,'50')
 get('offsetRestore').onclick()
 get('offsetMinus').onclick()
 assert.match(get('offsetOutcome').textContent,/没有做整板复检/)
 get('offsetMinus').onclick()
 assert.match(get('offsetOutcome').textContent,/离避让框太近/)
 get('offsetRange').value='44';get('offsetRange').oninput()
 assert.match(get('offsetOutcome').textContent,/离 A11 太近/)
 get('offsetOrigin').onclick()
 assert.ok(get('offsetMinus').disabled)
 show()
 assert.ok(get('offsetDemo').hidden)
 show(local)
 assert.equal(get('offsetRange').value,'42')
 assert.equal(get('offsetDemo').hidden,false)
})
test('the one-to-seven series keeps A7 fixed, starts at A6 and changes exactly one net at a time',()=>{
 const items=[...sample.cases,...sample.refused.filter(t=>!t.detour.byGroup)].filter(t=>!t.withNet)
 for(let n=1;n<=7;n++){
  const entries=items.filter(t=>t.count===n&&t.key!=='blocked')
  assert.equal(entries.length,1)
  const {variants,missing}=entries[0]
  const expected=Array.from({length:n},(_,i)=>'M_DATA_A'+(7-n+i))
  assert.deepEqual(missing??variants[0].chart.groups[0].items.filter(t=>!t.retained).map(t=>t.net),expected)
 }
 assert.deepEqual(sample.refused.find(t=>t.key==='blocked').missing,['M_DATA_A3'])
})
test('distributed samples preserve the actual eight-line roster and separate the trial from unchanged nets',()=>{
 const example=sample.scattered.find(s=>s.key==='split12')
 assert.deepEqual(example.parts,[1,2,3,6])
 const [v]=example.variants
 assert.deepEqual(v.ratlines,[12,0,0,0])
 assert.deepEqual(v.drc,[1088,1161,1064,1064])
 assert.equal(v.unchanged,148)
 assert.equal(v.chart.maxDeviationMil,1.411126)
 assert.equal(v.chart.spreadMil,142.109913)
 const widest=v.chart.groups.find(g=>g.spreadMil===v.chart.spreadMil)
 assert.deepEqual([widest.group,widest.longest,widest.shortest],['A/1','M_DATA_A10','M_DATA_A12'])
 const split8=sample.scattered.find(s=>s.key==='split8')
 assert.deepEqual(split8.parts,[2,3,3])
 const [u]=split8.variants
 assert.deepEqual(u.drc,[1080,1121,1064,1064])
 const hits=u.chart.groups.flatMap(g=>g.items).filter(t=>!t.retained&&Math.abs(t.deltaMil)>.5)
 assert.equal(hits.length,6)
 assert.equal(hits.find(t=>t.net==='M_DATA_A12').deltaMil,-2.563177)
 for(const {count,parts,variants:[v]} of sample.scattered){
  assert.ok(parts.length>=2&&parts.length<=4&&parts.every(n=>n>0&&n<=8)&&parts.some(n=>n<8))
  assert.equal(parts.reduce((a,b)=>a+b),count)
  const chart=v.chart
  assert.equal(chart.groups.length,parts.length)
  assert.deepEqual(chart.groups.map(g=>g.items.filter(t=>!t.retained).length),parts)
  assert.equal(v.unchanged,160-count)
  assert.ok(chart.maxDeviationMil<=5)
 }
})
test('one full byte plus one partial keeps all seven untouched lines out of the new-wire budget',()=>{
 const nine=sample.scattered.find(t=>t.key==='mix9')
 assert.deepEqual(nine.parts,[1,8])
 const [v]=nine.variants
 assert.deepEqual(v.ratlines,[9,0,0,0])
 assert.deepEqual(v.drc,[1082,1065,1064,1064])
 assert.equal(v.unchanged,151)
 assert.equal(v.chart.maxDeviationMil,1.709661)
 assert.equal(v.chart.spreadMil,123.798533)
 const [partial,whole]=v.chart.groups
 assert.equal(whole.group,'A/2')
 assert.equal(whole.items.every(t=>!t.retained),true)
 assert.deepEqual(partial.items.filter(t=>!t.retained).map(t=>t.net),['M_DATA_A6'])
})
test('two different 16-wire inputs have eleven common nets and different reference groups',()=>{
 const partial=sample.scattered.find(t=>t.key==='mix16')
 assert.deepEqual(partial.parts,[2,3,8,3])
 const [v]=partial.variants
 assert.deepEqual(v.drc,[1096,1122,1064,1064])
 assert.deepEqual(v.ratlines,[16,0,0,0])
 assert.equal(v.unchanged,144)
 assert.equal(v.chart.maxDeviationMil,4.449221)
 const other=sample.cases.find(s=>s.count===16).variants[0]
 const active=x=>x.chart.groups.flatMap(g=>g.items.filter(t=>!t.retained).map(t=>t.net))
 assert.deepEqual(active(v).filter(n=>active(other).includes(n)),[16,17,18,19,20,21,22,23,28,29,30].map(i=>'M_DATA_A'+i))
 assert.notEqual(v.source,other.source)
 assert.ok(v.chart.groups.every(g=>g.peers===4)&&other.chart.groups.every(g=>g.peers===6))
})
test('reject inconsistent captures before offering the offline viewer',()=>{
 const mutations=[
  ['-a3-blocked',r=>r.metrics.detour.reduced.fixed[0].segments=8],
  ['-a3456-blocked',r=>r.metrics.detour.reduced.ignored.reverse()],
  ['-split2-blocked',r=>r.metrics.detour.reduced.excessMil=4.795456],
  ['-pair23-blocked',r=>r.metrics.detour.reduced.ignored.pop()],
  ['-pair03',r=>r.metrics.hash='a'.repeat(64)],
  ['-pair03',r=>r.paths[1].dest='DIMMA1.333'],
  ['-pair13',r=>r.metrics.partial.retained[0].net='M_DATA_A1'],
  ['-pair13',r=>r.metrics.timing.peers[1].offsetMil+=.5],
  ['-pair13',r=>r.metrics.timing.peers[2].group='A/2'],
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
  ['-split12',r=>r.metrics.partial.byGroup[1].routed.pop()],
  ['-mix9',r=>r.metrics.partial.byGroup[1].routed.pop()],
  ['-mix9',r=>r.metrics.partial.retained[0].net='M_DATA_A23'],
  ['-mix9',r=>r.metrics.groups[1].nets.reverse()],
  ['-mix9',r=>r.metrics.groups[1].spreadMil+=.01],
  ['-split12',r=>r.metrics.partial.retained[0].net='M_DATA_A6'],
  ['-split12',r=>r.metrics.partial.retained[0].lengthMil+=200],
  ['-split12',r=>r.metrics.boundaries[0].gapMil=0],
  ['-split12',r=>r.metrics.groups.at(-1).timing.peers[0].group='A/0'],
  ['-split12',r=>r.metrics.drc[3]++],
  ['-split12',r=>r.metrics.hash='0'.repeat(64)],
  ['-split2-blocked',r=>r.metrics.detour.byGroup[1].routed[0]='M_DATA_A23'],
  ['-split2-blocked',r=>r.metrics.detour.byGroup[0].group='A/1'],
  ['-split2-blocked',r=>r.metrics.detour.probes.push({net:'M_DATA_A22'})],
  ['-split2-blocked',r=>r.metrics.detour.bound.excessMil=4.795456],
  ['-split2-blocked',r=>r.metrics.candidate=true],
  ['-split2-blocked',r=>r.metrics.detour.window=[0,0,1,1]],
  ['-split2-blocked',r=>r.request={}],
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
  for(const name of ['examples/memory-review.html','examples/memory-review.mjs','examples/inner-series.mjs','examples/inner-vertices.mjs','examples/scattered-samples.mjs',
  'skills/routemind/scripts/inner-scattered.mjs',
  'skills/routemind/scripts/inner-detour.mjs','skills/routemind/scripts/inner-detour.html','skills/routemind/scripts/inner-bound.mjs',
  'skills/routemind/scripts/inner-length.mjs','skills/routemind/scripts/inner-length-view.mjs',
  'skills/routemind/scripts/inner-length-panel.html'])assert.ok(included(name))
 const launch=readFileSync(new URL('../windows.mjs',import.meta.url),'utf8')
 assert.match(launch,/'demo','memory\.html'/)
})
test('the console rechecks every published exercise without the CAD host and rejects unknown options',()=>{
 const run=arg=>spawnSync(process.execPath,[fileURLToPath(new URL('../examples/memory-review.mjs',import.meta.url)),arg],
  {windowsHide:true,encoding:'utf8'})
 const r=run('--check')
 assert.equal(r.status,0,r.stderr)
 assert.equal((r.stdout.match(/^PASS /gm)||[]).length,memoryCount)
 assert.match(r.stdout,/PASS split28-manual 28 条，最大偏差 4\.693882 mil/)
 assert.match(r.stdout,/PASS split12 12 条，最大偏差 1\.411126 mil/)
 assert.equal((r.stdout.match(/无候选/g)||[]).length,5)
 assert.match(r.stdout,/PASS split2-blocked M_DATA_A3 .*至少超出 1\.994159 mil/)
 assert.match(r.stdout,/超过上限 8\.556234 mil，无候选/)
 assert.equal((r.stdout.match(/至少超出 4\.795456 mil/g)||[]).length,4)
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
test('one click separates the largest new deviation from the longest and shortest original tracks',()=>{
 const seen=[],{chart,get}=view((...args)=>seen.push(args))
 const trial=structuredClone(sample.scattered.find(t=>t.key==='split28').variants[0].chart)
 const original=structuredClone(trial)
 chart.load(trial)
 get('lengthWorst').onclick()
 assert.match(get('lengthDetail').textContent,/M_DATA_A13.*-4\.693882/)
 get('lengthLocate').onclick()
 get('lengthLimit').value='2';get('lengthLimit').onchange()
 get('lengthWidest').onclick()
 const widest=trial.groups.find(g=>g.spreadMil===trial.spreadMil)
 assert.equal(widest.longest,'M_DATA_A31')
 assert.equal(get('lengthLongest')['aria-pressed'],'true')
 assert.match(get('lengthLongest').textContent,/A31.*保留/)
 assert.match(get('lengthDetail').textContent,/M_DATA_A31.*保留线/)
 get('lengthLocate').onclick()
 get('lengthShortest').onclick()
 assert.equal(get('lengthLongest')['aria-pressed'],'false')
 assert.equal(get('lengthShortest')['aria-pressed'],'true')
 get('lengthLocate').onclick()
 assert.deepEqual(seen,[['A/1','M_DATA_A13',false],['A/3','M_DATA_A31',true],['A/3',widest.shortest,false]])
 assert.equal(get('lengthLimit').value,'2')
 assert.deepEqual(trial,original)
 chart.load(sample.scattered.find(t=>t.key==='split12').variants[0].chart)
 get('lengthWidest').onclick()
 assert.match(get('lengthLongest').textContent,/A10.*保留/)
 assert.match(get('lengthShortest').textContent,/A12.*保留/)
 get('lengthShortest').onclick()
 get('lengthLocate').onclick()
 assert.deepEqual(seen.at(-1),['A/1','M_DATA_A12',true])
})

test('the cross-group panel jumps through outliers and can locate an untouched net without changing a request',()=>{
 const seen=[],{chart,get}=view((...args)=>seen.push(args))
 const data=structuredClone(sample.cases.at(-1).variants[0].chart)
 const items=data.groups.flatMap(g=>g.items)
 const retained=items[0]
 retained.retained=true
 retained.deltaMil=100
 const before=structuredClone(data)
 chart.load(data)
 const rows=get('lengthMap').children
 assert.equal(rows.length,4)
 assert.ok(rows.every(row=>row.children.length===9))
 const limit=get('lengthLimit'),next=get('lengthNext')
 assert.equal(next.hidden,true)
 limit.value='0.5';limit.onchange()
 assert.equal(next.hidden,false)
 const ranked=items.filter(t=>!t.retained&&Math.abs(t.deltaMil)>.5)
  .toSorted((a,b)=>Math.abs(b.deltaMil)-Math.abs(a.deltaMil))
 assert.ok(ranked.length>=2)
 const allCells=rows.flatMap(row=>row.children.slice(1))
 assert.equal(allCells.filter(b=>b.className==='over').length,ranked.length)
 assert.equal(allCells[0].className,'kept')
 allCells[0].onclick()
 get('lengthLocate').onclick()
 assert.deepEqual(seen.pop(),['A/0',retained.net,true])
 for(const t of ranked.concat(ranked[0])){
  next.onclick()
  const group=data.groups.find(g=>g.items.includes(t))
  assert.equal(allCells.find(b=>b['aria-pressed']==='true').dataset.net,t.net)
  get('lengthLocate').onclick()
  assert.deepEqual(seen.pop(),[group.group,t.net,false])
 }
 assert.deepEqual(before,data)
 chart.load(sample.cases[0].variants[0].chart)
 assert.equal(get('lengthOverview').hidden,true)
 assert.equal(get('lengthMap').children.length,0)
 assert.equal(get('lengthWorst').onclick,null)
 assert.equal(get('lengthWidest').onclick,null)
 const detail=get('lengthDetail').textContent
 chart.show('A/3','M_DATA_A0')
 chart.show('A/0','M_DATA_A25')
 assert.equal(get('lengthDetail').textContent,detail)
 next.onclick()
 assert.equal(seen.length,0)
})
