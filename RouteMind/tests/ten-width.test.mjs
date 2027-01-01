import test from 'node:test'
import assert from 'node:assert/strict'
import {Script} from 'node:vm'
import {comparison,comparisonPage,compareReading,validateWidth,widthEvidence,reviewCsv} from '../examples/ten-comparison.mjs'
import {pairTargets} from '../examples/ten-joint.mjs'

test('four reopened runs have shared targets and reproduce all 512 lengths and the 128-row shift ledger',()=>{
 const {series}=comparison()
 assert.deepEqual(series.map(t=>t.mode),['joint','margin','fine','width'])
 assert.equal(series.flatMap(t=>t.rows).length,512)
 const {peak,optimization:o,rows,plane,max}=series[3]
 assert.deepEqual([max.name,Math.abs(max.delta)],['A26',.000275])
 assert.equal(rows[peak].name,'B1')
 assert.deepEqual(o.routes[peak].full,[538.945559,307.469122])
 assert.deepEqual([o.before.full.interiorCount,plane.full.interiorCount],[755,638])
 assert.deepEqual([o.before.full.affected,plane.full.affected],[120,120])
 assert.equal(plane.full.largest.net,'M_DATA_B14')
 assert.deepEqual(compareReading(widthEvidence()),{mode:'width',exact:true})
 const same=widthEvidence()
 same.summary.final='b'.repeat(64)
 assert.deepEqual(compareReading(same),{mode:'width',exact:false})
 same.groups[0].lengths[0]+=.000001
 assert.throws(()=>compareReading(same))
})

test('reject omitted movements, a bad interval, unrelated terminal changes and substitutions',()=>{
 for(const edit of [
  v=>v.optimization.routes.pop(),
  v=>v.optimization.routes[0].slides++,
  v=>v.optimization.routes[65].spans[0].pop(),
  v=>v.optimization.routes[65].spans[1][0]=0,
  v=>v.optimization.routes[65].full[1]+=10,
  v=>v.optimization.terminals[0].to++,
  v=>v.optimization.terminals[0].net='M_DATA_A1',
  v=>v.optimization.before.full.interiorCount--,
  v=>v.plane.full.largest.net='M_DATA_A1',
  v=>v.summary.status='PASS',
  v=>v.summary.banks.reverse(),
  v=>v.groups[12].layers[5]=20
 ]){
  const v=widthEvidence();edit(v)
  assert.throws(()=>validateWidth(v))
 }
})

test('automatic width request leaves the actual bottleneck choice open but binds the common plane policy',()=>{
 const v=widthEvidence(),source=v.summary.source
 const auto=pairTargets(source,'width-auto'),pinned=pairTargets(source,'width')
 for(const [i,channel] of auto.channels.entries()){
  assert.equal(channel.referencePolicy,'full-width')
  assert.equal(channel.precisionMil,.001)
  assert.deepEqual(channel.entries,pinned.channels[i].entries)
 }
 assert.equal(auto.channels[1].corridors.autoSlot,true)
 assert.deepEqual(auto.channels[1].corridors.slots,[])
 assert.equal(pinned.channels[1].corridors.autoSlot,undefined)
})

test('spreadsheet is ordered by longest remaining full-width interval, covers both channels and stays local',()=>{
 const {series}=comparison(),csv=reviewCsv(series)
 const lines=csv.trim().split('\r\n').slice(1).map(t=>t.split(','))
 assert.equal(csv.charCodeAt(0),0xfeff)
 assert.equal(lines.length,128)
 assert.equal(new Set(lines.map(t=>t[0])).size,128)
 assert.deepEqual([lines[0][0],+lines[0][11]],['M_DATA_B14',111.204992])
 assert.equal(lines.reduce((n,t)=>n+(+t[9]),0),638)
 for(const [i,row] of lines.entries()){
  assert.equal(row.length,13)
  assert.equal(row[12],'HOLD')
  if(i)assert.ok(+row[11]<=+lines[i-1][11])
 }
 const page=comparisonPage()
 assert.ok(page.includes(JSON.stringify(csv)))
 assert.doesNotMatch(page,/https?:\/\/|\.epcb2|\.eprj3|[A-Z]:[\\/]|fetch\(|XMLHttpRequest/i)
 new Script(page.split('<script>')[1].split('</script>')[0])
})
