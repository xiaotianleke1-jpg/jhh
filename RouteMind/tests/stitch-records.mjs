// Offline replay. No source board, editor session IDs or CAM archives are distributed.
import assert from 'node:assert/strict'
import {readdirSync} from 'node:fs'
import {join} from 'node:path'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {inspected,stableFindings} from '../skills/routemind/scripts/legacy.mjs'
import {spacingPlan,chooseSpacing,verifySpacing,beforeRepour} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {isolatePours} from '../skills/routemind/scripts/pair-pours.mjs'

const [folder,root,output]=process.argv.slice(2)
assert.ok(folder&&root,'expected H610 directory project and local replay folder')
const input=project(folder)
const host=dir=>Object.fromEntries(readdirSync(dir).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(dir,n))]))
function snapshot(dir,intermediate=false){
 const p=project(dir)
 assert.equal(p.schematic.digest,input.schematic.digest)
 // Saving the intermediate project updates the host's UI/profile.
 // Only POURED records can leave this session. Both inspected project
 // manifests (source and reopened output) must be byte-identical to input.
 if(intermediate){
  const a=JSON.parse(input.meta),z=JSON.parse(p.meta)
  for(const k of ['default_sheet','config','profile']){delete a[k];delete z[k]}
  assert.deepEqual(a,z)
 }else assert.ok(p.meta===input.meta,'unexpected manifest changes')
 return p
}
const control=join(root,'h610-control','rebuild')
const baseline=json(join(control,'repour.json')),original=host(join(root,'h610-review','source'))
const cache=isolatePours(input.src,snapshot(control,true).src,baseline,true,true,true)
assert.ok(cache.report.changed===109&&cache.report.mirrored>0)
const source=inspected(original.drc,original.net.value.target)
assert.deepEqual([source.rows.length,source.rats.length],[1064,0])
for(const before of [baseline.value.before,baseline.value.after]){
 const target=baseline.value.target
 const data=inspected({ok:true,value:{before,action:'inspect',target}},target)
 assert.deepEqual(stableFindings(source.rows),stableFindings(data.rows))
 assert.deepEqual(data.rats,[])
}
const sessions=new Set([baseline.value.target.parentProjectUuid])
function checkRun(tag,n){
 const dir=join(root,tag)
 const get=k=>json(join(dir,k+'.json'))
 const p=snapshot(join(dir,'source')),data=host(join(dir,'source'))
 const end=snapshot(join(dir,'poured')),last=host(join(dir,'poured'))
 const rebound=snapshot(join(dir,'rebuild'),true),raw=get('rebuild/repour')
 assert.ok(p.src===input.src,'source board changed')
 for(const t of [data.net.value.target,raw.value.target,last.net.value.target]){
  assert.ok(t.parentProjectUuid&&!sessions.has(t.parentProjectUuid))
  sessions.add(t.parentProjectUuid)
 }
 const plan=spacingPlan(p.src,data,p.schematic)
 assert.deepEqual([plan.count,plan.total,plan.locked,plan.other,plan.eligible],[1064,998,975,7,16])
 assert.equal(plan.overlaps.length,9)
 assert.equal(plan.overlaps.filter(t=>t.exact).length,3)
 assert.ok(plan.overlaps.every(t=>t.locked))
 const req=get('selected')
 // These earlier runs predate the single-sided escape at PQ13.
 const expected=plan.jobs.filter(j=>!j.anchors&&(n===4||j.net==='V12MOS'))
 assert.equal(expected.length,n)
 assert.deepEqual(req.selected,expected.map(j=>j.key))
 const {candidate}=chooseSpacing(p.src,plan,req)
 const isolated=isolatePours(candidate,rebound.src,raw,true,true,true)
 assert.ok(isolated.candidate===end.src,'output did not preserve the original board and isolated pours')
 const result=verifySpacing(p.src,data,p.schematic,req,rebound.src,raw,end.src,last)
 assert.deepEqual(result,get('recheck'))
 const report=get('report')
 assert.equal(report.mode,'space-stitches')
 assert.equal(report.status,'HOLD')
 assert.deepEqual(report.trial,result)
 assert.deepEqual(result.drc,[1064,n===4?1058:1059])
 assert.deepEqual(result.holes,[998,n===4?992:993])
 assert.deepEqual(result.ratlines,[0,0])
 assert.deepEqual([result.layers,result.drills,result.viaFlashes,result.pours],[6,6646,39876,109])
 assert.ok(result.minimumMil>result.ruleMil)
 assert.equal(result.changed,n===4?10:8)
 assert.equal(result.links,n===4?43:32)
 const changed=new Set(expected.flatMap(j=>j.changes.map(t=>t.id)))
 for(const v of p.b.shapes){
  const z=end.b.items.get(v.id)
  if(changed.has(v.id)){
   assert.equal(v.value.locked,false)
   assert.notDeepEqual(v.a,z.a)
   assert.deepEqual({...v.value,centerX:z.a[0],centerY:z.a[1]},z.value)
  }else assert.equal(p.b.rows[v.index],end.b.rows[z.index])
 }
 const remaining=inspected(last.drc,last.net.value.target).rows
 const pre=inspected({ok:true,value:{before:raw.value.before,action:'inspect',target:raw.value.target}},raw.value.target)
 const moves=expected.flatMap(j=>j.changes)
 assert.throws(()=>beforeRepour(p.b,pre,remaining,[]),/额外变化/)
 assert.throws(()=>beforeRepour(p.b,pre,remaining.slice(1),moves))
 assert.throws(()=>chooseSpacing(p.src,plan,{...req,selected:[...req.selected,plan.skipped[0].key]}))
 for(const x of [p,rebound,end])x.unchanged()
 const {hash,...summary}=result
 return {...summary,nets:[...new Set(expected.map(t=>t.net))],unchangedRoutes:p.b.inventory.LINE,
  unchangedVias:p.b.inventory.VIA-result.changed,lockedVias:p.b.shapes.filter(t=>t.via&&t.value.locked).length}
}
const result={
 upstream:'https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples',
 sample:'H610 six-layer imported project. Same original design in all runs. No injected faults.',
 control:{drc:[1064,1064],ratlines:[0,0],outlines:cache.report.outlines,unchangedFindings:true},
 circularBounds:checkRun('h610-spacing-auto',3),
 rectangularBounds:checkRun('h610-spacing-final',4),
 limits:'Unresolved PCB and schematic findings remain. Geometry, CAM and native connectivity checks do not verify electrical behavior, thermal limits or manufacturability.'
}
input.unchanged()
if(output)write(output,JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify(result))
