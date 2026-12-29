import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {selectionPage,selectionReport,readCurrent,visibleBoards} from '../skills/routemind/scripts/selection.mjs'
const entry=new URL('../skills/routemind/scripts/native-selection.js.txt',import.meta.url)
const runNative=new (async()=>{}).constructor('eda',readFileSync(entry,'utf8'))
const target={documentType:3,uuid:'board',tabId:'tab',parentProjectUuid:'folder'}
const line={id:'e5',net:'GND',type:'Line',locked:false,layer:15,width:5,a:[-30,10],b:[30,10]}
const via={id:'e134',net:'GND',type:'Via',locked:true,width:16,hole:8,family:0,a:[0,10]}
const peer={...via,id:'e201',a:[0,26]}
const lengths=[{net:'GND',length:60}]
const row={type:'Clearance Error',kind:'Hole to Hole',ids:['e134','e201'],rule:'gap',layer:'Multi-Layer',
 printed:['(GND): e131','(GND): e198'],actual:'8mil',required:'>= 11.8mil'}
const capture={selected:[via,line],peers:[peer],lengths,target,findings:[row],total:77}
const primitive=t=>{
 const fields={PrimitiveId:t.id,PrimitiveType:t.type,Net:t.net,PrimitiveLock:t.locked,Layer:t.layer,
  StartX:t.a[0],StartY:t.a[1],EndX:t.b?.[0],EndY:t.b?.[1],LineWidth:t.width,
  X:t.a[0],Y:t.a[1],HoleDiameter:t.hole,Diameter:t.width,ViaType:t.family}
 return Object.fromEntries(Object.entries(fields).map(([k,value])=>['getState_'+k,()=>value]))
}
const issue={errorType:row.type,errorObjType:row.kind,ruleName:row.rule,layer:row.layer,objs:row.ids,
 obj1:{suffix:row.printed[0]},obj2:{suffix:row.printed[1]},
 explanation:{errData:{obj1:'e134',obj2:'e201'},param:{minDistance:row.actual,shouldBe:row.required}}}
function mock(){
 const leaves=[issue,{...issue,objs:['e131','e198'],explanation:{errData:{obj1:'e131',obj2:'e198'}}}]
 const env={selection:[line,via],target,totals:2,length:60,leaves,precise:line}
 const editor={
  dmt_SelectControl:{getCurrentDocumentInfo:()=>env.target},
  pcb_SelectControl:{getAllSelectedPrimitives_PrimitiveId:()=>env.selection.map(t=>t.id),
   getAllSelectedPrimitives:()=>env.selection.map(primitive)},
  pcb_Net:{getNetLength:()=>env.length},
  pcb_Drc:{check:(strict,ui,verbose)=>{
   assert.deepEqual([strict,ui,verbose],[true,false,true]);env.change?.()
   return [{name:row.type,count:env.totals,list:[{list:env.leaves,count:env.leaves.length}]}]
  }},
  pcb_PrimitiveLine:{getAll:()=>[primitive(env.precise)]},
  pcb_PrimitiveVia:{getAll:()=>[primitive(via),primitive(peer),primitive({...peer,id:'e198'})]}
 }
 return {env,run:async()=>JSON.parse((await runNative(editor)).ascii)}
}
test('native read filters by persistent IDs, keeps display labels and exports only implicated peers',async()=>{
 const {run}=mock()
 const current=await run()
 assert.deepEqual(current,{...capture,total:2})
 const report=selectionReport(current)
 assert.equal(report.issues[0].printed[0],'(GND): e131')
 assert.equal(report.issues[0].ids[0],'e134')
 assert.deepEqual(report.counts,{lines:1,vias:1,nets:1,locked:1,affected:1})
 assert.equal(report.status,'HOLD')
})
test('typed coordinates replace rounded selection positions, including sub-grid changes',async()=>{
 const {env,run}=mock()
 env.precise={...line,a:[-30.0499,10.04]}
 const current=await run()
 assert.deepEqual(current.selected[1].a,env.precise.a)
 env.change=()=>{env.precise={...line,a:[-30.049,10.04]}}
 await assert.rejects(run,/几何发生变化/)
 env.precise={...line,a:[-30.06,10]}
 await assert.rejects(run,/不一致/)
})
test('incomplete details, switched tabs, altered selection geometry and net drift invalidate the measurement',async()=>{
 for(const mutate of [
  s=>s.target={...target,tabId:'other'},s=>s.selection=[line],s=>s.selection=[{...line,width:6},via],
  s=>s.length=61,s=>s.totals=1,s=>s.leaves=[{...issue,objs:['e134','e199']},issue]
 ]){
  const {env,run}=mock()
  env.change=()=>mutate(env)
  await assert.rejects(run)
 }
 for(const selection of [[],[via,via],[{...line,type:'Component'}],Array(33).fill(line)]){
  const {env,run}=mock();env.selection=selection
  await assert.rejects(run)
 }
})
test('unselected findings, ambiguous layers, geometry or report counters are blocked',()=>{
 for(const bad of [
  {total:0},{target:{...target,documentType:1}},{selected:[]},{lengths:[]},{lengths:[...lengths,...lengths]},
  {selected:[{...line,layer:11}]},{selected:[{...via,family:2}]},{selected:[{...via,hole:16}]},
  {selected:[{...via,a:[2,NaN]}]},{peers:[{...peer,id:'other'}]},{peers:[via]},
  {findings:[{...row,ids:['e131','e198']}]},{findings:[{...row,printed:[]}]}
 ])assert.throws(()=>selectionReport({...capture,...bad}))
 const hostile='</script><script>throw 0</script>'
 const page=selectionPage(selectionReport({...capture,findings:[{...row,printed:[hostile,'e198']}]}))
 assert.equal(page.includes(hostile),false)
 new Function(page.split('<script>')[1].split('</script>')[0])
 assert.equal(selectionReport({...capture,peers:[],findings:[],total:0}).counts.affected,0)
})
const user={origin:'user',headless:false,path:'example.eprj3',sessionId:'user-1'}
const owned={origin:'cli',headless:true,status:'alive',sessionId:'test-1'}
function fake(sessions,after=sessions){
 const args=[]
 const run=(name,call,options)=>{
  assert.equal(name,'lceda-pro')
  assert.equal(options.windowsHide,true)
  args.push(call)
  if(call[0]==='session'){
   assert.deepEqual(call,['session','list'])
   return JSON.stringify({ok:true,value:args.length===1?sessions:after})
  }
  assert.deepEqual(call.slice(0,4),['invoke','--session','user-1','--code-file'])
  assert.match(call[4],/native-selection\.js\.txt$/)
  return JSON.stringify({ok:true,value:{ascii:JSON.stringify(capture)}})
 }
 return {args,run}
}
test('only the requested visible editor receives the read-only script, other windows are left alone',()=>{
 const list=[user,{...user,sessionId:'user-2'},owned,{...user,sessionId:'dead',status:'closed'}]
 assert.equal(visibleBoards(fake(list).run).length,2)
 const blocked=fake(list)
 assert.throws(()=>readCurrent(undefined,blocked.run),/多个/)
 assert.equal(blocked.args.length,1)
 assert.throws(()=>readCurrent(owned.sessionId,fake(list).run),/窗口/)
 const {run,args}=fake(list)
 assert.equal(readCurrent(user.sessionId,run).issues.length,1)
 assert.equal(args.length,3)
 assert.throws(()=>readCurrent(undefined,fake([user],[{...user,path:'swapped'}]).run),/发生变化/)
 assert.throws(()=>readCurrent(undefined,fake([user],[]).run))
})
