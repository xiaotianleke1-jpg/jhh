// Reproduce the full-board experiment from the public layout and local,
// independently captured CLI sessions. Never publish the native output.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync,readdirSync,mkdirSync} from 'node:fs'
import {json,project,write} from '../skills/routemind/scripts/agent-host.mjs'
import {fullPlan,fullTicket,verifyFull,checkSeed,fullPage} from '../skills/routemind/scripts/matrix-board.mjs'
import {dashboard} from '../skills/routemind/scripts/agent.mjs'
import {adoptTracks,blankPlots} from '../skills/routemind/scripts/blank.mjs'
import {nearestDrill} from '../skills/routemind/scripts/blank-obstacles.mjs'
import {isolatePours} from '../skills/routemind/scripts/pair-pours.mjs'
import {fileDigests,readArchive} from '../skills/routemind/scripts/cam-files.mjs'
import {inspected} from '../skills/routemind/scripts/legacy.mjs'
import {parseBoard} from '../skills/routemind/scripts/copper.mjs'
const [root,summary,out]=process.argv.slice(2)
assert.ok(root&&summary)
const path=(...p)=>join(root,...p)
const originals=[]
function read(name){
 const dir=path(name),p=project(dir)
 originals.push(p)
 const data=Object.fromEntries(readdirSync(dir).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(dir,n))]))
 if(data.lines)assert.equal(data.lines.value.source,p.b.digest)
 return {...p,data}
}
const linked=read('../badge-reconcile/live/linked'),blank=read('blank')
const {src,schematic:sch,b,data}=blank
assert.equal(linked.b.digest,'96bc68fd98f70c6194f5918bce3695bbc595dd8a07eed0e630b5b586f30a6195')
assert.equal(b.digest,'d7c9e5069655e2eed2d667d7c47adca3a67e895592d38d0e57d95e16354ee95a')
assert.equal(linked.schematic.digest,sch.digest)
const skip=new Set(linked.b.shapes.map(t=>t.index))
const dropCache=(board,indices=new Set())=>board.rows.filter((n,i)=>!indices.has(i)&&!n.startsWith('{"type":"POURED",')).join('\n').replace(/\|(?=\r?$)/,'')
assert.ok(dropCache(linked.b,skip)===src)
assert.deepEqual([linked.b.inventory.LINE,linked.b.inventory.VIA,linked.b.inventory.POURED],[1725,379,4])
const plan=fullPlan(src,data,sch)
const pick=fullTicket(plan.report,[{net:'LROW4',mode:'negative'},{net:'RROW5',mode:'negative'}],['USB_DM','USB_DP'])
assert.deepEqual(json(path('manual-selected.json')),pick)
const plots=d=>fileDigests(readArchive(d.cam,d.net.value.target),true)
const engine=name=>({saved:read(name).src,job:json(path(name,'job.json')),raw:json(path(name,'result.json'))})
const rebuilt=(name,last)=>{
 const z=read(last)
 assert.equal(z.schematic.digest,sch.digest)
 return {saved:read(name).src,raw:json(path(name,'repour.json')),isolated:z.src,last:z.data}
}
function baseline(){
 const e=engine('engine-base'),f=read('base-open'),z=rebuilt('base-rebuild','base-checked')
 assert.deepEqual(e.job.nets,plan.a.nets)
 assert.deepEqual(e.job.priority,[])
 assert.equal(e.job.matrix,undefined)
 assert.equal(e.job.jobId,e.raw.state.jobId)
 assert.equal(e.raw.state.state,'completed')
 assert.equal(e.raw.state.partial,false)
 assert.ok(dropCache(f.b)===adoptTracks(src,e.saved,e.job.nets))
 assert.ok(isolatePours(f.src,z.saved,z.raw,true,true,true).candidate===z.isolated)
 const board=parseBoard(z.isolated),{rows,rats}=inspected(z.last.drc,z.last.net.value.target)
 assert.equal(rows.length,3)
 assert.ok(rows.every(t=>t.errorType==='Clearance Error'&&t.errorObjType==='Slot Region to Track'))
 assert.equal(rats.length,0)
 const gap=nearestDrill(board,plan.report.holes)
 assert.ok(gap<0)
 const p=blankPlots(board,z.last)
 return {drc:rows.length,slotErrors:rows.length,ratlines:rats.length,lines:p.tracks,vias:p.drills,drillGapMil:gap}
}
const base=baseline()
const ids=new Set()
function check(name,manual){
 const live=name.startsWith('live')
 const start=live?read(name+'/source'):blank
 assert.ok(start.src===src&&start.schematic.digest===sch.digest)
 const req=manual?pick:plan.ticket
 const e=engine(live?name+'/engine':manual?'manual':'guided')
 const z=live?rebuilt(name+'/rebuild',name+'/poured'):rebuilt(name+'-rebuild',name+'-checked')
 const v=verifyFull(src,start.data,sch,req,e,z)
 if(live){
  for(const id of [start.data.pair.value.project,e.raw.target.parentProjectUuid,z.raw.value.target.parentProjectUuid,z.last.pair.value.project]){
   assert.ok(id&&!ids.has(id));ids.add(id)
  }
  assert.deepEqual(req,json(path(name,'selected.json')))
  assert.deepEqual(v,json(path(name,'recheck.json')))
  const report=json(path(name,'report.json'))
  assert.deepEqual(report.trial,v)
  assert.ok(!report.failed&&report.mode===(manual?'request':'route-blank'))
  for(const p of report.pages)assert.ok(existsSync(path(name,p.file)))
 }
 assert.equal(v.status,'HOLD')
 assert.deepEqual(v.drc,[695,0])
 assert.deepEqual(v.ratlines,[621,0])
 assert.equal(v.metrics.length,74)
 assert.deepEqual([v.parts,v.pads,v.logical,v.plots.layers,v.pours],[295,719,693,4,4])
 assert.deepEqual([v.coverage.lines,v.coverage.vias],[732,192])
 assert.ok(v.drillGap>=12&&v.plots.viaFlashes===v.viaCount*4)
 assert.equal(v.dropped.length,1)
 assert.ok(v.dropped[0].mil<.051&&v.dropped[0].label==='LED231.1')
 return {v,z,e,files:plots(z.last)}
}
const a=check('live',false),m=check('live-manual',true)
const previous=check('auto-clean',false),adjusted=check('manual',true)
assert.deepEqual(a.files,previous.files)
assert.deepEqual(m.files,adjusted.files)
assert.deepEqual(a.v.metrics,previous.v.metrics)
assert.deepEqual(m.v.metrics,adjusted.v.metrics)
assert.notDeepEqual(a.v.metrics,m.v.metrics)
const stub=read('guided-checked')
assert.equal(stub.b.inventory.LINE,stub.data.lines.value.shapes.length+1)
assert.deepEqual(a.files,plots(stub.data))
assert.equal(Object.keys(a.files).length,17)
assert.throws(()=>checkSeed(plan.seed,b),/预布线/)
const wrong=fullPlan(src,data,sch,pick)
assert.throws(()=>checkSeed(wrong.seed,parseBoard(a.e.saved)),/预布线/)
assert.throws(()=>fullPlan(src,data,sch,{...pick,proof:'different'}),/工程内容/)
const autoSource=read('live/source')
assert.throws(()=>verifyFull(src,autoSource.data,sch,plan.ticket,{...a.e,job:{...a.e.job,priority:pick.priority}},a.z),/优先级/)
const lines=a.z.last.lines.value.shapes
const one=lines.pop()
assert.throws(()=>verifyFull(src,autoSource.data,sch,plan.ticket,a.e,a.z),/走线记录/)
lines.push(one)
const compact=({tracks,viaCount,totalMil,byLayer,plots,drillGap,drc,ratlines,pours})=>
 ({tracks,viaCount,totalMil,byLayer,plots,drillGap,drc,ratlines,pours})
const different=m.v.metrics.filter((t,i)=>['lines','vias','mil'].some(k=>t[k]!==a.v.metrics[i][k]))
const record={sample:'Prompt Badge rev3-4layer, linked U6',input:b.digest,schematic:sch.digest,
 sourceLayout:linked.b.digest,removed:{lines:1725,vias:379,fillCaches:4},retained:'Placement, schematic, rules, outline and four pour boundaries',
 independentAgentSessions:ids.size,components:295,physicalPads:719,connectedTerminals:693,networks:74,groups:plan.report.groups.length,
 alternatives:plan.report.groups.filter(g=>g.options.length>1).length,
 boardHoles:plan.report.holes.length,baselineWithoutGuidesOrKeepouts:base,
 guide:{lines:a.v.coverage.lines,vias:a.v.coverage.vias},automatic:compact(a.v),manual:compact(m.v),
 choices:pick.overrides,priorities:pick.priority,changedNetMetrics:different.length,
 repeatedOutputsPerMode:Object.keys(a.files).length,cleanup:{stubs:a.v.dropped.length,mil:a.v.dropped[0].mil,stableFiles:17},
 schematicWarnings:a.v.warnings,status:'HOLD',electricalSignoff:false,hardwareTested:false}
for(const p of originals)p.unchanged()
if(existsSync(summary))assert.deepEqual(json(summary),record)
else write(summary,record)
if(out){
 mkdirSync(out)
 write(join(out,'matrix-board.html'),fullPage(plan))
 write(join(out,'automatic.html'),fullPage(plan,a.v,a.z.isolated,m.v))
 write(join(out,'manual.html'),fullPage(wrong,m.v,m.z.isolated,a.v))
 const r=json(path('live/report.json'))
 r.nets=plan.report.nets.length
 r.matrixBoard={...r.matrixBoard,pads:plan.report.count,logical:plan.a.logical.terminals,
  slots:plan.a.retained.slots.map(t=>({label:t.label,count:t.slots.length}))}
 r.pages=[{file:'matrix-board.html',title:'调整阵列孔位与优先网络'},{file:'automatic.html',title:'自动方案 · 对照人工方案'},
  {file:'manual.html',title:'人工方案 · 对照自动方案'}]
 r.notes=[{title:'双方案复核',reason:'上方展示自动方案。两次布线共有 '+different.length+' 条网络的线长、过孔数或走线段数不同。请分别查看各网络。'}]
 write(join(out,'index.html'),dashboard(r))
 write(join(out,'report.json'),r)
}
console.log('Verified',ids.size,'independent agent sessions,',different.length,'nets with changes',base,compact(a.v),compact(m.v))
