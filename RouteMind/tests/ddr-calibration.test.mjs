import assert from 'node:assert/strict'
import test from 'node:test'
import {runInNewContext} from 'node:vm'
import {parseBoard} from '../skills/routemind/scripts/copper.mjs'
import {render,pairs} from '../skills/routemind/scripts/ddr-ten.mjs'
import {previous,ground} from '../skills/routemind/scripts/ddr-calibration.mjs'
import {checkBalls,ballTable} from '../skills/routemind/scripts/ddr-balls.mjs'
import {checked as reference} from '../examples/ten-return.mjs'
import {checked,checks,make,view} from '../examples/ten-calibration.mjs'

const old=previous(reference()),g=ground(reference()),q=make()
const layout=p=>parseBoard(render(p).src)
const inspect=p=>checkBalls(layout(p))
test('independent top views identify all 420 balls and the five NC pins',()=>{
 const map=ballTable()
 assert.equal(map.filter(t=>t.ref==='U1').length,324)
 assert.deepEqual(map.filter(t=>t.kind==='nc').map(t=>t.ball),['J1','J9','L1','L9','M7'])
 for(const [id,value] of Object.entries({'U2.H1':'VREFDQ','U2.J2':'VSS','U2.L8':'ZQ','U2.M8':'VREFCA','U1.J3':'DDR_VTP','U1.J4':'DDR_VREF'}))
  assert.equal(map.find(t=>t.label===id).name,value)
})
test('legacy D10P-R fails the H1/J2 check despite a clean experimental DRC',()=>{
 const v=inspect(old)
 assert.equal(reference().end.proof.errors,0)
 assert.deepEqual(v.rows.filter(t=>t.state==='conflict').map(t=>t.label),['U2.H1'])
 assert.equal(v.rows.find(t=>t.label==='U2.J2').state,'missing')
 assert.throws(()=>checks(layout(old)))
})
test('ground repair preserves open count and does not silently ground a reference',()=>{
 const v=inspect(g)
 assert.equal(v.unassigned,238)
 assert.ok(!v.states.conflict)
 assert.deepEqual(v.rows.filter(t=>t.state==='missing').map(t=>t.label),['U1.J3','U1.J4','U2.H1','U2.L8','U2.M8'])
 assert.deepEqual(g.feeds.find(t=>t.ref==='U2'&&t.pin==='J2').via,[30,38])
 assert.ok(!g.feeds.some(t=>t.ref==='U2'&&t.pin==='H1'))
})
test('calibration nodes terminate independently, all reference pins are still on hold',()=>{
 const v=checks(layout(q))
 assert.deepEqual(v.rows.filter(t=>t.state==='missing').map(t=>t.label),['U1.J4','U2.H1','U2.M8'])
 assert.equal(v.unassigned,236)
 assert.deepEqual(q.devices.slice(-2).map(t=>t.ohms),[49.9,240])
 for(const t of q.routes.filter(t=>pairs.flat().includes(t.name)))
  assert.deepEqual(t.points,old.routes.find(r=>r.net===t.net).points)
})
test('reject power swap, NC bridge, reference short, disconnected resistor and duplicate ball',()=>{
 for(const [label,wrong] of [['U2.H1','GND'],['U2.J2',''],['U2.J1','DDR_VREF'],['R1.2',''],['R2.1','DDR_VTP'],['U2.B1','VDDS_DDR'],['U2.B7','DDR_DQS1']]){
  const b=layout(q);b.features.find(t=>t.label===label).net=wrong
  assert.throws(()=>checks(b),label)
 }
 const b=layout(q)
 b.features.find(t=>t.label==='U2.J2').label='U2.H1'
 assert.throws(()=>checkBalls(b))
})
test('native measurements retain DDR lengths and disclose default-rule failures',()=>{
 const v=checked()
 assert.equal(v.errors+v.ratlines,0)
 assert.equal(v.baseline.errors,716)
 assert.equal(v.reference.nets,49)
 assert.equal(v.reference.gaps,47)
 for(const m of reference().end.proof.measures)
  assert.ok(Math.abs(v.measures.find(t=>t.net===m.net).mil-m.mil)<.00001)
 v.baseline.errors=0
 assert.throws(()=>checked(v))
})
test('ball viewer shows the same pin before and after, with correct counts',()=>{
 const elements={},stub=()=>({children:[],style:{},setAttribute(k,v){this[k]=v},append(v){this.children.push(v)},replaceChildren(){this.children=[]}})
 const getElementById=id=>elements[id]??=stub()
 runInNewContext(view().split('<script>')[1].split('</script>')[0],{document:{getElementById,createElement:stub}},{timeout:3000})
 assert.equal(elements.list.children.length,3)
 elements.before.onclick()
 assert.match(elements.card.children[2].textContent,/GND/)
 assert.equal(elements.list.children.length,6)
 elements.fixed.onclick()
 assert.equal(elements.list.children.length,5)
 assert.match(elements.proof.textContent,/697/)
 elements.after.onclick()
 assert.match(elements.card.children[2].textContent,/未分配/)
 elements.U1.onclick()
 assert.equal(elements.map.children.length,19*19)
 elements.filter.value='nc';elements.filter.onchange()
 assert.equal(elements.list.children.length,5)
})
