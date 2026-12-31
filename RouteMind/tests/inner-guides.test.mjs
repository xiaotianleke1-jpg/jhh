import test from 'node:test'
import assert from 'node:assert/strict'
import {innerPartition,partialGuides} from '../skills/routemind/scripts/inner-bank.mjs'
import {pilotEscape,reserveNeighbour,escapeSeeds,turnProfile,denseTurnGuides} from '../skills/routemind/scripts/inner-turn.mjs'
import {lineDistance} from '../skills/routemind/scripts/copper.mjs'

const local={layer:15,widthMil:4,clearanceMil:4.05,padGapMil:4.15,edgeMil:12,
 targetMil:920,stepMil:1,marginMil:185,pitchMil:12}
function fixture(dx=0,dy=0,rename=''){
 const pt=(x,y)=>[x+dx,y+dy]
 const line=(a,b,net)=>({a:pt(...a),b:pt(...b),net:net+rename,layer:15,r:2})
 const bank=(prefix,x,y,shapes)=>{
  const links=[-80,-30,40,80,120].map((v,i)=>{
   const at=pt(x,y+v),pad=pt(700,y+v)
   return {net:prefix+i+rename,at,drill:{r:3},pad:{a:pad,b:pad,center:pad,r:4},path:[at]}
  })
  const lane={data:[...links.map(t=>t.net),prefix+'D'+rename],strobe:['P'+rename,'N'+rename]}
  const plan={links,lane,partial:true,connector:{pads:[]}}
  const db={shapes,features:[],guards:[],arcs:[]}
  return {plan,scope:{db,box:[...pt(-185,y-265),...pt(885,y+385)]},local}
 }
 const bottom=bank('b',0,-310,[])
 const middle=bank('m',0,0,[
  line([-20,6],[672,6],'P'),line([-30,-16],[-20,-6],'N'),line([-20,-6],[672,-6],'N'),
  line([0,-49],[700,-49],'mD')])
 const top=bank('t',-125,440,[
  line([-88,-5],[-88,200],'P'),line([-76,-5],[-76,200],'N'),line([34,250],[260,250],'N'),
  line([-100,0],[0,500],'tD'),line([0,600],[440,600],'tD'),line([440,600],[675,610],'tD')])
 for(const link of top.plan.links){
  link.at[1]-=440
 }
 const regions=[bottom,middle,top]
 const bends=new Map(regions.map(t=>[t.plan,turnProfile(t.plan,t.scope.db,local)]))
 return {bottom,middle,top,regions,bends}
}

function crowded(whole=false,dx=0,dy=0,label=''){
 const f=fixture(dx,dy,label)
 const {top,regions,bends}=f
 const p=(x,y)=>[x+dx,y+dy]
 const pin=(name,x,y,Y)=>{
  const at=p(x,y),pad=p(700,Y)
  return {at,path:[at],net:name+label,drill:{r:3},pad:{center:pad,a:pad,b:pad,r:4}}
 }
 const strobe=(a,b,net)=>({a:p(...a),b:p(...b),net:net+label,r:2,layer:15})
 top.scope.box=[...p(-500,-300),...p(885,950)]
 for(const link of top.plan.links){link.at[1]-=40;link.at[0]=dx-48}
 if(whole){
  top.plan.partial=undefined
  for(const v of [-60,-20,0])top.plan.links.push(pin('extra'+v,-48,v,440+v))
  top.plan.lane.data=top.plan.links.map(t=>t.net)
  top.scope.db.shapes=top.scope.db.shapes.filter(t=>t.net!=='tD'+label)
 }
 bends.set(top.plan,turnProfile(top.plan,top.scope.db,local))
 const links=Array.from({length:8},(_,i)=>pin('high'+i,-350,-70+i*20,760+i*26))
 const lane={data:links.map(t=>t.net),strobe:['P2'+label,'N2'+label]}
 const plan={lane,links,connector:{pads:[]}}
 const shapes=[strobe([-330,-5],[-330,280],'P2'),strobe([-318,-5],[-318,280],'N2'),strobe([-80,360],[100,360],'N2')]
 const scope={db:{shapes,features:[],guards:[],arcs:[]},box:[...p(-580,-300),...p(885,1150)]}
 regions.push({plan,scope,local})
 bends.set(plan,turnProfile(plan,scope.db,local))
 const basic=partialGuides(regions,bends)
 return {...f,basic}
}

test('a dense partial byte before a complete turn leaves a continuous guide from via column to connector',()=>{
 function check(dx,dy,label){
  const {top,bottom,middle,regions,bends,basic}=crowded(false,dx,dy,label)
  const input=structuredClone(regions),old=structuredClone([...basic.values()])
  const guide=denseTurnGuides(regions,bends,basic)
  assert.ok(guide?.get(middle.plan).pilot)
  assert.ok(guide.get(bottom.plan).reserve.length>basic.get(bottom.plan).reserve.length)
  const wall=guide.get(top.plan)
  assert.equal(wall.preferEscapes,true)
  assert.equal(wall.reserve.length,7)
  assert.equal(wall.reserve[0].a[1],top.scope.box[1])
  assert.equal(wall.reserve.at(-1).b[0],top.scope.box[2])
  for(const [i,t] of wall.reserve.entries()){
   if(i)assert.deepEqual(t.a,wall.reserve[i-1].b)
   assert.ok(!t.net&&t.r===0&&t.layer===local.layer)
   const x=t.b[0]-t.a[0],y=t.b[1]-t.a[1]
   assert.ok(x>=0&&y>=0&&x+y>0&&(!x||!y||x===y))
  }
  assert.deepEqual(regions,input)
  assert.deepEqual([...basic.values()],old)
  return wall.reserve.map(t=>t.b.map((v,i)=>v-(i?dy:dx)))
 }
 assert.deepEqual(check(0,0,''),check(120,-190,'new'))
})

test('a full byte after a perpendicular entry gets a separate temporary edge without moving original copper',()=>{
 const {top,middle,regions,bends,basic}=crowded(true)
 const snapshot=structuredClone(regions),old=structuredClone([...basic.values()])
 const guide=denseTurnGuides(regions,bends,basic)
 assert.ok(guide)
 const incoming=guide.get(middle.plan).reserve,entry=guide.get(top.plan).reserve
 assert.equal(entry.length,3)
 assert.equal(entry[1].r,local.widthMil/2)
 assert.deepEqual(entry[1].b,entry[2].a)
 assert.deepEqual(incoming[0].b,incoming[1].a)
 assert.ok(incoming[0].a[0]>basic.get(middle.plan).reserve[0].a[0])
 assert.equal(entry[1].a[0]-incoming[0].a[0],Math.ceil(local.widthMil+local.clearanceMil))
 assert.deepEqual(regions,snapshot)
 assert.deepEqual([...basic.values()],old)
})

test('a dense mixed attempt requires a usable pilot and space for both bends',()=>{
 for(const change of [
  t=>t.middle.scope.db.shapes.pop(),
  t=>t.top.plan.links.pop(),
  t=>t.bends.delete(t.regions.at(-1).plan),
  t=>{t.regions.at(-1).plan.partial=true},
  t=>{t.top.plan.links[0].pad.center[0]=350},
  t=>{t.top.scope.box[3]=450}
 ]){
  const f=crowded()
  change(f)
  assert.equal(denseTurnGuides(f.regions,f.bends,f.basic),undefined)
 }
 const f=crowded(true)
 f.basic.get(f.middle.plan).reserve[1].b[1]++
 assert.equal(denseTurnGuides(f.regions,f.bends,f.basic),undefined)
})

test('dense groups reserve a path only for the adjacent escape and derive their geometry after translation',()=>{
 const result=(dx,dy,label)=>{
  const {regions,bends,middle,bottom}=fixture(dx,dy,label)
  const snapshot=structuredClone(regions)
  const guide=partialGuides(regions,bends)
  const before=guide.get(bottom.plan),here=guide.get(middle.plan)
  assert.equal(guide.size,2)
  assert.ok(here.pilot&&here.preferEscapes)
  assert.equal(here.reserve.length,7)
  const {caps,passage}=pilotEscape(middle,here.reserve.slice(0,-2))
  assert.deepEqual(here.reserve.slice(-2),caps)
  assert.deepEqual(before.reserve.slice(3),passage)
  assert.deepEqual(passage[0].a,middle.plan.links[0].at)
  assert.deepEqual(passage.at(-1).b,middle.plan.links[0].pad.center)
  for(const t of caps.concat(passage))assert.ok(t.layer===15&&!t.net)
  assert.deepEqual(regions,snapshot)
  return passage.map(({a,b})=>[a,b].map(([x,y])=>[x-dx,y-dy]))
 }
 assert.deepEqual(result(0,0,''),result(-100,220,'X'))
})

test('a missing reference or intervening manual barrier never becomes a provisional shortcut',()=>{
 for(const fail of [
  db=>db.shapes.pop(),db=>db.shapes.shift(),
  db=>db.guards.push({vertices:true,manual:true,kind:'KEEP_OUT',track:true,layer:15,left:300,right:310,low:-400,high:400})
 ]){
  const {middle,regions,bends}=fixture()
  fail(middle.scope.db)
  assert.equal(pilotEscape(middle,[]),undefined)
  const guide=partialGuides(regions,bends)
  assert.equal(guide.get(middle.plan).pilot,undefined)
  assert.equal(guide.get(regions[0].plan).reserve.length,3)
 }
 const {regions,bends}=fixture()
 regions[0].plan.links.pop()
 assert.equal(partialGuides(regions,bends),undefined)
 regions[0].plan.links.push(regions[0].plan.links[0])
 regions[0].plan.partial=undefined
 assert.equal(partialGuides(regions,bends),undefined)
})

test('mixed groups can reserve a straight or bent channel without a pilot, even on a sparse lower row',()=>{
 function sample(dx,dy){
  const {bottom,middle,top,regions,bends}=fixture(dx,dy)
  // Fill one entire row and keep just two opens on the lower side.
  const row=middle.plan
  row.partial=undefined
  for(const y of [-64,-44,18]){
   const at=[dx,y+dy],pad=[700+dx,y+dy]
   row.links.push({net:'extra'+y,at,drill:{r:3},pad:{a:pad,b:pad,center:pad,r:4},path:[at]})
  }
  bottom.plan.links=bottom.plan.links.slice(0,2)
  top.plan.links=top.plan.links.slice(0,1)
  assert.equal(innerPartition(bottom.plan,row,local,bottom.scope.box),undefined)
  const before=structuredClone(regions)
  const guide=partialGuides(regions,bends)
  assert.equal(guide.size,1)
  const wall=guide.get(row)
  assert.ok(wall.reserve.length>1)
  assert.equal(wall.pilot,undefined)
  assert.equal(wall.preferEscapes,undefined)
  assert.deepEqual(regions,before)
  for(const edge of wall.reserve)assert.ok(edge.r===0&&!edge.net&&edge.layer===15)
  return wall.reserve.map(t=>[t.a,t.b].map(([x,y])=>[x-dx,y-dy]))
 }
 assert.deepEqual(sample(0,0),sample(900,-450))
})

test('reserving a neighbouring turn leaves the pad end narrower and never writes the inflated obstacles to copper',()=>{
 const {top}=fixture()
 const db=top.scope.db
 db.shapes.push({...db.shapes.at(-1),layer:1},{...db.shapes.at(-1),via:true})
 const copy=structuredClone(top),guards=reserveNeighbour(top)
 assert.deepEqual(guards.map(t=>t.r),[20,74,20])
 assert.ok(guards.every(t=>!t.net&&t.layer===15))
 assert.deepEqual(top,copy)
})

test('all pilot paths are rebuilt from scratch and respect a newly occupied passage',()=>{
 const {middle}=fixture()
 const {plan,scope}=middle
 const {passage,caps}=pilotEscape(middle,[])
 const span=passage.find(t=>t.b[0]-t.a[0]>300)
 const center=[(span.a[0]+span.b[0])/2,(span.a[1]+span.b[1])/2-3]
 const obstacle={a:center,b:center,r:3,via:true,layer:15,net:'fixed'}
 assert.ok(lineDistance(span.a,span.b,center,center)<9)
 const db={...scope.db,shapes:scope.db.shapes.concat(caps,obstacle)}
 const candidates=[...escapeSeeds(null,plan,db,local,true)].filter(t=>t.paths.length===plan.links.length)
 assert.ok(candidates.length>0)
 for(const {paths} of candidates){
  assert.deepEqual(new Set(paths.map(t=>t.net)),new Set(plan.links.map(t=>t.net)))
  const edge=paths.find(t=>t.net===plan.links[0].net)
  assert.notDeepEqual(edge.path,[passage[0].a,...passage.map(t=>t.b)])
  for(const t of paths)for(let i=1;i<t.path.length;i++){
   assert.ok(lineDistance(t.path[i-1],t.path[i],obstacle.a,obstacle.b)>=9)
  }
 }
})
