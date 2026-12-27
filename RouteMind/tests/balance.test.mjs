import test from 'node:test'
import assert from 'node:assert/strict'
import {firstCollision,selectSites,lengthPage} from '../solver/lengths.mjs'
import {pendingLengthFill} from '../solver/memory.mjs'

function wire(y,layer=15){
 return {layer,copper:[{r:2,a:[0,y],b:[10,y]}]}
}
test('inter-net clearance includes the half widths but respects the layer and equality',()=>{
 assert.equal(firstCollision([wire(0),wire(8),wire(1,16)],4),undefined)
 assert.deepEqual(firstCollision([wire(0),wire(8),wire(.1,16),wire(15.999)],4),[1,3])
 const cross=wire(0)
 cross.copper[0].a=[5,-2]
 cross.copper[0].b=[5,2]
 assert.deepEqual(firstCollision([wire(0),cross],1),[0,1])
})
test('change a member of the conflicting pair first, then check the entire batch',()=>{
 const groups=Array.from({length:28},(_,i)=>[wire(i*20),wire(i*20+10)])
 groups[27][0]=wire(521)
 const tried=[]
 const {tests,jobs}=selectSites(groups,q=>{tried.push(q);return true},31,q=>firstCollision(q,4))
 assert.equal(tests,31)
 assert.equal(jobs[26],groups[26][1])
 assert.equal(jobs[27],groups[27][0])
 assert.deepEqual(tried.at(-1),jobs)
 assert.equal(tried.filter(q=>q.length>1).length,1)
})
test('preview failures keep all individually usable names and never return a partial job',()=>{
 const groups=[[1,2],[],[3],[4,5]]
 const out=selectSites(groups,arr=>arr[0]===3||arr[0]===5,160,undefined,['A','B','C','D'])
 assert.deepEqual(out,{issues:{blocked:[{net:'A',tried:2},{net:'B',tried:0}],ready:['C','D'],tests:5}})
 const joint=selectSites([[1],[2]],q=>q.length===1,160,undefined,['A','B'])
 assert.deepEqual(joint,{issues:{blocked:[],ready:['A','B'],tests:3}})
 assert.throws(()=>selectSites(groups,()=>false,2,undefined,['A','B','C','D']),/上限/)
 assert.throws(()=>selectSites(groups,()=>false),/可行/)
 assert.throws(()=>selectSites(groups,()=>{throw Error('invalid source')},160,undefined,['A','B','C','D']),/invalid source/)
 const html=lengthPage({retry:{...out.issues,targets:[['</script><img src=x>',123]]}})
 assert.ok(!html.includes('</script><img'))
})
test('only the old filled region against the new planned line in its own layer can await repour',()=>{
 const board={rows:['{"type":"POURED","id":"p"}||{"pourFill":[{"id":"f"}]}|']}
 const pending=pendingLengthFill(board,new Map([['line',16]]))
 const errData={obj1:'f',obj2:'line',obj1Type:'Copper Region(Filled)',obj2Type:'Track',
  layerIds:[16],minDistance:0,clearance:.5,errorType:'Safe Spacing',isInSameComponent:false}
 const row={errorType:'Clearance Error',errorObjType:'Copper Region(Filled) to Track',ruleTypeName:'Safe Spacing',
  objs:['f','line'],explanation:{errData}}
 assert.equal(pending(row),true)
 for(const patch of [{objs:['line','f']},{errorType:'Netlist Error'},{errorObjType:'Track to Track'},{ruleTypeName:'Custom'}])
  assert.ok(!pending({...row,...patch}))
 for(const patch of [{obj1:'other'},{obj2:'old'},{obj2Type:'Via'},{layerIds:[15]},{layerIds:[16,15]},
  {minDistance:.5},{minDistance:-1},{clearance:null},{errorType:'other'},{isInSameComponent:true}]){
  const q={...errData,...patch}
  assert.ok(!pending({...row,objs:[q.obj1,q.obj2],explanation:{errData:q}}))
 }
})
