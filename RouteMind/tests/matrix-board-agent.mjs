// Check the current desktop entry point against both native recordings.
// The output goes to a new directory. No CLI runs and no external files
// are needed beyond the project and saved results of those recordings.
import assert from 'node:assert/strict'
import {join,basename} from 'node:path'
import {mkdirSync,readdirSync} from 'node:fs'
import {json,project,write} from '../skills/routemind/scripts/agent-host.mjs'
import {copySchematic} from '../skills/routemind/scripts/schematic-source.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {fullPlan,adoptMatrix} from '../skills/routemind/scripts/matrix-board.mjs'
const [root,out]=process.argv.slice(2)
assert.ok(root&&out)
mkdirSync(out)
for(const mode of ['preview','automatic','manual','invalid']){
 const manual=mode==='manual'||mode==='invalid'
 const capture=join(root,manual?'live-manual':'live')
 const req=json(join(capture,'selected.json'))
 const p=project(join(root,'blank'))
 const dir=join(out,mode)
 const log=[]
 const inspect=(dest,meta,text,nets,run,cam,sch)=>{
  const key=basename(dest),old=join(capture,key)
  log.push(key)
  assert.ok(project(old).src===text&&meta===p.meta&&cam&&sch.checkPins&&sch.compareNets&&sch.digest===p.schematic.digest)
  assert.deepEqual(nets,[...p.b.nets.keys()].filter(Boolean))
  mkdirSync(dest)
  const data=Object.fromEntries(readdirSync(old).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(old,n))]))
  if(key==='poured'){
   mkdirSync(join(dest,'pcb'));write(join(dest,'pcb','PCB.epcb2'),text)
   write(join(dest,'Review.eprj3'),meta);copySchematic(dest,sch)
  }
  return {data}
 }
 let expected
 const matrixRouter=(dest,meta,text,nets,sch,notify,run,priority)=>{
  log.push('engine')
  const d=join(capture,'engine'),job=json(join(d,'job.json'))
  const source=join(capture,'source')
  const data=Object.fromEntries(readdirSync(source).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(source,n))]))
  const plan=fullPlan(p.src,data,sch,req)
  assert.ok(text===plan.input&&meta===p.meta)
  assert.deepEqual(nets,job.nets)
  assert.deepEqual(priority,job.priority)
  const saved=project(d).src
  expected=adoptMatrix(p.src,plan.seed,saved,nets).candidate
  mkdirSync(dest);write(join(dest,'job.json'),job)
  return {saved,raw:json(join(d,'result.json'))}
 }
 const rebuild=(dest,meta,text)=>{
  log.push('rebuild')
  assert.ok(text===expected&&meta===p.meta)
  const d=join(capture,'rebuild')
  mkdirSync(dest)
  return {saved:project(d).src,raw:json(join(d,'repour.json'))}
 }
 const options={out:dir,inspect,matrixRouter,rebuild,autorouter(){throw Error('Unexpected routing fallback')}}
 if(manual)options.request=mode==='invalid'?{...req,proof:'stale'}:req
 if(mode==='automatic')options.routeBlank=true
 const run=()=>runAgent(join(root,'blank'),options)
 if(mode==='invalid'){
  assert.throws(run,/整板布线请求/)
  assert.deepEqual(log,['source'])
  assert.equal(json(join(dir,'report.json')).failed,true)
 }else{
  const {report}=run()
  assert.equal(report.matrixBoard.nets,74)
  assert.equal(report.matrixBoard.logical,693)
  assert.equal(report.matrixBoard.slots.reduce((n,t)=>n+t.count,0),4)
  assert.deepEqual(report.notes,[])
  if(mode==='preview'){
   assert.deepEqual(log,['source'])
   assert.ok(!report.trial)
  }else{
   assert.deepEqual(log,['source','engine','rebuild','poured'])
   assert.deepEqual(report.trial,json(join(capture,'recheck.json')))
   assert.deepEqual(json(join(dir,'selected.json')),req)
  }
 }
 p.unchanged()
 console.log(mode,log.join(' -> '))
}
