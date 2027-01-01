import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {pinout,route,render} from '../skills/routemind/scripts/ddr-ten.mjs'
import {audit,fault} from '../skills/routemind/scripts/ddr-audit.mjs'
import {checked,html} from '../examples/ten-ddr.mjs'
import {parseBoard} from '../skills/routemind/scripts/copper.mjs'
const plan=route(),source=render(plan).src
test('D10 dual BGA ball count, polarity, byte lanes and unused pads',()=>{
 const [cpu,mem]=plan.devices
 assert.deepEqual([cpu.pads.length,mem.pads.length],[324,96])
 for(const i of [0,1,2])assert.equal(new Set(pinout.map(p=>p[i])).size,49)
 for(const [a,b,c] of [['CK','D2','J7'],['CKn','D1','K7'],['DQS0','P1','F3'],['DQSn0','P2','G3'],['DQS1','L1','C7'],['DQSn1','L2','B7'],['D0','M3','E3'],['D15','M1','A3']]){
  assert.deepEqual(pinout.find(t=>t[0]===a),[a,b,c])
 }
 assert.equal(cpu.pads.find(t=>t.num==='D3').net,'')
 assert.deepEqual(mem.pads.find(t=>t.num==='A1').at,[31,51])
})
test('D10 blank and unrouted stages have no preexisting copper',()=>{
 const blank=render(plan,'blank').src
 assert.doesNotMatch(blank,/"type":"(?:LINE|COMPONENT|VIA|PAD)"/)
 const {pads,lines,vias}=audit(render(plan,'placed').src,true)
 assert.equal(pads.filter(p=>p.net).length,98)
 assert.equal(lines.length+vias.length,0)
})
test('D10 rule comparison preserves all copper and checks the published native readings',()=>{
 const control=render(plan,'routed','default').src
 const geo=s=>parseBoard(s).shapes.map(t=>[t.id,t.layer,t.net,t.a,t.b,t.r])
 assert.deepEqual(geo(source),geo(control))
 const report=checked(plan)
 assert.equal(report.routed.errors,0)
 assert.equal(report.default.errors,424)
 assert.deepEqual(report.routed.cam.layers,[98,0,68,0,49,44,0,42,0,47])
 assert.equal(report.fault.errors,7)
 assert.throws(()=>checked(plan,{...report,status:'PASS'}))
})
test('D10 independent connectivity and length audit rejects open, drill, layer and compensation defects',()=>{
 assert.throws(()=>audit(fault(source)))
 assert.throws(()=>audit(source.replace('"holeDiameter":8','"holeDiameter":6')))
 const wrong=structuredClone(plan)
 wrong.routes[0].physical=2
 assert.throws(()=>audit(render(wrong).src))
 assert.throws(()=>audit(render(route(false)).src),/偏差过大/)
})
test('D10 viewer filters copper, reserved layers, pair and blank board',()=>{
 class Element{
  constructor(){this.children=[]}
  add(t){this.children.push(t)}
  setAttribute(){}
  append(t){this.add(t)}
  replaceChildren(){this.children=[]}
 }
 const nodes={},getElementById=id=>nodes[id]??=new Element()
 const script=html(plan).split('<script>')[1].split('</script>')[0]
 runInNewContext(script,{document:{getElementById,createElement:()=>new Element()},Option:Element},{timeout:2000})
 const wires=()=>nodes.board.innerHTML.match(/<polyline/g)?.length??0
 assert.equal(wires(),147)
 nodes.layers.children[2].onclick()
 assert.equal(wires(),0)
 nodes.layers.children[10].onclick()
 assert.equal(wires(),10)
 nodes.fast.children[2].onclick()
 assert.match(nodes.detail.innerHTML,/DQS0/)
 assert.match(nodes.detail.innerHTML,/DQSn0/)
 nodes.stages.children[0].onclick()
 assert.equal(wires(),0)
 assert.doesNotMatch(nodes.board.innerHTML,/circle/)
})
