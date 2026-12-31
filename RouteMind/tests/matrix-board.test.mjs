import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {coveredLine,hiddenStub,completeRats,fullTicket,fullPage,matrixLayers} from '../skills/routemind/scripts/matrix-board.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'

const track=(x,y,extra={})=>({net:'N',layer:1,r:3,a:[x,x],b:[y,y],value:{locked:false},...extra})
test('physical order governs rail candidates and every poured inner layer stays reserved',()=>{
 const stack={order:[1,15,16,17,18,19,20,21,22,2]}
 const line=(type,v)=>JSON.stringify({type})+'||'+JSON.stringify(v)+'|'
 const pour=layerId=>line('POUR',{layerId,netName:'GND'})
 const b={rows:[line('DOCHEAD',{docType:'FOOTPRINT'}),pour(22),line('DOCHEAD',{docType:'PCB'}),
    ...[1,2,15,16,18,18,21].map(pour)],inventory:{POUR:7},nets:new Map([['GND',1]])}
 const layers=matrixLayers(b,stack)
 assert.deepEqual(layers.channels,[17,19,20,22])
 assert.deepEqual(layers.reserved,[15,16,18,21])
 assert.equal(matrixLayers(b),undefined)
 assert.throws(()=>matrixLayers({...b,nets:new Map()},stack),/网络/)
 assert.throws(()=>matrixLayers({...b,inventory:{POUR:8}},stack),/铺铜/)
 assert.throws(()=>matrixLayers({...b,rows:b.rows.concat(pour(23))},stack),/层号/)
 assert.throws(()=>matrixLayers({...b,inventory:{POUR:11},rows:b.rows.concat(layers.channels.map(pour))},stack),/通道/)
})
test('matrix rails may be split at a junction but cannot change net, width or layer',()=>{
 const base=track(0,120),left=track(50,0),right=track(50,120)
 assert.ok(coveredLine(base,[right,track(10,60,{layer:2}),left]))
 for(const alt of [{layer:2},{net:'ALT'},{r:4},{a:[51,51]},{a:[49,49]},{b:[120,119]},{via:true}]){
  assert.equal(coveredLine(base,[left,{...right,...alt}]),false)
 }
 assert.throws(()=>coveredLine(track(0,0),[left]),/引导线/)
})
test('sub-mil cleanup excludes exposed ends, vias, unmapped, rounded or unrelated copper',()=>{
 const p={kind:'PAD',componentId:'U12',mapped:true,net:'N',layer:1,r:0,left:0,right:14,low:0,high:15,
  vertices:[[0,0],[14,0],[14,15],[0,15]]}
 const t=track(6,6.05)
 assert.equal(hiddenStub(t,[p]),p)
 for(const alt of [{net:'M'},{layer:2},{componentId:''},{mapped:false},{r:1},{vertices:[...p.vertices.slice(0,3),[6,10]]}]){
  assert.equal(hiddenStub(t,[{...p,...alt}]),undefined)
 }
 for(const q of [track(2.97,3.01),track(3,3.02),track(5,5.11),{...t,value:{locked:true}},{...t,via:true}]){
  assert.equal(hiddenStub(q,[p]),undefined)
 }
})
const r={source:'a',sheets:'b',proof:'c',nets:['A','USB_DM','USB_DP','/regex/','N*','?'],
 groups:[{net:'A',options:[{mode:'auto'},{mode:'negative'}]}]}
test('approval specifies only a known alternative and ordered explicit priorities',()=>{
 const row={net:'A',mode:'negative'},ticket=fullTicket(r,[row],['USB_DM','USB_DP'])
 assert.equal(ticket.confirmPlacement,true)
 for(const a of [[row,row],[{...row,mode:'auto'}],[{...row,net:'X'}],[{...row,x:100}]])assert.throws(()=>fullTicket(r,a))
 for(const p of [['USB_DP','USB_DM'],['A','A'],['none'],['/regex/'],['N*'],['?']])assert.throws(()=>fullTicket(r,[],p))
 for(const opts of [{trial:true},{draft:true},{routeBlank:true},{spaceStitches:true},{constraints:{}}])assert.throws(()=>runAgent('',{...opts,request:ticket}),/单独确认/)
 for(const k of ['copyOnly','confirmPlacement','reviewPower'])assert.throws(()=>runAgent('',{request:{...ticket,[k]:false}}),/单独确认/)
})
test('ratline count alone cannot establish that every pad belongs to one tree',()=>{
 const pads=Array.from({length:4},(_,x)=>({x,y:0,id:String(x),net:'N'}))
 const rows=pads.map(p=>({objs:[p.id],errorType:'Connection Error',errorObjType:'SMD Pad',net:p.net}))
 const edge=(x,y)=>({startId:String(x),endId:String(y),start:{x,y:0},end:{x:y,y:0},primitiveId:x+'-'+y,length:Math.abs(x-y),locked:false,net:'N'})
 const rats=[edge(0,1),edge(1,2),edge(2,3)]
 completeRats({pads,rows,rats},['N'])
 assert.throws(()=>completeRats({pads,rows,rats:[...rats.slice(0,2),edge(2,0)]},['N']),/拓扑/)
 assert.throws(()=>completeRats({pads,rows:[...rows,rows[0]],rats},['N']),/重复/)
 assert.throws(()=>completeRats({pads,rows,rats:rats.slice(1)},['N']),/数量/)
 rats[0].length+=1
 assert.throws(()=>completeRats({pads,rows,rats},['N']),/拓扑/)
})
test('matrix preview remains a single script for arbitrary text and rejects a mismatched verified view',()=>{
 const report={...r,nets:['</script><script>alert(1)</script>','$&']},ticket=fullTicket(r)
 const html=fullPage({report,ticket})
 assert.equal(html.split('</script>').length,2)
 assert.ok(!html.includes('/*DATA*/')&&html.includes('$&'))
 assert.throws(()=>fullPage({report,ticket},{hash:'invalid'},'different board'),/复检图/)
})
test('native job keeps all selected nets including array feeds and detects changes to the priority list',async()=>{
 const source=readFileSync(new URL('../skills/routemind/scripts/native-blank-job.js.txt',import.meta.url),'utf8')
 const run=new (async()=>{}).constructor('eda','__CLI__','globalThis',source)
 const stamp={},tab={documentType:3,tabId:'t',uuid:'b',parentProjectUuid:'p'}
 const primitive=id=>({getState_PrimitiveId:()=>id,getState_Net:()=>'A'})
 let id='a',saved=0,config
 const eda={pcb_Document:{
  startAutoRouting:async v=>{config=v;return {jobId:'job'}},
  getAutoJobStatus:async()=>({jobId:'job',state:'completed',partial:false}),
  save:async()=>{saved++;return true}},
  dmt_SelectControl:{getCurrentDocumentInfo:async()=>tab},
  pcb_PrimitiveLine:{getAll:async()=>[primitive(id)]},
  pcb_PrimitiveVia:{getAll:async()=>[primitive('b')]}}
 const call=o=>run(eda,{args:{tab:'t',project:'p',uuid:'b',confirmCopy:true,action:'start',nets:['A','B'],priority:['B'],
  skip:[],matrix:{lines:1,vias:1},...o}},stamp)
 await assert.rejects(call({matrix:{lines:2,vias:1}}),/数量/)
 await call({})
 assert.deepEqual(config.engineConfig.classes.map(c=>c.nets),[['B'],['A']])
 const save={action:'save',jobId:'job'}
 await assert.rejects(call({...save,priority:['A']}),/范围/)
 await assert.rejects(call({...save,matrix:undefined}),/类型/)
 assert.equal(saved,0)
 id='split'
 assert.equal((await call(save)).changedIDs,1)
 assert.equal(saved,1)
 await assert.rejects(call(save),/范围/)
})
