import test from 'node:test'
import assert from 'node:assert/strict'
import {conflicts,anchors,authorize,clearancePage} from '../solver/clearance.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'

function sample(offset=3){
 const t=(id,a,b,net='A',locked=false)=>({id,a,b,net,layer:15,type:'LINE',value:{locked},r:2})
 const peer=t('ref',[-20,8],[80,8],'B',true)
 const left=t('left',[-20,0],[0,0],'A',true),right=t('right',[60,0],[80,0])
 const points=[[0,0],[offset,offset],[60-offset,offset],[60,0]]
 const bend=points.slice(1).map((p,i)=>t('j'+i,points[i],p))
 const tracks=[left,...bend,right]
 const items=new Map([...tracks,peer].map(t=>[t.id,t]))
 const names=new Set(['A','B'])
 const rows=bend.map((q,i)=>{
  const objs=i%2?[q.id,peer.id]:[peer.id,q.id]
  return {errorType:'Clearance Error',errorObjType:'Track to Track',ruleTypeName:'Safe Spacing',objs,
   explanation:{errData:{errorType:'Safe Spacing',obj1:objs[0],obj2:objs[1],obj1Type:'Track',obj2Type:'Track',
    layerIds:[15],isInSameComponent:false,clearance:.4,minDistance:Math.max(0,4-offset)/10}}}
 })
 return {t,peer,bend,tracks,items,names,rows,read:()=>conflicts(rows,items,names,4)}
}

test('native zero distances retain the signed edge gap and the locked peer',()=>{
 for(const n of [2,4,5]){
  const q=sample(n),[g]=q.read()
  assert.equal(g.minimum,4-n)
  assert.equal(g.peer.id,'ref')
  assert.deepEqual(anchors(g,q.tracks).tips,[[0,0],[60,0]])
 }
})
test('cannot remove a grouped, partitioned, locked or tapered track',()=>{
 for(const change of [{locked:true},{partitionId:'A'},{groupId:22}]){
  const q=sample()
  Object.assign(q.bend[0].value,change)
  assert.throws(()=>anchors(q,q.tracks),/锁定/)
 }
 const q=sample()
 q.bend[2].r=1.5
 assert.throws(()=>anchors(q,q.tracks),/变宽/)
})
test('an incorrect layer, rule, object, measured gap, net or component cannot authorize edits',()=>{
 for(const patch of [{layerIds:[16]},{clearance:1},{obj2Type:'Pad'},{obj1:'other'},
   {isInSameComponent:true},{minDistance:0},{errorType:'Other'}]){
  const q=sample()
  Object.assign(q.rows[1].explanation.errData,patch)
  assert.throws(q.read)
 }
 const q=sample()
 q.names.delete('B')
 assert.throws(q.read)
})
test('reject duplicates, ambiguous sides and scattered or branched paths',()=>{
 const one=sample()
 one.rows.splice(1)
 assert.throws(one.read)
 const dup=sample()
 dup.rows.push(dup.rows[0])
 assert.throws(dup.read)
 const split=sample()
 split.bend[0].b=[2,2]
 assert.throws(()=>anchors(split,split.tracks))
 const tee=sample()
 tee.tracks.push(tee.t('t',[3,3],[3,30]))
 assert.throws(()=>anchors(tee,tee.tracks))
 const other=sample()
 other.tracks[0].a=[-15,2]
 assert.throws(()=>anchors(other,other.tracks))
})
test('non-conflicting straight segments and false reports are rejected',()=>{
 const straight=sample(0)
 straight.rows.splice(2,1)
 straight.rows.shift()
 assert.throws(straight.read,/实测/)
 const q=sample()
 q.peer.net='A'
 assert.throws(q.read)
})
test('reversing native endpoints and shuffling findings preserves the selected side',()=>{
 const q=sample()
 q.rows.reverse()
 for(const t of q.tracks)[t.a,t.b]=[t.b,t.a]
 assert.deepEqual(anchors(q.read()[0],q.tracks).ends.map(t=>t.id).sort(),['left','right'])
})
test('authorization binds both source digests and every trace and accepts bounded local tuning only',()=>{
 const template={action:'repair-clearance',sha256:'pcb',schematicHash:'s',items:[{net:'A',peer:'B',remove:['x']}],extensions:[]}
 const p={template,cut:'cut'}
 assert.deepEqual(authorize(p,{...template,extensions:[['A',6]]}),{action:'memory-gaps',sha256:sha(p.cut),
  schematicHash:'s',extensions:[['A',6]],zones:[]})
 for(const patch of [{items:[]},{items:[{...template.items[0],remove:['y']}]},{sha256:'else'},
  {schematicHash:'else'},{zones:[]},{action:'other'},{extensions:[['B',1]]},{extensions:[['A',0]]},
  {extensions:[['A',2],['A',2]]},{extensions:[['A',201]]}]){
  assert.throws(()=>authorize(p,{...template,...patch}))
 }
})
test('review page escapes board strings and refuses comparison with other inputs',()=>{
 const p={template:{items:[]},summary:{},records:[{net:'</script><img src=x>'}]}
 const html=clearancePage(p)
 assert.ok(!html.includes('</script><img'))
 assert.ok(html.includes('jhh-clearance.json'))
 assert.throws(()=>clearancePage(p,{source:'x'},{source:'y'}),/不同工程/)
})
