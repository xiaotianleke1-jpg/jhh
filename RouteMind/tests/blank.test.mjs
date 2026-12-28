import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {board,line,via} from '../examples/fixtures.mjs'
import {parseBoard} from '../skills/routemind/scripts/copper.mjs'
import {selectBlank,adoptTracks,blankPage} from '../skills/routemind/scripts/blank.mjs'
import {collectArchive} from '../skills/routemind/scripts/terminal-capture.mjs'
const script=name=>new (async()=>{}).constructor('eda','__CLI__',
 readFileSync(new URL('../skills/routemind/scripts/'+name+'.js.txt',import.meta.url),'utf8'))
const target={uuid:'fixture',documentType:3,tabId:'tab',parentProjectUuid:'pid'}
const plan={jobs:[{net:'SIG'},{net:'B+'}],skipped:[{net:'GND'}],schematic:'sch',source:'board'}
const args={confirmCopy:true,project:'pid',tab:'tab',uuid:'fixture',nets:['SIG'],skip:['B+','$1N12']}
test('manual selection is bound to the source, schematic and eligible networks',()=>{
 const all=selectBlank(plan)
 assert.deepEqual(all.selected,['SIG','B+'])
 const single={...all,selected:['B+']}
 assert.deepEqual(selectBlank(plan,single),single)
 for(const bad of [{sha256:'old'},{schematic:'other'},{selected:[]},{selected:['GND']},{selected:['B+','B+']},{more:true}])
  assert.throws(()=>selectBlank(plan,{...single,...bad}))
 const html=blankPage({...plan,folder:'</script><script>alert(0)'})
 assert.equal(html.includes('</script><script>'),false)
 new Function(html.split('<script>')[1].split('</script>')[0])
})
test('only chosen copper records can move out of the independent engine project',()=>{
 const pad=(id,x)=>JSON.stringify({id,type:'PAD'})+'||'+JSON.stringify({num:id,centerX:x,centerY:0,layerId:1,
  netName:'SIG',defaultPad:{padType:'RECT',width:10,height:10}})+'|'
 const src=board([pad('a',0),pad('b',50)])
 const trace=line('new','SIG',0,0,50,0),hole=via('v','SIG',25,0)
 const saved=(...atoms)=>board([pad('b',400),pad('extra',500),...atoms])
 const out=adoptTracks(src,saved(trace,hole),['SIG'])
 assert.equal(out.replace(trace+'\r\n'+hole+'\r\n',''),src)
 const legacy=src.trimEnd().slice(0,-1),native=saved(trace).trimEnd().slice(0,-1)
 assert.equal(adoptTracks(legacy,native,['SIG']).replace(trace+'\r\n',''),legacy)
 assert.equal(parseBoard(out).shapes.length,2)
 for(const atom of [line('a','SIG',0,0,50,0),via('other','GND',0,0),line('z','SIG',0,0,0,0),
  line('k','SIG',0,0,50,0,{locked:true}),via('v','SIG',0,0,{holeDiameter:10})])
  assert.throws(()=>adoptTracks(src,saved(atom),['SIG']))
 assert.throws(()=>adoptTracks(out,saved(trace),['SIG']))
})
test('priority must be explicit, unambiguous and included in this exact job',async()=>{
 const request=selectBlank(plan)
 const priority=['SIG']
 assert.deepEqual(selectBlank(plan,{...request,priority}).priority,priority)
 for(const p of [['GND'],['SIG','SIG'],[],['*'],null,4,'SIG'])
  assert.throws(()=>selectBlank(plan,{...request,priority:p}))
 assert.throws(()=>selectBlank(plan,{...request,priority,selected:['B+']}))
 const job=script('native-blank-job')
 const eda={dmt_SelectControl:{getCurrentDocumentInfo:()=>target},
  pcb_PrimitiveLine:{getAllPrimitiveId:()=>[],getAll:()=>[{getState_Net:()=>'SIG'}]},
  pcb_PrimitiveVia:{getAll:()=>[]},
  pcb_Document:{startAutoRouting:p=>({...p,jobId:'priority'}),getAutoJobStatus:jobId=>({state:'completed',jobId}),save:()=>true}}
 const start={...args,action:'start',nets:['GND','SIG'],priority}
 const config=await job(eda,{args:start})
 assert.deepEqual(config.engineConfig.classes,[{name:'JHH_PRIORITY',nets:['SIG'],priority:20,viaCost:150},{name:'JHH_SELECTED',nets:['GND']}])
 const save={...start,action:'save',jobId:'priority'}
 await assert.rejects(job(eda,{args:{...save,priority:['GND']}}),/范围/)
 assert.equal((await job(eda,{args:save})).size,1)
 await assert.rejects(job(eda,{args:{...start,nets:['*'],priority:['*']}}),/优先/)
})
test('a job must be committed on the matching tab and every proposed net checked before save',async()=>{
 const job=script('native-blank-job')
 let calls=0,lines=[],vias=[],state='running',partial=false
 const eda={dmt_SelectControl:{getCurrentDocumentInfo:()=>target},
  pcb_PrimitiveLine:{getAllPrimitiveId:()=>lines.map((_,i)=>i),getAll:()=>lines},
  pcb_PrimitiveVia:{getAll:()=>vias},
  pcb_Document:{startAutoRouting:p=>{calls++;return {...p,jobId:'id'}},getAutoJobStatus:jobId=>({state,jobId,partial}),save:()=>{calls++;return true}}}
 const run=payload=>job(eda,{args:{...args,...payload}})
 const config=await run({action:'start'})
 assert.equal(config.optimization,2)
 assert.equal(config.existingPrimitiveMode,'keep')
 assert.deepEqual(config.engineConfig.skipNets,args.skip)
 const save={jobId:'id',action:'save'}
 await assert.rejects(run({...save,tab:'other'}))
 await assert.rejects(run(save))
 state='completed'
 await assert.rejects(run(save))
 lines=[{getState_Net:()=>'SIG'}]
 await assert.rejects(run({action:'start'}))
 partial=true;await assert.rejects(run(save));partial=false
 vias=[{getState_Net:()=>'GND',getState_PrimitiveId:()=>'extra'}];await assert.rejects(run(save),/未选/)
 await assert.rejects(run({...save,nets:['GND']}),/范围/)
 assert.equal(calls,1)
 vias=[]
 const result=await run(save)
 assert.equal(result.size,1)
 await assert.rejects(run(save),/范围/)
 assert.equal(calls,2)
})
test('empty native lines are accepted only when the source expressly predicts none',async()=>{
 const read=script('native-lines'),args={uuid:'fixture',full:true,check:[],source:'board'}
 const eda={dmt_SelectControl:{getCurrentDocumentInfo:()=>target},pcb_PrimitiveLine:{getAllPrimitiveId:()=>[],getAll:()=>[]}}
 await assert.rejects(read(eda,{args}))
 assert.deepEqual((await read(eda,{args:{...args,expectEmpty:true}})).shapes,[])
 eda.pcb_PrimitiveLine.getAll=()=>[{}]
 await assert.rejects(read(eda,{args:{...args,expectEmpty:true}}))
})
test('large manufacturing archive chunks are ordered, scoped and checksum-verified',async()=>{
 const invoke=script('native-cam')
 const raw=Buffer.alloc(3*1024*1024+99,65);raw.write('PK')
 let count=0
 const eda={dmt_SelectControl:{getCurrentDocumentInfo:()=>target},
  pcb_ManufactureData:{getGerberFile:()=>{count++;return new Blob([raw])}}}
 const run=chunk=>invoke(eda,{args:{...args,chunk}})
 const first=await run()
 assert.equal(first.next,3*1024*1024)
 await assert.rejects(run(first.next-1))
 const last=await run(first.next)
 await assert.rejects(run(first.next))
 assert.equal(count,1)
 assert.equal(first.archive+last.archive,raw.toString('base64'))
 const packet=value=>({ok:true,value})
 for(const bad of [{offset:0},{size:4},{archive:'a'},{target:{...target,tabId:'else'}}])
  assert.throws(()=>collectArchive(packet(first),()=>packet({...last,...bad})),/分段/)
 assert.throws(()=>collectArchive(packet(first),()=>packet(last)),/目录/)
})
