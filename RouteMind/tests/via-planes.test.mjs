import test from 'node:test'
import assert from 'node:assert/strict'
import {viaRegions,fixedArtwork,viaStatic} from '../skills/routemind/scripts/via-planes.mjs'
import {copperRegions,copperArtwork} from '../skills/routemind/scripts/pour-region.mjs'
import {matchTracks} from '../skills/routemind/scripts/terminal-plots.mjs'

const plot=`G04 Layer: InnerLayer6*
G04 Scale: 100 percent, Rotated: No, Reflected: No*
G04 Copper Areas: 0*
%FSLAX45Y45*%
%MOMM*%
G75*
%ADD10C,0.1016*%
G04 Pad Start*
G54D10*
G01X0Y0D03*
G04 Pad End*
G04 Via Start*
G54D10*
G01X2540Y2540D03*
G04 Via End*
G04 Track Start*
G54D10*
G01X2540Y2540D02*
G01X25400Y25400D01*
G04 Track End*
M02*
`
const row=(type,v)=>JSON.stringify({type})+'||'+JSON.stringify(v)+'|'
function sample(text=plot){
 const b={layers:new Map([[20,'SIGNAL']]),layerUse:new Map([[20,true]]),
  arcs:[],rows:[row('DOCHEAD',{docType:'PCB'}),row('POUR',{layerId:21})],inventory:{POUR:1},
  shapes:[{layer:20,a:[11,0],b:[20,9],r:2}]}
 return {b,layers:new Map([[20,text]]),origin:[10,-1]}
}
test('allow only an independently matched pure track layer during hole checks',()=>{
 assert.deepEqual(viaRegions(sample(),20),[])
 assert.equal(fixedArtwork(sample(),20),'signal-only')
 assert.throws(()=>copperRegions(plot))
 assert.throws(()=>copperArtwork(plot))
})
test('do not infer missing copper from a missing, truncated, malformed, or inconsistent section',()=>{
 for(const [a,b] of [
  ['Copper Areas: 0','Copper Areas: 1'],['G04 Copper Areas: 0*',''],
  ['G04 Pad Start*','G04 Copper Start*\nG04 Pad Start*'],
  ['G04 Via End*','G04 Via End*\n%LPC*%'],['G04 Via Start*','G04 Via End*'],
  ['G04 Track End*','G04 Track End*\nG36*'],['G04 Pad Start*','G36*\nG04 Pad Start*'],
  ['InnerLayer6','InnerLayer8'],['0.1016','0.1216'],['25400Y25400','25399Y25000'],
  ['G04 Via End*','G04 Via End*\nG04 Via End*'],['G75*',''],['M02*','']
 ]){
  const s=sample(plot.replace(a,b))
  assert.throws(()=>viaRegions(s,20),a)
 }
})
test('a missing Track block needs a real filled plane and no PCB traces or arcs',()=>{
 const plane=plot.replace('Copper Areas: 0','Copper Areas: 1').replace('G04 Pad Start*',`G04 Copper Start*
G36*
G01X0Y0D02*
G01X2540Y0D01*
G01X2540Y2540D01*
G01X0Y0D01*
G37*
G04 Copper End*
G04 Pad Start*`).replace(/G04 Track Start[^]*?G04 Track End\*\n/,'')
 const s=sample(plane)
 assert.throws(()=>viaStatic(s,20))
 s.b.shapes=[]
 assert.equal(viaStatic(s,20)[1],null)
 s.b.arcs=[{layer:20}]
 assert.throws(()=>viaStatic(s,20))
 for(const bad of [plane.replace('G04 Via End*','G04 Via End*\nG01X0Y0D02*'),plane.replace('G04 Pad End*',''),
  plane.replace('G04 Copper Start*','G04 Track End*'),plane.replace('G04 Via Start*','%LPD*%\nG04 Via Start*')]){
  const q=sample(bad)
  q.b.shapes=[]
  assert.throws(()=>viaStatic(q,20))
 }
})
test('artwork alone cannot prove the absence of board primitives',()=>{
 for(const change of [
  b=>b.rows.push(row('FILL',{layerId:20})),b=>b.rows.push(row('POUR',{layerId:20})),
  b=>b.inventory.POUR++,b=>b.arcs.push({layer:20}),b=>b.layerUse.set(20,false),
  b=>b.layers.set(20,'PLANE'),b=>b.shapes.splice(0)
 ]){
  const s=sample()
  change(s.b)
  assert.throws(()=>viaRegions(s,20))
 }
})
test('the track index handles reversed, negative and boundary coordinates without hiding duplicates',()=>{
 const stroke={at:[-2540,0],to:[2540,0],tool:.1016,arc:null}
 const reversed={b:[-.9999,0],a:[.9998,-.0002],width:4}
 assert.equal(matchTracks([],[stroke],[reversed]),1)
 assert.equal(matchTracks([stroke],[stroke,stroke],[reversed]),1)
 assert.throws(()=>matchTracks([],[stroke,stroke],[reversed,reversed]))
 assert.throws(()=>matchTracks([],[stroke],[{...reversed,a:[.998,0]}]))
 const short={...stroke,at:[15,40],to:[26,43]}
 assert.equal(matchTracks([],[short],[{a:[15/2540,40/2540],b:[26/2540,43/2540],width:4}]),1)
})
test('many interleaved CAM strokes all require individual matches',()=>{
 const strokes=Array.from({length:8500},(_,i)=>({at:[i*40,-i*15],to:[i*40+17,-i*15],tool:.127,arc:null}))
 const expected=strokes.toReversed().map(({at,to})=>({a:to.map(n=>n/2540),b:at.map(n=>n/2540),width:5}))
 assert.equal(matchTracks([],strokes,expected),8500)
 const changed=strokes.slice()
 changed[2955]=changed[2956]
 assert.throws(()=>matchTracks([],changed,expected))
})
