import test from 'node:test'
import assert from 'node:assert/strict'
import {Script} from 'node:vm'
import {padOrder} from '../skills/routemind/scripts/chains.mjs'
import {chainPage} from '../skills/routemind/scripts/chain-page.mjs'
import {apart,corridor} from '../skills/routemind/scripts/chain-search.mjs'
import {chainChoices,coverage,chooseBank,compatible} from '../skills/routemind/scripts/chain-joint.mjs'
import {redundantTrackMoves} from '../skills/routemind/scripts/cam-files.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'

function pins(){
 const net='pair-'
 const rows=Array.from({length:5},(_,i)=>({hostId:'p'+i,net,ref:'J'+i,num:'1',xy:[250-40*i,12*i],
  layer:i?1:12,plated:!i,hole:i?undefined:'ROUND'}))
 const rats=rows.slice(1).map((t,i)=>({net,locked:false,startId:t.hostId,endId:rows[i].hostId,
  start:{x:t.xy[0],y:t.xy[1]},end:{x:rows[i].xy[0],y:rows[i].xy[1]},length:Math.hypot(40,12)}))
 const errors=rows.map(t=>{
  const kind=t.layer===12?'TH Pad':'SMD Pad'
  return {net,errorType:'Connection Error',errorObjType:kind,objs:[t.hostId],
   explanation:{param:{type:'ConnectError'},errData:{net,obj1:t.hostId,obj1Type:kind,layerIds:[t.layer]}}}
 })
 return [rows,rats,errors]
}
test('从通孔开始按无向飞线重建顺序，不依赖原生行号',()=>{
 const [p,r,e]=pins()
 const a=padOrder(p.toReversed(),[r[2],r[0],r[3],r[1]],e.toReversed())
 assert.deepEqual(a.order,p)
 assert.equal(a.sign,-1)
 assert.equal(a.axis,0)
})
test('拒绝缺失记录、锁定、坐标漂移、错层、重复端点和无法串接的分支',()=>{
 for(const mutate of [
  (p,r,e)=>e.pop(),(p,r)=>{r[0].locked=true},(p,r)=>{r[1].start.x+=.01},
  (p,r,e)=>{e[3].explanation.errData.layerIds=[12]},(p,r)=>{r[0]=r[2]},
  (p,r)=>{r[3].endId=p[2].hostId;r[3].end={x:p[2].xy[0],y:p[2].xy[1]};r[3].length*=2},
  p=>{p[2].hostId='p3'},p=>{p[1].net='wrong'},p=>{p[0].plated=false}]){
  const args=pins();mutate(...args);assert.throws(()=>padOrder(...args))
 }
})

function demo(axis=0,sign=1,blocked=false){
 const xy=(u,v)=>axis?[v,sign*u]:[sign*u,v]
 function make(i){
  const net=i?'lineB':'lineA'
  const pads=[[0,25],[52,9],[90,9],[146,25]].map(([u,v],j)=>{
   const center=xy(u,v*(i?-1:1)),[x,y]=center
   return {net,center,id:net+j,label:net+'.'+(j+1),kind:'PAD',layer:1,a:center,b:center,r:4,
    left:x-4,right:x+4,low:y-4,high:y+4}
  })
  return {net,pads}
 }
 const bank=[{name:'pair',legs:[make(0),make(1)]}]
 const pads=bank[0].legs.flatMap(t=>t.pads)
 const board={features:pads,arcs:[],shapes:[],guards:[]}
 if(blocked)board.guards.push({layer:null,kind:'KEEP_OUT',track:true,guard:true,
  left:63,right:79,low:-100,high:100,a:[71,-92],b:[71,92],r:8})
 const rule={axis,sign,width:4,gap:5,layer:1,track:4,via:5,guard:8,pad:5,limit:3}
 const env=corridor(board,pads,rule)
 return {bank,env,rule,...chainChoices(env,bank)}
}

test('从零布线支持横竖镜像、全部中间焊盘、45 度转角和跨对检查',()=>{
 for(const axis of [0,1])for(const sign of [-1,1]){
  const {options,defaultSet,shortSet,bank,rule}=demo(axis,sign)
  for(const list of [defaultSet,shortSet]){
   const item=options[0][list[0]]
   assert.ok(item.skew<=rule.limit)
   const segments=item.routes.map(({path,length,pads},i)=>{
    assert.deepEqual(pads,bank[0].legs[i].pads.map(p=>p.label))
    const order=bank[0].legs[i].pads.map(p=>path.findIndex(q=>q[0]===p.center[0]&&q[1]===p.center[1]))
    assert.ok(order.every((n,j)=>n>=0&&(!j||order[j-1]<n)))
    let sum=0
    const lines=path.slice(1).map((b,j)=>{
     const a=path[j],x=Math.abs(b[0]-a[0]),y=Math.abs(b[1]-a[1])
     assert.ok(!x||!y||Math.abs(x-y)<1e-6)
     sum+=Math.hypot(x,y)
     return {a,b}
    })
    assert.ok(Math.abs(sum-length)<1e-6)
    return lines
   })
   for(const a of segments[0])for(const b of segments[1])
    assert.ok(lineDistance(a.a,a.b,b.a,b.b)>=rule.width+rule.gap-1e-7)
  }
 }
})
test('禁布区完全切断窗口时拒绝返回半成品',()=>{
 assert.throws(()=>demo(0,1,true),/未找到/)
})
test('跨对联合选择能避开局部最优冲突，无组合或索引不合法时停止',()=>{
 const options=[[{score:3},{score:1}],[{score:1},{score:10}]],bad=[[0,1,1,0]]
 assert.deepEqual(chooseBank(options,bad),[0,0])
 for(const selection of [[1,0],[0],[0,2],[0,.1],[0,0,1],null])assert.equal(compatible(options,bad,selection),false)
 assert.throws(()=>chooseBank(options,[[0,1,1,0],[0,0,1,1],[0,1,1,1],[0,0,1,0]]),/冲突/)
 const seg=x=>({a:[x,0],b:[x,15],x,X:x,y:0,Y:15})
 assert.equal(apart([seg(0)],[seg(8)],8),true)
 assert.equal(apart([seg(0)],[seg(7.999)],8),false)
})
test('平行指标按投影长度计，拆分不改变结果，间距和方向均有限制',()=>{
 const seg=(a,b,y=0)=>({a:[a,y],b:[b,y],r:2})
 const s=[{length:50,links:[seg(0,50)]},{length:50,links:[seg(10,25,9),seg(25,60,9)]}]
 const rules={width:4,gap:5}
 assert.equal(coverage(s,rules).share,80)
 s[1].links=[seg(60,10,9)]
 assert.equal(coverage(s,rules).share,80)
 s[1].links=[seg(10,60,14)]
 assert.equal(coverage(s,rules).share,0)
 s[1].links=[{a:[20,9],b:[20,59],r:2}]
 assert.equal(coverage(s,rules).share,0)
})
test('仅折叠圆弧之后明确的同位置直线空移动，保留弧和区域',()=>{
 const arc='G03X-2Y6I-3J6D01*',draw='G01X12Y13D01*',move='G01X12Y13D02*'
 const stream=(...x)=>['%FSLAX45Y45*%','%MOMM*%','G04 Track Start*',arc,...x,'G04 Track End*'].join('\n')
 assert.equal(redundantTrackMoves(stream(draw,move)),stream(draw))
 for(const x of [[draw,'G01X12Y14D02*'],['G01X-2Y6D02*'],['G36*',draw,move],[draw,arc,move],[draw,'G01X12Y13D03*']]){
  assert.equal(redundantTrackMoves(stream(...x)),stream(...x))
 }
})
test('复核页转义网络标签，预览和确认页脚本均可解析',()=>{
 const plan=demo()
 plan.bank[0].name='</script><img onerror=1>'
 plan.summary={layer:1}
 plan.choice={selection:plan.defaultSet,routes:[]}
 for(const v of [undefined,{}]){
  const html=chainPage(plan,v)
  assert.ok(!html.includes('<img onerror'))
  new Script(html.split('<script>')[1].split('</script>')[0])
 }
})
