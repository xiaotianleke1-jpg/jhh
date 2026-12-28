import test from 'node:test'
import assert from 'node:assert/strict'
import {viaTraceProof,fieldLabels,beforeRepour} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {fieldGroup,fieldSearch,fieldLimit} from '../skills/routemind/scripts/via-field.mjs'
import {lockTicket,lockedPage,chooseLocked} from '../skills/routemind/scripts/locked-options.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
const via=(id,x,y=0)=>({id,a:[x,y],r:8,net:'VCC',via:true,value:{holeDiameter:8,locked:true}})
const line=(id,y,r=10,layer=1)=>({id,a:[-30,y],b:[30,y],r,layer,type:'LINE',net:'VCC'})
test('a prior merge may shift native labels but a new alias, ID, layer or copper owner must fail',()=>{
 const v=via('e102',0),w=via('e104',15)
 const b={items:new Map([v,w].map(t=>[t.id,t])),rows:['{"type":"POURED"}||{"pourFill":[{"id":"fill1"}]}|']}
 const a='(VCC): e101',c='(VCC): e103'
 const row={errorObjType:'Hole to Hole',objs:[v.id,w.id],obj1:{suffix:a},obj2:{suffix:c},
  explanation:{errData:{obj1:v.id,obj1Type:'Hole',obj1Suffix:a,obj2:w.id,obj2Type:'Hole',obj2Suffix:c}}}
 const labels=fieldLabels(b,[row],[v])
 assert.equal(labels.get(v.id),a)
 const duplicate=structuredClone(row)
 duplicate.obj2.suffix=duplicate.explanation.errData.obj2Suffix=a
 assert.throws(()=>fieldLabels(b,[duplicate],[v]),/显示编号/)
 assert.throws(()=>fieldLabels(b,[],[v]),/缺少/)
 const transient={errorType:'Clearance Error',errorObjType:'Copper Region(Filled) to Via',objs:['fill1',v.id],obj2:{suffix:a},
  explanation:{errData:{obj1:'fill1',obj1Type:'Copper Region(Filled)',obj2:v.id,obj2Type:'Via',obj2Suffix:a,
   errorType:'Safe Spacing',layerIds:[1],minDistance:.25,clearance:.6}}}
 const trial=(rows,alias)=>beforeRepour(b,{rows,rats:[]},[],[v],new Map([[1,true]]),alias)
 assert.equal(trial([transient],labels),1)
 assert.throws(()=>trial([transient]))
 assert.throws(()=>trial([transient,transient],labels))
 for(const diff of [{obj2Suffix:'(VCC): e102'},{obj1:'fill2'},{layerIds:[9]},{obj2:w.id}]){
  const other=structuredClone(transient)
  Object.assign(other.explanation.errData,diff)
  if(diff.obj2Suffix)other.obj2.suffix=diff.obj2Suffix
  other.objs=[diff.obj1??'fill1',diff.obj2??v.id]
  assert.throws(()=>trial([other],labels))
 }
})
test('track contact cannot be made, broken or justified by copper on a different layer',()=>{
 const v=via('a',0),a=line('wide',0),n=line('near',4,4)
 const pass=viaTraceProof(v,[3,5],[a,n])
 assert.deepEqual(pass.map(t=>t.id),['near','wide'])
 assert.deepEqual(pass.map(t=>t.cover),[-4,1])
 assert.deepEqual(pass,viaTraceProof({...v,a:[3,5]},[0,0],[n,a]))
 assert.throws(()=>viaTraceProof(v,[3,5.0001],[a]),/宽线/)
 assert.throws(()=>viaTraceProof(v,[0,1],[a,{...n,layer:2}]),/宽线/)
 assert.throws(()=>viaTraceProof(v,[0,2],[a,{...n,net:'GND'}]),/异网/)
 assert.throws(()=>viaTraceProof(v,[0,4],[a,line('edge',13,4)]),/接触/)
 assert.throws(()=>viaTraceProof(v,[0,-4],[a,line('edge',9,4)]),/接触/)
 assert.deepEqual(viaTraceProof(v,[2,0],[line('far',23)]),[])
 assert.equal(fieldLimit(v),8)
 assert.equal(fieldLimit({...v,r:6.5}),6.5)
 assert.equal(fieldLimit({...v,value:{holeDiameter:6}}),6)
})
const fixture=()=>{
 const members=[via('a',0),via('b',15),via('c',30)]
 const g={ids:members.map(v=>v.id),net:'VCC',count:2}
 const pairs=[['a','b'],['b','c']]
 const plan={rule:{gap:11.8},findings:pairs.map(ids=>({ids,gap:7}))}
 const holes=members.map(t=>({xy:t.a,diameter:8,length:8,slot:false}))
 const s={origin:[0,0],vias:members,holes,b:{items:new Map(members.map(v=>[v.id,v]))}}
 return {g,s,plan,members}
}
test('field search moves both sides of a pinned row without changing rules or the centre',()=>{
 const {g,s,plan}=fixture()
 const inspect=(v,p)=>{assert.equal(p[1],0);return {layers:[1,2],extra:[],tracks:[]}}
 const run=()=>fieldGroup(g,s,plan,inspect,new Set(['b']),[])
 const j=run()
 assert.equal(j.digest,run().digest)
 assert.deepEqual(j.changes.map(t=>t.to),[[-5,0],[35,0]])
 assert.deepEqual(j.anchors.map(t=>t.id),['b'])
 assert.deepEqual(j.details.map(t=>t.after),[12,12])
 assert.deepEqual(j.drop,[])
 const req=lockTicket({field:true,jobs:[j]},[j.key])
 assert.ok(req.field&&!req.acceptTraceReview&&req.acceptPositionChanges&&!req.acceptStackRemoval)
})
test('physical footprint slots and prior target holes remain obstacles for every subset',()=>{
 const {g,s,plan}=fixture()
 s.holes.push({xy:[-22,0],diameter:8,length:14,slot:true})
 const inspect=()=>({layers:[1,2],extra:[],tracks:[]})
 const first=fieldGroup(g,s,plan,inspect,new Set(['b']),[])
 assert.deepEqual(first.changes.map(v=>v.id),['c'])
 assert.equal(first.remaining,1)
 assert.throws(()=>fieldGroup(g,s,plan,inspect,new Set(['b']),[{to:[51,0],hole:8}]))
 s.holes.push(s.holes[0])
 assert.throws(()=>fieldGroup(g,s,plan,inspect,new Set(),[]),/重合/)
})
test('missing support propagates across a coupled row without moving a pinned neighbour',()=>{
 const {members,plan}=fixture()
 const domains=new Map(members.map((v,i)=>[v,[{p:v.a,cost:0,move:false},...(i===1?[{p:[10,0],cost:25,move:true},{p:[20,0],cost:25,move:true}]:[])]]))
 const result=fieldSearch(members,domains,new Set(plan.findings.map(r=>JSON.stringify(r.ids))),11.8)
 assert.equal(result,undefined)
})
test('choosing a trace group requires separate acceptance and binds all its geometry',()=>{
 const j={key:'field/a/b',method:'field',kind:'shift',changes:[{id:'a',tracks:[line('lead',0)]}],drop:[]}
 j.digest=sha(JSON.stringify(j))
 const plan={field:true,jobs:[j],nearby:[[]],sha256:sha('x'),sheets:'y'}
 const req=lockTicket(plan,[j.key])
 assert.equal(req.acceptTraceReview,true)
 for(const change of [{field:false},{acceptTraceReview:false},{reviewed:[]},{confirm:true},{acceptStackRemoval:true}]){
  assert.throws(()=>chooseLocked('x',plan,{...req,...change}),/核对|确认|选择/)
 }
 const hostile='</script><script>throw 0</script>'
 const html=lockedPage({...plan,net:hostile})
 assert.ok(!html.includes(hostile))
 new Function(html.split('<script>')[1].split('</script>')[0])
})
