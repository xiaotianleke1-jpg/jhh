// Recompute from the original board and native captures. The public
// regression fixture assumes intentional links, never a consent record
// for any user project. Do not publish original engineering files.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readdirSync,existsSync} from 'node:fs'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {contactRequest,numberedPlan,verifyNumbered} from '../skills/routemind/scripts/numbered-links.mjs'
import {chooseSpacing,spacingPlan,verifySpacing} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {isolatePours} from '../skills/routemind/scripts/pair-pours.mjs'
import {stableFindings,inspected} from '../skills/routemind/scripts/legacy.mjs'
const [input,root,output]=process.argv.slice(2)
assert.ok(input&&root,'provide H610 project and replay directory')
const original=project(input),sessions=new Set()
const first=join(root,'h610-links-full'),second=join(root,'h610-links-spacing')
function session(tab){
 const id=tab.parentProjectUuid
 assert.ok(id&&!sessions.has(id),'expected a fresh CLI project')
 sessions.add(id)
}
function capture(path){
 const board=project(path)
 const data=Object.fromEntries(readdirSync(path).filter(n=>/^host-\w+\.json$/.test(n))
  .map(n=>[n.slice(5,-5),json(join(path,n))]))
 assert.equal(board.schematic.digest,original.schematic.digest)
 assert.ok(board.meta===original.meta,'unrelated manifest change')
 assert.equal(data.lines.value.source,board.b.digest)
 session(data.net.value.target)
 board.unchanged()
 return {src:board.src,data}
}
function run(dir,name='rebuild',checked='poured'){
 const path=join(dir,name),p=project(path),raw=json(join(path,'repour.json'))
 session(raw.value.target)
 assert.equal(p.schematic.digest,original.schematic.digest)
 p.unchanged()
 return {...capture(join(dir,checked)),saved:p.src,raw}
}
function replayLinks(){
 const {src,data}=capture(join(first,'source')),sch=original.schematic
 assert.ok(original.src===src)
 const request=json(join(first,'selected.json'))
 const {preview,candidate,remaining}=numberedPlan(src,data,sch,request)
 assert.deepEqual(request,contactRequest(preview))
 assert.deepEqual([preview.drc,preview.count,preview.items.length,preview.pairs.length],[1064,64,16,8])
 assert.equal(request.lockedInstances.length,7)
 assert.deepEqual(remaining.map(r=>r.errorObjType).sort().filter(t=>t!=='Hole to Hole'),['Netlist Error','SMD Pad to Track'])
 const base=run(first,'baseline','reference'),trial=run(first)
 assert.ok(isolatePours(candidate,trial.saved,trial.raw,true,true,true).candidate===trial.src)
 const result=verifyNumbered(src,data,sch,request,trial.saved,trial.raw,trial.src,trial.data,base)
 assert.deepEqual(result,json(join(first,'recheck.json')))
 assert.deepEqual(result,json(join(first,'report.json')).trial)
 assert.deepEqual(result.drc,[1064,1000]);assert.deepEqual(result.ratlines,[0,0])
 assert.deepEqual([result.plots.regions,result.plots.otherFiles,result.plots.probeRows],[48,17,7678])
 assert.equal(result.status,'HOLD')
 for(const change of [{lockedInstances:[]},{acceptProbeRemoval:false},{confirmed:request.confirmed.slice(1)}])
  assert.throws(()=>numberedPlan(src,data,sch,{...request,...change}),/逐项确认/)
 const altered=structuredClone(data.pair)
 const uid=preview.items[0].uid
 altered.value.schematic.components[uid].pinInfoMap['3']={number:'3',net:''}
 assert.throws(()=>numberedPlan(src,{...data,pair:altered},sch,request),/第三脚/)
 return result
}
function replaySpacing(hash){
 const {src,data}=capture(join(second,'source')),sch=original.schematic
 const plan=spacingPlan(src,data,sch)
 assert.equal(plan.sha256,hash)
 assert.deepEqual([plan.count,plan.eligible,plan.locked,plan.other,plan.total],[1000,16,975,7,998])
 const {groups,...locked}=plan.review
 assert.deepEqual(locked,{verified:975,unverified:0,objects:934,nets:35,total:463})
 assert.equal(groups.length,221)
 const all=new Set(groups.flatMap(g=>g.review))
 assert.equal(all.size,locked.total)
 const fixed=plan.findings.filter(t=>t.reason==='均已锁定')
 assert.equal(fixed.length,975)
 assert.ok(fixed.every(t=>t.ids.some(i=>all.has(i))))
 assert.equal(plan.jobs.length,5)
 const one=plan.jobs.find(t=>t.anchors)
 assert.equal(one.anchors[0].id,'e43271')
 assert.equal(one.changes.length,1)
 assert.equal(one.changes[0].id,'e1959')
 assert.equal(one.changes[0].profiles[0].after,4.5)
 const request=json(join(second,'selected.json'))
 assert.deepEqual(request,chooseSpacing(src,plan).request)
 const end=run(second)
 const result=verifySpacing(src,data,sch,request,end.saved,end.raw,end.src,end.data)
 assert.deepEqual(result,json(join(second,'recheck.json')))
 assert.deepEqual(result,json(join(second,'report.json')).trial)
 assert.deepEqual(result.drc,[1000,993]);assert.deepEqual(result.holes,[998,991])
 assert.deepEqual(result.ratlines,[0,0]);assert.equal(result.changed,11)
 assert.equal(result.status,'HOLD')
 const snapshot=data=>inspected(data.drc,data.net.value.target).rows
 const rest=data=>stableFindings(snapshot(data).filter(t=>t.errorObjType!=='Hole to Hole'))
 assert.deepEqual(rest(end.data),rest(data))
 const final=project(join(second,'poured')).b
 const changed=new Set(plan.jobs.flatMap(t=>t.changes.map(c=>c.id)))
 for(const v of original.b.shapes){
  const actual=final.items.get(v.id)
  if(changed.has(v.id)){
   assert.equal(v.value.locked,false)
   assert.deepEqual({...v.value,centerX:actual.a[0],centerY:actual.a[1]},actual.value)
  }else assert.equal(final.rows[actual.index],original.b.rows[v.index])
 }
 const change=one.changes[0]
 return {result,locked:{...locked,clusters:groups.length},oneSide:{fixed:one.anchors.length,
  displacementMil:+Math.hypot(...change.to.map((x,i)=>x-change.from[i])).toFixed(4),
  polygonEdgeMil:[change.profiles[0].before,change.profiles[0].after],holeEdgeMil:[one.details[0].before,one.details[0].after]}}
}
const links=replayLinks()
const report={upstream:'https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples',
 sample:'H610, original imported six-layer project, no injected faults',
 assumption:'Public sample only. All 16 sense contacts intentionally shorted. Third probe points may be removed. Not evidence of user or designer approval.',
 links}
if(existsSync(join(second,'recheck.json')))report.spacing=replaySpacing(links.hash)
if(output){
 assert.ok(report.spacing&&sessions.size===8,'both stages required for evidence')
 write(output,JSON.stringify(report,null,2)+'\n')
}
original.unchanged()
console.log(JSON.stringify(report))
