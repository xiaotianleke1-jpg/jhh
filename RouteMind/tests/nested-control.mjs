// Compare a second, unedited repour with the same-engine trial.
// This is a diagnostic attribution test, not permission to accept changes.
import assert from 'node:assert/strict'
import {savedManifestMatches} from './nested-manifest.mjs'
import {readdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {project,write,json} from '../skills/routemind/scripts/agent-host.mjs'
import {isolatePours} from '../skills/routemind/scripts/pair-pours.mjs'
import {verifiedCopperSnapshot} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {outsideFlashes,pourDelta} from '../skills/routemind/scripts/nested-drills.mjs'
import {fileDigests} from '../skills/routemind/scripts/cam-files.mjs'
import {inspected,stableFindings} from '../skills/routemind/scripts/legacy.mjs'
const [root,evidence]=process.argv.slice(2)
const checked=join(root,'checked'),control=join(root,'unchanged'),verified=json(join(checked,'recheck.json'))
const open=dir=>{
 const p=project(dir)
 const data=Object.fromEntries(readdirSync(dir).filter(n=>/^host-\w+\.json$/.test(n))
  .map(n=>[n.slice(5,-5),json(join(dir,n))]))
 assert.equal(p.b.digest,data.lines.value.source)
 return {p,data,s:verifiedCopperSnapshot(p.b,data)}
}
const before=open(join(checked,'source')),trial=open(join(checked,'poured')),after=open(join(control,'poured'))
const raw=json(join(control,'rebuild','repour.json')),saved=project(join(control,'rebuild'))
const {candidate}=isolatePours(before.p.src,saved.src,raw,true,true,true)
assert.ok(candidate===after.p.src&&trial.p.b.digest===verified.repourCheck.hash&&before.p.b.digest===verified.source)
assert.ok(saved.schematic.digest===before.p.schematic.digest&&savedManifestMatches(before.p.meta,saved.meta))
for(const q of [trial.p,after.p])assert.ok(q.schematic.digest===before.p.schematic.digest&&q.meta===before.p.meta)
const parents=[before.data.net.value.target,raw.value.target,after.data.net.value.target,trial.data.net.value.target].map(t=>t.parentProjectUuid)
assert.ok(parents.every(Boolean)&&new Set(parents).size===4)
for(const state of [raw.value.before,raw.value.after]){
 const {rows,rats}=inspected({ok:true,value:{action:'inspect',target:raw.value.target,before:state}},raw.value.target)
 assert.equal(rats.length,0)
 assert.deepEqual(stableFindings(rows),stableFindings(before.s.rows))
}
assert.deepEqual(stableFindings(before.s.rows),stableFindings(after.s.rows))
assert.deepEqual(before.data.bus.value.lengths,after.data.bus.value.lengths)
assert.deepEqual(before.data.lengths.value.pairs,after.data.lengths.value.pairs)
assert.deepEqual(before.data.lines.value.shapes,after.data.lines.value.shapes)
assert.deepEqual(before.s.holes,after.s.holes)
assert.deepEqual(before.s.np,after.s.np)
const a=fileDigests(before.s.files,true),b=fileDigests(after.s.files,true)
const names=Object.keys(a).filter(k=>a[k]!==b[k])
assert.ok(names.every(k=>/\.(?:GTL|GBL|G\d+)$/.test(k)))
const layers=[]
for(const [id,text] of before.s.layers){
 const ctrl=after.s.layers.get(id),edited=trial.s.layers.get(id)
 const same=(a,b)=>outsideFlashes(a).join('/')===outsideFlashes(b).join('/')
 layers.push({id,controlChanged:!same(text,ctrl),trialMatchesControl:same(ctrl,edited),
  controlVsSource:pourDelta(text,ctrl),trialVsControl:pourDelta(ctrl,edited)})
}
const record={input:before.p.b.digest,unchangedAfterRepour:after.p.b.digest,originalDRC:before.s.rows.length,
 controlDRC:after.s.rows.length,controlRatlines:after.s.rats.length,changedFiles:names.length,layers}
for(const p of [before.p,trial.p,after.p,saved])p.unchanged()
if(existsSync(evidence))assert.deepEqual(json(evidence),record)
else write(evidence,record)
console.log('Unedited repour',record.controlDRC,names.length,'layers changed',layers.map(t=>[t.id,t.trialMatchesControl,t.controlVsSource.before,t.trialVsControl.before]))
