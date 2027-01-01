import test from 'node:test'
import assert from 'node:assert/strict'
import {referenceIndex} from '../skills/routemind/scripts/reference-projection.mjs'
import {planeChoice,planeEvidence,verifiedWires,referencePage} from '../skills/routemind/scripts/reference-view.mjs'
import {copperArtwork,copperRegions} from '../skills/routemind/scripts/pour-region.mjs'
const box=(x,y,X,Y)=>({path:[[x,y],[X,y],[X,Y],[x,Y],[x,y]],bounds:[x,y,X,Y]})
const square=box(0,0,100,100)
const line=[[10,50],[90,50]],near=(x,y)=>assert.ok(Math.abs(x-y)<.000002,[x,y].join(' / '))
const hole={path:[[0,0],[100,0],[100,100],[0,100],[0,50],[40,50],[40,40],[60,40],[60,60],[40,60],[40,50],[0,50],[0,0]]}
test('backtracked slit to a cutout is not a return-plane break',()=>{
 const board=referenceIndex([hole])
 assert.equal(board.bridges,1)
 const q=board.trace(line,4)
 assert.equal(q.ranges.length,1)
 near(q.interiorMil,24.05)
 near(q.confirmedMil,55.95)
 assert.deepEqual(q.ranges[0].at,[50,50])
 const v=board.trace([[20,5],[20,96]],4)
 assert.deepEqual(v.ranges,[])
})
test('continuous check finds a sub-mil hole between arbitrary samples, also on a diagonal',()=>{
 const plane=referenceIndex([square],[{xy:[12.41,50],r:.031}])
 const a=plane.trace(line,0)
 near(a.interiorMil,.112)
 near(a.ranges[0].at[0],12.41)
 const q=referenceIndex([square],[{xy:[27,27],r:4}]).trace([[3,3],[27,27],[87,87]],2)
 assert.equal(q.ranges.length,1)
 near(q.interiorMil,10.05)
 assert.deepEqual(q.ranges[0].at,[27,27])
})
test('a wide trace may overhang a boundary even with uninterrupted centre coverage',()=>{
 const r=referenceIndex([square])
 const p=[[10,30],[45,30],[45,1],[70,1],[70,60]]
 near(r.trace(p,0).interiorMil,0)
 near(r.trace(p,4).interiorMil,27.05)
 const v=r.trace([[0,50],[100,50]],6)
 near(v.terminalMil,6.05)
 near(v.interiorMil,0)
 const off=r.trace([[201,30],[202,30]],0)
 assert.ok(off.ranges[0].whole)
 assert.equal(off.interiorMil,1)
})
test('overlap between positive lands and strokes is credited once, holes are subtracted last',()=>{
 const pads=[box(-5,-5,41,105),box(59,-5,105,105),box(58,-5,87,105)]
 const bridge={a:[40,50],b:[60,50],r:2}
 const r=referenceIndex(pads,[{xy:[50,50],r:1}],[bridge,bridge])
 near(r.trace(line,0).interiorMil,2.05)
 near(r.trace(line,4).interiorMil,21.05)
 const z=referenceIndex(pads,[],[{a:[38,38],b:[62,62],r:2}])
 near(z.trace(line,0).confirmedMil,80-17.05+2*1.975*Math.SQRT2)
})
test('projection is invariant under segment reversal, splitting, and rigid translations',()=>{
 const traces=[[[8,42],[92,42]],[[12,14],[83,85]],[[19,49],[19,15],[84,80]]]
 for(const t of traces){
  const index=referenceIndex([hole])
  const a=index.trace(t,2.6),b=index.trace(t.toReversed(),2.6)
  near(a.confirmedMil,b.confirmedMil);near(a.interiorMil,b.interiorMil)
  const move=([x,y])=>[x+500.12,y-630.34]
  const split=t.flatMap((p,i)=>i?[[(t[i-1][0]+p[0])/2,(t[i-1][1]+p[1])/2],p]:[p])
  const c=referenceIndex([{path:hole.path.map(move)}]).trace(split.map(move),2.6)
  near(a.confirmedMil,c.confirmedMil);near(a.terminalMil,c.terminalMil)
 }
})
test('reject malformed geometry and unsupported precision without claiming a clear result',()=>{
 for(const list of [[],[{path:[[1,1],[2,2],[0,2],[3,5]]}],[{path:[[0,0],[0,0],[0,0],[0,0]]}]])
  assert.throws(()=>referenceIndex(list))
 assert.throws(()=>referenceIndex([square],[],[],0))
 assert.throws(()=>referenceIndex([square],[{xy:[1,1],r:NaN}]))
 const g=referenceIndex([square])
 for(const p of [[[1,1]],[[0,0],[0,0]],[[NaN,1],[5,2]]])assert.throws(()=>g.trace(p,0))
 assert.throws(()=>g.trace(line,Infinity))
})
const wrap=rows=>['%FSLAX45Y45*%','%MOMM*%','G04 Scale: 100 percent, Rotated: No, Reflected: No*',
 '%ADD10C,0.2032*%','G75*','G04 Copper Start*',...rows,'G04 Copper End*','M02*'].join('\n')
test('read both interpolated round boundary exposure and positive areas using the PCB origin',()=>{
 const commands=['G54D10*','G01X0Y0D02*','G01X25400Y0D01*','G03X-25400Y0I-25400J0D01*',
  'G36*','G01X0Y0D02*','G01X25400Y0D01*','G01X25400Y25400D01*','G01X0Y0D01*','G37*']
 const v=copperArtwork(wrap(commands),[100,20])
 assert.deepEqual(v.regions,copperRegions(wrap(commands),[100,20]))
 assert.ok(v.strokes.length>10)
 near(v.strokes[0].r,4)
 assert.deepEqual(v.strokes[0].a,[100,20])
 assert.deepEqual(v.strokes.at(-1).b,[90,20])
 assert.throws(()=>copperArtwork(wrap(commands.slice(1))))
 assert.throws(()=>copperArtwork(wrap(commands).replace('G75*','%LPC*%')))
})
test('only adjacent internal layers and grounded region witnesses support a reference review',()=>{
 const order=[1,15,16,17,18,19,20,21,22,2]
 assert.deepEqual(planeChoice(order,22,21),{route:9,reference:8})
 for(const id of [20,22,2,1,13])assert.throws(()=>planeChoice(order,22,id))
 const good={net:'GND',a:[20,20]}
 assert.equal(planeEvidence([square],[good]).witnesses,1)
 for(const list of [[],[{...good,a:[0,0]}],[good,{...good,net:'VDD'}]])assert.throws(()=>planeEvidence([square],list))
})
test('verified plot traces are tied to the reopened layer, width, endpoints and unique IDs',()=>{
 const id='q',item={type:'LINE',a:line[0],b:line[1],layer:22,net:'DQ',r:2}
 const v={lines:1,jobs:[{net:'DQ',path:line,added:[id]}],widthMil:4,layer:22}
 const call=(q,data=v)=>verifiedWires({items:new Map([[id,{...item,...q}]])},data)
 call({})
 for(const k of [{type:'VIA'},{net:'CLK'},{layer:21},{r:2.1},{a:[0,0]}])assert.throws(()=>call(k))
 assert.throws(()=>call({},{...v,jobs:[...v.jobs,...v.jobs]}))
 assert.throws(()=>call({},{...v,lines:2}))
})
test('the local reference viewer does not inject filenames or net names as markup',()=>{
 const h=referencePage({name:'</script><img src="x">'})
 assert.ok(!h.includes('<img src'))
 assert.doesNotThrow(()=>new Function(h.split('<script>').at(-1).split('</script>')[0]))
})

import {guidePlane,originalTracks,verifyPlaneGuide,guideWidth,verifyWidth} from '../skills/routemind/scripts/reference-guide.mjs'
import {innerClearance,innerTicket,checkInnerTicket} from '../skills/routemind/scripts/inner-bank.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {length} from '../skills/routemind/scripts/bus-length.mjs'

function exercise(){
 const gerber=wrap(['G54D10*','G36*',...hole.path.map(([x,y],i)=>'G01X'+x*2540+'Y'+y*2540+(i?'D01*':'D02*')),'G37*'])
 const b={layers:new Map([[1,'TOP'],[2,'BOTTOM'],...[15,16,17,18].map(l=>[l,'SIGNAL'])]),lockedLayers:new Set(),arcs:[],
   shapes:[{net:'GND',a:[15,93],b:[15,93],r:3,via:true}],guards:[]}
 const s={b,layers:new Map([[17,gerber]]),origin:[0,0],holes:[],np:[]}
 const scope={db:b,box:[0,0,100,100],contacts:[],holes:[]}
 const tracks=[[[10,35],[35,35],[65,65],[90,65]],[[10,12],[90,12]]].map((path,i)=>({
  net:'D'+i,link:{at:path[0],path:[path[0]],pad:{center:path.at(-1)}},path}))
 const rules={layer:18,widthMil:4,targets:new Map(tracks.map(t=>[t.net,length(t.path)])),toleranceMil:5}
 return {s,scope,tracks,rules}
}
test('two signal layers share one plane without inventing coplanar collisions or losing width-only gaps',()=>{
 const {s,scope,tracks,rules}=exercise(),a=tracks[0]
 const path=[[10,35],[56,35],[86,65],[95,65]]
 const b={net:'D2',link:{at:path[0],path:[path[0]],pad:{center:path.at(-1)}},path}
 rules.targets.set(b.net,length(path))
 const all=[a,b],view={windows:new Map([[18,scope],[16,scope]]),assigned:new Map([['D2',16]])}
 const {tracks:out,reference:r}=guideWidth(all,rules,view,s,17,innerClearance)
 assert.deepEqual(r.layers.map(t=>[t.layer,t.changed]),[[18,1],[16,1]])
 assert.equal(r.before.center.interiorCount,1)
 assert.equal(r.before.full.interiorCount,2)
 assert.equal(r.after.full.interiorCount,0)
 assert.equal(r.after.full.lengthMil,r.before.full.lengthMil)
 assert.equal(r.changed,2)
 assert.deepEqual(originalTracks(out,r.steps,4,true),all)
 verifyWidth(r,out,rules,view,s,innerClearance)
 for(const mod of [v=>v.layer=16,v=>v.layers.reverse(),v=>v.steps.pop(),v=>v.steps[0].layer=16,
   v=>v.steps[0].net='D2',v=>v.before.full.affected=1,v=>v.layers[1].physical=5,v=>v.strategy='other']){
  const v=structuredClone(r);mod(v)
  assert.throws(()=>verifyWidth(v,out,rules,view,s,innerClearance))
 }
 const bad={windows:new Map([[18,scope],[15,scope]]),assigned:new Map([['D2',15]])}
 assert.throws(()=>guideWidth(all,rules,bad,s,17,innerClearance),/相邻/)
 assert.throws(()=>guideWidth(all,rules,view,s,15,innerClearance),/相邻/)
})
test('a physical copper cutout can be avoided without changing total length, endpoints, or the spacing floor',()=>{
 const {s,scope,tracks,rules}=exercise(),base=structuredClone(tracks)
 const out=guidePlane(tracks,rules,scope,s,17,innerClearance),v=out.reference
 assert.deepEqual(base,tracks)
 assert.equal(v.changed,1)
 assert.equal(v.before.center.interiorCount,1)
 assert.equal(v.after.center.interiorCount,0)
 assert.equal(v.before.full.lengthMil,v.after.full.lengthMil)
 assert.deepEqual(originalTracks(out.tracks,v.steps,4),base)
 verifyPlaneGuide(v,out.tracks,rules,scope,s,innerClearance)
 const report={group:'A/0',source:'a'.repeat(64),hash:'b'.repeat(64),reference:v}
 const ticket=innerTicket(report)
 assert.deepEqual(ticket.reviewedPlane,{layer:17,changed:1,candidate:report.hash})
 checkInnerTicket(ticket,report)
 for(const change of [{layer:15},{changed:3},{candidate:'c'.repeat(64)}])
  assert.throws(()=>checkInnerTicket({...ticket,reviewedPlane:{...ticket.reviewedPlane,...change}},report))
 for(const alter of [a=>a.steps[0].index++,a=>a.steps[0].original[0][1]+=1,a=>a.changed++,a=>a.before.full.interiorMil=0,a=>a.layer=15]){
  const bad=structuredClone(v)
  alter(bad)
  assert.throws(()=>verifyPlaneGuide(bad,out.tracks,rules,scope,s,innerClearance))
 }
 const changed=structuredClone(s)
 changed.layers.set(17,changed.layers.get(17).replaceAll('X101600Y','X99060Y'))
 assert.throws(()=>verifyPlaneGuide(v,out.tracks,rules,scope,changed,innerClearance))
})
test('do not publish an optional move against mixed signal copper or when no trace benefits',()=>{
 const {s,scope,tracks,rules}=exercise()
 const changed=structuredClone(s)
 changed.b.shapes.push({layer:17,net:'D7',a:[10,2],b:[80,2],r:1})
 assert.throws(()=>guidePlane(tracks,rules,scope,changed,17,innerClearance),/混有信号/)
 assert.throws(()=>guidePlane(tracks.slice(1),rules,scope,s,17,innerClearance),/没有改善/)
 for(const flags of [{request:{}},{repour:true},{referenceLayer:2},{referenceLayer:21.5}]){
  assert.throws(()=>runAgent('unused',{referenceLayer:17,...flags}),/reference-layer/)
 }
})
