import test from 'node:test'
import assert from 'node:assert/strict'
import {aggregate} from '../overview.mjs'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'
import {restoreInnerTracks} from '../skills/routemind/scripts/inner-bank.mjs'

function fixture(count,subset=false){
 const plans=[],jobs=[],groups=[],risk={channel:false,reversedStrobe:false,locked:true}
 for(let index=0;index<count;index++){
  const data=Array.from({length:8},(_,n)=>'D'+(index*8+n)),target=100+index
  const timing={strobeMil:target-1,targetMil:target,offsetMil:1,
   peers:[0,1,1,3].map((offsetMil,i)=>({group:'A/'+(4+i),offsetMil}))}
  const group='A/'+index,links=[],selected=subset?data.slice(0,2):data
  for(const [i,net] of selected.entries()){
   const at=[0,i*10],end=[target-10,i*10],path=[[-10,i*10],at],source=net+'.1',dest=net+'.2'
   links.push({net,at,source,dest,path,pad:{center:end,r:5},drill:{id:net+'-via',r:4}})
   jobs.push({net,source,dest,via:net+'-via',viaDiameter:8,padDiameter:10,fanout:path,beforeMil:10,
    path:[at,end],added:[net+'-seg'],lengthMil:target})
  }
  const partial=subset?{routed:selected,retained:data.slice(2).map(net=>({net,lengthMil:target+30}))}:undefined
  const rules={family:'bus',width:4},strobe={name:'clock'+index}
  plans.push({lane:{channel:'A',index,data},links,timing,partial,strobe,rules,risk,layer:15,from:'CPU',to:'DIMM'})
  groups.push({group,nets:data,strobe,timing,rules,risk,lines:8,spreadMil:0})
 }
 const {rules,strobe,timing,partial}=plans[0]
 const report=structuredClone({type:'route-inner-bank',status:'HOLD',layer:15,from:'CPU',to:'DIMM',widthMil:4,
  group:groups.map(g=>g.group).join(' + '),risk,spreadMil:subset?30:0,jobs,toleranceMil:5,vias:0,
  ...(count>1?{groups}:{timing,rules,strobe,partial})})
 return {plans,report}
}

test('independent source checks bind groups, targets, pins and fanout for partial and complete bytes',()=>{
 for(const [count,subset] of [[1,true],[1,false],[2,false],[4,false]]){
  const {plans,report}=fixture(count,subset)
  const {targets,tracks}=restoreInnerTracks(plans,report)
  assert.equal(tracks.length,subset?2:8*count)
  assert.equal(targets.get(tracks.at(-1).net),100+count-1)
  const group=r=>r.groups?.at(-1)??r
  for(const change of [
   r=>r.jobs[0].fanout[0][0]--,r=>r.jobs[0].via='other',r=>r.jobs[1].source=r.jobs[0].source,
   r=>r.jobs[0].dest='DIMM.X',r=>r.jobs[0].beforeMil++,r=>r.jobs[0].lengthMil++,
   r=>r.jobs[0].viaDiameter++,r=>r.jobs[0].padDiameter++,r=>r.jobs[0].path[1][0]--,
   r=>r.jobs[0].added.push('extra'),r=>r.jobs[1].net=r.jobs[0].net,r=>r.from='wrong',r=>r.vias++,
   r=>r.widthMil++,r=>r.layer++,r=>r.toleranceMil++,r=>r.risk.locked=false,
   r=>group(r).rules.width++,r=>group(r).strobe.name='other',r=>group(r).risk.channel=true,
   r=>group(r).timing.peers[0].group='unknown',r=>r.spreadMil++,r=>r.status='PASS',
   // Coherently moving both numbers evades internal arithmetic alone.
   r=>{const t=group(r).timing;t.targetMil++;t.strobeMil++}
  ]){
   const changed=structuredClone(report)
   change(changed)
   assert.throws(()=>restoreInnerTracks(plans,changed),String(change))
  }
 }
})
test('a coherent but wrong target is checked against the independent group, not just its own tolerance',()=>{
 const {plans,report}=fixture(2)
 const move=report.groups[1].timing
 move.targetMil++;move.strobeMil++
 assert.doesNotThrow(()=>innerLengths(report))
 assert.throws(()=>restoreInnerTracks(plans,report),/推算目标/)
 const a=fixture(2)
 a.report.groups[0].nets.reverse()
 assert.throws(()=>restoreInnerTracks(a.plans,a.report),/网络/)
 const b=fixture(2)
 b.report.groups[0].lines++
 assert.throws(()=>restoreInnerTracks(b.plans,b.report),/线段/)
})
test('new wires alone use the trial tolerance but the range includes all eight conductors',()=>{
 const trio=aggregate('h610-inner-a456'),one=aggregate('h610-inner-a6')
 for(const [v,count,spread,max] of [[trio,3,81.453861,.590418],[one,1,123.798533,.250729]]){
  const before=structuredClone(v),r=innerLengths(v.metrics,v.paths)
  assert.equal(r.spreadMil,spread)
  assert.equal(r.maxDeviationMil,max)
  const [g]=r.groups
  assert.equal(g.items.filter(t=>!t.retained).length,count)
  assert.equal(g.items.length,8)
  assert.ok(g.items.some(t=>t.retained&&Math.abs(t.deltaMil)>5))
  assert.deepEqual(before,v)
 }
 const [g]=innerLengths(trio.metrics,trio.paths).groups
 assert.deepEqual([g.shortest,g.longest],['M_DATA_A0','M_DATA_A2'])
 assert.equal(g.items[4].deltaMil,-.18557)
})
test('reject false spreads, duplicate or mismatched members, untrusted targets and mixed partial records',()=>{
 const {report}=fixture(2)
 for(const mutate of [r=>r.jobs.pop(),r=>r.jobs.push({...r.jobs[0],net:'unknown'}),
  r=>r.groups[0].nets[0]=r.groups[1].nets[0],r=>r.groups[0].timing.peers.pop(),
  r=>r.groups[0].timing.peers[0].group='A/1',r=>r.groups[0].timing.targetMil++,
  r=>r.groups[0].timing.offsetMil=Infinity,r=>r.groups[0].spreadMil++,r=>r.maxDeviationMil=4,
  r=>r.jobs[0].lengthMil=null,r=>r.jobs[0].lengthMil=NaN,r=>r.toleranceMil=20,r=>r.partial={routed:[],retained:[]}]){
  const r=structuredClone(report);mutate(r);assert.throws(()=>innerLengths(r),String(mutate))
 }
 const a=fixture(1,true).report
 a.partial.retained[0].net=a.jobs[0].net
 assert.throws(()=>innerLengths(a),/重叠/)
 const b=fixture(1).report
 b.jobs[0].lengthMil+=5;b.spreadMil=5
 assert.equal(innerLengths(b).maxDeviationMil,5)
 b.jobs[0].lengthMil+=.000001;b.spreadMil+=.000001
 assert.throws(()=>innerLengths(b),/超限/)
})
