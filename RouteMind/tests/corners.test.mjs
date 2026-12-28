import test from 'node:test'
import assert from 'node:assert/strict'
import {solveCorners} from '../skills/routemind/scripts/corner-solver.mjs'
import {cornerLeg} from '../skills/routemind/scripts/corners.mjs'
import {cornerPage} from '../skills/routemind/scripts/corner-page.mjs'
import {verifyLengths} from '../skills/routemind/scripts/corner-check.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'
import {Script} from 'node:vm'

const board={shapes:[],arcs:[],features:[],guards:[]}
const rules={track:4,via:5,other:10}
function pair(n=0,x=1,y=1){
 const legs=[0,1].map(i=>{
  const u=(30*n+10*i)*x,v=(160-30*n-10*i)*y,net='n'+n+i
  return {net,length:200+i*16.57,first:net+'a',last:net+'b',
   from:[u,0],prev:[u,-20*y],to:[160*x,v],next:[200*x,v]}
 })
 return {name:'A'+n,width:4,clearance:6,layer:1,legs:n%2?legs.reverse():legs,limit:1}
}

test('折角覆盖四种方向、颠倒的相邻极性，保持对内和对间净距',()=>{
 for(const x of [1,-1])for(const y of [1,-1]){
  const inputs=[pair(1,x,y),pair(0,x,y)]
  const {plans,bank,inter}=solveCorners(board,inputs,rules)
  assert.equal(inter,16)
  assert.equal(bank[0].name,'A0')
  assert.ok(plans.length>3&&plans[0].room>0)
  for(const t of [plans[0],plans.at(-1)]){
   assert.ok(t.skews.every(k=>k<.01))
   const lines=[]
   for(const [i,r] of t.routes.entries()){
    const p=bank[Math.floor(i/2)].legs[i%2]
    assert.equal(r.net,p.net)
    assert.deepEqual(r.path[0],p.from);assert.deepEqual(r.path[3],p.to)
    const [a,b,c,z]=r.path
    assert.equal(a[0],b[0]);assert.equal(c[1],z[1])
    assert.ok(Math.abs(Math.abs(b[0]-c[0])-Math.abs(b[1]-c[1]))<1e-5)
    for(let j=1;j<4;j++)lines.push({i,a:r.path[j-1],b:r.path[j]})
   }
   for(const a of lines)for(const b of lines)if(a.i<b.i){
    const required=Math.floor(a.i/2)===Math.floor(b.i/2)?6:inter
    assert.ok(lineDistance(a.a,a.b,b.a,b.b)-4>=required-1e-6)
   }
  }
 }
})

test('可改变折角避让过孔，同层及跨层障碍有效，完整禁布区拒绝布线',()=>{
 const p=pair(),run=b=>solveCorners(b,[p],rules)
 const base=run(board),[a,b]=base.plans[0].routes[0].path.slice(1,3)
 const at=[(a[0]+b[0])/2,(a[1]+b[1])/2]
 const via={a:at,b:at,r:3,via:true,net:'GND',layer:2,id:'via'}
 const alt=run({...board,shapes:[via]})
 // Wide search windows can fill the 480-choice cap on both runs.
 assert.ok(alt.plans.every(q=>q.routes.every(r=>r.path.slice(1).every((to,i)=>
  lineDistance(r.path[i],to,at,at)>=rules.via+via.r+p.width/2-1e-7))))
 assert.notDeepEqual(alt.plans[0].offsets,base.plans[0].offsets)
 assert.deepEqual(run({...board,shapes:[{...via,via:false}]}).plans[0].offsets,base.plans[0].offsets)
 const block={a:[0,0],b:[0,0],left:-10,right:10,low:-10,high:10,r:10,guard:true,
  layer:null,kind:'KEEP_OUT',track:true}
 assert.throws(()=>run({...board,guards:[block]}),/没有满足/)
})

test('拒绝错序极性、非直角、不同层、单侧超长以及局部交错的差分组',()=>{
 const run=(fn,pattern)=>{const a=pair(),b=pair(1);fn(a.legs,b)
  assert.throws(()=>solveCorners(board,[a,b],rules),pattern)}
 run(([x,y])=>{[x.to,y.to]=[y.to,x.to]},/极性/)
 run(([x])=>{x.prev[0]=2},/轴向/)
 run((_,b)=>{b.layer=2},/同层/)
 run(([x])=>{x.length+=5},/长度差/)
 run((_,b)=>{for(const t of b.legs){t.to[1]+=40;t.next[1]+=40}},/顺序/)
})

function sample(){
 const [a]=pair().legs,net=a.net
 const o=(id,a,b)=>({id,a,b,value:{locked:false},net,type:'LINE',layer:1,r:2})
 const items=new Map([['v',o('v',a.from,a.prev)],['h',o('h',a.next,a.to)]])
 const ends={net,parts:2,pads:2,looseEnds:[['h','b'],['v','a']],lengthMil:200}
 const rats=[{net,startId:'v',endId:'h',start:{x:0,y:0},end:{x:160,y:160},locked:false,length:Math.hypot(160,160)}]
 const errors=['v','h'].map(id=>({errorType:'Connection Error',errorObjType:'Track',net,objs:[id],
  explanation:{param:{type:'ConnectError'},errData:{obj1:id,obj1Type:'Track',net,layerIds:[1]}}}))
 return [{items,lockedLayers:new Set()},ends,rats,errors]
}
test('逐头核对原生飞线和错误，拒绝锁定、假坐标、重复或缺少错误',()=>{
 assert.deepEqual(cornerLeg(...sample()).from,[0,0])
 for(const fn of [(b)=>b.lockedLayers.add(1),b=>{b.items.get('h').value.locked=true},
  (b,t,[r])=>{r.end.x++},(b,t,[r])=>{r.locked=true},(b,t,[r])=>{r.length--},
  (b,t,r,e)=>e.pop(),(b,t,r,e)=>{e[1]=e[0]},(b,t)=>{t.parts=3}]){
  const args=sample();fn(...args);assert.throws(()=>cornerLeg(...args))
 }
})

test('原生线长同时验证增量、最终值、长度差和整个非目标网络集合',()=>{
 const row=(name,n)=>({name,legs:[{net:name+'P',lengthMil:n},{net:name+'N',lengthMil:n+.5}]})
 const a=[row('X',10),row('Y',100)],z=[row('Y',100),row('X',30)]
 const routes=z[1].legs.map(t=>({net:t.net,length:t.lengthMil,added:20}))
 assert.deepEqual(verifyLengths(a,z,routes,1),[{name:'X',skew:.5}])
 assert.throws(()=>verifyLengths(a,z,routes,.1))
 assert.throws(()=>verifyLengths(a,z,routes.slice(0,1),1))
 assert.throws(()=>verifyLengths(a,[row('Y',101),z[1]],routes,1))
 assert.throws(()=>verifyLengths(a,z,[routes[0],{...routes[1],added:21}],1))
 assert.throws(()=>verifyLengths(a,z.slice(1),routes,1))
})

test('预览不执行网络名里的标签，脚本可解析，方案能绑定原始选择',()=>{
 const x=solveCorners(board,[pair()],rules)
 const choices=x.plans.map(p=>({routes:p.routes}))
 x.bank[0].name='</script><img onerror=1>'
 const html=cornerPage({...x,summary:{},choices,selected:1})
 assert.ok(!html.includes('<img onerror'))
 const js=html.split('<script>')[1].split('</script>')[0]
 new Script(js)
 const data=JSON.parse(js.slice(js.indexOf('const d=')+8,js.indexOf(',s=d.summary')))
 assert.deepEqual(data.options[data.index].request,choices[1])
})
