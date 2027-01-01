import test from 'node:test'
import assert from 'node:assert/strict'
import {trimLengths} from '../skills/routemind/scripts/inner-trim.mjs'
import {innerClearance,innerPairTicket,checkPairTicket} from '../skills/routemind/scripts/inner-bank.mjs'
import {requestTable} from '../skills/routemind/scripts/inner-pair.mjs'
import {channelTable} from '../skills/routemind/scripts/inner-targets.mjs'
import {innerLengths} from '../skills/routemind/scripts/inner-length.mjs'
import {total} from '../skills/routemind/scripts/bus-length.mjs'
import {pairTargets} from '../examples/ten-joint.mjs'

const zone={box:[-100,-100,400,400],db:{shapes:[],guards:[]},contacts:[],holes:[]}
function wire(net,path){
 return {net,path,link:{at:path[0],path:[[path[0][0]-7,path[0][1]],path[0]],fork:{lengthMil:.328},
  pad:{center:path.at(-1)}}}
}
const rules=(items,delta)=>({layer:20,widthMil:4,toleranceMil:5,edgeMil:12,padGapMil:4.15,
 targets:new Map(items.map((t,i)=>[t.net,total(t)+delta[i]]))})
const directions=p=>p.slice(1).map((b,i)=>b.map((v,k)=>Math.sign(v-p[i][k])))
test('双向精调保留所有转角方向、端点、过孔处的扇出和分支，旋转和镜像下也成立',()=>{
 const bay=[[0,0],[0,40],[6,46],[30,46],[36,40],[36,0]]
 const chamfer=[[0,0],[20,20],[58,20],[78,0]]
 const upright=[[0,0],[25,0],[45,20],[45,55]]
 for(const path of [bay,chamfer,upright])for(const swap of [false,true])for(const x of [-1,1])for(const y of [-1,1]){
  const items=[wire('D0',path.map(([a,b])=>swap?[x*b,y*a]:[x*a,y*b]))]
  for(const amount of [4.527,-2.534,.0021,-.032]){
   const prev=structuredClone(items),r=rules(items,[amount])
   const out=trimLengths(items,r,zone,.001,innerClearance)
   assert.deepEqual(items,prev)
   const p=out[0].path
   assert.deepEqual(p[0],items[0].link.at)
   assert.deepEqual(p.at(-1),items[0].link.pad.center)
   assert.deepEqual(directions(p),directions(items[0].path))
   assert.equal(out[0].link,items[0].link)
   assert.ok(Math.abs(total(out[0])-r.targets.get('D0'))<=.001)
   assert.deepEqual(trimLengths(out,r,zone,.001,innerClearance),out)
  }
 }
})
test('同层窄间距、固定障碍与禁布区都能阻止折角移动，不能降级返回宽松方案',()=>{
 const main=wire('A',[[0,0],[20,20],[60,20],[80,0]])
 const line=wire('B',[[10,28.1],[70,28.1]])
 const both=[main,line],copy=structuredClone(both)
 assert.throws(()=>trimLengths(both,rules(both,[1.9,0]),zone,.001,innerClearance),/目标不可达.*A/)
 assert.deepEqual(both,copy)
 const post={net:'fixed',via:true,r:3,a:[40,29.15],b:[40,29.15]}
 const wall={...zone,db:{...zone.db,shapes:[post]}}
 const keepout={...zone,db:{...zone.db,guards:[{layer:20,track:true,kind:'KEEP_OUT',manual:true,
   left:35,right:45,low:34.1,high:60}]}}
 for(const z of [wall,keepout]){
  assert.throws(()=>trimLengths([main],rules([main],[1]),z,.001,innerClearance),/目标不可达/)
  const a=trimLengths([main],rules([main],[-1]),z,.001,innerClearance)
  assert.ok(Math.abs(total(a[0])-total(main)+1)<.001)
 }
 const blocked=wire('C',[[0,0],[80,0]])
 assert.throws(()=>trimLengths([blocked],rules([blocked],[2]),zone,.005,innerClearance),/目标不可达/)
 assert.throws(()=>trimLengths([main],rules([main],[6]),zone,.001,innerClearance))
 for(const n of [0,NaN,Infinity,.0009,5])assert.throws(()=>trimLengths([main],rules([main],[2]),zone,n,innerClearance))
})
const hash='a'.repeat(64)
test('精调目标绑定两份长度表及候选，拒绝无效数字、隐藏字段和修改过的请求',()=>{
 const input=pairTargets(hash,'fine')
 const banks=input.channels.map(t=>({source:hash,sheets:hash,hash,targets:t,avoid:[],group:t.entries.map(e=>e.group).join(' + ')}))
 const trial={type:'route-inner-pair',status:'HOLD',source:hash,sheets:hash,hash,banks,spacing:{gapMil:4.45,nets:[]}}
 const ticket=innerPairTicket(trial)
 assert.deepEqual(requestTable(ticket),input)
 checkPairTicket(ticket,trial)
 ticket.plans[0].targets.precisionMil=.5
 assert.throws(()=>checkPairTicket(ticket,trial))
 const t=input.channels[0],groups=t.entries.map(e=>e.group)
 assert.deepEqual(channelTable(t,hash,groups),t)
 for(const val of [null,'0.01',true,Infinity,NaN,-1,0,.0009,.0021,5])
  assert.throws(()=>channelTable({...t,precisionMil:val},hash,groups))
 assert.throws(()=>channelTable({...t,coordinates:[]},hash,groups))
 assert.throws(()=>pairTargets(hash,'unknown'))
})
test('复读整通道长度拒绝仍满足常规 ±5 mil 但偏离精调目标的结果',()=>{
 const targets=pairTargets(hash,'fine').channels[0]
 function build(delta){
  const groups=targets.entries.map(({group,targetMil},i)=>({group,spreadMil:delta,
   timing:{targetMil,strobeMil:targetMil,offsetMil:0,basis:'specified-planar',peers:[]},
   nets:Array.from({length:8},(_,j)=>'M_DATA_A'+(i*8+j))}))
  const jobs=groups.flatMap(g=>g.nets.map((net,i)=>({net,lengthMil:g.timing.targetMil+(i?0:delta)})))
  return {targets,source:hash,status:'HOLD',groups,jobs,spreadMil:delta,toleranceMil:5,group:groups.map(g=>g.group).join(' + ')}
 }
 assert.equal(innerLengths(build(.001)).toleranceMil,.001)
 assert.throws(()=>innerLengths(build(.001001)),/精调/)
 const standard=build(4.9)
 delete standard.targets.precisionMil
 assert.equal(innerLengths(standard).toleranceMil,5)
})
