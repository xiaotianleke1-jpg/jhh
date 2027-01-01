import test from 'node:test'
import assert from 'node:assert/strict'
import {Script} from 'node:vm'
import {design,render,stack} from '../skills/routemind/scripts/kelvin-ten.mjs'
import {auditCopper,readPlot} from '../skills/routemind/scripts/kelvin-check.mjs'
import {parseBoard} from '../skills/routemind/scripts/copper.mjs'
import {padGeometry} from '../skills/routemind/scripts/features.mjs'
import {preview,probeTable,faultSource,checkPublished} from '../examples/ten-kelvin.mjs'
const plan=design()
const board=(p=plan)=>parseBoard(render(p).src)
test('K10 starts without signal objects, components or vias and routes four independent arms per strip',()=>{
 const blank=render(plan,'blank').src
 assert.doesNotMatch(blank,/"type":"(?:COMPONENT|VIA|LINE|PAD|PAD_NET)"/)
 const placed=parseBoard(render(plan,'placed').src)
 const a=auditCopper(placed,plan,true),z=auditCopper(board(),plan)
 assert.equal(a.pads.length,80)
 assert.deepEqual([a.vias.length,a.lines.length],[0,0])
 assert.deepEqual([z.vias.length,z.lines.length],[72,252])
 assert.equal(z.clearance,34)
 assert.deepEqual(z.pads,a.pads)
 assert.deepEqual(z.measures.map(t=>t.layer),stack.flatMap(n=>[n,n]))
 for(const [i,t] of z.measures.entries()){
  assert.equal(t.width,[8,16][i%2])
  assert.equal(t.length,2000)
  assert.equal(t.total,3274.558441)
 }
})
test('K10 regeneration changes geometry without input PCB data, preserves clearance at bounds',()=>{
 for(const options of [{length:1000,pitch:175,widths:[8,24]},{length:4000,pitch:260,widths:[13,18]}]){
  const p=design(options),z=auditCopper(board(p),p)
  assert.equal(z.measures[0].length,options.length)
  assert.ok(z.clearance>=8)
  assert.notEqual(board(p).digest,board().digest)
 }
 for(const bad of [{length:0},{length:Infinity},{pitch:169},{widths:[8,8]},{widths:[6,20]},{widths:[8,'10']}])
  assert.throws(()=>design(bad))
})
test('an open, graph corruption, altered drill, shared arm or wrong physical layer cannot pass',()=>{
 assert.throws(()=>auditCopper(parseBoard(faultSource(render(plan).src)),plan))
 for(const edit of [
  b=>b.shapes[0].layer=2,
  b=>b.shapes[1].b[0]--,
  b=>b.shapes.find(t=>t.via).value.holeDiameter=10,
  b=>b.shapes[2].b=b.shapes[4].a,
  b=>b.features.find(t=>t.kind==='PAD').net='K09_W16',
  b=>b.physical.find(t=>t.id===17).zIndex=1000,
  b=>b.shapes[9].r=11
 ]){
  const b=board();edit(b)
  assert.throws(()=>auditCopper(b,plan))
 }
})
test('only simple round hole-free top TEST lands use the new geometry path',()=>{
 const v={padType:'TEST',layerId:1,defaultPad:{padType:'ELLIPSE',width:56,height:56},hole:null,padOffsetX:0,padOffsetY:0}
 assert.equal(padGeometry(v,[0,0],0).r,28)
 for(const patch of [{padType:'MARKER'},{layerId:2},{hole:{holeType:'ROUND',width:4,height:4}},{padOffsetY:2},
  {defaultPad:{...v.defaultPad,width:60}},{unusedInnerLayers:[15]}])
  assert.throws(()=>padGeometry({...v,...patch},[0,0],0))
})
test('K10 Gerber decoding checks the metric scale and rejects unsupported operations',()=>{
 const art='%FSLAX45Y45*%\n%MOMM*%\n%ADD10C,0.3048*%\nG54D10*\nG01X0Y0D02*\nG01X2540Y-5080D01*\nG01X2540Y-5080D03*\nM02*'
 assert.deepEqual(readPlot(art),{flashes:[[1,-2,12]],lines:[[12,[0,0],[1,-2]]]})
 for(const [key,repl] of [['MOMM','MOIN'],['45Y45','46Y46'],['G54D10','G54D11'],['G01','G02'],['M02*',''],['M02*','%LPC*%\nM02*']]){
  assert.throws(()=>readPlot(art.replace(key,repl)))
 }
})
test('K10 released measurements match generated boards and the interactive review is offline',()=>{
 const v=checkPublished()
 assert.equal(v.routed.artwork.layers.length,10)
 assert.equal(v.routed.artwork.pasteOpenings,80)
 assert.equal(v.negative.broken,'K10_W16')
 assert.equal(v.negative.thin,'K04_W08')
 for(const edit of [o=>o.negative.errors--,o=>o.placed.ratlines--,o=>o.routed.board=o.blank,o=>o.routed.artwork.layers[1].tracks=0]){
  const x=structuredClone(v);edit(x);assert.throws(()=>checkPublished(x))
 }
 const html=preview()
 assert.doesNotMatch(html,/https?:\/\/|file:\/\/|[A-Z]:[\\/]|fetch\(|XMLHttpRequest|\{\{DATA\}\}/i)
 new Script(html.split('<script>')[1].split('</script>')[0])
 const csv=probeTable().trim().split('\r\n')
 assert.equal(csv.length,21)
 assert.equal(csv.at(-1),'K10_W16,10,16,50.8,TP39.1,TP39.2,TP40.1,TP40.2')
})
