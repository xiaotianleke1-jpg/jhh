import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {checked,view,accept,summary} from '../examples/ten-return.mjs'
import {chain,checkTracks} from '../skills/routemind/scripts/return-audit.mjs'
import {shifts,protectsClearance,improve} from '../skills/routemind/scripts/ddr-shift.mjs'
import {length} from '../skills/routemind/scripts/ddr-ten.mjs'
import {referenceIndex} from '../skills/routemind/scripts/reference-projection.mjs'

const report=checked()
test('D10P measured comparisons retain every length, reference and pair',()=>{
 const {base,mid,end,log}=report
 assert.equal(new Set(log.map(t=>t.net)).size,10)
 assert.equal(log.length,11)
 assert.deepEqual([base,mid,end].map(t=>t.summary.interior),[95.472424,92.271574,91.383719])
 assert.equal(summary(base.traces.filter(t=>t.layer===3)).interior,19.615889)
 assert.equal(summary(end.traces.filter(t=>t.layer===3)).interior,18.850807)
 assert.deepEqual(end.proof.baseline,{clearance:444,size:254,errors:698})
 assert.equal(end.summary.gaps,43)
 assert.equal(report.drills.length,254)
 for(const r of end.traces)assert.ok(report.contours[end.layers[r.ref]].length>100)
})
test('a better reference score cannot hide default DRC, length, pair or endpoint regressions',()=>{
 for(const corrupt of [
  t=>t.proof.baseline.clearance+=2,t=>t.proof.measures[2].mil+=1,t=>t.traces.pop(),
  t=>t.traces.find(t=>t.net==='DDR_CK').path[1][0]++,t=>t.traces[1].path[0][1]++,
  t=>t.summary.terminal+=10,t=>t.traces[1].ref++,t=>t.summary.gaps++,t=>t.proof.ratlines++
 ]){
  const end=structuredClone(report.end)
  corrupt(end)
  assert.throws(()=>accept(report.base,report.mid,end))
 }
 const corrupt=structuredClone(report)
 corrupt.drills.shift()
 assert.throws(()=>checked(corrupt))
})
test('shift several bends rigidly without changing length or touching either endpoint',()=>{
 const path=[[0,0],[50,0],[70,20],[70,40],[90,60],[140,60]]
 const moves=[...shifts(path)].filter(t=>t.i===0&&t.j===4)
 assert.equal(moves.length,90)
 for(const {moved} of moves){
  assert.ok(Math.abs(length(path)-length(moved))<1e-9)
  assert.deepEqual([path[0],path.at(-1)],[moved[0],moved.at(-1)])
 }
})
test('reject new track-via spacing failures even if the 5 mil experiment passes',()=>{
 const holes=[{a:[10,0],b:[10,0],r:8}],p=n=>[[0,n],[20,n]]
 assert.ok(protectsClearance(p(16),p(17),holes,5))
 assert.ok(!protectsClearance(p(17),p(16),holes,5))
 assert.ok(!protectsClearance(p(16),p(15.9),holes,5))
})
test('geometric search moves a bend away from a drill and honors a locked path',()=>{
 const path=[[0,0],[30,0],[60,30],[120,30]]
 const t={path,net:'Q',width:5,ref:2,layer:3}
 const area=referenceIndex([{path:[[-20,-20],[140,-20],[140,60],[-20,60],[-20,-20]]}],[{xy:[45,15],r:5}])
 const run=locked=>improve([{...t,locked}],[],{2:area})
 assert.equal(run(true).log.length,0)
 const {routes,log}=run(false)
 assert.ok(log.length)
 assert.equal(area.trace(routes[0].path,5).interiorMil,0)
 assert.ok(area.trace(path,5).interiorMil>0)
})
test('trace direction recovered from shuffled and reversed segments, skip branched, cyclic and disjoint nets',()=>{
 const a=[1,2],b=[2,2],c=[2,3],e=(a,b,r=2)=>({a,b,r})
 assert.deepEqual(chain([e(c,b),e(a,b)]),[a,b,c])
 for(const edges of [[e(a,b),e(b,c),e(c,a)],[e(a,b),e(b,c),e(b,[5,5])],[e(a,b),e(b,c,3)],[e(a,b),e(c,[4,5])]])assert.throws(()=>chain(edges))
})
test('verify signal Gerber widths, polarity and endpoints even if net names match',()=>{
 const raw=['G04 Scale: 100 percent, Rotated: No, Reflected: No*','%FSLAX45Y45*%','%MOMM*%','%ADD10C,0.127*%','G75*','G04 Track Start*','G54D10*','G01X0Y0D02*','G01X25400Y0D01*','G04 Track End*','M02*'].join('\n')
 const run=s=>checkTracks(s,[{a:[10,0],b:[0,0],r:2.5}])
 run(raw)
 for(const s of [raw.replace('25400','25401'),raw.replace('.127','.125'),raw.replace('G75*','%LPC*%'),raw.replace('G01','G02')])assert.throws(()=>run(s))
})
test('offline report changes versions, focuses a gap and escapes external net names',()=>{
 const stub=()=>({children:[],dataset:{},append(e){this.children.push(e)},replaceChildren(){this.children=[]},setAttribute(k,v){this[k]=v},classList:{toggle(){}}})
 const elements={},getElementById=id=>elements[id]??=stub()
 const run=v=>runInNewContext(view(v).split('<script>')[1].split('</script>')[0],{document:{getElementById,createElement:stub,createElementNS:stub}},{timeout:3000})
 run(report)
 assert.equal(elements.rows.children.length,43)
 elements.steps.children[0].onclick()
 assert.equal(elements.stats.children[0].children[0].textContent,'95.472')
 elements.rows.children[1].children[0].children[0].onclick()
 assert.ok(elements.detail.children.length>5)
 const end=structuredClone(report.end)
 end.skipped=[];end.traces=[{...end.traces[0],net:'</script>'}]
 const one={...report,base:null,end}
 assert.equal(view(one).split('</script>').length,2)
 run(one)
 assert.equal(elements.pick.value,'</script>')
})
