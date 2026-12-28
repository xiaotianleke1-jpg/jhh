// Real offline captures only. Do not redistribute the projects or native archives.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readdirSync} from 'node:fs'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {schematicCheck,pinReview} from '../skills/routemind/scripts/schematic.mjs'
import {camFiles} from '../skills/routemind/scripts/cam-files.mjs'
import {blankPlan,selectBlank,verifyBlank} from '../skills/routemind/scripts/blank.mjs'
import {inspected,formatData} from '../skills/routemind/scripts/legacy.mjs'
import {pairScan} from '../skills/routemind/scripts/pairs.mjs'

const [samples,replay,output]=process.argv.slice(2)
assert.ok(samples&&replay,'expected public samples folder and local host replay folder')
const ra6=join(samples,'RA6E2-eprj3','pcb')
const original=n=>project(join(ra6,n+'.epcb2'))
const a=original('PCB2'),second=original('PCB3')
assert.throws(()=>original('PCB1'),/未绑定/)
assert.throws(()=>original('PCB1_1'),/未绑定/)
assert.equal(a.schematic.folder,'Schematic1')
assert.equal(second.schematic.folder,'Schematic2')
assert.notEqual(second.schematic.digest,a.schematic.digest)
assert.throws(()=>project(join(ra6,'..')),/选择/)
function capture(root){
 const p=project(root)
 const data=Object.fromEntries(readdirSync(root).filter(f=>/^host-\w+\.json$/.test(f)).map(f=>[f.slice(5,-5),json(join(root,f))]))
 return {...p,data}
}
function run(tag,manual){
 const dir=join(replay,tag)
 const get=k=>json(join(dir,k+'.json'))
 const start=capture(join(dir,'source')),raw=project(join(dir,'engine')),end=capture(join(dir,'trial'))
 assert.equal(start.src,a.src)
 assert.equal(end.meta,a.meta)
 for(const p of [start,raw,end])assert.equal(p.schematic.digest,a.schematic.digest)
 assert.deepEqual(readdirSync(join(dir,'trial','sch')),['Schematic1'])
 const report=get('report'),job=get('engine/job'),last=get('engine/saved'),choice=get('selected')
 assert.equal(report.mode,manual?'request':'route-blank')
 assert.equal(last.state.jobId,job.jobId)
 assert.equal(last.state.state,'completed')
 assert.ok(!last.state.partial&&!last.state.error)
 assert.deepEqual(job.target,last.target)
 assert.deepEqual(job.nets,choice.selected)
 assert.equal(new Set([job.target,start.data.net.value.target,end.data.net.value.target].map(t=>t.parentProjectUuid)).size,3)
 const plan=blankPlan(start.src,start.data,a.schematic)
 // These two captures predate connector proof. Reproduce the historical
 // selection under the stricter per-contact checks, never expand that job.
 assert.deepEqual(report.blank,{jobs:38,skipped:8})
 assert.deepEqual([plan.jobs.length,plan.skipped.length,plan.unresolved],[46,0,6])
 const old=plan.jobs.filter(t=>!t.pins.some(p=>p.startsWith('USB1.')||p.startsWith('H4.')))
 assert.equal(old.length,38)
 if(manual)assert.deepEqual(choice.selected,['P207','P200'])
 else assert.deepEqual(choice,selectBlank({...plan,jobs:old}))
 const v=verifyBlank(start.src,start.data,a.schematic,choice,raw.src,end.src,end.data)
 assert.deepEqual(v,get('recheck'))
 assert.deepEqual(v,report.trial)
 assert.equal(v.status,'HOLD')
 assert.equal(v.done.length,manual?2:38)
 assert.deepEqual(v.drc,manual?[172,168]:[172,84])
 assert.deepEqual(v.opens,manual?[126,124]:[126,76])
 assert.equal(v.lines,last.size)
 assert.equal(v.plots.drills,v.vias)
 assert.equal(v.plots.tracks,v.lines)
 assert.equal(v.plots.viaFlashes,v.vias*2)
 assert.equal(v.pins,175)
 assert.ok(end.b.shapes.every(t=>choice.selected.includes(t.net)))
 assert.throws(()=>selectBlank(plan,{...choice,selected:['UNKNOWN_NET']}))
 const wrong=structuredClone(end.data)
 wrong.lines.value.shapes[0][3]+=1
 assert.throws(()=>verifyBlank(start.src,start.data,a.schematic,choice,raw.src,end.src,wrong),/走线/)
 if(!manual){
  const bad=structuredClone(end.data)
  bad.bus.value.vias[0][5]+=1
  assert.throws(()=>verifyBlank(start.src,start.data,a.schematic,choice,raw.src,end.src,bad),/孔径/)
 }
 for(const p of [start,raw,end])p.unchanged()
 return {mode:report.mode,source:v.source,trial:v.hash,eligible:report.blank.jobs,skipped:report.blank.skipped,
  selected:v.selected.length,connected:v.done.length,drc:v.drc,ratlines:v.opens,lines:v.lines,vias:v.vias,plots:v.plots,
  physicalPads:v.pins,formatErrors:plan.format,unresolved:v.unresolved,status:v.status}
}
function large(){
 const base=project(join(samples,'H610-eprj3')),d=join(replay,'h610-review')
 const p=capture(join(d,'source')),r=json(join(d,'report.json'))
 assert.equal(p.src,base.src)
 assert.equal(p.schematic.digest,base.schematic.digest)
 const scan=schematicCheck(p.src,p.data,p.schematic),review=pinReview(scan,p.data)
 assert.deepEqual(scan.summary,r.schematic)
 assert.deepEqual(review.counts,r.pinReview)
 assert.deepEqual(review.counts,{net:0,missing:26,model:1729,copper:0,native:1729})
 assert.equal(review.rows.filter(t=>t.kind==='missing').length,26)
 const c=p.data.cam.value
 const files=camFiles(p.data.cam,p.data.net.value.target)
 assert.ok(c.archive.length>8388608)
 assert.equal(files.size,21)
 const {rows,rats}=inspected(p.data.drc,p.data.net.value.target)
 const pairs=pairScan(p.b).pairs.length
 assert.deepEqual([scan.summary.pages,pairs,rows.length,rats.length],[34,156,1064,0])
 assert.ok(!r.trial&&r.mode==='inspect')
 base.unchanged();p.unchanged()
 return {mode:'read only',source:p.b.digest,schematicPages:scan.summary.pages,components:p.b.inventory.COMPONENT,pairs,
  pcbErrors:rows.length,ratlines:rats.length,formatErrors:formatData(p.src,p.b,p.data.fmt).counts.error,
  footprintProperties:scan.issues.filter(t=>t.kind==='PROPERTY'&&t.key==='Footprint').length,
  pinReview:review.counts,archiveBytes:c.size,encodedBytes:c.archive.length,files:files.size,status:r.status}
}
const result={upstream:'https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples',
 ra6:{auto:run('ra6-auto-final',false),manual:run('ra6-manual-final',true)},h610:large(),
 limits:'RA6E2 PCB2 already had components placed. Both routes use the same input. Excluded nets remain open. H610 was inspected only. No electrical or hardware validation.'}
a.unchanged();second.unchanged()
if(output)write(output,JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify(result))
