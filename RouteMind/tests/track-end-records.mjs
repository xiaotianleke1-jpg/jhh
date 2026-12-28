// Offline verification of five native inspections of the public H610 example.
// No CAD access, original project writes or distribution of raw captures.
import assert from 'node:assert/strict'
import {basename,join} from 'node:path'
import {existsSync,mkdirSync,readdirSync} from 'node:fs'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {verifiedCopperSnapshot} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {schematicCheck} from '../skills/routemind/scripts/schematic.mjs'
import {stableFindings} from '../skills/routemind/scripts/legacy.mjs'
import {fileDigests} from '../skills/routemind/scripts/cam-files.mjs'
import {boardReport} from '../skills/routemind/scripts/board-evidence.mjs'
import {trackEndPlan,chooseEnd,verifyEnd} from '../skills/routemind/scripts/track-ends.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'

const [root,evidence,out]=process.argv.slice(2)
assert.ok(root,'Specify the replay root with h610-identify-control and h610-track-end')
const prior=json(new URL('../evidence/h610-locked-vias.json',import.meta.url))
const sessions=new Set()
function register(target){
 const id=target.parentProjectUuid
 assert.ok(id&&!sessions.has(id))
 sessions.add(id)
}
function capture(dir){
 const p=project(dir)
 const data=Object.fromEntries(readdirSync(dir).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(dir,n))]))
 register(data.net.value.target)
 const s=verifiedCopperSnapshot(p.b,data)
 const scan=schematicCheck(p.src,data,p.schematic)
 assert.equal(s.rats.length,0)
 assert.equal(s.rows.filter(row=>row.errorObjType==='Netlist Error').length,1)
 assert.equal(s.rows.filter(row=>row.errorObjType==='Hole to Hole').length,836)
 return {p,data,s,scan}
}
function control(){
 const dir=join(root,'h610-identify-control')
 const left=capture(join(dir,'source')),right=capture(join(dir,'ids'))
 assert.equal(left.p.b.digest,prior.result.hash)
 assert.ok(left.p.meta===right.p.meta)
 assert.equal(left.p.schematic.digest,right.p.schematic.digest)
 const refs=left.scan.channels.map(c=>c.ref).sort()
 assert.deepEqual(refs,['CPU1','PCH1'])
 let src=left.p.src
 for(const {from,to} of left.scan.channels){
  const name=v=>'"Channel ID":"'+v+'"'
  const ix=src.indexOf(name(from))
  assert.ok(ix>=0&&ix===src.lastIndexOf(name(from)))
  src=src.replace(name(from),()=>name(to))
 }
 assert.ok(src===right.p.src)
 assert.equal(right.scan.channels.length,0)
 assert.equal(left.s.rows.length,838)
 assert.deepEqual(stableFindings(left.s.rows),stableFindings(right.s.rows))
 assert.deepEqual(left.data.pair.value.comparison,right.data.pair.value.comparison)
 assert.deepEqual(fileDigests(left.s.files,true),fileDigests(right.s.files,true))
 assert.equal(left.s.files.size,21)
 return {refs,channels:[2,0],drc:[838,838],netlistErrors:[1,1],ratlines:[0,0],unchangedOutputs:21,
  sheets:left.p.schematic.digest}
}
const ids=control()
const dir=join(root,'h610-track-end')
const a=capture(join(dir,'source')),z=capture(join(dir,'poured'))
const saved=project(join(dir,'rebuild')),raw=json(join(dir,'rebuild','repour.json')),request=json(join(dir,'selected.json'))
register(raw.value.target)
assert.equal(sessions.size,5)
assert.equal(a.p.b.digest,prior.result.hash)
assert.equal(a.p.schematic.digest,ids.sheets)
assert.equal(z.p.schematic.digest,ids.sheets)
assert.ok(a.p.meta===z.p.meta)
assert.equal(request.trim,.8)
const board=boardReport(a.s,a.data,a.scan)
const {source,...before}=board,{source:end,...after}=boardReport(z.s,z.data,z.scan)
assert.deepEqual(before,after)
assert.equal(board.nativeError,true)
assert.deepEqual(board.summary,{equalConnected:1046,terminals:5709,unequal:0,oneSide:10,channelDifferences:2,
 nativeRows:1064,oneSidedRowsMatched:1046,caseGroups:9,caseRefs:33,unresolved:0,plated:7796,nonplated:22,slots:109,
 withOwner:7805,overlapPairs:4,viaPairs:0,noNativePair:1,topFromDevice:1329,pendingDevicePads:148,footprintHints:660})
assert.ok(board.missing.every(p=>p.schematic===null&&p.pcb===''&&p.drill))
const label=h=>h.owners.map(t=>t.ref?t.ref+'.'+t.pin:t.id).join(',')
const contacts=board.pairs.map(({a,b,reported,coincident})=>({items:[label(a),label(b)],reported,coincident}))
assert.deepEqual(contacts.filter(p=>!p.reported).flatMap(p=>p.items).sort(),['SSD2.76','SSD2.77'])
let held
assert.throws(()=>verifyEnd(a.p.src,a.data,a.p.schematic,request,saved.src,raw,z.p.src,z.data),
 e=>{held=e.review;return held?.failed===true&&/其余铜层光绘变化/.test(e.message)})
assert.equal(held.hash,end)
assert.equal(held.source,source)
assert.deepEqual(held.drc,[838,837])
assert.equal(held.copperChanges.length,1)
const {changes,...detail}=held.copperChanges[0]
assert.equal(changes.length,5)
assert.deepEqual(detail,{layer:1,kind:'pour',count:5,arcs:2,maxEndpointMicrons:.25807})
const record={upstream:prior.upstream,sample:prior.sample,prior:prior.result.hash,
 assumptions:[prior.priorAssumption,prior.assumption,'Public test copy only. Assumed permission to try one locked endpoint. Separate channel ID control. Trial rejected due to changed copper.'],
 control:ids,findings:board.summary,missingWithDrills:board.missing.map(p=>p.label),contacts,result:{...held,copperChanges:[detail]}}
if(out){
 const input=join(root,'h610-lock-review','poured')
 const {candidate}=chooseEnd(a.p.src,trackEndPlan(a.p.src,a.data,a.p.schematic),request)
 const inspect=(path,meta,src)=>{
  const ref={source:a,poured:z}[basename(path)]
  assert.ok(ref&&meta===ref.p.meta&&src===ref.p.src)
  mkdirSync(path)
  return {data:ref.data}
 }
 const rebuild=(path,meta,src)=>{
  assert.ok(basename(path)==='rebuild'&&meta===a.p.meta&&src===candidate)
  mkdirSync(path)
  return {saved:saved.src,raw}
 }
 assert.throws(()=>runAgent(input,{out,request,repour:true,inspect,rebuild}),/其余铜层光绘变化/)
 const report=json(join(out,'report.json'))
 assert.ok(report.failed&&!report.trial&&!existsSync(join(out,'recheck.json')))
 assert.deepEqual(report.boardEvidence,board.summary)
 assert.deepEqual(json(join(out,'track-end-held.json')),held)
 for(const name of ['board-evidence','track-ends','track-end-held','index'])assert.ok(existsSync(join(out,name+'.html')))
}
if(evidence){
 if(existsSync(evidence))assert.deepEqual(json(evidence),record)
 else write(evidence,record)
}
console.log('5 native sessions checked. Channel control still fails. Track trial rejected on L1 pour.',detail)
