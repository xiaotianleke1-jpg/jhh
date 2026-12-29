import test from 'node:test'
import assert from 'node:assert/strict'
import {annularContact,viaTraceProof,roundedOutline} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {inside,regionLookup} from '../skills/routemind/scripts/pour-region.mjs'
import {fieldGroup,fieldLimit} from '../skills/routemind/scripts/via-field.mjs'
import {contactNets,lockTicket,chooseLocked,lockedPage} from '../skills/routemind/scripts/locked-options.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
const via={net:'GND',a:[0,0],r:8,value:{holeDiameter:8}}
const line={type:'LINE',id:'t',net:'GND',a:[0,0],b:[-20,0],r:2,layer:1}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])

test('fixed narrow trace must physically cross both annuli, with an independently bounded copper disk',()=>{
 const q=[2,3]
 assert.throws(()=>viaTraceProof(via,q,[line]),/宽线/)
 const tracks=viaTraceProof(via,q,[line],true)
 assert.equal(tracks.length,1)
 assert.ok(tracks[0].cover<0)
 const {radius,sites}=tracks[0].ring
 assert.equal(radius,1.85)
 assert.deepEqual(sites.map(s=>s.via),[[0,0],q])
 assert.deepEqual(sites[0].center,[-6,0])
 for(const {center,via:xy} of sites){
  assert.ok(dist(xy,center)-radius>=4.149&&dist(xy,center)+radius<=7.851)
  assert.ok(lineDistance(line.a,line.b,center,center)+radius<=line.r-.149)
 }
 assert.deepEqual(tracks,viaTraceProof({...via,a:q},via.a,[line],true))
})
test('tangency, a short stub, a thin ring and unrelated copper do not prove connection',()=>{
 for(const t of [{...line,r:1},{...line,b:[7.9,0]},{...line,b:[0,0]},{...line,net:'VCC'},{...line,layer:0},
  {...line,a:[4,0],b:[20,0]},{...line,type:'ARC'}])
  assert.throws(()=>annularContact(via,[0,0],t))
 assert.throws(()=>annularContact({...via,r:6},[0,0],line))
 assert.throws(()=>annularContact(via,[3.9,0],line))
 assert.throws(()=>viaTraceProof(via,[0,0],[line,{...line,id:'near',layer:2,a:[0,5],b:[20,5]}],true))
 assert.throws(()=>viaTraceProof(via,[0,0],[line,{...line,id:'other',net:'VCC'}],true))
})
test('fixed annular witnesses are invariant when a diagonal trace goes from old to new or back',()=>{
 for(let i=0;i<48;i++){
  const t=i*Math.PI/24,dx=Math.cos(t),dy=Math.sin(t)
  const c=[-8024.1234,-3251.75]
  const h={...via,a:c},l={...line,a:c,b:[c[0]+15*dx,c[1]+15*dy]},q=[c[0]-3*dy,c[1]+3*dx]
  const a=annularContact(h,q,l),reverse=annularContact({...h,a:q},c,l)
  assert.deepEqual(a,reverse)
  assert.ok(a.sites.every(s=>Math.abs(dist(s.via,s.center)-6)<.001))
 }
})
test('a wide trace still supplies legacy evidence even in annulus mode',()=>{
 const wide={...line,r:12}
 assert.deepEqual(viaTraceProof(via,[0,1],[wide],true),viaTraceProof(via,[0,1],[wide]))
})
test('indexed and exhaustive contour checks agree at row edges, concavities and long vertical edges',()=>{
 const path=Array.from({length:160},(_,i)=>[i-80,-65+i%3])
 path.push([80,-63],[80,69],[40,69],[40,-32],[19,-32],[19,69],[0,69],[0,0],[0,0],[-17,0],[-17,69],[-80,69],path[0])
 const r={bounds:[-80,-65,80,69],path}
 for(const margin of [0,.15,2]){
  const regular=regionLookup(margin),fallback=regionLookup(margin,.001)
  for(const x of [-80,-77,-17,0,2,10,19,25,32,40,70,80]){
   for(const y of [-65,-64,-32,0,32,64,69]){
    for(const delta of [-.15001,-.15,-.14999,0,.14999,.15,.15001]){
     const p=[x+delta,y+delta],expected=inside(r,p,margin)
     assert.equal(regular(r,p),expected)
     assert.equal(fallback(r,p),expected)
    }
   }
  }
 }
 assert.throws(()=>regionLookup(.15,0))
 assert.throws(()=>regionLookup(-1))
})
test('a straight edge of a rounded board uses the plotted mill path and excludes extra outlines',()=>{
 const path=['R',50,120,100,100,0,10]
 const plot=`G04 Scale: 100 percent, Rotated: No, Reflected: No*
%FSLAX45Y45*%
%MOMM*%
%ADD10C,0.0508*%
G75*
G54D10*
G01X0Y25400D02*
G01X0Y228600D01*
G02X25400Y254000I25400J0D01*
G01X228600Y254000D01*
G02X254000Y228600I0J-25400D01*
G01X254000Y25400D01*
G02X228600Y0I-25400J0D01*
G01X25400Y0D01*
G02X0Y25400I0J25400D01*
M02*`
 const clear=roundedOutline(path,2,[50,20],plot)
 assert.equal(clear([100,115]),3.999)
 assert.equal(clear([55,70]),3.999)
 assert.equal(clear([100,70]),48.999)
 assert.ok(clear([52,118])<0)
 assert.ok(clear([55,115])>1&&clear([55,115])<2)
 for(const other of [plot.replace('I25400','I25401'),plot.replace('G02','G03'),plot.replace('M02','G01X1Y2D01*\nM02'),plot.replace('0.0508','0.05')])
  assert.equal(roundedOutline(path,2,[50,20],other),undefined)
 assert.equal(roundedOutline(path,2,[50,21],plot),undefined)
})

function grid(cols,rows,pitch){
 const vias=Array.from({length:cols*rows},(_,i)=>({id:'e'+(i+1),a:[(i%cols)*pitch,Math.floor(i/cols)*pitch],
  via:true,r:8,net:'VCC',value:{locked:true,holeDiameter:8}}))
 const findings=vias.flatMap((v,i)=>vias.slice(0,i).filter(w=>dist(v.a,w.a)<19.8)
  .map(w=>({ids:[v.id,w.id],gap:dist(v.a,w.a)-8})))
 const plan={rule:{gap:11.8},findings},holes=vias.map(t=>({xy:t.a,length:8,diameter:8,slot:false}))
 const b={items:new Map(vias.map(v=>[v.id,v])),digest:sha('x'),nets:new Map([['VCC',{}]])}
 const s={vias,holes,b,origin:[0,0]},g={ids:vias.map(v=>v.id),count:findings.length,net:'VCC'}
 return {s,g,plan,b}
}
const proof=()=>({layers:[1,2],extra:[],tracks:[]})
test('a tight five-by-four array can expand while every drilled neighbour, including diagonals, is protected',()=>{
 const {s,g,plan}=grid(5,4,17)
 const trial=()=>fieldGroup(g,s,plan,proof,new Set(),[],true)
 const j=trial()
 assert.equal(j.digest,trial().digest)
 assert.ok(j.rings&&j.key.startsWith('contacts/'))
 assert.equal(j.pairs.length,31)
 assert.equal(j.remaining,0)
 const after=s.vias.map(v=>j.changes.find(t=>t.id===v.id)?.to??v.a)
 for(const [i,p] of after.entries()){
  assert.ok(dist(s.vias[i].a,p)<=fieldLimit(s.vias[i],true))
  for(const q of after.slice(i+1))assert.ok(dist(p,q)>=19.95)
 }
})
test('the extended grid sees outlying slots, prior moves and contact exclusions beyond 8 mil',()=>{
 const {s,g,plan}=grid(2,1,13)
 const guard=(v,p)=>{
  if(p[1]!==0||p[0]!==0&&p[0]!==-12)throw Error('locked range')
  return proof()
 }
 const trial=(extended=true,prior=[])=>fieldGroup(g,s,plan,guard,new Set(['e2']),prior,extended)
 assert.throws(()=>trial(false))
 assert.deepEqual(trial().changes.map(t=>t.to),[[-12,0]])
 assert.throws(()=>trial(true,[{to:[-31,0],hole:8}]))
 s.holes.push({xy:[-33,0],diameter:8,length:14,slot:true})
 assert.throws(()=>trial())
})
test('extended proposals require separate consent, bind the exact board nets and cannot downgrade to a normal request',()=>{
 const {s,b,g,plan}=grid(2,1,16)
 const inspect=(v,p)=>{
  if(p[1]||p[0]&&p[0]!==-12)throw Error('locked range')
  return {layers:[1],extra:[],tracks:[{id:'wire',ring:{radius:1,sites:[]}}]}
 }
 const j=fieldGroup(g,s,plan,inspect,new Set(['e2']),[],true)
 const o={field:true,rings:true,sha256:b.digest,sheets:'x',jobs:[j],blocked:[],nearby:[[]]}
 const req=lockTicket(o,[j.key])
 assert.ok(req.acceptLongMove&&req.acceptAnnular&&req.acceptContactReview&&req.acceptTraceReview)
 assert.deepEqual(contactNets(b,req,['D1','D2','VCC']),['D1','D2','VCC'])
 for(const k of ['acceptLongMove','acceptAnnular','acceptContactReview','acceptTraceReview','rings','field'])
  assert.throws(()=>chooseLocked('x',o,{...req,[k]:false}),/确认/)
 for(const edit of [{sha256:'other'},{reviewed:[{key:'contacts/e1/e1'}]},{reviewed:[{key:'contacts/e1/e3'}]},
  {reviewed:[{key:'field/e1/e2'}]},{reviewed:[...req.reviewed,...req.reviewed]},{acceptContactReview:false}])
  assert.throws(()=>contactNets(b,{...req,...edit}))
 assert.throws(()=>contactNets(b,req,Array.from({length:320},(_,i)=>String(i))))
 const html=lockedPage(o)
 new Function(html.split('<script>')[1].split('</script>')[0])
 assert.ok(html.includes('jhh-via-contacts.json')&&html.includes('data-witness'))
})
