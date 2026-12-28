// Local-only reproduction against the exact four-layer control. Never save
// board files from this script or send them to a remote. Only write aggregates.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {verifyCorners} from '../skills/routemind/scripts/corner-check.mjs'
import {cornerPlan} from '../skills/routemind/scripts/corners.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'

const [reference,automatic,manual,output]=process.argv.slice(2)
assert.ok(reference&&automatic,'请指定未切断的四层对照工程和已完成复检的运行目录')
const base=project(reference)
assert.equal(base.b.digest,'0678a45846fe0b8dcc094d7036ffba4d06d4246a5f7ea2e89155a74c96cefa72')
function fault(b){
 const nets=[...b.nets.keys()].filter(t=>/^DDI2_TX[0-3]_D[NP]$/.test(t))
 assert.equal(nets.length,8)
 const rows=b.rows.slice()
 const unique=xs=>{assert.equal(xs.length,1);return xs[0]}
 const same=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])<.0001
 const at=(t,axis)=>t.a[axis]<t.b[axis]?'a':'b'
 for(const net of nets){
  const ss=b.shapes.filter(s=>s.net===net&&s.type==='LINE'&&s.layer===2)
  const h=unique(ss.filter(t=>t.a[1]===t.b[1]&&Math.max(t.a[0],t.b[0])>1370&&Math.min(t.a[0],t.b[0])<1370))
  const p=h[at(h,0)]
  const diagonal=unique(ss.filter(t=>t!==h&&(same(t.a,p)||same(t.b,p))))
  const q=same(diagonal.a,p)?diagonal.b:diagonal.a
  const v=unique(ss.filter(t=>t.a[0]===t.b[0]&&same(t[at(t,1)],q)&&
   Math.min(t.a[1],t.b[1])< -2850&&Math.max(t.a[1],t.b[1])> -2850))
  for(const t of [v,diagonal,h]){
   assert.equal(t.r*2,4.5);assert.equal(t.value.locked,false)
   const row=rows[t.index],head=row.slice(0,row.indexOf('||'))
   assert.equal(JSON.parse(head).id,t.id)
   if(t===diagonal)rows[t.index]=head+'|||'
   else{
    const value={...t.value}
    if(t===v)value[at(v,1)==='a'?'startY':'endY']=-2850
    else value[at(h,0)==='a'?'startX':'endX']=1370
    rows[t.index]=head+'||'+JSON.stringify(value)+'|'
   }
  }
 }
 return sha(rows.join('\n'))
}
const damaged=fault(base.b)
assert.equal(damaged,'8e07aebc6afccad65bd4e95c1a5a00fd5e68f728fb2f7e0dd99041631c2fb7f3')
function replay(dir,auto){
 const read=f=>json(join(dir,f+'.json'))
 const sample=tag=>({...project(join(dir,tag)),data:Object.fromEntries(
  ['fmt','net','pads','lines','lengths','drc','cam','pair','bus'].map(k=>[k,read(tag+'/host-'+k)]))})
 const a=sample('source'),m=sample('trial'),z=sample('poured'),r=project(join(dir,'rebuild'))
 assert.equal(a.b.digest,damaged)
 assert.equal(a.schematic.digest,base.schematic.digest)
 assert.ok(a.meta===base.meta)
 const choice=read('selected')
 const {plan,verified:v}=verifyCorners(a,a.data,choice,m,m.data,r,read('rebuild/repour'),z,z.data)
 assert.deepEqual(v,read('recheck'))
 assert.deepEqual(v,read('poured/verified'))
 assert.equal(plan.selected===0,auto)
 assert.deepEqual(v.drc,[20,0,0])
 assert.deepEqual(v.opens,[8,0,0])
 assert.deepEqual(v.electrical.errors,[0,0])
 assert.equal(v.electrical.warnings,151)
 assert.deepEqual([v.geometry.layer,v.geometry.added,v.geometry.otherFiles],[2,24,16])
 assert.deepEqual([v.pads,v.drills,v.pairLegs,v.memoryNets,v.poured.outlines],[6507,5659,234,160,94])
 assert.equal(v.strict.issues,160)
 const invalid=structuredClone(choice)
 invalid.routes[0].path[1][1]+=1
 assert.throws(()=>cornerPlan(a.src,a.data,a.schematic,invalid),/重新导出/)
 const control=new Set(base.b.shapes.map(t=>JSON.stringify([t.net,t.layer,t.a,t.b])))
 const added=plan.ids.map(id=>m.b.items.get(id))
 assert.ok(added.every(t=>!control.has(JSON.stringify([t.net,t.layer,t.a,t.b]))&&
  !control.has(JSON.stringify([t.net,t.layer,t.b,t.a]))))
 return {choice:auto?'recommended':'manual',summary:plan.summary,offsetsMil:v.offsets,addedMil:plan.plans[plan.selected].added,
  drc:v.drc,ratlines:v.opens,skewMil:v.skews.map(t=>t.skew),plots:v.geometry,pads:v.pads,drills:v.drills,
  pairLegs:v.pairLegs,memoryNets:v.memoryNets,pours:v.poured.outlines,schematicWarnings:v.electrical.warnings,
  pinDifferences:v.differences,strictIssues:v.strict.issues,sha256:v.hash,pouredSha256:v.poured.hash}
}
const runs=[replay(automatic,true)]
if(manual){
 runs.push(replay(manual,false))
 assert.notEqual(runs[0].sha256,runs[1].sha256)
 assert.notDeepEqual(runs[0].offsetsMil,runs[1].offsetsMil)
}
base.unchanged()
const record={sample:'X86-PC four-layer derived control',control:base.b.digest,source:damaged,
 experiment:'Eight track gaps at a shared corner, synthetic damage on an existing routed PCB. No reference geometry supplied to the router.',
 stages:['damaged','trial','reopened after repour'],runs,status:'HOLD',
 limits:'No impedance, timing, return-path or physical qualification. Existing schematic warnings and pin review remain.'}
if(output)write(output,JSON.stringify(record,null,2)+'\n')
console.log(JSON.stringify(runs.map(t=>[t.choice,t.summary.options,t.drc,t.ratlines,t.addedMil])))
