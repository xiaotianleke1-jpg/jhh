// Each example starts from the same public PCB, never the previous result.
// In the numbered series A7 stays intact. The extra A3-only control tests
// whether two different single opens on that same byte behave identically.
import assert from 'node:assert/strict'
import {crossStop,scatteredNames,distributionOf} from './scattered-samples.mjs'

export const subsetSamples=new Map([
 [1,{variant:'single',file:'h610-inner-a6',numbers:[6],removed:78,added:47}],
 [2,{variant:'pair',file:'h610-inner-a56',numbers:[5,6],removed:159,added:107}],
 [3,{variant:'trio',file:'h610-inner-a456',numbers:[4,5,6],removed:226,added:159}],
 [4,{variant:'four-blocked',file:'h610-inner-a3456-blocked',numbers:[3,4,5,6],removed:244,blocked:true}],
 [5,{variant:'five-blocked',file:'h610-inner-a23456-blocked',numbers:[2,3,4,5,6],removed:290,blocked:true}],
 [6,{variant:'six',file:'h610-inner-a123456',numbers:[1,2,3,4,5,6],removed:351,added:243}],
 [7,{variant:'seven',file:'h610-inner-a0123456',numbers:[0,1,2,3,4,5,6],removed:379,added:295}],
 ['blocked',{variant:'blocked',file:'h610-inner-a3-blocked',numbers:[3],removed:18,blocked:true}]
])

const round=n=>+n.toFixed(6)
const net=n=>'M_DATA_A'+n
const group=Array.from({length:8},(_,i)=>net(i))
const sources=new Map([
 [1,'48a867267f78804c8df864dc2e9a5b43948e0292eb078f21dadb8fe46dd6bd8b'],
 [2,'f63d0d6843c5742768153e1f82a9fc254c7e04c092a87d1b4bcd05fe1961363a'],
 [3,'3afbbd5b3c12f44e138c47666da89093442ee6b29cdfd6fed3ad9f8fa8ac98be'],
 [4,'ef67947ab560b47d282e3a9987b8949a9f2add0358690402bf554e277492b35c'],
 [5,'c13160c5fb13bd87118a1241f04b01a4a2996bb33ed85256b3156d942b2f48bc'],
 [6,'672a87d2ef57bff9e711aee4c09e37c1c27cfcbaf8c47b01701ab90ff946fbac'],
 [7,'5d2ee3f7c79e57ebba24ee9425d7f5ae5acb7c0b9480d6260c2c682716364788'],
 ['blocked','e6c52c3fd633cfa14a9e916aabea0edf82ac763054519521b83f524bd8b5d36b']
])

// Check the refusal and read-only comparison independently of the UI.
// A stop must never carry an accepted board, a routing request or geometry.
function verifyRefusal(item,nets,retained,across=false){
 const v=item.metrics
 assert.deepEqual(Object.keys(item).sort(),['condition','metrics','original','removed','upstream','variant'])
 assert.equal(item.condition,'Controlled copy only. Only the inner tracks of '+nets.join(', ')+' were removed. No accepted route. No candidate or repour.')
 assert.deepEqual(Object.keys(v).sort(),['candidate','detour','drc','missing','ratlines','reason','sheets','source','status'])
 assert.equal(item.paths,undefined)
 assert.deepEqual(v.missing,nets)
 assert.deepEqual([v.candidate,v.ratlines,v.drc],[false,nets.length,1064+nets.length*2])
 const n=across?1:nets.length,target=across?3075.927168:3073.125871
 assert.equal(v.reason,'A/0 最多找到 '+n+' / '+n+' 条路径，未通过本次补线检查。长度未达要求 M_DATA_A3，当前 3086.682105 mil，目标 '+target+' ± 5 mil')
 const {detour:d}=v
 assert.deepEqual(Object.keys(d).sort(),['baseMil','bound',...across?['byGroup']:[],'net','probes','stepMil'])
 if(across)assert.deepEqual(d.byGroup,distributionOf(crossStop))
 assert.deepEqual([d.net,d.baseMil,d.stepMil],[net(3),3087.19779,1])
 assert.deepEqual(d.bound,{net:net(3),stepMil:.5,widthMil:4.2,gapMil:4,lowerMil:3082.921327,limitMil:round(target+5),excessMil:across?1.994159:4.795456})
 assert.equal(round(d.bound.lowerMil-d.bound.limitMil),d.bound.excessMil)
 assert.deepEqual(d.probes.map(t=>t.net),retained)
 for(const row of d.probes){
  const [rawMil,segments]=row.net===net(0)?[2999.599811,8]:row.net===net(1)?[3028.143966,9]:[d.baseMil,0]
  assert.deepEqual(row,{net:row.net,rawMil,shorterMil:round(d.baseMil-rawMil),segments,locked:segments})
 }
}

export function verifySeries(read,ref){
 const blocked=read(crossStop.file),expected=scatteredNames(crossStop)
 assert.deepEqual([blocked.upstream,blocked.original,blocked.metrics.sheets],[ref.upstream,ref.original,ref.metrics.sheets])
 assert.deepEqual([blocked.variant,blocked.removed,blocked.metrics.source,blocked.metrics.status],
  [crossStop.key,crossStop.removed,crossStop.source,'HOLD'])
 verifyRefusal(blocked,expected,group.filter(n=>!expected.includes(n)),true)
 // Both exercises remove exactly one line in each of A/0 and A/2.
 // The same strobe peers must yield the same target in this comparison.
 assert.equal(read('h610-inner-split2').metrics.groups.find(t=>t.group==='A/0').timing.targetMil,
  round(blocked.metrics.detour.bound.limitMil-5))
 const fixed=new Map()
 const spreads=new Map([[1,123.798533],[2,123.798533],[3,81.453861],[6,10.615474],[7,7.164914]])
 const temporary=new Map([[1,0],[2,0],[3,3],[6,18],[7,23]])
 for(const [key,sample] of subsetSamples){
  const item=read(sample.file),v=item.metrics,nets=sample.numbers.map(net),count=nets.length
  const retained=group.filter(n=>!nets.includes(n))
  assert.deepEqual([item.upstream,item.original,v.sheets],[ref.upstream,ref.original,ref.metrics.sheets])
  assert.deepEqual([item.variant,item.removed,v.source,v.status],[sample.variant,sample.removed,sources.get(key),'HOLD'])
  if(sample.blocked){verifyRefusal(item,nets,retained);continue}
  assert.deepEqual([v.group,v.layer,v.lines,v.vias,v.files,v.netsChecked,v.unchanged,v.formatErrors],
   ['A/0',15,sample.added,0,21,160,160-count,1380])
  assert.deepEqual(v.ratlines,[count,0,0,0])
  assert.equal(v.stale,temporary.get(key))
  assert.deepEqual(v.drc,[1064+count*2,1064+v.stale,1064,1064])
  assert.deepEqual(v.routeChanged,[15])
  assert.deepEqual(v.partial.routed,nets)
  assert.deepEqual(item.paths.map(t=>t.net),nets)
  assert.deepEqual(v.partial.retained.map(t=>t.net),retained)
  for(const t of v.partial.retained){
   if(fixed.has(t.net))assert.equal(t.lengthMil,fixed.get(t.net))
   fixed.set(t.net,t.lengthMil)
  }
  assert.equal(item.paths.reduce((n,t)=>n+t.segments,0),sample.added)
  assert.deepEqual([v.timing.targetMil,v.toleranceMil],[3073.125871,5])
  assert.equal(v.maxDeviationMil,round(Math.max(...item.paths.map(t=>Math.abs(t.lengthMil-v.timing.targetMil)))))
  assert.ok(v.maxDeviationMil<=5&&v.gaps.toExistingMil>=4&&(count===1?v.gaps.betweenMil===null:v.gaps.betweenMil>=4))
  const lengths=[...v.partial.retained,...item.paths].map(t=>t.lengthMil)
  assert.equal(v.spreadMil,round(Math.max(...lengths)-Math.min(...lengths)))
  assert.equal(v.spreadMil,spreads.get(key))
 }
}
