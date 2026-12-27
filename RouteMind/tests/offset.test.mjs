import {test} from 'node:test'
import assert from 'node:assert/strict'
import {offsetGoals,offsetCheck,bends,trimLoop,offsetSites,excludeSites} from '../solver/offset.mjs'
import {straightWindows} from '../solver/lengths.mjs'
const template={action:'plan-lengths',sha256:'board',schematicHash:'sheet',mapping:'bus',targets:[],skip:[]}
const rows=[96,105,106,107,93,111,113,80].map((before,i)=>({
 lane:'A/1',net:'D'+i,before,reference:95,strobe:'AS_LISTED'
}))
const valid={...template,bands:[['A/1',5,6]]}
test('offset is relative to DQS and both tolerance boundaries are inclusive',()=>{
 const {goals,members}=offsetGoals(valid,template,rows)
 assert.equal(members.size,8)
 assert.deepEqual([...goals.keys()],['D3','D4','D5','D6','D7'])
 assert.equal(goals.get('D4').change,7)
 assert.equal(goals.get('D5').change,-11)
 const negative=offsetGoals({...valid,bands:[['A/1',-10,.01]]},template,rows)
 assert.equal(negative.members.get('D7').target,85)
 assert.equal(offsetGoals({...valid,bands:[['A/1',5,20]]},template,rows).goals.size,0)
})
test('reject stale, malformed, mixed-mode and incomplete lane requests',()=>{
 for(const k of ['action','sha256','schematicHash','mapping'])
  assert.throws(()=>offsetGoals({...valid,[k]:'stale'},template,rows))
 for(const bands of [null,[],[{}],[['A/1',5]],[[1,2,3]],[['A/1',10,0]],[['A/1',-96,2]],
  [['A/1',1,101]],[['A/1',1,NaN]],[['A/1',1.0000001,1]],[['A/1','4',1]],[...valid.bands,...valid.bands],
  Array(5).fill(valid.bands[0])])assert.throws(()=>offsetGoals({...template,bands},template,rows))
 for(const obj of [{targets:[['D3',120]]},{skip:['duplicate','duplicate']},{skip:['']},{more:1}]){
  assert.throws(()=>offsetGoals({...valid,...obj},template,rows))
 }
 for(const q of [rows.slice(1),rows.concat(rows[0]),rows.map(t=>({...t,reference:0})),
  rows.map(t=>({...t,strobe:'CONFLICT'})),rows.map(t=>({...t,net:'D0'}))])
  assert.throws(()=>offsetGoals(valid,template,q))
})
test('all eight lines are measured after reopen, including untouched data and strobe declaration',()=>{
 const {members}=offsetGoals(valid,template,rows)
 const after=rows.map(t=>({...t,before:100}))
 assert.equal(offsetCheck(members,rows,after).length,8)
 for(const patch of [{reference:95.000001},{strobe:'REVERSED'},{lane:'B/1'},{before:106.000001},
  {before:93.999999},{before:NaN},{net:'not selected'}]){
  assert.throws(()=>offsetCheck(members,rows,[{...after[0],...patch},...after.slice(1)]))
 }
})

const row={net:'D',layer:15}
function loop(){
 const points=[[-10,-10],[0,0],[0,30],[4,34],[30,34],[34,30],[34,0],[44,-10]]
 const tracks=points.slice(1).map((p,i)=>({
  ...row,id:'l'+i,type:'LINE',a:points[i],b:p,r:1.75,value:{locked:false}
 }))
 return {tracks,pads:[]}
}
test('a multi-segment loop contracts without moving tips or changing 45 degree bevels',()=>{
 const g=loop()
 for(const t of [g.tracks[0],g.tracks[2],g.tracks[5]])[t.a,t.b]=[t.b,t.a]
 g.tracks.reverse()
 const [w]=bends(g,'D',15,1)
 assert.ok(w)
 assert.equal(w.old.length,5)
 assert.equal(w.span,34)
 assert.equal(w.seed.length,2)
 assert.deepEqual(trimLoop(w,-20),[[0,0],[0,20],[4,24],[30,24],[34,20],[34,0]])
 assert.equal(trimLoop(w,-54),undefined)
 assert.equal(trimLoop(w,1),undefined)
 assert.equal(bends(g,'D',15,70).length,0)
 const more=offsetSites(g,row,{change:-20,tolerance:.5},straightWindows)
 assert.ok(more[0].extension>0)
 assert.deepEqual(more[0].fixedPath,trimLoop(w,-20))
 const straight=offsetSites(g,row,{change:-62,tolerance:3},straightWindows)
 assert.equal(straight[0].extension,0)
 assert.deepEqual(straight[0].fixedPath,[[0,0],[34,0]])
})
test('do not cut across locks, width changes, special rules, forks, vias or unrelated endpoints',()=>{
 for(const patch of [{locked:true},{groupId:'G'},{partitionId:'P'},{ruleName:'R'}]){
  const g=loop()
  Object.assign(g.tracks[3].value,patch)
  assert.deepEqual(bends(g,'D',15,1),[])
 }
 for(const edit of [g=>g.tracks[2].r++,g=>g.tracks[3].layer=16,g=>g.tracks[1].net='other',
  g=>g.tracks[6].b=[22,-10],g=>g.tracks.pop(),
  g=>g.tracks.push({...g.tracks[2],id:'tee',a:[4,34],b:[4,50]}),
  g=>g.tracks.push({...g.tracks[2],id:'tap',a:[8,34],b:[8,46]}),
  g=>g.tracks.push({id:'v',a:[0,12],b:[0,12],r:5,via:true})]){
  const g=loop()
  edit(g)
  assert.deepEqual(bends(g,'D',15,1),[])
 }
})

test('a longer replacement must not include any part of an excluded loop',()=>{
 const sites=[[1,2,3],[2,3,4],[4,5,6],[1],[0,1,2,3,4]].map(list=>({old:list.map(id=>({id}))}))
 assert.deepEqual(excludeSites(sites,new Set([1,2,3])),[sites[2]])
 assert.deepEqual(excludeSites(sites,new Set()),sites)
})

test('identical straight lengths still have a deterministic order by primitive ID',()=>{
 const tracks=[0,1,2,3].map(i=>({...row,id:'l'+(4-i),type:'LINE',a:[i*50,0],b:[(i+1)*50,0],r:2,value:{locked:false}}))
 const sites=straightWindows({tracks,pads:[]},'D',15)
 assert.deepEqual(sites.map(j=>j.old[0].id),['l2','l3'])
})

test('a target window may intersect the extension bounds even if the centre is unreachable',()=>{
 const straight=()=>[{old:[{}],span:550,breaks:[{width:4}]}]
 const options=(change,tolerance)=>offsetSites({},row,{change,tolerance},straight)
 assert.equal(options(202,3)[0].extension,200)
 assert.deepEqual(options(202,1),[])
 assert.ok(options(2,.8)[0].extension>2.34)
 assert.deepEqual(options(2,.1),[])
})
