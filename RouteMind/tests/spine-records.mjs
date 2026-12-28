// Local, deterministic audit of real host captures. Never feed the
// reference layout into either planner. Only publish aggregate measurements.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {topology} from '../skills/routemind/scripts/copper.mjs'
import {pairScan} from '../skills/routemind/scripts/pairs.mjs'
import {verifyLinked,verifyChains} from '../skills/routemind/scripts/corner-check.mjs'
import {guideBands} from '../skills/routemind/scripts/spine-page.mjs'

const [control,oldTop,oldBoth,newTop,newBoth,output]=process.argv.slice(2)
assert.ok(control&&oldTop&&oldBoth&&newTop&&newBoth,'Expected control and two pairs of captures')
const base=project(control)
const prior=json(new URL('../evidence/linked-x86.json',import.meta.url))
const initial=json(new URL('../evidence/chains-x86.json',import.meta.url))
assert.equal(base.b.digest,prior.control);assert.equal(prior.control,initial.control)
const round=x=>+x.toFixed(6)
const range={minGapMil:3,maxGapMil:9.5}
const nominal={minGapMil:4.99,maxGapMil:5.01}
const total=rows=>rows.reduce((a,b)=>a+b,0)
function measure(b){
 const get=limits=>pairScan(b,limits).pairs.filter(t=>t.positive.startsWith('TMDS_'))
 const near=get(range),tight=get(nominal)
 assert.equal(near.length,4)
 const pairs=near.map(p=>{
  const t=tight.find(r=>r.name===p.name)
  assert.ok(p.legs.every(r=>r.parts===1&&r.pads===5&&!r.looseEnds.length&&!r.vias))
  const n=total(p.legs.map(l=>l.lengthMil))
  const free=total(p.legs.map(l=>l.unpairedMil)),outside=total(t.legs.map(l=>l.unpairedMil))
  return {name:p.name,length:round(n),free:round(free),outside:round(outside),
   near:round(100*(1-free/n)),nominal:round(100*(1-outside/n)),skew:p.skewMil}
 })
 const sum=k=>total(pairs.map(t=>t[k]))
 return {topSegments:total(near.flatMap(p=>p.legs.map(l=>l.lines))),
  topLengthMil:round(sum('length')),outsideNearMil:round(sum('free')),
  nearPercent:round(100*(1-sum('free')/sum('length'))),
  nominalPercent:round(100*(1-sum('outside')/sum('length'))),pairs}
}
function old(dir,record){
 const p=project(join(dir,'poured'))
 assert.equal(p.b.digest,record.pouredSha256)
 const result=measure(p.b)
 assert.ok(Math.abs(result.nearPercent-(record.topParallelPercent??record.parallelPercent))<.000005)
 p.unchanged()
 return result
}
function run(dir,both,baseline){
 const read=f=>json(join(dir,f+'.json'))
 const sample=k=>({...project(join(dir,k)),data:Object.fromEntries(
  ['fmt','net','pads','lines','lengths','drc','cam','pair','bus'].map(n=>[n,read(k+'/host-'+n)]))})
 const a=sample('source'),m=sample('trial'),z=sample('poured'),r=project(join(dir,'rebuild'))
 assert.equal(a.b.digest,both?prior.source:initial.blank)
 assert.equal(a.schematic.digest,base.schematic.digest);assert.ok(a.meta===base.meta)
 const choice=read('selected'),saved=read('recheck')
 const check=both?verifyLinked:verifyChains
 const {plan,verified:v}=check(a,a.data,choice,m,m.data,r,read('rebuild/repour'),z,z.data)
 assert.deepEqual(v,saved);assert.deepEqual(v,read('poured/verified'))
 assert.equal(read('report').mode,both?'trial':'request')
 const solver=both?plan.solver:plan
 assert.deepEqual(choice.selection,solver.defaultSet)
 assert.deepEqual(v.drc,[both?60:40,0,0]);assert.deepEqual(v.opens,[both?40:32,0,0])
 assert.equal(v.status,'HOLD')
 assert.deepEqual(v.electrical.errors,[0,0])
 assert.deepEqual([v.strict.issues,v.differences,v.electrical.warnings],[160,1,151])
 assert.deepEqual([v.contacts,v.reviewChains,v.pads,v.drills,v.pairLegs,v.memoryNets,v.poured.outlines],[40,4,6507,5659,234,160,94])
 assert.equal(v.geometry.added,v.added);assert.equal(v.geometry.otherFiles,both?15:16)
 const after=measure(z.b)
 assert.equal(after.topSegments,v.added-(both?24:0))
 const rule=both?plan.head.rule:plan.env.rule
 assert.equal(rule.gap,5)
 const longest=[]
 for(const [i,n] of choice.selection.entries()){
  const picked=solver.options[i][n]
  const name=v.coverage[i].name,stats=after.pairs.find(t=>t.name===name)
  const before=baseline.pairs.find(t=>t.name===name)
  assert.ok(Math.abs(stats.nominal-picked.pitch.share)<.000005)
  assert.ok(Math.abs(stats.near-picked.coverage.share)<.000005)
  assert.ok(stats.near>before.near&&stats.nominal>before.nominal)
  const bands=guideBands(picked,rule)
  longest.push(round(Math.max(...bands.map(t=>t.gap?.length??0))))
  for(const route of picked.routes){
   const g=topology(z.b,route.net)
   assert.equal(g.tracks.length,route.path.length-1)
   assert.ok(g.tracks.every(s=>s.type==='LINE'&&s.layer===1&&!s.via))
   const seen=route.path.flatMap(pt=>g.pads.filter(p=>Math.hypot(p.center[0]-pt[0],p.center[1]-pt[1])<1e-6).map(p=>p.label))
   assert.deepEqual(seen,route.pads)
  }
 }
 const maxCombinedMil=both?Math.max(...v.channels.map(p=>p.skew)):undefined
 if(both){
  assert.ok(maxCombinedMil<.00001)
  assert.deepEqual(v.geometry.layers.map(l=>l.count),[after.topSegments,24])
 }
 assert.ok(after.outsideNearMil<baseline.outsideNearMil)
 return {source:a.b.digest,trial:v.hash,poured:v.poured.hash,mode:read('report').mode,
  selection:choice.selection,drc:v.drc,opens:v.opens,exposures:v.geometry.added,
  stableFiles:v.geometry.otherFiles,pours:v.poured.outlines,schematicWarnings:v.electrical.warnings,
  strictIssues:v.strict.issues,numberedPinDifferences:v.differences,after,longestUnpairedMil:longest,maxCombinedMil}
}
const controlMetrics=measure(base.b)
const top=old(oldTop,initial.runs.at(-1)),both=old(oldBoth,prior.runs.at(-1))
const topCase=run(newTop,false,top)
const bothCase=run(newBoth,true,both)
const result={sample:'X86-PC four-layer control and two fault patterns, not independent boards',
 task:'Joint centerlines for eight multi-pad TMDS nets. In the second case also repair the opposite layer at eight series capacitors.',
 range,nominal,control:base.b.digest,controlMetrics,top:{before:top,...topCase},linked:{before:both,...bothCase},
 status:'HOLD',limits:'Centerline projections only. Does not establish impedance, propagation delay, return path, loading or physical performance.'}
base.unchanged()
if(output)write(output,JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify([controlMetrics,top,topCase.after,both,bothCase.after].map(
 t=>[t.topSegments,t.topLengthMil,t.nearPercent,t.nominalPercent,t.outsideNearMil])))
