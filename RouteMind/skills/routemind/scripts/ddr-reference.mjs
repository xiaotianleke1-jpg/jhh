import assert from 'node:assert/strict'
import {parseBoard,sha} from './copper.mjs'
import {verifyNativeStack} from './layer-stack.mjs'
import {inspected} from './legacy.mjs'
import {readArchive,drillFile} from './cam-files.mjs'
import {copperArtwork,regionLookup} from './pour-region.mjs'
import {referenceIndex} from './reference-projection.mjs'
import {pos,render,route} from './ddr-ten.mjs'
import {lane,groupStats} from './ddr-match.mjs'

const round=n=>+n.toFixed(6)
const sorted=a=>a.map(t=>JSON.stringify(t)).sort()
const match=(a,b)=>assert.deepEqual(sorted(a),sorted(b))
const near=(a,b,tol)=>assert.ok(Math.abs(a-b)<=tol,'读数不符 '+a+' 与 '+b)
const xy=a=>a.map(n=>Math.round(n*2540))
const fields=t=>t.map(x=>typeof x==='number'?round(x):x)
const nominal=(plan,measures)=>groupStats(plan.routes).map(({index,target})=>{
 const lines=measures.filter(t=>lane(t.net.slice(4))===index)
 assert.equal(lines.length,11)
 const v=lines.map(t=>t.mil)
 const spread=round(Math.max(...v)-Math.min(...v))
 assert.ok(spread<.001)
 for(const n of v)near(n*.0254,target,.00001)
 return {index,target:round(target),spreadMil:spread}
})
export {nominal}

// Hash actual Gerber instructions including used tools. EDA emits a random
// unused aperture and a timestamp on every export. Neither draws copper.
export function plotKey(s){
 assert.ok(s.includes('%MOMM*%')&&s.includes('%FSLAX45Y45*%')&&!s.includes('%LP'))
 const used=new Set([...s.matchAll(/^G54D(\d+)\*/gm)].map(t=>t[1]))
 assert.ok(used.size)
 return sha(s.split(/\r?\n/).filter(l=>{
  if(l.startsWith('G04 EasyEDA Pro '))return false
  const m=/^%ADD(\d+)[CR],/.exec(l)
  return !m||used.has(m[1])
 }).join('\n'))
}
function layer(files,n){
 const name=n===1?'TopLayer.GTL':n===10?'BottomLayer.GBL':'InnerLayer'+(n-1)+'.G'+(n-1)
 return files.get('Gerber_'+name)
}
function plots(data){
 const files=readArchive(data.cam,data.net.value.target)
 return {files,keys:Array.from({length:10},(_,i)=>plotKey(layer(files,i+1)))}
}
export function planeIndex(plan,files,b){
 const vias=b.shapes.filter(t=>t.via)
 const bores=vias.map(v=>({xy:v.a,r:v.value.holeDiameter/2}))
 const area={},planes=[]
 for(const [n,net] of Object.entries(plan.planes)){
  const {regions,strokes}=copperArtwork(layer(files,+n),[0,0])
  assert.equal(regions.length,1)
  const inside=regionLookup(.15,16)
  const hits=vias.filter(v=>inside(regions[0],v.a))
  assert.ok(hits.length&&hits.every(t=>t.net===net))
  planes.push({layer:+n,net,witnesses:hits.length})
  area[n]=referenceIndex(regions,bores,strokes)
 }
 return {planes,area}
}
export const adjacent={3:2,5:4,6:7,8:9,10:9}
export function projectTraces(plan,files,b){
 const {planes,area}=planeIndex(plan,files,b)
 const traces=plan.routes.map(t=>{
  // One adjacent reference per layer. Include the full width of the
  // main route, not the short top-layer dogbones or via barrels.
  const ref=adjacent[t.physical]
  const projection=area[ref].trace(t.points.map(pos),5)
  return {net:t.net,layer:t.physical,ref,...projection}
 })
 const gaps=traces.flatMap(t=>t.ranges.filter(r=>!r.terminal).map(r=>({net:t.net,layer:t.layer,ref:t.ref,...r})))
 return {planes,traces,gaps,affected:new Set(gaps.map(t=>t.net)).size}
}
export function verifyPower(plan,text,data,original,control){
 const b=parseBoard(text),target=data.net.value.target
 const expected=parseBoard(render(plan).src)
 assert.equal(target.uuid,b.uuid)
 assert.equal(data.lines.value.source,b.digest)
 verifyNativeStack(b,data.lines.value)
 for(const [k,v] of Object.entries(data)){
  assert.ok(v.ok)
  if(k!=='fmt')assert.deepEqual(v.value.target,target)
 }
 assert.ok(data.fmt.value.ok&&!data.fmt.value.summary.error&&!data.fmt.value.summary.warning)
 const q=plan.variant==='Q'
 const population=q?{COMPONENT:40,PAD_NET:496,VIA:260}:{COMPONENT:38,PAD_NET:492,VIA:254}
 const unassigned=q?236:238
 for(const [k,n] of Object.entries({...population,POUR:4,POURED:4}))assert.equal(b.inventory[k],n)
 const lines=expected.shapes.filter(t=>!t.via),vias=expected.shapes.filter(t=>t.via)
 const pads=expected.features.filter(t=>t.kind==='PAD')
 assert.equal(pads.length,population.PAD_NET)
 assert.equal(pads.filter(t=>!t.net).length,unassigned)
 match(data.lines.value.shapes.map(fields),lines.map(t=>[t.id,t.net,t.layer,...t.a,...t.b,t.r*2,false]))
 match(data.bus.value.vias.map(fields),vias.map(t=>[t.id,t.net,...t.a,16,8,false,0]))
 const host=new Map(data.pads.value.components.flatMap(t=>t.pads.map(p=>[t.ref+'.'+p.num,p])))
 assert.equal(host.size,pads.length)
 const nets=data.net.value.netlist
 assert.equal(nets.projectId,target.parentProjectUuid)
 match(Object.values(nets.components).flatMap(c=>Object.values(c.pinInfoMap).map(p=>[c.props.Designator+'.'+p.number,p.net])),pads.map(t=>[t.label,t.net]))
 const {files,keys}=plots(data)
 assert.deepEqual(plots(original).keys,keys,'清理显示字段后铜图改变')
 assert.deepEqual(plots(control).keys,keys,'默认规则铜图改变')
 const flying=JSON.parse(files.get('FlyingProbeTesting.json'))
 assert.equal(flying.lengthUnit,'mil')
 const probes=new Map(flying.pins.rows.map(r=>[r[1],r]))
 assert.equal(probes.size,pads.length)
 for(const t of pads){
  const p=host.get(t.label),probe=probes.get(t.label.replace('.','_'))
  assert.equal(p.net,t.net);assert.equal(p.layer,1)
  near(p.x,t.center[0],.051);near(p.y,t.center[1],.051)
  near(probe[2],t.center[0],.000061);near(probe[3],t.center[1],.000061)
  const size=plan.devices.find(d=>d.ref===t.label.split('.')[0]).size??[16,16]
  assert.deepEqual(probe.slice(9,11),size)
  if(t.net)assert.equal(probe[6],t.net)
 }
 for(const kind of ['PTH_Through','PTH_Through_Via']){
  const holes=drillFile(files.get('Drill_'+kind+'.DRL'),kind)
  match(holes.map(t=>{assert.ok(!t.slot&&t.diameter===8);return xy(t.xy)}),vias.map(v=>xy(v.a)))
 }
 const {rows,rats}=inspected(data.drc,target)
 assert.ok(!rats.length&&!rows.length&&data.drc.value.before.passed)
 const baseline=inspected(control.drc,control.net.value.target)
 assert.equal(baseline.rats.length,0)
 const clearance=baseline.rows.filter(t=>t.ruleName==='safeClearance').length
 const size=baseline.rows.filter(t=>t.ruleName==='viaSize').length
 assert.equal(clearance+size,baseline.rows.length)
 const measures=data.bus.value.lengths.map(t=>({net:t.net,mil:round(t.length)}))
 match(measures.map(t=>t.net),plan.routes.map(t=>t.net))
 for(const t of plan.routes)near(measures.find(a=>a.net===t.net).mil*.0254,t.mm,.00001)
 const groups=nominal(plan,measures)
 // Keep the DDR comparison on the same 49 signals. Calibration
 // paths are measured by the host but are outside both byte lanes.
 const comparison=q?plan.routes.filter(t=>!['DDR_VTP','DRAM_ZQ'].includes(t.net)):plan.routes
 assert.equal(comparison.length,49)
 const refs=projectTraces({...plan,routes:comparison},files,b)
 const caps=plan.devices.filter(t=>t.uf)
 for(const cap of caps.filter(t=>t.uf===.1))assert.ok(Math.max(cap.toPower,cap.toGround)<=(cap.owner==='U1'?10.16:3.81))
 return {source:expected.digest,b:b.digest,lines:lines.length,vias:vias.length,pins:pads.length,unassigned,format:data.fmt.value.summary,
  errors:rows.length,ratlines:rats.length,baseline:{clearance,size,errors:baseline.rows.length},keys,groups,measures,
  planes:refs.planes,affected:refs.affected,gaps:refs.gaps,original:groupStats(route().routes)}
}
