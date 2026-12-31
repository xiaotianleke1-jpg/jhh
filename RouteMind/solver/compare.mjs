// Integration tests use real binaries built from the same source tree.
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {sample,gapSample} from './sample.mjs'
import {solve,invoke} from './run.mjs'

const root=process.argv[2]
if(!root)throw Error('node compare.mjs <build-dir>')
const bin=n=>join(root,n+(process.platform==='win32'?'.exe':''))
const baseline=bin('baseline'),ext=bin('jhhsolver')
const trial=(job,expected='pass')=>{
  const report=solve(ext,job)
  assert.equal(report.status,expected,report.reason)
  if(expected!=='pass')assert.equal(report.checked,0)
  return report
}
const fixture=name=>Object.fromEntries(['board','request'].map(k=>[k,JSON.parse(readFileSync(
  join(root,'baseline-src','pkg/pcbsolve/testdata',name,k+'.json'),'utf8'))]))
const original=fixture('two-layer-via')
assert.deepEqual(trial(original),solve(baseline,original))
console.log('Original two-layer fixture unchanged')
const duck=fixture('public-board-easyduck')
assert.deepEqual(trial(duck),solve(baseline,duck))
console.log('EasyDuck upstream fixture unchanged',duck.board.components.length,'components',duck.board.tracks.length,'tracks')
for(const count of [4,6,8,10]){
  const job=sample(count),raw=solve(baseline,job)
  assert.equal(raw.status,'fail')
  assert.match(raw.reason,/two-layer/)
  const result=trial(job),c=result.candidates[0]
  assert.deepEqual(trial(job),result)
  assert.equal(result.checked,1)
  assert.equal(c.routes.length,count<8?2:(count-2)/2)
  assert.equal(c.metrics.newVias,count<8?count:c.routes.length*3)
  if(count>=8)assert.deepEqual(new Set(c.routes.flatMap(x=>x.routes.map(t=>t.layer))),
    new Set(job.board.stackup.copper.map(l=>l.id)))
  for(const route of c.routes){
    const i=job.request.routing.demands.findIndex(d=>d.id===route.demandId)
    assert.ok(i>=0)
    assert.deepEqual(route.routes.map(t=>t.layer),count===4?[1,16,1]:count===6?[1,15,18,1]:[1,15+i,15+c.routes.length+i,2])
    route.vias.forEach((v,i)=>{
      assert.equal(v.fromLayer,1)
      assert.equal(v.toLayer,2)
      assert.deepEqual(route.routes[i].points.at(-1),v.at)
      assert.deepEqual(route.routes[i+1].points[0],v.at)
    })
  }
  for(const edit of [
    t=>t.vias.pop(),t=>t.vias.push(t.vias[0]),t=>t.vias[0].toLayer=16,
    t=>t.vias[0].drill+=1,t=>t.vias[0].at[0]+=5,t=>t.routes[0].layer=2,
    t=>t.routes[0].width=1,t=>t.routes[0].net='other',t=>t.routes[0].points=[],
    t=>t.routes[1].layer=2,t=>t.routes[0].points[0][0]+=1
  ]){
    const candidate=structuredClone(c)
    edit(candidate.routes[0])
    delete candidate.reservations
    assert.equal(invoke(ext,{...job,candidate}).status,'fail')
  }
  const tight=structuredClone(job)
  tight.request.routing.demands[0].maxVias--
  trial(tight,'incomplete')
  job.request.maxStates=3
  const capped=trial(job,'incomplete')
  assert.ok(capped.exhausted&&capped.states<=3&&!capped.searchComplete)
  console.log(count+' layers',result.states,'states',c.metrics.newVias,'through vias, 11 corruptions rejected')
}

// A through drill can hit a high inner layer that the entire net avoids.
const ten=sample(10)
const tenPath=trial(ten).candidates[0],hole=tenPath.routes[0].vias[0].at
assert.ok(tenPath.routes[0].routes.every(s=>s.layer!==22))
ten.board.tracks.push({primitiveId:'inner8',net:'OTHER',layer:22,width:4,points:[hole,[hole[0]+1,hole[1]]]})
tenPath.board=ten.board
assert.match(invoke(ext,{...ten,candidate:tenPath}).reason,/via 0 site violates clearance/)
assert.notDeepEqual(trial(ten).candidates[0].routes[0].vias[0].at,hole)
for(const edit of [
  a=>a.splice(8,1), a=>a[8].id=23, a=>a[8].id=21, a=>[a[7],a[8]]=[a[8],a[7]],
  a=>a.splice(9,0,{id:23,name:'extra1',role:'signal'},{id:24,name:'extra2',role:'signal'})
]){
  const bad=sample(10)
  edit(bad.board.stackup.copper)
  trial(bad,'fail')
}
const hidden=sample(10)
hidden.board.regions=[{id:'no-drill-L9',kind:'rule',rules:['no-vias'],layer:22,points:hidden.board.outline.points}]
trial(hidden,'incomplete')
console.log('Ten-layer stack holes, hidden L9 obstacles and drill stop checked')

const movable=fixture('route-feedback-two-net')
movable.board.stackup=sample().board.stackup
const placed=trial(movable)
assert.equal(placed.candidates[0].metrics.totalDistance,60)
assert.equal(placed.candidates[0].metrics.movedGroups,1)
assert.ok(placed.attemptCount>1)
console.log('Four-layer layout feedback moves one group by 60 mil')

const job=sample()
const candidate=trial(job).candidates[0]
const at=candidate.routes[0].vias[0].at
job.board.tracks.push({primitiveId:'unrouted-layer',net:'other',layer:15,width:4,points:[at,[at[0]+1,at[1]]]})
candidate.board=job.board
assert.match(invoke(ext,{...job,candidate}).reason,/via 0 site violates clearance/)
assert.notDeepEqual(trial(job).candidates[0].routes[0].vias[0].at,at)
const blocked=sample()
blocked.board.regions=[{id:'no-drill',kind:'rule',rules:['no-vias'],layer:15,points:blocked.board.outline.points}]
trial(blocked,'incomplete')
for(const edit of [
  b=>b.stackup.copper.reverse(),
  b=>b.stackup.copper[2].id=15,
  b=>b.stackup.copper.pop(),
  b=>b.stackup.copper[2].planeNet='GND',
  b=>b.regions=[{id:'x',kind:'rule',layer:15,rules:['unknown'],points:b.outline.points}],
  b=>b.vias=[{primitiveId:'v',net:'Z',at:[50,50],diameter:16,drill:8,fromLayer:1,toLayer:16}]
]){
  const bad=sample()
  edit(bad.board)
  trial(bad,'fail')
}
const ref=sample()
ref.board.stackup.copper[1]={id:15,name:'REF',role:'plane',planeNet:'GND'}
ref.board.tracks=[]
trial(ref,'fail')
const plane={id:'ref',kind:'copper',layer:15,net:'GND',contours:[ref.board.outline.points]}
ref.board.regions=[plane]
trial(ref,'fail')
for(const d of ref.request.routing.demands) Object.assign(d,{layers:[1],referenceLayer:15,maxVias:0})
trial(ref)
plane.contours.push([[112,5],[120,5],[120,215],[112,215]])
trial(ref,'incomplete')
console.log('Hidden obstacles, no-via zones, stack order and reference plane gaps checked')

const gap=gapSample()
const straight=trial(gap).candidates[0]
assert.equal(straight.metrics.newVias,0)
assert.deepEqual(straight.routes[0].routes[0].points,[[30,70],[270,70]])
for(const edit of [
  (d,b)=>b.tracks[0].width++,(d,b)=>b.tracks[0].points[1][0]++,
  (d,b)=>b.tracks[0].net='B',d=>d.gap.toId=d.gap.fromId,d=>d.gap.fromId='missing',
  d=>d.maxVias=1,d=>d.layers.push(2),d=>d.width++
]){
  const bad=structuredClone(gap)
  edit(bad.request.routing.demands[0],bad.board)
  trial(bad,'fail')
}
for(const points of [[[30,70],[30,90],[50,70],[270,70]],[[30,70],[30.5,70],[270,70]]]){
  const candidate=structuredClone(straight)
  candidate.routes[0].routes[0].points=points
  delete candidate.reservations
  assert.equal(invoke(ext,{...gap,candidate}).status,'fail')
}
const around=trial(gapSample(true)).candidates[0]
assert.equal(around.metrics.newVias,0)
assert.ok(around.routes[0].routes[0].points.length>2)
assert.deepEqual(around.routes[1],straight.routes[1])
console.log('Measured gaps, unchanged adjacent route, detour and 10 corruptions checked')

// Exercise both trunk directions, a diagonal and the independent checker.
for(const tilt of [0,1]){
  const t=gapSample(),d=t.request.routing.demands[0]
  if(tilt){
    // Keep the upper course away from the second net while changing axes.
    t.board.tracks[1].points=[[90,130],[100,140]]
    Object.assign(t.board.components[1],{anchor:[90,130],bbox:{minX:80,minY:120,maxX:100,maxY:140}})
    t.board.components[1].pads[0].center=[90,130]
    t.board.tracks[0].points[0]=[15,55]
  }
  d.gap.extraMil=8
  const tuned=trial(t).candidates[0]
  const points=tuned.routes[0].routes[0].points
  const direct=Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1])
  const actual=points.slice(1).reduce((s,p,k)=>s+Math.hypot(p[0]-points[k][0],p[1]-points[k][1]),0)
  assert.ok(Math.abs(actual-direct-8)<.003&&points.length>2)
  assert.equal(tuned.metrics.newVias,0)
  assert.deepEqual(tuned.routes[1],straight.routes[1])
  d.gap.extraMil=9
  assert.equal(invoke(ext,{...t,candidate:tuned}).status,'fail')
  for(const bad of [-2,.5,201]){
    d.gap.extraMil=bad
    trial(t,'fail')
  }
}
console.log('Measured horizontal and diagonal extensions independently checked')

// Only a pocket near x=100 can accommodate the requested extra copper.
// The original five placements all collide with one of the side rails.
{
 const job=gapSample()
 job.request.routing.demands[0].gap.extraMil=4
 for(const y of [60,80])for(const [a,z] of [[30,80],[122,270]])
  job.board.tracks.push({primitiveId:'f-'+a+'-'+y,net:'BLOCK',layer:16,width:4,points:[[a,y],[z,y]]})
 const result=trial(job).candidates[0]
 const points=result.routes[0].routes[0].points
 assert.equal(points.length,6)
 assert.ok(points.slice(1,-1).every(([x])=>x>80&&x<122))
 assert.deepEqual(result.routes[1],straight.routes[1])
 const tiny=gapSample()
 tiny.request.routing.demands[0].gap.extraMil=1
 trial(tiny,'incomplete')
 result.routes[0].routes[0].points=[[30,70],[144.7929,70],[146,71.2071],[154,71.2071],[155.2071,70],[270,70]]
 delete result.reservations
 assert.equal(invoke(ext,{...tiny,candidate:result}).status,'fail')
}
console.log('Off-center tuning pocket found and same-net copper overlap rejected')

// Rail-constrained folded route and exact replay of two paths as a set.
{
 const job=gapSample()
 const demands=job.request.routing.demands
 demands[0].gap.extraMil=90
 for(const y of [40,100])
  job.board.tracks.push({primitiveId:'f-'+y,net:'BLOCK',layer:16,width:4,points:[[30,y],[270,y]]})
 const first=trial(job).candidates[0]
 const path=first.routes[0].routes[0].points
 const length=path.slice(1).reduce((s,p,i)=>s+Math.hypot(p[0]-path[i][0],p[1]-path[i][1]),0)
 assert.ok(Math.abs(length-330)<.003&&path.length===26)
 assert.ok(path.every(([,y])=>y>=49&&y<=91))
 assert.deepEqual(first.routes[1],straight.routes[1])
 assert.equal(first.metrics.newVias,0)
 demands[1].gap.extraMil=8
 const plan=trial(job).candidates[0]
 for(const [i,d] of demands.entries())d.gap.planned=plan.routes[i].routes[0].points
 const replay=trial(job)
 assert.deepEqual(replay.candidates[0].routes,plan.routes)
 assert.ok(replay.states>=30)
 const capped=structuredClone(job)
 capped.request.maxStates=2
 assert.ok(trial(capped,'incomplete').exhausted)
 for(const edit of [g=>g.planned=[],g=>g.planned=Array(161).fill([1,2]),g=>g.extraMil=0]){
  const bad=structuredClone(job)
  edit(bad.request.routing.demands[0].gap)
  trial(bad,'fail')
 }
 for(const edit of [g=>g.planned[0][0]++,g=>g.planned[4][1]++,g=>g.extraMil++,
  g=>g.planned[4]=g.planned[3]]){
  const bad=structuredClone(job)
  edit(bad.request.routing.demands[0].gap)
  trial(bad,'incomplete')
 }
 const wrong=structuredClone(replay.candidates[0])
 wrong.routes[0].routes[0].points=path.map(([x,y])=>[x,140-y])
 delete wrong.reservations
 assert.equal(invoke(ext,{...job,candidate:wrong}).status,'fail')

 // Mirror the same legal path on the other side of a narrower channel.
 // Each alone fits. Both fixed together violate inter-net spacing.
 const pair=gapSample()
 for(const track of pair.board.tracks.slice(2))for(const pt of track.points)pt[1]-=40
 for(const c of pair.board.components.slice(2)){
  c.pads[0].center[1]-=40
  c.anchor[1]-=40
  c.bbox.minY-=40
  c.bbox.maxY-=40
 }
 const list=pair.request.routing.demands
 for(const [i,d] of list.entries()){
  d.gap.extraMil=90
  d.gap.planned=i?path.map(([x,y])=>[x,180-y]):path
  trial({...pair,request:{...pair.request,routing:{...pair.request.routing,demands:[d]}}})
 }
 trial(pair,'incomplete')
}
console.log('Folded paths rechecked against rails, length, exact plan, budget and conflicting peers')

// A zero-extension fixed interval permits exactly the original two tips.
// The shorter overall net may only use a legal straight chord here.
{
 const q=gapSample()
 const ds=q.request.routing.demands
 ds[1].gap.extraMil=8
 const candidate=trial(q).candidates[0]
 for(const [i,d] of ds.entries())d.gap.planned=candidate.routes[i].routes[0].points
 assert.deepEqual(trial(q).candidates[0].routes,candidate.routes)
 const first=ds[0].gap
 first.planned=[[30,70],[150,70],[270,70]]
 trial(q,'fail')
 first.planned=[[30,70],[270,71]]
 trial(q,'incomplete')
 first.planned=[[30,70],[270,70]]
 q.board.tracks.push({primitiveId:'cross',net:'BLOCK',layer:16,width:4,points:[[140,40],[140,90]]})
 trial(q,'incomplete')
}
console.log('Straight shortcuts and folded routes jointly checked, changed or obstructed shortcut rejected')
