import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {selectBlank} from '../skills/routemind/scripts/blank.mjs'
import {branchComparison,connectorGuide} from '../skills/routemind/scripts/blank-guide.mjs'

const pairGuide={nets:['USB_DM','USB_DP'],pins:[['U.1','J.5','J.7','H.2'],['U.2','J.6','J.8','H.1']]}
const selected=[...pairGuide.nets,'SIG']
const plan={source:'p',schematic:'s',jobs:selected.map(net=>({net,pins:[1,2,3,4]})),pairGuide}
test('a guide is explicit, complete, bound to this job, and separate from priority',()=>{
 const normal=selectBlank(plan)
 assert.equal(normal.guide,undefined)
 const pick={...normal,guide:pairGuide.nets,priority:['SIG']}
 assert.deepEqual(selectBlank(plan,pick),pick)
 for(const bad of [{guide:['USB_DM']},{guide:[...pairGuide.nets].reverse()},{guide:null},
  {selected:['USB_DM','SIG']},{priority:['USB_DM']},{selected:pairGuide.nets,priority:['USB_DP']},{points:[]}])
  assert.throws(()=>selectBlank(plan,{...pick,...bad}))
 assert.throws(()=>selectBlank(plan,{...normal,selected:pairGuide.nets,guide:pairGuide.nets}))
 assert.throws(()=>selectBlank({...plan,pairGuide:undefined},pick))
})
test('comparison handles reversed endpoints, drops partial evidence, and never folds header into data',()=>{
 const paths=pairGuide.nets.map((net,i)=>({net,paths:[
  {from:'J.'+(5+i),to:'U.'+(1+i),mil:10+i,vias:i},
  {from:'U.'+(1+i),to:'H.'+(2-i),mil:200+i*25,vias:2}
 ]}))
 const [a,missing,h]=branchComparison(pairGuide,paths)
 assert.ok(Math.abs(a.delta-.0254)<1e-7)
 assert.deepEqual(a.pair.map(p=>p.vias),[0,1])
 assert.equal(missing.delta,null)
 assert.ok(Math.abs(h.delta-.635)<1e-7)
 assert.deepEqual(branchComparison(undefined,[]),[])
})
function sample(){
 const rows=[JSON.stringify({id:'boundary',type:'POLY'})+'||'+JSON.stringify({layerId:11,path:['R',0,900,2100,900,0,45]})+'|']
 const features=[]
 for(let i=0;i<2;i++){
  const add=(componentId,center,layer)=>features.push({kind:'PAD',componentId,layer,center,label:componentId+'.'+features.length,
    net:selected[i],mapped:true,a:center,b:center,r:4,left:center[0]-4,right:center[0]+4,low:center[1]-4,high:center[1]+4})
  add('U',[870+i*20,345],1)
  add('J',[256,480-i*19.685],1)
  add('J',[256,440.63-i*19.685],1)
  add('H',[998+i*100,65],null)
 }
 return {rows,features,shapes:[],guards:[],guardFailures:['boundary'],layers:new Map([[1,'TOP'],[2,'BOTTOM']]),lockedLayers:new Set()}
}
test('guide adapts to placement and rejects other contact orders, blocked escapes and ambiguous names',()=>{
 const b=sample(),g=connectorGuide(b,plan.jobs)
 assert.ok(g)
 assert.equal(g.preview.filter(p=>p[1]===null).length,4)
 const shifted=sample()
 for(const f of shifted.features){f.center[0]+=2;f.left+=2;f.right+=2}
 const g2=connectorGuide(shifted,plan.jobs)
 assert.equal(g.preview.length,g2.preview.length)
 for(let i=0;i<g.preview.length;i++)assert.equal(g2.preview[i][2],g.preview[i][2]+2)
 assert.equal(connectorGuide(b,[...plan.jobs,{net:'P3_USB_DP',pins:[0,1,2,3]}]),undefined)
 b.features[1].center[1]-=2
 assert.equal(connectorGuide(b,plan.jobs),undefined)
 const blocked=sample(),p=[208,460.315]
 blocked.guards.push({kind:'KEEP_OUT',guard:true,track:true,via:true,a:p,b:p,r:8,left:200,right:216,low:452,high:469,layer:null})
 assert.equal(connectorGuide(blocked,plan.jobs),undefined)
})
test('native keep mode requires exact IDs on both entry and save, including a new line outside the seed',async()=>{
 const code=readFileSync(new URL('../skills/routemind/scripts/native-blank-job.js.txt',import.meta.url),'utf8')
 const job=new (async()=>{}).constructor('eda','__CLI__',code)
 const target={uuid:'fixture',documentType:3,tabId:'tab',parentProjectUuid:'proj'}
 const seed=[['line1','USB_DM',false],['hole','USB_DP',true]]
 const args={project:'proj',uuid:'fixture',tab:'tab',confirmCopy:true,skip:pairGuide.nets,nets:['SIG'],seed}
 const primitive=(id,net)=>({getState_Net:()=>net,getState_PrimitiveId:()=>id})
 const lines=[primitive('line1','USB_DM')],vias=[primitive('hole','USB_DP')]
 let saved=0
 const eda={dmt_SelectControl:{getCurrentDocumentInfo:()=>target},pcb_PrimitiveLine:{getAll:()=>lines},
  pcb_PrimitiveVia:{getAll:()=>vias},pcb_Document:{startAutoRouting:t=>({...t,jobId:'x'}),
   getAutoJobStatus:jobId=>({jobId,state:'completed'}),save:()=>{saved++;return true}}}
 const run=opts=>job(eda,{args:{...args,...opts}})
 await assert.rejects(run({action:'start',seed:[...seed,['x','USB_DM',false]]}))
 const cfg=await run({action:'start'})
 assert.deepEqual(cfg.engineConfig.skipNets,pairGuide.nets)
 assert.equal(cfg.existingPrimitiveMode,'keep')
 const save={action:'save',jobId:'x'}
 await assert.rejects(run(save))
 lines.push(primitive('new','SIG'))
 await assert.rejects(run({...save,seed:[]}))
 vias[0]=primitive('different','USB_DP')
 await assert.rejects(run(save))
 vias[0]=primitive('hole','USB_DP')
 assert.equal(saved,0)
 assert.equal((await run(save)).size,2)
 assert.equal(saved,1)
})
