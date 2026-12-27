import test from 'node:test'
import assert from 'node:assert/strict'
import {lengthInputs,straightWindows,selectSites,targets,lengthPage} from '../solver/lengths.mjs'
import {redundantTrackMoves,fileDigests} from '../skills/routemind/scripts/cam-files.mjs'

const template={action:'plan-lengths',sha256:'board',mapping:'map',schematicHash:'schematic',targets:[],skip:[]}
const allowed=new Map([['A',123.45],['B',500]])
const valid={...template,targets:[['A',128.45],['B',501.001]]}
test('lengths use net totals, absolute native units and source identity',()=>{
 assert.deepEqual([...targets(valid,template,allowed)],[['A',5],['B',1.001]])
 for(const p of [{sha256:'else'},{mapping:'x'},{schematicHash:'x'},{extra:true},{action:'tune-lengths'},
  {skip:[1]},{skip:['x','x']},{skip:null},{skip:['']}]){
  assert.throws(()=>targets({...valid,...p},template,allowed))
 }
})
test('do not trim, round a target implicitly or borrow another net',()=>{
 for(const bad of [[],[['A',123.449]],null,[['B',701]],[['A',124.4499999]],[['A','140']],
  [['DQS',126]],[['A',NaN]],[['A',Infinity]],[['B',504],['B',504]]]){
  assert.throws(()=>targets({...valid,targets:bad},template,allowed))
 }
})
test('preserving pre-repair lengths is opt-in and tied to the verified output',()=>{
 const members=Array.from({length:10},(_,i)=>({net:'A'+i,from:'X',to:'Y',lengthMil:123,layer:15}))
 const audit={source:'new',mapping:'id',groups:[{id:'A/0',members}]}
 const prev={hash:'new',schematic:'sch',repairs:[{net:'A3',after:123,delta:-7.2}]}
 const view=lengthInputs(audit,'sch',prev)
 assert.equal(view.rows.length,8)
 assert.equal(view.rows[3].former,130.2)
 assert.equal(view.rows[2].former,undefined)
 assert.deepEqual(view.template.targets,[])
 assert.throws(()=>lengthInputs(audit,'other',prev))
 assert.throws(()=>lengthInputs(audit,'sch',{...prev,hash:'before'}))
 assert.ok(!lengthPage({...view,rows:[{net:'</script><img src=x>'}]}).includes('</script><img'))
})
function sample(){
 const t=(id,a,b)=>({net:'N',type:'LINE',r:2,a,b,id,layer:15,value:{locked:false}})
 const a=t('a',[0,0],[10,0]),z=t('z',[100,0],[110,0]),m=t('m',[10,0],[100,0])
 return {t,a,z,m,tracks:[a,m,z],pads:[]}
}
test('same layer, straight, intact line bounded by two retained tips, including locks',()=>{
 const g=sample()
 g.a.value.locked=true
 const [s]=straightWindows(g,'N',15)
 assert.equal(s.old[0],g.m)
 assert.deepEqual(s.seed,[g.a,g.z])
 assert.equal(s.breaks[0].from.locked,true)
 assert.equal(s.breaks[0].from.side,'b')
 assert.equal(s.breaks[0].to.side,'a')
 assert.equal(s.span,90)
})
test('never choose locked, grouped, partitioned, tapered or branched spans',()=>{
 for(const patch of [{locked:true},{groupId:9},{partitionId:'other'},{ruleName:'special'}]){
  const g=sample()
  Object.assign(g.m.value,patch)
  assert.equal(straightWindows(g,'N',15).length,0)
 }
 for(const change of [g=>g.z.r=3,g=>g.z.layer=16,g=>g.tracks.push(g.t('tee',[50,0],[50,20])),
  g=>g.tracks.push(g.t('t',[10,0],[10,15])),g=>g.tracks.push({...g.t('v',[50,0],[50,0]),via:true})]){
  const g=sample()
  change(g)
  assert.equal(straightWindows(g,'N',15).length,0)
 }
})
test('joint search can discard several mutually incompatible individual solutions',()=>{
 const {jobs,tests}=selectSites([[1,2],[3,4]],arr=>arr.length===1||arr[0]===2&&arr[1]===4)
 assert.deepEqual(jobs,[2,4])
 assert.equal(tests,8)
 assert.throws(()=>selectSites([[1],[2]],()=>true,2),/上限/)
 assert.throws(()=>selectSites([[1],[2]],arr=>arr.length===1),/同时/)
 assert.throws(()=>selectSites([[1],[2]],arr=>arr[0]===1),/可行/)
})
const move='G01X-753340Y2997200D02*',draw='G01X-753340Y2997200D01*'
const start=['%FSLAX45Y45*%','%MOMM*%','%ADD10C,0.08*%','G04 Track Start*','G54D10*','G01X20Y30D02*',draw]
const end=['G01X-778740Y2971800D01*','G04 Track End*','M02*']
const file=(...middle)=>new Map([['Gerber_TopLayer.GTL',[...start,...middle,...end].join('\n')]])
test('only the exact absolute same-position move in a linear track is redundant',()=>{
 const plain=file(),copy=file(move)
 assert.notDeepEqual(fileDigests(plain),fileDigests(copy))
 assert.deepEqual(fileDigests(plain,true),fileDigests(copy,true))
 for(const row of [move.replace('340','341'),draw,move.replace('02*','03*'),'G02X-753340Y2997200I0J1D02*']){
  assert.notDeepEqual(fileDigests(file(row),true),fileDigests(plain,true))
 }
 for(const line of ['%LPC*%','G36*','G37*','G04 Pad Start*','G01X20Y30D03*']){
  const s=[...start,line,draw,move,...end].join('\n')
  assert.equal(redundantTrackMoves(s),s)
 }
 assert.equal(redundantTrackMoves(draw+'\n'+move),draw+'\n'+move)
})
