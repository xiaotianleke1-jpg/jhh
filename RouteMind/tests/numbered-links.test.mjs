import test from 'node:test'
import assert from 'node:assert/strict'
import {numberedPad,stripFill,contactPairs,contactPage,contactRequest,checkProbeGroups} from '../skills/routemind/scripts/numbered-links.mjs'
import {orderedPourStrokes} from '../skills/routemind/scripts/tie-plots.mjs'
import {samePolygon,outwardClearance,verifyPriorLinks} from '../skills/routemind/scripts/stitch-spacing.mjs'

const pad={groupId:0,netName:'',layerId:1,num:'1',centerX:-10,centerY:0,padAngle:90,hole:null,
 defaultPad:{padType:'RECT',width:5,height:17,radius:0},specialPad:[],padOffsetX:0,padOffsetY:0,
 relativeAngle:0,plated:false,padType:'NORMAL',topSolderExpansion:0,topPasteExpansion:0,bottomPasteExpansion:0,
 bottomSolderExpansion:0,locked:false,padLen:0,connectMode:null,spokeSpace:null,spokeWidth:null,spokeAngle:null}
test('zero expansion links retain the outer edges and never add a net to stencil or mask',()=>{
 const changed=numberedPad(pad)
 assert.equal(changed.centerX,-11)
 assert.deepEqual(changed.defaultPad,{...pad.defaultPad,height:15})
 assert.equal(changed.relativeAngle,0)
 assert.equal(changed.topSolderExpansion,0)
 assert.equal(numberedPad({...pad,centerX:0,num:'3',defaultPad:{...pad.defaultPad,height:5}}),undefined)
 for(const patch of [{topSolderExpansion:1},{locked:true},{relativeAngle:90},{num:''},{centerX:-9},{plated:true},{hole:{}},{num:'3'}])
  assert.throws(()=>numberedPad({...pad,...patch}))
 for(const h of [true,false])for(const layer of [1,5,7]){
  const fill=stripFill(4,10,layer,h,['N','P'])
  assert.deepEqual(fill.networkList,layer===1?['N','P']:[])
  assert.equal(fill.isBridgingCopper,layer===1)
  assert.deepEqual(fill.path[0].slice(0,2),h?[-3.5,7.5]:[1.5,2.5])
 }
 assert.throws(()=>stripFill(0,0,1,true,['GND','GND']))
})
const host=[['PL4','PH','CORE'],['PR8','TAP','ISEN4P_C']].map(([ref,j,k])=>({
 uid:'u'+ref,ref,fp:ref+'fp',pads:[{num:'1',net:j},{num:'2',net:k}]
}))
const nets={components:Object.fromEntries(host.map(c=>[c.uid,{props:{Designator:c.ref,Footprint:c.fp},
 pinInfoMap:Object.fromEntries(c.pads.map(p=>[p.num,p]))}]))}
const sheet={pages:[{parts:host}]}
const items=[{ref:'PR1',nets:['PH','TAP'],locked:true},{ref:'PR2',nets:['CORE','ISEN4N_C']}]
test('direct and series paths need complementary polarity and one proven inductor in two netlists',()=>{
 const [q]=contactPairs(host,nets,nets,sheet,items)
 assert.deepEqual([q.inductor,q.p.via,q.n.via],['PL4','PR8',null])
 const wrong=structuredClone(nets)
 wrong.components.uPR8.pinInfoMap['2'].net='ISEN7P_C'
 assert.throws(()=>contactPairs(host,nets,wrong,sheet,items))
 assert.throws(()=>contactPairs(host,nets,nets,{pages:[]},items))
 assert.throws(()=>contactPairs([...host,host[0]],nets,nets,sheet,items))
 assert.throws(()=>contactPairs(host,nets,nets,sheet,[items[0],{ref:'X',nets:['CORE','ISEN5N_C']}]))
 const p={items,fp:'id',sha256:'board',schematic:'sheet',pairs:[q],warning:'</script><script>'}
 const req=contactRequest(p)
 assert.deepEqual(req.lockedInstances,['PR1'])
 assert.equal(req.confirmed.length,2)
 const html=contactPage(p)
 assert.ok(!html.includes('</script><script>'))
 new Function(html.split('<script>')[1].split('</script>')[0])
})
test('probe labels need exact pin membership, allowing only repeated identical DIP records',()=>{
 const c=[...host,{ref:'PR1',pads:[{num:'1',net:'PH'},{num:'2',net:'TAP'}]}]
 const rows=[[1,'PL4_1',0,0,'T','DIP','NET_1'],[2,'PL4_1',0,0,'T','DIP','NET_1'],
  [3,'PR1_1',1,0,'T','SMD','NET_1'],[4,'PR1_2',2,0,'T','SMD','TAP'],
  [5,'PR8_1',3,0,'T','SMD','TAP'],[6,'PR1_3',4,0,'T','SMD','NET_2']]
 const check=(rows,after)=>checkProbeGroups(c,{pins:{rows}},[items[0]],after)
 check(rows)
 check(rows.slice(0,-1),true)
 assert.throws(()=>check(rows,true))
 assert.throws(()=>check(rows.slice(1,-1)))
 assert.throws(()=>check(rows.slice(2)))
 const bad=structuredClone(rows);bad[0][2]=1
 assert.throws(()=>check(bad))
 assert.throws(()=>check([...rows,[7,'X1_1',9,0,'T','SMD','TAP']]))
})
test('only complete dark independent strokes can change order, keeping widths and multiplicity',()=>{
 const a=['G01X0Y0D02*','C,0.254','G01X12Y34D01*'],b=['G01X50Y60D02*','C,0.15','G01X-1Y69D01*']
 const f=(x,y,last='G01X3Y3D02*')=>orderedPourStrokes(['G04 Copper Start*',...x,...y,'G04 Copper End*',last])
 assert.deepEqual(f(a,b),f(b,a))
 assert.notDeepEqual(f(a,b),f(a,a))
 assert.notDeepEqual(f(a,b),f([a[0],b[1],a[2]],b))
 assert.notDeepEqual(f(a,b,'G01X3Y3D01*'),f(b,a,'G01X3Y3D01*'))
 assert.notDeepEqual(f(a,b),f([b[0],a[1],a[2]],[a[0],b[1],b[2]]))
})
test('concave polygon matching allows cyclic order and reversal only. Single sided movement cannot enter a pad',()=>{
 const pts=[[0,0],[7,0],[7,7],[4,3],[0,7]]
 assert.ok(samePolygon([...pts,pts[0]],pts.toReversed()))
 assert.ok(samePolygon(pts,[...pts.slice(2),...pts.slice(0,2)]))
 assert.ok(!samePolygon(pts,pts.toSpliced(3,1)))
 assert.ok(!samePolygon(pts,pts.toSpliced(3,1,[4,3.01])))
 const p={vertices:pts,padding:0,kind:'PAD'},v={a:[10,0],b:[10,0],via:true,r:1}
 assert.deepEqual(outwardClearance(v,[13,0],p),{before:2,after:5})
 assert.equal(outwardClearance(v,[11,0],p),undefined)
 assert.equal(outwardClearance(v,[-10,0],p),undefined)
 assert.equal(outwardClearance({...v,a:[1,2],b:[1,2]},[13,0],p),undefined)
})
test('a subsequent via trial must preserve the exposed links, paste, mask and probe records',()=>{
 const panel=['%FSLAX45Y45*%','%MOMM*%','G04 PolygonModel Start*','G36*','G01X0Y0D02*','G01X0Y5D01*',
  'G01X5Y5D01*','G01X0Y0D01*','G37*','G04 Pad Start*','M02*'].join('\n')
 const orig={b:{rows:['{"type":"FILL"}||{"isBridgingCopper":true,"layerId":1}|']},layers:new Map([[1,panel]]),
  files:new Map([['FlyingProbeTesting.json','{}'],['Gerber_TopSolderMaskLayer.GTS',panel],['Gerber_TopPasteMaskLayer.GTP',panel]])}
 verifyPriorLinks(orig,structuredClone(orig))
 for(const name of orig.files.keys()){
  const bad=structuredClone(orig)
  bad.files.set(name,name.endsWith('json')?'[]':panel.replace('X5Y5','X6Y5'))
  assert.throws(()=>verifyPriorLinks(orig,bad))
 }
 const bad=structuredClone(orig)
 bad.layers.set(1,panel.replace('X5Y5','X3Y5'))
 assert.throws(()=>verifyPriorLinks(orig,bad))
})
