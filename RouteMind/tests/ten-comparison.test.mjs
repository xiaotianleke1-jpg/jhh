import test from 'node:test'
import assert from 'node:assert/strict'
import {Script} from 'node:vm'
import {readFileSync} from 'node:fs'
import {validateComparison,comparisonPage,compareReading,readMeasurement} from '../examples/ten-comparison.mjs'
import {pairTargets} from '../examples/ten-joint.mjs'
const sample=()=>JSON.parse(readFileSync(new URL('../evidence/ten-comparison.json',import.meta.url),'utf8'))
test('independent readback of all 384 lengths, layer splits, physical clearance and projection tradeoff',()=>{
 const v=sample(),s=validateComparison(v)
 assert.deepEqual(s.map(t=>t.gap),[4,4.05,4.05])
 assert.deepEqual(s.map(t=>t.max.name),['B56','B56','A26'])
 assert.deepEqual(s.map(t=>t.rows[101].layer),[20,22,22])
 assert.equal(s.flatMap(t=>t.rows).length,384)
 assert.ok(s[2].plane.full.interiorMil>s[1].plane.full.interiorMil)
 for(const r of v.series)assert.deepEqual(compareReading(r),{mode:r.summary.mode,exact:true})
 const page=comparisonPage()
 assert.match(page,/HOLD/)
 assert.doesNotMatch(page,/https?:\/\/|file:\/\/|[CD]:[\\/]|fetch\(|XMLHttpRequest|\{\{DATA\}\}|\.epcb2|\.eprj3|<script [^>]*src=/i)
 new Script(page.split('<script>')[1].split('</script>')[0])
})
test('do not mistake scalar agreement after independent saves for equal files',()=>{
 const r=sample().series[2]
 r.summary.final='f'.repeat(64)
 assert.deepEqual(compareReading(r),{mode:'fine',exact:false})
 r.groups[0].lengths[1]-=.000001
 assert.throws(()=>compareReading(r))
})
test('layer, per-net, endpoint count, DRC, gap and plane coverage inconsistencies are rejected',()=>{
 for(const edit of [
  x=>x.groups[0].targetMil++,x=>x.groups[0].lengths.pop(),x=>x.groups[0].lengths[0]+=.002,
  x=>x.groups[12].layers[5]=20,x=>x.groups[0].segments[0]--,x=>x.plane.full.confirmedMil++,
  x=>x.plane.routes.reverse(),x=>x.summary.plots.pop(),x=>x.summary.drc[3]--,
  x=>x.summary.status='OK',x=>x.summary.banks[1].gaps.betweenMil=4,x=>x.summary.banks[0].spreadMil=0
 ]){
  const r=sample().series[2];edit(r)
  assert.throws(()=>readMeasurement(r,'fine'))
 }
 for(const edit of [x=>x.auto.decision.capacity++,x=>x.auto.decision.net='M_DATA_B38',
  x=>x.auto.hash=x.series[1].summary.hash,x=>x.series[1].summary.source='0'.repeat(64),x=>x.series.reverse()]){
  const v=sample();edit(v)
  assert.throws(()=>validateComparison(v))
 }
})
test('automatic template keeps the B37 bank intact and omits the measured slot and exit order',()=>{
 const v=sample(),source=v.auto.source
 const l=pairTargets(source,'auto').channels[1]
 const fine=pairTargets(source,'fine').channels[1]
 assert.equal(l.precisionMil,.001)
 assert.equal(l.corridors.autoSlot,true)
 assert.deepEqual(l.corridors.slots,[])
 const alt=c=>c.corridors.steps.filter(t=>t.kind==='alternate').flatMap(t=>t.nets)
 assert.deepEqual(alt(l),['M_DATA_B14'])
 assert.ok(alt(fine).includes(v.auto.decision.net))
 assert.deepEqual(fine.entries,l.entries)
 assert.throws(()=>pairTargets(source,'other'))
})
