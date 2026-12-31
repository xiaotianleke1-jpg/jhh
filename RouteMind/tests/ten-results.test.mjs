import test from 'node:test'
import assert from 'node:assert/strict'
import {Script} from 'node:vm'
import {validateResults,tenEvidence,resultsPage,compareMetrics,compareRecording} from '../examples/ten-results.mjs'

test('ten layer snapshots include both upgraded projects and the original native stack',()=>{
 const sample=tenEvidence(),{jlc,hdi}=sample
 const page=resultsPage(sample)
 assert.equal(hdi.after.layers.length,10)
 assert.equal(jlc.guided.lengths.flatMap(t=>t.deltas).length,64)
 assert.deepEqual(jlc.guided.lengths,jlc.channel.lengths)
 assert.equal(jlc.guided.projection.after.center.interiorCount,78)
 assert.equal(jlc.guided.projection.after.full.interiorCount,216)
 assert.match(page,/HOLD/)
 assert.match(page,/1 mil = 0.0254 mm/)
 assert.doesNotMatch(page,/file:\/\/|https?:\/\/|[CD]:[\\/]|fetch\(|XMLHttpRequest|\/\*DATA\*\/|\.epcb2|\.eprj3|<script [^>]*src=/i)
 new Script(page.split('<script>')[1].split('</script>')[0])
})
test('reject missing layers, unsafe claims and contradictory length, via or coverage records',()=>{
 const reference=tenEvidence()
 for(const change of [
  s=>s.jlc.matrix.byLayer.splice(2,1),s=>s.jlc.matrix.warnings.pop(),
  s=>s.jlc.memory.unchanged--,s=>s.jlc.median.plots[3].added++,s=>s.jlc.guided.risk.locked=false,
  s=>s.jlc.channel.lengths[1].deltas[3]=5.1,s=>s.jlc.channel.lengths[4].deltas.reverse(),
  s=>s.jlc.guided.lengths[3].targetMil--,s=>s.jlc.memory.ratlines.fill(0),s=>s.jlc.guided.status='OK',
  s=>s.jlc.guided.gaps.betweenMil-=.01,s=>s.jlc.guided.projection.after.center.interiorMil=0,
  s=>s.jlc.guided.projection.before.full.terminalMil=0,s=>s.jlc.guided.projection.after.full.affected=64,
  s=>s.jlc.guided.projection.after.center.confirmedMil++,
  s=>s.hdi.after.layers.pop(),s=>s.hdi.stages.reopened.parity++,
  s=>s.hdi.before.spans['micro F.Cu In1.Cu']--,s=>s.hdi.planar.rows[3].deltaMm=.04,
  s=>s.hdi.plots.plots[5].viaPads++,s=>s.hdi.planar.rows[1].net='</script>',
  s=>s.jlc.channel.unknown='extra'
 ]){
  const v=structuredClone(reference)
  change(v)
  assert.throws(()=>validateResults(v),String(change))
 }
})
test('distinguish independent runs from the same exact capture without ignoring measured changes',()=>{
 const {guided}=tenEvidence().jlc
 assert.equal(compareMetrics(guided,structuredClone(guided)),true)
 assert.equal(compareMetrics({...guided,hash:'a'.repeat(64)},guided),false)
 assert.throws(()=>compareMetrics({...guided,tracks:5},guided))
 assert.throws(()=>compareRecording('unknown','not-a-directory'),/需要模式/)
})
