import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {route,render} from '../skills/routemind/scripts/ddr-ten.mjs'
import {groupStats,lane,tune} from '../skills/routemind/scripts/ddr-match.mjs'
import {power,completed} from '../skills/routemind/scripts/ddr-power.mjs'
import {nominal,plotKey} from '../skills/routemind/scripts/ddr-reference.mjs'
import {parseBoard,lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {audit} from '../skills/routemind/scripts/ddr-audit.mjs'
import {checked,view} from '../examples/ten-power.mjs'

const p=power(),b=tune(),initial=route()
const record=JSON.parse(readFileSync(new URL('../evidence/ten-power.json',import.meta.url)))
test('two independent 11-line targets, same 27 non-byte paths on B, native summary bound to design',()=>{
 const r=checked(record)
 for(const [plan,target] of [[b,[24,28]],[p,[24,28.8]]]){
  const groups=groupStats(plan.routes)
  assert.deepEqual(groups.map(t=>t.target),target)
  for(const g of groups)assert.ok(g.spread<1e-6)
 }
 assert.ok(groupStats(initial.routes).every(t=>t.spread>7.8))
 const fixed=a=>a.routes.filter(t=>lane(t.name)===-1).map(t=>[t.net,t.points,t.physical])
 assert.equal(fixed(b).length,27)
 assert.deepEqual(fixed(b),fixed(initial))
 assert.equal(audit(render(b).src).lines.length,710)
 assert.throws(()=>checked({...r,status:'PASS'}))
 const changed=structuredClone(r.result.measures)
 changed.find(t=>t.net==='DDR_D5').mil+=1
 assert.throws(()=>nominal(p,changed))
})
test('P power pin polarity, dimensions, unique direct connections and capacitor counts',()=>{
 assert.equal(p.devices.length,38)
 const [cpu,mem]=p.devices
 for(const [part,ball,net] of [[cpu,'E5','VDDS_DDR'],[cpu,'A1','GND'],[mem,'A1','VDDS_DDR'],
  [mem,'B1','GND'],[mem,'M8',''],[cpu,'J4',''],[cpu,'A5','']]){
  assert.equal(part.pads.find(t=>t.num===ball).net,net)
 }
 assert.equal(p.feeds.length,156)
 assert.equal(new Set([...p.feeds.map(t=>t.via),...p.routes.flatMap(t=>[t.from,t.to])].map(t=>t.join())).size,254)
 assert.equal(p.devices.flatMap(d=>d.pads).filter(t=>!t.net).length,238)
 for(const [owner,n,limit] of [['U1',20,10.16],['U2',12,3.81]]){
  const caps=p.devices.filter(d=>d.owner===owner)
  assert.equal(caps.filter(t=>t.uf===10).length,2)
  const hs=caps.filter(t=>t.uf===.1)
  assert.equal(hs.length,n)
  for(const t of hs)assert.ok(Math.max(t.toGround,t.toPower)<=limit)
  for(const t of caps)assert.deepEqual(t.pads.map(v=>v.net),['GND','VDDS_DDR'])
 }
})
test('P signal and feed geometry clears adjacent traces and through vias',()=>{
 const board=parseBoard(render(p).src)
 assert.equal(board.inventory.POUR,4)
 assert.equal(board.inventory.LINE,890)
 assert.equal(board.inventory.VIA,254)
 for(const [i,a] of board.shapes.entries())for(let j=0;j<i;j++){
  const z=board.shapes[j]
  if(a.net===z.net||!a.via&&!z.via&&a.layer!==z.layer)continue
  assert.ok(lineDistance(a.a,a.b,z.a,z.b)-a.r-z.r>=(Boolean(a.via)!==Boolean(z.via)?5:6))
 }
})
test('no stale fill or missing contours accepted',()=>{
 const raw=render(p).src
 assert.throws(()=>completed(p,raw,raw))
 assert.throws(()=>completed(p,render(b).src,raw))
})
test('artwork comparison strips only unused tools and timestamps',()=>{
 const a='%FSLAX45Y45*%\n%MOMM*%\n%ADD10C,0.100*%\n%ADD11C,0.400*%\nG54D10*\nG01X100Y200D03*'
 assert.equal(plotKey(a),plotKey(a.replace('0.400','0.401')))
 assert.notEqual(plotKey(a),plotKey(a.replace('0.100','0.101')))
 assert.notEqual(plotKey(a),plotKey(a.replace('X100','X110')))
 assert.throws(()=>plotKey(a+'\n%LPC*%'))
})
test('offline viewer changes versions, groups, reference layers and selects flagged span',()=>{
 class Element{
  constructor(){this.children=[]}
  add(t){this.children.push(t)}
  setAttribute(){}
  append(t){this.add(t)}
  replaceChildren(){this.children=[]}
 }
 const nodes={},getElementById=id=>nodes[id]??=new Element()
 const script=view(record).split('<script>')[1].split('</script>')[0]
 runInNewContext(script,{document:{getElementById,createElement:()=>new Element()},Option:Element},{timeout:2500})
 nodes.versions.children[1].onclick()
 nodes.modes.children[2].onclick()
 assert.match(nodes.detail.innerHTML,/11 条/)
 nodes.go.onclick()
 assert.equal(nodes.net.value,'DDR_WEn')
 assert.match(nodes.where.textContent,/L3.*L2/)
 assert.match(nodes.board.innerHTML,/#ffae42/)
 nodes.layers.children[7].onclick()
 assert.match(nodes.note.textContent,/孔位示意/)
 nodes.versions.children[0].onclick()
 assert.match(nodes.status.innerHTML,/424/)
})
