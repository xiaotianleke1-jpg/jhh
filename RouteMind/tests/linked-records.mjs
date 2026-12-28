// Compare two independent native captures of the same injected fault.
// The intact board is used for deletion auditing and metrics only.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {isDeepStrictEqual as eq} from 'node:util'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {topology} from '../skills/routemind/scripts/copper.mjs'
import {verifyLinked} from '../skills/routemind/scripts/corner-check.mjs'
import {linkedLengths} from '../skills/routemind/scripts/linked.mjs'
import {pairScan} from '../skills/routemind/scripts/pairs.mjs'

const [control,combined,separate,output]=process.argv.slice(2)
assert.ok(control&&combined&&separate,'Supply the control, combined trial and separate-routing trial')
const base=project(control)
assert.equal(base.b.digest,'0678a45846fe0b8dcc094d7036ffba4d06d4246a5f7ea2e89155a74c96cefa72')
const source='79095731fbc47420d9aae64b0a94a1cd99d3111b5f7c2d418d6140df1c24417a'
const range={minGapMil:3,maxGapMil:9.5}
const round=x=>+x.toFixed(6)
function audit(a){
 assert.equal(a.b.digest,source)
 assert.equal(a.schematic.digest,base.schematic.digest)
 assert.ok(a.meta===base.meta)
 const rows=a.b.rows
 assert.equal(rows.length,base.b.rows.length)
 let empty=0,diagonal=0,shortened=0
 for(const [i,s] of base.b.rows.entries()){
  if(rows[i]===s)continue
  const j=s.indexOf('||'),h=s.slice(0,j),v=JSON.parse(s.slice(j+2,-1))
  assert.equal(JSON.parse(h).type,'LINE')
  assert.ok(!v.locked&&!v.groupId&&!v.partitionId&&rows[i].startsWith(h+'||'))
  if(v.layerId===1){
   assert.ok(v.netName.startsWith('TMDS_')&&rows[i]===h+'|||');empty++
  }else{
   assert.ok(v.layerId===2&&v.netName.startsWith('DDI2_TX'))
   if(rows[i]===h+'|||'){
    assert.ok(v.startX!==v.endX&&v.startY!==v.endY);diagonal++
   }else{
    const after=JSON.parse(rows[i].slice(j+2,-1))
    const changed=Object.keys(v).filter(k=>v[k]!==after[k])
    assert.equal(changed.length,1)
    assert.ok(/^(start|end)[XY]$/.test(changed[0]))
    const length=t=>Math.hypot(t.startX-t.endX,t.startY-t.endY)
    assert.ok(length(v)>length(after));shortened++
   }
  }
 }
 assert.deepEqual([empty,diagonal,shortened],[172,8,16])
}

function measure(b,links){
 const all=pairScan(b,range).pairs
 const legs=all.flatMap(p=>p.legs.map(l=>({net:l.net,length:l.lengthMil})))
 const channels=linkedLengths(links,legs)
 const top=all.filter(t=>links.some(p=>p.name===t.name)).flatMap(t=>t.legs)
 assert.equal(top.length,8)
 const total=top.reduce((s,t)=>s+t.lengthMil,0),free=top.reduce((s,t)=>s+t.unpairedMil,0)
 return {channels,topParallelPercent:round(100*(1-free/total)),
  maxLocalMil:Math.max(...channels.flatMap(p=>p.local)),maxCombinedMil:Math.max(...channels.map(p=>p.skew))}
}

function run(dir,tag){
 const read=f=>json(join(dir,f+'.json'))
 const sample=k=>({...project(join(dir,k)),data:Object.fromEntries(
  ['fmt','net','pads','lines','lengths','drc','cam','pair','bus'].map(n=>[n,read(k+'/host-'+n)]))})
 const a=sample('source'),m=sample('trial'),z=sample('poured'),r=project(join(dir,'rebuild'))
 audit(a)
 const choice=read('selected'),saved=read('recheck')
 assert.deepEqual(saved,read('poured/verified'))
 const {verified:v,plan}=verifyLinked(a,a.data,choice,m,m.data,r,read('rebuild/repour'),z,z.data)
 assert.deepEqual(v,saved)
 const parallel=tag==='combined'
 assert.equal(read('report').mode,parallel?'trial':'request')
 // Preserve the exact pre-centerline presets that created these captures.
 assert.deepEqual(choice.selection,parallel?plan.solver.priorSet:plan.head.priorSet)
 assert.equal(choice.corner,0)
 assert.equal(v.status,'HOLD')
 assert.equal(v.links.length,4);assert.equal(v.links.filter(t=>t.reversed).length,3)
 const caps=v.links.flatMap(t=>t.legs)
 assert.equal(new Set(caps.map(l=>l.ref)).size,8)
 assert.ok(caps.every(t=>t.value==='100nF'&&t.start.startsWith('HDMI.')&&t.end.startsWith('CPU1.')))
 assert.deepEqual(v.drc,[60,0,0]);assert.deepEqual(v.opens,[40,0,0])
 const errors=plan.evidence.p.errors
 assert.deepEqual(['Connection Error','Differential Pair Error'].map(k=>errors.filter(e=>e.errorType===k).length),[56,4])
 assert.deepEqual(v.electrical.errors,[0,0]);assert.equal(v.electrical.warnings,151)
 assert.deepEqual([v.contacts,v.reviewChains,v.pads,v.drills,v.pairLegs,v.memoryNets,v.poured.outlines],[40,4,6507,5659,234,160,94])
 assert.deepEqual([v.strict.issues,v.differences,v.files],[160,1,18])
 assert.deepEqual([v.geometry.added,v.geometry.otherFiles],[127,15])
 assert.deepEqual(v.geometry.layers.map(t=>[t.layer,t.count]),[[1,103],[2,24]])
 for(const t of choice.routes){
  const g=topology(z.b,t.net),old=topology(a.b,t.net)
  assert.equal(g.parts,1);assert.equal(g.ends.length,0)
  assert.equal(g.tracks.length-old.tracks.length,t.path.length-1)
  if(t.layer===1){
   assert.deepEqual([old.pads.length,old.tracks.length,old.parts],[5,0,5])
   const seen=t.path.flatMap(pt=>g.pads.filter(p=>eq(p.center,pt)).map(p=>p.label))
   assert.deepEqual(seen,t.pads)
  }else{
   assert.deepEqual([old.pads.length,old.parts,g.tracks.filter(l=>l.type==='VIA').length],[2,2,2])
  }
 }
 const metrics=measure(z.b,v.links)
 for(const [i,l] of v.channels.entries()){
  const m=metrics.channels[i]
  assert.ok(Math.abs(m.skew-l.skew)<.000008&&m.sums.every((n,j)=>Math.abs(n-l.sums[j])<.000006))
 }
 const wanted=v.channels.map(t=>t.skew)
 return {choice,result:{tag,selection:v.selection,corner:v.corner,segments:v.added,drc:v.drc,ratlines:v.opens,
  exposures:v.geometry.layers,otherFiles:v.geometry.otherFiles,pads:v.pads,drills:v.drills,
  memoryNets:v.memoryNets,pairLegs:v.pairLegs,pours:v.poured.outlines,schematicWarnings:v.electrical.warnings,
  strictIssues:v.strict.issues,numberedPinDifferences:v.differences,trialSha256:v.hash,pouredSha256:v.poured.hash,
  topParallelPercent:metrics.topParallelPercent,channels:v.channels,
  maxLocalMil:Math.max(...v.channels.flatMap(t=>t.local)),maxCombinedMil:Math.max(...wanted)}}
}
const auto=run(combined,'combined'),manual=run(separate,'separate')
const {links}=auto.choice
assert.deepEqual(links,manual.choice.links)
const other=manual.choice.routes
const changed=auto.choice.routes.filter(t=>!eq(t.path,other.find(r=>r.net===t.net).path))
assert.ok(changed.length&&changed.every(t=>t.layer===1))
assert.ok(auto.result.maxCombinedMil<.00001&&manual.result.maxCombinedMil>1)
const result={sample:'X86-PC four-layer derived control',control:base.b.digest,source,
 task:'Eight empty five-pad HDMI nets and eight opposite-layer corner breaks, paired by eight existing capacitors.',
 removedTop:172,removedBottom:8,shortenedBottom:16,stages:['mixed fault','trial','reopened after repour'],
 links:links.length,oppositeDeclarationOrder:links.filter(l=>l.reversed).length,capacitors:links.length*2,
 changedTopPaths:changed.length,range,controlMetrics:measure(base.b,links),
 runs:[manual.result,auto.result],status:'HOLD',
 limits:'Geometric copper lengths only. No propagation delay, impedance, return path, polarity or hardware sign-off.'}
base.unchanged()
if(output)write(output,JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify([changed.length,...[result.controlMetrics,...result.runs].map(
 t=>[t.tag??'control',t.maxCombinedMil,t.maxLocalMil,t.topParallelPercent])]))
