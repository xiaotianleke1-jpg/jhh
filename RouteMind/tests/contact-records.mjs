// Replay three independent JLCEDA sessions. Only anonymized counts and
// aggregate measurements are published. The rejected board is never shipped.
import assert from 'node:assert/strict'
import {readdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {savedManifestMatches} from './nested-manifest.mjs'
import {json,project,write} from '../skills/routemind/scripts/agent-host.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {plotDrills} from '../skills/routemind/scripts/board-evidence.mjs'
import {verifiedCopperSnapshot} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {laneNets,laneMap} from '../skills/routemind/scripts/lanes.mjs'
import {fileDigests} from '../skills/routemind/scripts/cam-files.mjs'
import {chooseLocked,contactNets,lockTicket,verifyLocked} from '../skills/routemind/scripts/locked-options.mjs'
const [home,output]=process.argv.slice(2)
assert.ok(home&&output)
const root=join(home,'recorded')
const previous=json(new URL('../evidence/h610-nested.json',import.meta.url))
const capture=dir=>{
 const p=project(dir),data=Object.fromEntries(readdirSync(dir).filter(n=>/^host-\w+\.json$/.test(n))
  .map(n=>[n.slice(5,-5),json(join(dir,n))]))
 assert.equal(data.lines.value.source,p.b.digest)
 return {p,data}
}
const {p,data}=capture(join(root,'source')),{src,b,schematic:sch}=p
const {p:end,data:last}=capture(join(root,'poured'))
const saved=project(join(root,'rebuild')),raw=json(join(root,'rebuild','repour.json'))
assert.equal(b.digest,previous.metrics.hash)
assert.equal(saved.schematic.digest,sch.digest)
assert.ok(savedManifestMatches(p.meta,saved.meta))
assert.equal(end.schematic.digest,sch.digest)
assert.equal(end.meta,p.meta)
const plan=json(join(home,'plan.json')),request=json(join(root,'selected.json'))
assert.deepEqual(request,lockTicket(plan,plan.jobs.map(j=>j.key)))
assert.ok(request.acceptLongMove&&request.acceptContactReview&&request.acceptTraceReview&&request.acceptAnnular)
assert.deepEqual(contactNets(b,request,laneNets(laneMap(src))),data.bus.value.lengths.map(t=>t.net))
const {jobs,candidate}=chooseLocked(src,plan,request)
assert.equal(sha(candidate),json(join(home,'assumptions.json')).proposal)
const changes=jobs.flatMap(t=>t.changes),old=new Set(changes.map(t=>b.items.get(t.id).index))
assert.deepEqual([jobs.length,changes.length,jobs.flatMap(t=>t.details).length],[29,145,203])
assert.equal(old.size,changes.length)
const edited=candidate.split('\n')
assert.equal(b.rows.length,edited.length)
for(const [i,row] of b.rows.entries())assert.equal(row!==edited[i],old.has(i))
const contactJobs=jobs.filter(j=>j.changes.some(t=>t.tracks.some(a=>a.ring)))
assert.equal(contactJobs.length,4)
const only=lockTicket(plan,[contactJobs[0].key])
assert.ok(only.acceptAnnular&&!only.acceptLongMove)
assert.deepEqual(chooseLocked(src,plan,only).jobs,[contactJobs[0]])
for(const bad of [{acceptLongMove:false},{acceptContactReview:false},{acceptAnnular:false},{rings:false},
 {reviewed:request.reviewed.slice().reverse()},{sha256:previous.metrics.source}]){
 assert.throws(()=>chooseLocked(src,plan,{...request,...bad}))
}
const v=verifyLocked(src,data,sch,request,saved.src,raw,end.src,last)
assert.deepEqual(v,json(join(root,'recheck.json')))
const report=json(join(root,'report.json'))
assert.deepEqual(report.trial,v)
assert.deepEqual(report.contactField,{groups:29,pairs:203})
assert.equal(v.status,'HOLD')
assert.deepEqual(v.drc,[773,570])
assert.deepEqual(v.holes,[772,569])
assert.deepEqual(v.ratlines,[0,0])
assert.deepEqual([v.tracks,v.drills,v.fixedMarks,v.fixedFiles,v.layers,v.formatErrors],[32427,6637,7670,12,6,1380])
assert.deepEqual([v.traceCount,v.annular,v.longMoves,v.lengths,v.pairCount,v.measured.length],[12,9,38,170,156,10])
assert.equal(v.artwork.layers.length,6)
assert.equal(v.reviewOnly,true)
assert.equal(v.artwork.layers.reduce((n,t)=>n+t.fill.outside+t.stroke.outside,0),v.artwork.outside)
assert.equal(v.artwork.outside,1897)
assert.equal(v.transient,566)
assert.equal(v.pours,109)
assert.equal(v.lockedBefore,v.lockedAfter)
assert.ok(v.measured.every(t=>Number.isFinite(t.length)))
const a=verifiedCopperSnapshot(b,data),z=verifiedCopperSnapshot(end.b,last)
const start=plotDrills(a,data),finish=plotDrills(z,last)
assert.equal(start.pairs.length,1)
assert.deepEqual(start.pairs,finish.pairs)
const files=fileDigests(a.files,true),results=fileDigests(z.files,true)
const unchanged=Object.keys(files).filter(n=>files[n]===results[n]).length
assert.equal(unchanged,12)
const metrics={...v,artwork:{...v.artwork,layers:v.artwork.layers.map(({outside,...summary})=>summary)}}
delete metrics.items
const record={upstream:previous.upstream,sample:previous.sample,
 assumptions:[...previous.assumptions,'Disposable public sample only. Simulated review of 29 locked via groups including annular contacts and longer travel. Reject repour due to differences outside the affected area.'],
 independentSessions:3,groups:jobs.length,annularGroups:contactJobs.length,unchanged,remainingCoincidentPair:previous.remainingCoincidentPair,
 retainedNetDifferences:data.pair.value.comparison.diff.length,metrics}
for(const q of [p,end,saved])q.unchanged()
if(existsSync(output))assert.deepEqual(json(output),record)
else write(output,record)
console.log('Expected HOLD with artwork veto:',v.drc,v.artwork.outside,'outside',v.artwork.radiusMil,'mil')
