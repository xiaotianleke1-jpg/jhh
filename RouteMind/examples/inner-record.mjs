// Shared by the offline evidence page and the entrance page. Independent
// samples may have the same number of opens, but not the same byte map.
import assert from 'node:assert/strict'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'
import {scatteredSamples,scatteredRecordsByKey,manualSample,scatteredNames,indicesOf,distributionOf} from './scattered-samples.mjs'
import {offsetReading} from './inner-offset.mjs'
import {subsetSamples} from './inner-series.mjs'

// Count the two variants of each complete-group test separately. The
// extra manual record for split28 shares its input with the auto case.
export const memoryCount=subsetSamples.size+3*2+scatteredRecordsByKey.size

const hash=x=>assert.match(x,/^[a-f0-9]{64}$/)
const compare=(a,b)=>a.localeCompare(b,'en',{numeric:true})

// Restoring 32 nets in a separate experiment gives us an independent
// record of each physical endpoint, the original fanout and layer change.
// Only the opened nets can contribute width transitions to a new report.
function sameBoard(item,ref){
 const {metrics:m,paths}=item
 assert.equal(item.upstream,ref.upstream)
 assert.equal(m.tracksBefore+item.removed,ref.metrics.tracksBefore+ref.removed)
 for(const k of ['viasBefore','pads'])assert.equal(m[k],ref.metrics[k])
 for(const path of paths){
  const pin=ref.paths.find(t=>t.net===path.net)
  assert.ok(pin)
  for(const k of ['source','dest','beforeMil'])assert.equal(path[k],pin[k])
 }
 const selected=changes=>(changes??[]).filter(t=>m.partial.routed.includes(t.net))
 assert.deepEqual(m.transitions??[],selected(ref.metrics.transitions))
 for(const g of m.groups){
  const prior=ref.metrics.groups.find(t=>t.group===g.group)
  assert.ok(prior)
  for(const k of ['strobe','nets','risk'])assert.deepEqual(g[k],prior[k])
  assert.equal(g.timing.strobeMil,prior.timing.strobeMil)
  const {transitions,...rules}=prior.rules,active=selected(transitions)
  assert.deepEqual(g.rules,active.length?{...rules,transitions:active}:rules)
  for(const peer of prior.timing.peers)assert.deepEqual(g.timing.peers.find(t=>t.group===peer.group),peer)
 }
}

export function inspect(item,ref,variant,count,cut,slots,manual){
 const {metrics:m,paths}=item
 assert.equal(item.original,ref.original)
 assert.equal(m.sheets,ref.metrics.sheets)
 assert.equal(item.removed,cut)
 assert.equal(item.variant,variant)
 for(const id of [m.source,m.controlSha256,m.hash,m.isolatedSha256])hash(id)
 assert.equal(new Set([item.original,m.source,m.controlSha256,m.hash,m.isolatedSha256]).size,5)
 assert.deepEqual([m.status,m.type,m.from,m.to,m.layer,m.widthMil,m.vias,m.files,m.rebuilt],
  ['HOLD','route-inner-bank','CPU1','DIMMA1',15,4.2,0,21,109])
 assert.deepEqual([m.netsChecked,m.unchanged,m.formatErrors,m.avoid.length],[160,160-count,1380,+manual])
 assert.deepEqual(m.ratlines,[count,0,0,0])
 assert.ok(Number.isInteger(m.stale)&&m.stale>=0)
 assert.deepEqual(m.drc,[1064+count*2,1064+m.stale,1064,1064])
 assert.deepEqual(m.routeChanged,[15])
 assert.equal(new Set(m.plots.map(t=>t.layer)).size,6)
 assert.equal(m.plots.length,6)
 assert.equal(m.plots.filter(t=>t.layer===15).length,1)
 for(const plot of m.plots)assert.equal(plot.added,plot.layer===15?m.lines:0)
 assert.ok(m.gaps.toExistingMil>=4&&(count===1?m.gaps.betweenMil===null:m.gaps.betweenMil>=4))
 assert.equal(paths.length,count)
 assert.equal(paths.reduce((num,t)=>num+t.segments,0),m.lines)
 for(const t of paths){
  assert.ok(Number.isSafeInteger(t.segments)&&t.segments>0&&t.lengthMil>t.beforeMil&&t.beforeMil>0)
  assert.match(t.source,/^CPU1\.[A-Z0-9]+$/)
  assert.match(t.dest,/^DIMMA1\.\d+$/)
 }
 const chart=innerLengths(m,paths)
 const net=i=>'M_DATA_A'+i
 const bySlot=i=>Array.from({length:8},(_,k)=>net(8*i+k))
 const across=scatteredRecordsByKey.get(variant)
 const groups=across?indicesOf(across):count<8?[0]:slots
 assert.deepEqual(paths.map(t=>t.net).sort(compare),across?scatteredNames(across):count<8?slots.map(net):slots.flatMap(bySlot))
 if(across){
  assert.equal(manual,across===manualSample)
  assert.deepEqual(m.avoid,across.avoid??[])
  if(!manual)assert.equal(m.review,undefined)
  sameBoard(item,ref)
  assert.deepEqual([m.source,m.hash,m.lines],[across.source,across.candidate,across.added])
  assert.deepEqual(m.partial.byGroup,distributionOf(across))
  assert.equal(m.partial.retained.length,8*groups.length-count)
  assert.equal(m.boundaries.length,groups.length*(groups.length-1)/2)
  assert.ok(m.boundaries.every(t=>Number.isFinite(t.gapMil)&&t.gapMil>=m.gaps.betweenMil))
  assert.equal(m.stale,across.stale)
  assert.deepEqual(m.controlChanged,[1,2,15,16,17,18])
  assert.deepEqual(m.risk,{channel:true,reversedStrobe:true,locked:true})
  assert.equal(m.maxDeviationMil,chart.maxDeviationMil)
  const expected=indicesOf(across),comparisons=Array.from({length:8},(_,i)=>i)
   .filter(i=>!expected.includes(i)).map(i=>'A/'+i)
  const pairs=[]
  for(const [i,g] of m.groups.entries()){
   assert.deepEqual(g.timing.peers.map(t=>t.group),comparisons)
   const segments=paths.filter(t=>g.nets.includes(t.net)).reduce((s,t)=>s+t.segments,0)
   assert.equal(segments,g.lines)
   for(const other of m.groups.slice(i+1))pairs.push([g.group,other.group])
  }
  assert.deepEqual(m.boundaries.map(t=>t.groups),pairs)
  for(const b of m.boundaries){
   assert.ok(b.nets.length===2&&b.parts.length===2)
   for(const [i,group] of b.groups.entries()){
    assert.ok(m.partial.byGroup.find(t=>t.group===group).routed.includes(b.nets[i]))
    const line=paths.find(t=>t.net===b.nets[i])
    assert.ok(Number.isSafeInteger(b.parts[i])&&b.parts[i]>=0&&b.parts[i]<line.segments)
   }
  }
 }
 assert.deepEqual(chart.groups.map(t=>t.group),groups.map(i=>'A/'+i))
 for(const [i,t] of chart.groups.entries()){
  assert.deepEqual(t.items.map(n=>n.net),bySlot(groups[i]))
  assert.equal(t.peers,8-groups.length)
 }
 return {variant,count,source:m.source,artifact:m.isolatedSha256,chart,lines:m.lines,
  ratlines:m.ratlines,drc:m.drc,stale:m.stale,unchanged:m.unchanged,avoid:m.avoid}
}

function verifyOffset(source,updated){
 const a=source.metrics,b=updated.metrics
 for(const field of ['source','sheets','partial','groups','widthMil','lines','boundaries'])
  assert.deepEqual(a[field],b[field],field)
 assert.notEqual(a.isolatedSha256,b.isolatedSha256)
 // These summaries have equal lengths and segment counts. Movement is
 // established separately by comparing every bend in the native replay.
 assert.deepEqual(source.paths,updated.paths)
 const local={net:'M_DATA_A9',peer:'M_DATA_A11',before:{start:-9,run:139,offset:19},
  neighbor:{start:7,run:139,offset:74},frame:[40,24],widthMil:4.2,boxGapMil:12,wireGapMil:4,shiftMil:42}
 const gapMil=+offsetReading(local,local.shiftMil).boxGap.toFixed(6)
 const controls={before:'63c2dbed649b3d3fb676f70085752d71417afc91c2f464580c77851fc5688895',
  after:'1291bea5418d3527f31cec469d16f7583626d0ece2f63d9f8d2b7b43fa3342c3',changedCacheRows:109,
  files:21,changedLayers:[],ratlines:28}
 assert.deepEqual([a.controlSha256,b.controlSha256],[controls.before,controls.after])
 assert.deepEqual(b.review,{changed:[local.net],zones:[{net:local.net,part:13,gapMil}],local,controls})
 assert.deepEqual(local.frame,[b.avoid[0][2]-b.avoid[0][0],b.avoid[0][3]-b.avoid[0][1]])
 assert.ok(local.widthMil===b.widthMil&&gapMil>=local.boxGapMil)
 for(const name of [local.net,local.peer])assert.ok(b.partial.routed.includes(name))
 return {changed:[local.net],local,gapMil}
}

export function scatteredRecords(read,ref){
 const retained=new Map()
 return [...scatteredSamples].map(([key,t])=>{
  const record=read(t.file),count=t.numbers.length
  const v=inspect(record,ref,key,count,t.removed,indicesOf(t),false)
  for(const {net,lengthMil} of record.metrics.partial.retained){
   if(retained.has(net))assert.equal(lengthMil,retained.get(net),net)
   retained.set(net,lengthMil)
  }
  const variants=[{...v,file:t.file+'.json'}]
  if(key==='split28'){
   const manual=read(manualSample.file)
   const version=inspect(manual,ref,manualSample.key,count,t.removed,indicesOf(t),true)
   variants.push({...version,...verifyOffset(record,manual),file:manualSample.file+'.json'})
  }
  return {key,count,cut:t.removed,parts:distributionOf(t).map(g=>g.routed.length),variants}
 })
}
