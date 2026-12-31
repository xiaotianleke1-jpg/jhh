import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {diffDialog} from '../skills/routemind/scripts/inner-diff-dialog.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {changedSection,routeFrame,compareFrames,diffPage} from '../skills/routemind/scripts/inner-diff.mjs'
import {included} from '../windows.mjs'

const all=Array.from({length:8},(_,i)=>'D'+i)
const path=(x=30,y=0)=>[[0,y],[10,y],[x,y],[x+10,y+10],[90,y+10],[100,y+10]]
// Synthetic records exercise the comparison separately from five-stage
// replay. The CLI always verifies the latter before building a frame.
function example(open=[0,1],offset=0){
 const active=open.map(i=>all[i])
 const retained=all.filter(n=>!active.includes(n)).map(net=>({net,lengthMil:100}))
 const rows=['project','via'],shapes=[]
 for(const {net} of retained){
  shapes.push({net,type:'LINE',index:rows.length,layer:3})
  rows.push('inner '+net)
 }
 rows.push('fanout')
 const jobs=active.map((net,i)=>({net,source:'CPU.'+net,dest:'Slot.'+net,via:'v'+net,viaDiameter:12,padDiameter:20,
  lengthMil:100,beforeMil:10,path:path(30+(i===0?offset:0),all.indexOf(net)*15),added:[1,2,3,4,5],fanout:[[0,0],[10,0]]}))
 const digest=sha(rows.join('\n'))
 const peers=Array.from({length:7},(_,i)=>({group:'C/'+(i+1),offsetMil:0}))
 return {meta:'board',root:'place',board:{rows,shapes,digest},report:{type:'route-inner-bank',status:'HOLD',
  source:digest,hash:sha(JSON.stringify(jobs)),from:'CPU',to:'Slot',group:'C/0',layer:3,widthMil:4,toleranceMil:5,
  timing:{strobeMil:100,targetMil:100,offsetMil:0,peers},jobs,spreadMil:0,sheets:'sch',formatErrors:2,
  ratlines:[active.length,0,0,0],drc:[6,10,2,2],vias:0,avoid:[],partial:{routed:active,retained}}}
}

test('bound changed sections by shared endpoints without assuming equal segment counts',()=>{
 assert.equal(changedSection(path(),path()),null)
 assert.deepEqual(changedSection(path(),path(60)),[[2,4],[2,4]])
 const split=path()
 split.splice(2,0,[14,0])
 assert.deepEqual(changedSection(path(),split),[[2,2],[2,3]])
 assert.deepEqual(changedSection(split,path()),[[2,3],[2,2]])
 assert.deepEqual(changedSection([[0,0],[2,0]],[[0,0],[1,0],[2,0]]),[[1,1],[1,2]])
 for(const bad of [[],[[0,0]],[[0,0],[NaN,2]],[[1,0],[100,10]],[[0,0],[99,10]]])
  assert.throws(()=>changedSection(path(),bad))
})

test('same-length reroute exposes only changed segment ranges and a consistent relative offset',()=>{
 const a=routeFrame(example()),b=routeFrame(example([0,1],25))
 const q=compareFrames(a,b)
 assert.equal(q.status,'HOLD')
 assert.equal(q.sharedRoutes,2)
 assert.equal(q.sameVertices,1)
 assert.deepEqual(q.sameLengthDifferentVertices,['D0'])
 assert.deepEqual(q.changed[0],{net:'D0',group:'C/0',segments:[5,5],lengthMil:[100,100],deltaMil:0,
  section:[[2,4],[2,4]],shift:{vertices:2,dxMil:25,dyMil:0}})
 assert.equal(compareFrames(b,a).changed[0].shift.dxMil,-25)
 assert.deepEqual(q.to.reopened,{ratlines:0,drc:2,formatErrors:2})
 assert.doesNotMatch(JSON.stringify(q),/"(?:path|jobs|rows|added|fanout|routeKey|avoid|root|via|meta)"|\.eprj3/)
 const unequal=example()
 unequal.report.jobs[0].path.splice(2,0,[20,0])
 unequal.report.jobs[0].added.push(6)
 assert.equal(compareFrames(a,routeFrame(unequal)).changed[0].shift,undefined)
 const bend=example([0,1],2)
 bend.report.jobs[0].path[2][0]++
 assert.equal(compareFrames(a,routeFrame(bend)).changed[0].shift,undefined)
})

test('only inner lines changing role may differ between the two source boards',()=>{
 const a=routeFrame(example()),b=routeFrame(example([1,2]))
 const q=compareFrames(a,b)
 assert.equal(q.sharedRoutes,1)
 assert.equal(q.sameVertices,1)
 assert.deepEqual(q.changed,[])
 assert.deepEqual(q.newlyRouted,['D2'])
 assert.deepEqual(q.nowRetained,['D0'])
 assert.deepEqual(q.retainedInBoth,all.slice(3))
 const unrelated=compareFrames(a,routeFrame(example([2,3])))
 assert.equal(unrelated.sharedRoutes,0)
 assert.deepEqual(unrelated.newlyRouted,['D2','D3'])
 for(const mutate of [
  t=>t.rows[0]+='!',t=>t.rows[1]+=' extra via',t=>t.rows[t.rows.length-1]+='x',
  t=>t.rows[t.rows.indexOf('inner D3')]+=' changed',t=>t.identity.layer++,
  t=>t.identity.widthMil+=.1,t=>t.identity.sheets+='other',t=>t.identity.meta='other',
  t=>t.identity.timing[0].peers.reverse(),t=>t.jobs.get('D1').via='changed',
  t=>t.jobs.get('D1').fanout[0][0]++,t=>t.jobs.get('D1').path.at(-1)[1]++,
  t=>t.chart.groups.pop(),t=>t.chart.groups[0].items.pop()
 ]){
  const tampered=routeFrame(example([1,2]))
  mutate(tampered)
  assert.throws(()=>compareFrames(a,tampered))
 }
})

test('do not classify a via, a top trace or a missing capture as a retained inner track',()=>{
 for(const change of [
  v=>v.board.shapes[0].via=true,v=>v.board.shapes[0].type='ARC',v=>v.board.shapes[0].layer=1,
  v=>v.report.source='unknown',v=>v.report.vias=2,v=>v.report.ratlines[3]=1,
  v=>v.report.jobs[0].added.pop(),v=>v.report.jobs[0].path[1][1]=NaN
 ]){
  const fixture=example()
  change(fixture)
  assert.throws(()=>routeFrame(fixture))
 }
})

test('local report is self contained, with escaped labels and no full evidence object',()=>{
 const a=routeFrame(example()),b=routeFrame(example([0,1],5))
 const summary=compareFrames(a,b)
 summary.to.group='</script><script>injected</script>&'
 const html=diffPage(a,b,summary)
 assert.equal((html.match(/<script>/g)??[]).length,1)
 assert.match(html,/\\u003c\/script\\u003e/)
 assert.match(html,/default-src 'none'/)
 assert.doesNotMatch(html,/\/\*INPUT\*\/|innerHTML|src="https?:|CPU\.D0|Slot\.D0/)
 assert.doesNotThrow(()=>new Function(html.match(/<script>([\s\S]+)<\/script>/)[1]))
 for(const name of ['inner-diff.html','inner-diff.mjs','inner-paths.mjs'])assert.ok(included('skills/routemind/scripts/'+name))
})

test('Windows compare launcher cancels at either picker and opens only a successfully generated new page',()=>{
 const base='本机 试验',a=join(base,'第一个','recheck.json'),b=join(base,'第二个','recheck.json')
 const stop=()=>assert.fail('no result should be written or opened')
 for(const files of [[],[a]]){
  assert.equal(diffDialog({browse:()=>files.shift(),base:()=>base,compare:stop,open:stop,log:stop}),undefined)
 }
 assert.throws(()=>diffDialog({browse:()=>join(base,'selected.json'),base:()=>base,compare:stop,open:stop}),/recheck/)
 const ui={base:()=>base,browse:(first,folder)=>{assert.equal(folder,base);return first?a:b},log:()=>{}}
 assert.throws(()=>diffDialog({...ui,compare:()=>{throw Error('mismatch')},open:stop}),/mismatch/)
 let actual
 const sample={sharedRoutes:3,changed:[1]}
 const compare=args=>{
  assert.deepEqual(args.slice(0,3),[join(base,'第一个'),join(base,'第二个'),'--out'])
  assert.ok(args[3].startsWith(join(base,'jhh-diff-')))
  actual=join(args[3],'index.html')
  return sample
 }
 let opened
 assert.equal(diffDialog({...ui,compare,open:p=>{opened=p}}),sample)
 assert.ok(opened)
 assert.equal(opened,actual)
 assert.ok(included('jhh-diff.cmd'))
})
