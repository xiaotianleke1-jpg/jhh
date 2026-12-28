// Re-evaluate native host captures without shipping any source boards.
// The uncut control is only used to check the deletion set and score paths.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {isDeepStrictEqual as eq} from 'node:util'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {sha,topology} from '../skills/routemind/scripts/copper.mjs'
import {pairScan} from '../skills/routemind/scripts/pairs.mjs'
import {verifyChains} from '../skills/routemind/scripts/corner-check.mjs'

const [control,first,manual,automatic,output]=process.argv.slice(2)
assert.ok(control&&first,'Supply the intact control and captured run directories')
const base=project(control)
assert.equal(base.b.digest,'0678a45846fe0b8dcc094d7036ffba4d06d4246a5f7ea2e89155a74c96cefa72')
const names=pairScan(base.b).pairs.filter(q=>q.positive.startsWith('TMDS_')).map(q=>q.name)
const nets=pairScan(base.b).pairs.filter(q=>names.includes(q.name)).flatMap(q=>q.legs.map(l=>l.net))
assert.equal(nets.length,8)
const cut=base.b.shapes.filter(t=>nets.includes(t.net))
assert.equal(cut.length,172)
const rows=base.b.rows.slice()
for(const t of cut){
 assert.ok(t.type==='LINE'&&!t.value.locked&&!t.value.partitionId&&!t.value.groupId&&t.layer===1)
 const s=rows[t.index],h=s.slice(0,s.indexOf('||'))
 assert.equal(JSON.parse(h).id,t.id)
 rows[t.index]=h+'|||'
}
const blank=sha(rows.join('\n'))
assert.equal(blank,'79796bb789e176d3f98950d6a0fc0d3c728280e5b00e280bb9c7946696619a09')
const round=x=>+x.toFixed(6)
const range={minGapMil:3,maxGapMil:9.5}
function measure(b){
 const groups=pairScan(b,range).pairs.filter(q=>names.includes(q.name))
 assert.equal(groups.length,4)
 let total=0,free=0
 const records=groups.map(q=>{
  const length=q.legs.reduce((n,l)=>n+l.lengthMil,0)
  const unpaired=q.legs.reduce((n,l)=>n+l.unpairedMil,0)
  total+=length;free+=unpaired
  return {name:q.name,skewMil:q.skewMil,parallelPercent:round((1-unpaired/length)*100)}
 })
 return {pairs:records,totalMil:round(total),parallelPercent:round((1-free/total)*100),
  maxSkewMil:Math.max(...records.map(t=>t.skewMil))}
}

function run(dir,tag){
 const read=f=>json(join(dir,f+'.json'))
 const sample=k=>({...project(join(dir,k)),data:Object.fromEntries(
  ['fmt','net','pads','lines','lengths','drc','cam','pair','bus'].map(n=>[n,read(k+'/host-'+n)]))})
 const a=sample('source'),m=sample('trial'),z=sample('poured'),r=project(join(dir,'rebuild'))
 assert.equal(a.b.digest,blank)
 assert.equal(a.schematic.digest,base.schematic.digest)
 assert.ok(a.meta===base.meta)
 for(const net of nets){
  const g=topology(a.b,net)
  assert.deepEqual([g.pads.length,g.tracks.length,g.parts],[5,0,5])
 }
 const choice=read('selected'),saved=read('recheck')
 assert.deepEqual(saved,read('poured/verified'))
 const {verified:v,plan}=verifyChains(a,a.data,choice,m,m.data,r,read('rebuild/repour'),z,z.data)
 // Two development runs predate the projection report. Recompute it from
 // their raw board data. Require the released default to store it too.
 if(tag==='parallel'||saved.coverage)assert.deepEqual(v,saved)
 else{const {coverage,...previous}=v;assert.deepEqual(previous,saved)}
 // These three captures use the selection policy before shared centerlines.
 if(tag==='parallel')assert.deepEqual(choice.selection,plan.priorSet)
 if(tag==='manual')assert.equal(read('report').mode,'request')
 assert.deepEqual(v.drc,[40,0,0]);assert.deepEqual(v.opens,[32,0,0])
 assert.deepEqual(v.electrical.errors,[0,0]);assert.equal(v.electrical.warnings,151)
 assert.deepEqual([v.geometry.layer,v.geometry.added,v.geometry.otherFiles],[1,v.added,16])
 assert.deepEqual([v.contacts,v.reviewChains,v.pads,v.drills,v.pairLegs,v.memoryNets,v.poured.outlines],[40,4,6507,5659,234,160,94])
 assert.equal(v.strict.issues,160)
 const metrics=measure(z.b)
 assert.ok(metrics.maxSkewMil<=plan.summary.limit)
 for(const t of v.coverage){
  assert.equal(t.minGapMil,range.minGapMil);assert.equal(t.maxGapMil,range.maxGapMil)
  const q=metrics.pairs.find(u=>u.name===t.name)
  assert.ok(Math.abs(q.parallelPercent-t.share)<.000005)
 }
 for(const t of choice.routes){
  const g=topology(z.b,t.net)
  assert.equal(g.parts,1);assert.equal(g.ends.length,0)
  assert.equal(g.tracks.length,t.path.length-1)
  assert.ok(g.tracks.every(s=>s.type==='LINE'&&s.layer===1&&!s.via))
  const seen=t.path.flatMap(pt=>g.pads.filter(p=>eq(p.center,pt)).map(p=>p.label))
  assert.deepEqual(seen,t.pads)
 }
 const geometry=choice.routes.map(t=>sha(JSON.stringify(t.path)))
 return {geometry,result:{tag,selection:v.selection,segments:v.added,drc:v.drc,ratlines:v.opens,
  exposures:v.geometry.added,pads:v.pads,drills:v.drills,memoryNets:v.memoryNets,pairLegs:v.pairLegs,
  pours:v.poured.outlines,schematicWarnings:v.electrical.warnings,strictIssues:v.strict.issues,pinDifferences:v.differences,
  sha256:v.hash,pouredSha256:v.poured.hash,...metrics}}
}

const cases=[[first,'initial'],[manual,'manual'],[automatic,'parallel']].filter(t=>t[0])
const trials=cases.map(([dir,tag])=>run(dir,tag))
const runs=trials.map(({geometry,result})=>({...result,changedFromInitial:geometry.filter((s,i)=>s!==trials[0].geometry[i]).length}))
assert.equal(new Set(runs.map(t=>t.pouredSha256)).size,runs.length)
if(automatic){
 assert.ok(runs.at(-1).parallelPercent>runs[0].parallelPercent)
 assert.ok(runs[1].changedFromInitial>0)
}
base.unchanged()
const result={sample:'X86-PC four-layer derived control',control:base.b.digest,blank,removed:cut.length,
 task:'Reroute all 8 empty HDMI TMDS nets through 40 existing pads. All other networks and placement retained.',
 stages:['empty','trial','reopened after repour'],range,controlMetrics:measure(base.b),runs,status:'HOLD',
 limits:'Same-layer geometric parallel projections only. Multi-pad topology needs review. No return-path, impedance, timing or hardware qualification.'}
if(output)write(output,JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify([result.controlMetrics.parallelPercent,...runs.map(q=>[q.tag,q.segments,q.maxSkewMil,q.parallelPercent,q.changedFromInitial])]))
