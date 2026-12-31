import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sexpr,readKiCad,layerAudit,digest} from '../solver/kicad-stack.mjs'
import {nativeGaps,solveKiCad,serializeKiCad,boardRules} from '../solver/kicad-gaps.mjs'
import {tuneKiCad} from '../solver/kicad-tune.mjs'
import {verifyDrills,verifyPlot,confirmRefill} from '../solver/kicad-cam.mjs'
import {search,checkPath} from '../solver/route-window.mjs'
import {damageTau} from '../examples/kicad-exercise.mjs'
import {solvePass,tunePass} from '../examples/ten-hdi.mjs'

const names=['F.Cu',...Array.from({length:8},(_,i)=>'In'+(i+1)+'.Cu'),'B.Cu']
const layers=names.map((n,i)=>'('+(i===0?0:i===9?2:i*2+2)+' "'+n+'" signal)').join(' ')
const stack=names.map((n,i)=>' (layer "'+n+'" (type copper) (thickness 0.018))'+
 (i===9?'':' (layer "core '+i+'" (type core) (thickness 0.15))')).join('')
const line=(id,a,b,net='N',l='In8.Cu')=>'(segment (start '+a+') (end '+b+') (width 0.1) (layer '+l+') (net '+net+') (uuid '+id+'))'
const edge=(a,b)=>'(gr_line (start '+a+') (end '+b+') (layer Edge.Cuts))'
const main='(kicad_pcb (generator_version "10.0") (layers '+layers+') (setup (stackup '+stack+')) '+
 edge('0 0','12 0')+edge('12 0','12 10')+edge('12 10','0 10')+edge('0 10','0 0')+
 line('a','1 4','2 4')+line('b','2 4','3 4')+line('c','9 4','10 4')+line('d','10 4','11 4')+
 '(via micro (at 6 4)(size 0.25)(drill 0.1)(layers F.Cu In1.Cu)(net OTHER)(uuid micro))'+
 '(via (at 6 5)(size 0.4)(drill 0.2)(layers F.Cu B.Cu)(net OTHER)(uuid full))'+
 '(zone (net GND) (layer In1.Cu)(polygon (pts (xy 0 0) (xy 5 5) (xy 9 9)))))'
const rules=JSON.stringify({board:{design_settings:{rules:{min_clearance:.1,min_hole_clearance:.1,
 min_copper_edge_clearance:.25,min_track_width:.1},drc_exclusions:[],
 rule_severities:{track_dangling:'warning',unconnected_items:'error'}}},net_settings:{classes:[{clearance:.12}]}})
const items=[{uuid:'b',pos:{x:3,y:4}},{uuid:'c',pos:{x:9,y:4}}]
const drc={coordinate_units:'mm',kicad_version:'10.0.9',ignored_checks:[],included_severities:['warning','error'],
 schematic_parity:[],violations:items.map(v=>({severity:'warning',type:'track_dangling',items:[v]})),
 unconnected_items:[{type:'unconnected_items',severity:'error',items}]}
const m=readKiCad(main)
test('ten physical KiCad layers, short blind vias and full-depth through holes',()=>{
 const a=layerAudit(m)
 assert.equal(a.layers.length,10)
 assert.deepEqual(a.layers.map(t=>t.viaBarrels),[2,2,1,1,1,1,1,1,1,1])
 assert.deepEqual(a.spans,{'micro F.Cu In1.Cu':1,'through F.Cu B.Cu':1})
 assert.equal(a.layers[8].segments,4)
 assert.equal(a.decision,'HOLD')
 for(const [before,after] of [['In6.Cu','In8.Cu'],['layers F.Cu In1.Cu','layers F.Cu In3.Cu'],
  ['layers F.Cu B.Cu','layers F.Cu In1.Cu'],['0.018','0'],['type core','type copper'],
  ['uuid c','uuid a'],['10.0','9.0'],['width 0.1','width -1'],['3 4','3 4 5']])
  assert.throws(()=>readKiCad(main.replace(before,after)),before)
 assert.throws(()=>damageTau(main,rules),/指定/)
})
test('KiCad token reader preserves quoted values, stops on malformed or unbounded input',()=>{
 assert.equal(sexpr('(test "a\\"(b)" ;note\n c)')[1],'a"(b)')
 for(const broken of ['(a','(b))','()','(a)(b)','(a "b)','a','('.repeat(100)+'a'+')'.repeat(100)])assert.throws(()=>sexpr(broken))
})
test('only two independently identified tips of an open net may be joined',()=>{
 const [gap]=nativeGaps(m,drc)
 assert.deepEqual([gap.a.at,gap.z.at],[[3,4],[9,4]])
 for(const alter of [
  {coordinate_units:'mil'},{kicad_version:'9.0'},{ignored_checks:['x']},{included_severities:['error']},
  {schematic_parity:[{}]},{schematic_parity:undefined},{violations:[]},
  {violations:[drc.violations[0],drc.violations[0]]},
  {unconnected_items:[{...drc.unconnected_items[0],items:[items[0],items[0]]}]},
  {unconnected_items:[{...drc.unconnected_items[0],items:[items[0],{uuid:'c',pos:{x:'9',y:4}}]}]}
 ])assert.throws(()=>nativeGaps(m,{...drc,...alter}))
 assert.throws(()=>nativeGaps(readKiCad(main.replace('(uuid c)','(locked yes)(uuid c)')),drc))
 assert.equal(boardRules(rules).gap,.12)
 assert.throws(()=>boardRules(rules.replace('"drc_exclusions":[]','"drc_exclusions":[1]')))
})
test('a stopped microvia on L2 does not block L9, moved through via does',()=>{
 const direct=solvePass(main,drc,rules)
 assert.deepEqual(direct.plan.routes[0].path,[[3,4],[9,4]])
 assert.equal(direct.output.added.length,1)
 const shifted=main.replace('at 6 5','at 6.5 4')
 const obstacle=solvePass(shifted,drc,rules)
 assert.ok(obstacle.output.added.length>=3)
 assert.equal(obstacle.plan.status,'HOLD')
 assert.equal(solveKiCad(readKiCad(shifted),drc,rules,{limit:1}).status,'incomplete')
 const other={...direct.plan,source:digest(shifted)}
 assert.throws(()=>serializeKiCad(shifted,drc,rules,other),/碰撞/)
 assert.throws(()=>serializeKiCad(shifted,drc,rules,direct.plan),/不一致/)
 assert.throws(()=>serializeKiCad(main,drc,rules+' ',direct.plan),/不一致/)
 assert.throws(()=>serializeKiCad(main,drc,rules,{...direct.plan,routes:[]}),/缺少/)
 assert.throws(()=>solvePass(main.replace('layer In1.Cu)(polygon','layer In1.Cu)(keepout)(polygon'),drc,rules))
})
test('length targeting receives scalars only and refuses stale rules, changes or impossible range',()=>{
 const pass=solvePass(main,drc,rules)
 const tuned=tunePass(main,drc,rules,pass,{N:10.4})
 assert.ok(Math.abs(tuned.plan.tuning.changes[0].deltaMm)<.002)
 assert.equal(pass.plan.routes[0].path.length,2)
 for(const goals of [{N:0},{N:9999},{N:'10'},{N:null},{N:10,other:4},null])
  assert.throws(()=>tuneKiCad(m,drc,rules,pass.plan,goals))
 assert.throws(()=>tuneKiCad(m,drc,rules+' ',pass.plan,{N:10}))
 const t=nativeGaps(m,drc)[0]
 const box=[[0,12],[0,10]]
 assert.throws(()=>checkPath(t,[[3,4],[7,4],[6,4],[9,4]],[],box))
 assert.throws(()=>search(t,[],box,{budget:Infinity}))
 assert.throws(()=>search(t,[],box,{step:0}))
})
test('only filled polygons and record order may change after native save',()=>{
 const filled=main.replace('(polygon','(filled_polygon (pts (xy 1 2)))(polygon')
 assert.ok(confirmRefill(main,filled))
 for(const [before,after] of [['at 6 4','at 5 4'],['net N','net Q'],['uuid b','uuid w'],['0.15','0.1']])
  assert.throws(()=>confirmRefill(main,filled.replace(before,after)))
 assert.throws(()=>confirmRefill(main,main))
})
const drill=(top,bottom,type,diameter,xy)=>['M48','; #@! TF.FileFunction,Plated,'+[top,bottom,type].join(','),
 'METRIC','; #@! TA.AperFunction,Plated,PTH,ViaDrill','T1C'+diameter,'%','G90','G05','T1',xy,'M30'].join('\n')
test('Excellon verification accounts for a half-micron rounding boundary but no missing or extra hole',()=>{
 const micro=drill(1,2,'Blind',.1,'X6Y-4'),full=drill(1,10,'PTH',.2,'X6Y-5')
 assert.equal(verifyDrills(m,[micro,full]).drills,2)
 const close=readKiCad(main.replace('at 6 4','at 6.0005 4'))
 assert.equal(verifyDrills(close,[micro,full]).maxAxisOffsetUm,.5)
 for(const input of [[micro],[full,full],[micro,full,full],[micro.replace('X6','X6.001'),full],
  [micro.replace('C0.1','C0.2'),full],[micro.replace('1,2','1,10'),full],[micro.replace('G90','G91'),full]])
  assert.throws(()=>verifyDrills(m,input))
})
test('Gerber X2 binds exposure to physical layer, net, size and coordinate',()=>{
 const src=['%TF.FileFunction,Copper,L9,Inr*%','%TF.FilePolarity,Positive*%','%FSLAX46Y46*%','%MOMM*%','%LPD*%',
  '%TA.AperFunction,ViaPad*%','%ADD10C,0.400000*%','%TD*%','D10*','%TO.N,OTHER*%','X6000000Y-5000000D03*',
  '%TA.AperFunction,Conductor*%','%ADD11C,0.100000*%','%TD*%','D11*','%TO.N,N*%',
  ...m.segments.flatMap(t=>['X'+t.a[0]+'000000Y-4000000D02*','X'+t.z[0]+'000000Y-4000000D01*']),'M02*'].join('\n')
 assert.deepEqual(verifyPlot(m,8,src),{layer:'In8.Cu',viaPads:1,tracks:4})
 for(const [a,b] of [['0.100000','0.120000'],['OTHER','N'],['L9','L8'],['6000000','6000001'],['%LPD','%LPC'],['M02*','']])
  assert.throws(()=>verifyPlot(m,8,src.replace(a,b)))
})
