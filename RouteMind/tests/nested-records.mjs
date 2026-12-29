// Replays local offline sessions. Only aggregate metrics belong in Git.
import assert from 'node:assert/strict'
import {savedManifestMatches} from './nested-manifest.mjs'
import {existsSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {json,project,write} from '../skills/routemind/scripts/agent-host.mjs'
import {schematicCheck} from '../skills/routemind/scripts/schematic.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {verifiedCopperSnapshot,spacingPlan} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {nestedPlan,nestedTicket,chooseNested,nestedNets,verifyNested,outsideFlashes} from '../skills/routemind/scripts/nested-drills.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {plotDrills} from '../skills/routemind/scripts/board-evidence.mjs'
import {fileDigests} from '../skills/routemind/scripts/cam-files.mjs'
const [root,evidence]=process.argv.slice(2)
assert.ok(root&&evidence)
const previous=json(new URL('../evidence/h610-via-field.json',import.meta.url))
const capture=dir=>{
 const p=project(dir),data=Object.fromEntries(readdirSync(dir).filter(n=>/^host-\w+\.json$/.test(n))
  .map(n=>[n.slice(5,-5),json(join(dir,n))]))
 assert.equal(data.lines.value.source,p.b.digest)
 return {p,data}
}
const {p,data}=capture(join(root,'source')),{src,b,schematic:sch}=p
const session=tag=>capture(join(root,tag))
const {p:fixed,data:retained}=session('retained'),{p:end,data:last}=session('poured')
const saved=project(join(root,'rebuild')),raw=json(join(root,'rebuild','repour.json'))
const request=json(join(root,'selected.json')),expected=json(join(root,'recheck.json'))
assert.equal(b.digest,previous.metrics.hash)
assert.equal(saved.schematic.digest,sch.digest)
assert.ok(savedManifestMatches(p.meta,saved.meta))
for(const q of [fixed,end]){
 assert.equal(q.schematic.digest,sch.digest)
 assert.ok(q.meta===p.meta)
}
const s=verifiedCopperSnapshot(b,data),scan=schematicCheck(src,data,sch),spacing=spacingPlan(src,data,sch)
const plan=nestedPlan(s,data,scan,spacing)
assert.deepEqual(plan.jobs.map(t=>[t.pad.label,t.net,t.drop.length,t.pairs.length]),[['AUDIO1.G3','GND',1,1],['ECT7.1','+5V_DUAL',2,3]])
assert.equal(plan.blocked.length,1)
assert.deepEqual(plan.blocked[0].owners.map(o=>o.ref+'.'+o.pin).sort(),['SSD2.76','SSD2.77'])
assert.equal(plan.blocked[0].reported,false)
assert.deepEqual(nestedTicket(plan,plan.jobs.map(j=>j.key)),request)
assert.deepEqual(nestedNets(b,request,laneNets(laneMap(src))),data.bus.value.lengths.map(t=>t.net))
const {candidate,jobs}=chooseNested(src,plan,request)
assert.ok(candidate===fixed.src)
for(const j of jobs){
 const only=chooseNested(src,plan,nestedTicket(plan,[j.key]))
 const keep=b.rows.filter((_,i)=>!j.drop.some(t=>b.items.get(t.id).index===i))
 assert.ok(only.candidate===keep.join('\n'))
}
const omit=new Set(jobs.flatMap(j=>j.drop.map(t=>b.items.get(t.id).index)))
assert.equal(omit.size,3)
assert.ok(b.rows.filter((_,i)=>!omit.has(i)).join('\n')===fixed.src)
assert.equal(fixed.b.inventory.LINE,b.inventory.LINE)
assert.equal(fixed.b.inventory.VIA,b.inventory.VIA-3)
const r=verifiedCopperSnapshot(fixed.b,retained),after=plotDrills(r,retained)
for(const [id,text] of s.layers)assert.deepEqual(outsideFlashes(text),outsideFlashes(r.layers.get(id)))
assert.equal(after.pairs.length,1)
assert.deepEqual(after.pairs[0].a.owners.concat(after.pairs[0].b.owners),plan.blocked[0].owners)
const v=verifyNested(src,data,sch,request,saved.src,raw,end.src,last,retained)
assert.deepEqual(v,expected)
assert.equal(v.status,'HOLD')
assert.equal(v.proofCopy,'retained')
assert.equal(v.hash,sha(candidate))
assert.deepEqual(v.drc,[777,773])
assert.deepEqual(v.holes,[776,772])
assert.deepEqual(v.ratlines,[0,0])
assert.deepEqual(v.plated,[7796,7793])
assert.deepEqual(v.overlapCounts,[4,1])
assert.deepEqual([v.tracks,v.drills,v.fixedMarks,v.fixedFiles,v.layers,v.formatErrors],[32427,6637,7815,12,6,1380])
assert.deepEqual(v.measured.map(t=>[t.net,t.native]),[['GND',true],['+5V_DUAL',true]])
assert.deepEqual(v.altered,[])
assert.equal(v.repourCheck.pours,109)
assert.equal(v.repourCheck.drc,773)
assert.equal(v.repourCheck.rejected,v.repourCheck.altered.length>0)
if(v.repourCheck.rejected){
 assert.throws(()=>verifyNested(src,data,sch,request,saved.src,raw,end.src,last),/过孔以外的铜层光绘变化/)
}
assert.throws(()=>verifyNested(src,data,sch,request,saved.src,raw,end.src,last,last),/独立副本/)
// Ambiguous device metadata, an unequal netlist, or a single missing
// copper-layer flash must each block the affected pad at preview time.
const hit=jobs[1],target=data.pads.value.components.find(t=>t.ref==='ECT7')
const component=data.pair.value.pcb.components[target.uid],props=component.props
const channels=data.pair.value.pcb,change={...component,props:{...props,Footprint:'invalid'}}
const altered={...data,pair:{...data.pair,value:{...data.pair.value,pcb:{...channels,components:{...channels.components,[target.uid]:change}}}}}
const veto=(snapshot,capture=data)=>{
 const q=nestedPlan(snapshot,capture,scan,spacing)
 assert.deepEqual(q.jobs.map(t=>t.key),[jobs[0].key])
 assert.ok(q.blocked.some(t=>t.id===hit.key&&t.reason))
}
veto(s,altered)
const read=s.b.rows.findIndex(t=>t.startsWith('{"type":"DOCHEAD"')&&t.includes('"uuid":"'+props.Device+'"'))
const at=s.b.rows.findIndex((t,i)=>i>read&&t.startsWith('{"type":"META"')&&t.includes(target.fp))
assert.ok(read>=0&&at>read)
const rows=b.rows.slice()
rows[at]=rows[at].replace(target.fp,'unknown')
veto({...s,b:{...b,rows}})
const layers=new Map(s.layers),id=hit.pad.layers.at(-1),text=layers.get(id)
const [x,y]=hit.pad.center.map((n,i)=>Math.round((n-s.origin[i])*2540))
const mark='G01X'+x+'Y'+y+'D03*'
assert.ok(text.includes(mark))
layers.set(id,text.replace(mark,'G01X'+(x+20)+'Y'+y+'D03*'))
veto({...s,layers})
const metrics={...v}
delete metrics.items
const before=fileDigests(s.files,true),afterFiles=fileDigests(r.files,true)
const unchanged=Object.keys(before).filter(name=>before[name]===afterFiles[name]).length
assert.equal(unchanged,12)
const record={upstream:previous.upstream,sample:previous.sample,
 assumptions:[...previous.assumptions,'Public sample, simulated review of two plated pads. Retain original pours. No manufacturing approval.'],
 independentSessions:4,unchanged,remainingCoincidentPair:'SSD2.76 / SSD2.77',retainedNetDifferences:data.pair.value.comparison.diff.length,
 groups:jobs.map(j=>({label:j.pad.label,net:j.net,removed:j.drop.length,cleared:j.pairs.length,
  minimumDrillMarginMil:Math.min(...j.drop.map(t=>t.margin.drill)),minimumCopperMarginMil:Math.min(...j.drop.map(t=>t.margin.copper))})),metrics}
for(const q of [p,fixed,end,saved])q.unchanged()
if(existsSync(evidence))assert.deepEqual(json(evidence),record)
else write(evidence,record)
console.log('Retained',v.drc,v.overlapCounts,'| repour excluded layers',v.repourCheck.altered.map(c=>c.id))
