import test from 'node:test'
import assert from 'node:assert/strict'
import {deletedParent,markerSites,sheetEvidence} from '../skills/routemind/scripts/marker-source.mjs'
import {markerPage,markerTicket} from '../skills/routemind/scripts/marker.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {offsetSlot} from '../skills/routemind/scripts/slot-evidence.mjs'
const rect=(a,b,c,d)=>({h:{type:'RECT'},v:{dotX1:a,dotY1:b,dotX2:c,dotY2:d}})
const drawing=[rect(0,0,1400,350),rect(0,1200,1400,900)]
test('plated slot compares the offset bore separately from the copper centre on every layer',()=>{
 const v={padType:'NORMAL',padAngle:0,layerId:12,plated:true,padOffsetX:.004,padOffsetY:-.003,relativeAngle:90,
  defaultPad:{padType:'OVAL',width:43,height:75},hole:{holeType:'SLOT',width:51,height:24},centerX:10,centerY:5}
 const p={id:'J.1',layer:12,plated:true,pad:['OVAL',43,75],hole:['SLOT',24,51],angle:90,
  x:95,y:110,dx:.004,dy:-.003,holeAngle:90}
 const hole={xy:[95.003,110.004],angle:0,slot:true,diameter:24,length:51}
 const exposure={xy:[95,110],shape:'O',width:75,height:43}
 const layers=new Map([1,2,15,16].map(n=>[n,[exposure]]))
 const verify=(h=hole,l=layers)=>offsetSlot(v,p,{x:100,y:100,angle:90},[0,0],[0,0],[h],l)
 assert.equal(verify().exposures,4)
 for(const x of [{xy:[95,110]},{angle:90},{slot:false},{length:49}])assert.throws(()=>verify({...hole,...x}))
 assert.throws(()=>verify(hole,new Map(layers).set(15,[{...exposure,xy:hole.xy}])))
 assert.throws(()=>verify(hole,new Map(layers).set(16,[exposure,exposure])))
 v.padOffsetX=p.dx=12
 assert.throws(()=>verify(),/完全包含/)
})
const part=(x,y)=>({h:{type:'COMPONENT'},v:{x,y}})
test('empty-space search keeps clearance from blocks, part centres, labels and lines',()=>{
 const {sites}=markerSites(drawing)
 assert.ok(sites.length>1&&sites.every(([x,y])=>y>435&&y<822))
 const [x,y]=sites[0]
 for(const obstacle of [part(x,y),{h:{type:'TEXT'},v:{x:x+140,y,value:'marker label'}},
  {h:{type:'LINE'},v:{startX:x-15,startY:0,endX:x-15,endY:1000}}]){
  const r=markerSites([...drawing,obstacle])
  assert.ok(!r.sites.some(([a,b])=>a===x&&b===y))
 }
})
test('placement fails for unknown drawing objects, coordinate systems or no actual space',()=>{
 assert.throws(()=>markerSites([drawing[0]]),/空位/)
 assert.throws(()=>markerSites([...drawing,{h:{type:'IMAGE'},v:{}}]),/未知/)
 assert.throws(()=>markerSites([...drawing,{h:{type:'CANVAS'},v:{yAxisDirection:'down'}}]),/方向/)
 assert.throws(()=>markerSites([rect(0,0,100000,100000)]),/范围/)
})
test('only a single older cache under a later deleted POUR is eligible',()=>{
 const p={field:'id[1]',value:'original'},parent={h:{type:'POUR',id:p.value,ticket:13},v:null}
 const t={h:{type:'POURED',id:'["POURED","original"]',ticket:12},v:{pourFill:[]}}
 const verify=rows=>deletedParent({rows},t,p)
 assert.doesNotThrow(()=>verify([parent,t]))
 for(const rows of [[t],[parent,t,t],[parent,parent,t],[{...parent,v:{}},t],
  [{...parent,h:{...parent.h,ticket:11}},t]]){
  assert.throws(()=>verify(rows))
 }
 assert.throws(()=>deletedParent({rows:[parent,t]},t,{...p,field:'id[2]'}))
})
const report={ref:'QR1',source:'source',sheets:'sheet',proof:'evidence',sites:[[1,2],[6,7]],site:[1,2]}
test('requests are restricted to verified coordinates and a separately acknowledged copy',()=>{
 assert.deepEqual(markerTicket(report,[6,7]).site,[6,7])
 assert.throws(()=>markerTicket(report,[2,1]),/位置/)
 const request=markerTicket(report)
 for(const key of ['copyOnly','confirmMarker','confirmBOM','confirmFormat'])
  assert.throws(()=>runAgent('missing',{request:{...request,[key]:false}}),/单独确认/)
 for(const key of ['repour','routeBlank','trial','draft','spaceStitches','connectOnly'])
  assert.throws(()=>runAgent('missing',{request,[key]:true}),/单独确认/)
})
test('format capture must match the actual project, sheet and text',()=>{
 const text='row\nrow',sch={pages:[{name:'P',uuid:'id'}],files:[{name:'P',text}]}
 const sheet={hash:sha(text),pageUuid:'id',project:'p',format:{
  input:{bytes:7,records:2},summary:{error:0,warning:0,info:0},docs:[{uuid:'id',docType:'SCH_PAGE'}],problems:[]}}
 const run=(x={})=>sheetEvidence(sch,{sheet:{...sheet,...x},pair:{value:{project:'p'}}})
 assert.equal(run().file.text,text)
 for(const patch of [{hash:'x'},{pageUuid:'x'},{project:'stale'},{format:{...sheet.format,problems:[{severity:'warning'}]}}]){
  assert.throws(()=>run(patch))
 }
})
test('embedded marker data is escaped and contains a separate bill of materials acknowledgement',()=>{
 const html=markerPage({report:{...report,name:'</script><script>bad()'},ticket:markerTicket(report)})
 assert.equal(html.split('</script>').length,2)
 assert.match(html,/id="bom"/)
 assert.match(html,/id="format"/)
 assert.doesNotThrow(()=>new Function(html.split('<script>')[1].split('</script>')[0]))
})
