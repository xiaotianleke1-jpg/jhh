// Offline audit of a single pair of sequential runs. No board coordinates,
// EDA sessions or source paths are needed for the distributed exercise.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const round=n=>+n.toFixed(6)
const sum=(arr,k)=>round(arr.reduce((s,t)=>s+t[k],0))
const orders=[1,15,16,17,18,19,20,21,22,2]
function checkPlane(p,n){
 for(const key of ['center','full']){
  const q=p[key]
  assert.ok(q.affected>=0&&q.affected<=n&&q.interiorCount>=q.affected)
  assert.ok(q.largest.mil>0&&q.largest.mil<=q.interiorMil&&q.confirmedMil>=0&&q.terminalMil>=0)
  // Four fields per route were rounded independently to six places.
  assert.ok(Math.abs(q.confirmedMil+q.terminalMil+q.interiorMil-q.lengthMil)<=n*.000002+1e-9)
 }
 assert.equal(p.full.lengthMil,p.center.lengthMil)
 assert.ok(p.full.confirmedMil<=p.center.confirmedMil)
}
function verifyGroups(c,index){
 const bank=index?'B':'A'
 assert.equal(c.channel,bank)
 assert.equal(c.groups.length,8)
 assert.deepEqual(c.ratlines,[64,0,0,0])
 assert.deepEqual(c.drc,[1192-index,1064-index,1064-index,1064-index])
 assert.ok(c.gaps.toExistingMil>=4&&c.gaps.betweenMil>=4)
 assert.equal(c.unchanged,96)
 assert.equal(c.widthMil,index?4.9:4.2)
 const items=[]
 for(const [g,row] of c.groups.entries()){
  assert.equal(row.group,bank+'/'+g)
  assert.ok(row.targetMil>0&&row.items.length===8)
  const delta=row.items.map(t=>t.deltaMil)
  for(const [i,t] of row.items.entries()){
   assert.equal(t.id,g*8+i)
   assert.equal(t.layer,index&&t.id!==14?20:22)
   assert.ok(Number.isInteger(t.tracks)&&t.tracks>0&&Math.abs(t.deltaMil)<=5)
   items.push(t)
  }
  assert.equal(round(Math.max(...delta)-Math.min(...delta)),row.spreadMil)
 }
 assert.equal(c.tracks,sum(items,'tracks'))
 assert.equal(c.maxDeviationMil,Math.max(...items.map(t=>Math.abs(t.deltaMil))))
 assert.equal(c.spreadMil,Math.max(...c.groups.map(t=>t.spreadMil)))
 checkPlane(c,64)
 return items
}
export function validateDual(v){
 assert.deepEqual([v.version,v.status,v.fixture,v.sequential],[1,'HOLD','h610-10-layer-exercise',true])
 assert.deepEqual(v.removed,[4094,4314])
 assert.deepEqual(v.hole,{drills:[6646,6645],drc:[1064,1063],ratlines:[0,0]})
 assert.equal(v.vias,v.hole.drills[1])
 assert.equal(v.tracks,32427-v.removed[0]-v.removed[1]+v.routed.tracks)
 assert.deepEqual(v.routed,{nets:128,tracks:6509})
 assert.equal(v.spacing.gapMil,4.45)
 assert.equal(v.channels.length,2)
 const [a,b]=v.channels.map(verifyGroups)
 assert.equal(a.length+b.length,v.routed.nets)
 assert.deepEqual(v.plots.map(t=>t.layer),orders)
 for(const [k,row] of v.plots.entries()){
  assert.equal(row.physical,k+1)
  assert.equal(row.a,sum(a.filter(t=>t.layer===row.layer),'tracks'))
  assert.equal(row.b,sum(b.filter(t=>t.layer===row.layer),'tracks'))
  assert.ok(row.tracks>=row.a+row.b)
 }
 assert.equal(sum(v.plots,'tracks'),v.tracks)
 assert.equal(sum(v.plots,'a')+sum(v.plots,'b'),v.routed.tracks)
 const p=v.plane
 checkPlane(p,128)
 assert.equal(p.physical,8)
 assert.equal(orders[p.physical-1],p.layer)
 assert.deepEqual(p.routes,v.plots.filter(t=>t.a+t.b).map(t=>({
  layer:t.layer,physical:t.physical,nets:[...a,...b].filter(f=>f.layer===t.layer).length,tracks:t.a+t.b
 })))
 assert.ok(p.routes.every(t=>Math.abs(t.physical-p.physical)===1))
 for(const key of ['center','full']){
  const modes=v.channels.map(t=>t[key])
  for(const k of ['lengthMil','confirmedMil','terminalMil','interiorMil','interiorCount','affected'])
   assert.equal(p[key][k],sum(modes,k))
  assert.deepEqual(p[key].largest,modes.map(t=>t.largest).sort((x,y)=>y.mil-x.mil)[0])
 }
 assert.equal(createHash('sha256').update(JSON.stringify(v)).digest('hex'),
  'fda8daa3b486b22a42a91ec107419b2370641f27ab77bc255080359712c6156e','已发布的复检摘要不一致')
 return v
}
export function dualEvidence(){
 return validateDual(JSON.parse(readFileSync(new URL('../evidence/ten-dual.json',import.meta.url),'utf8')))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const [mode,path,...extra]=process.argv.slice(2)
  if(extra.length||!(mode==='--check'&&path===undefined||mode==='--compare'&&path))
   throw Error('用法  node examples/ten-dual-metrics.mjs --check | --compare 合并视图目录中的metrics.json')
  const v=dualEvidence()
  if(path)assert.deepEqual(JSON.parse(readFileSync(path,'utf8')),v)
  console.log('HOLD · '+(path?'本地指标与发布记录一致。':'已核对发布摘要。')+'分两次补齐 128 条数据线，合计 6,509 段。未调用 EDA。')
 }catch(e){console.error(String(e.message).slice(0,350));process.exitCode=1}
}
