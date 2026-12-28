// Reproduce both complete three-session runs using the original local
// documents and captures. Do not publish the raw designs or native exports.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync,readdirSync,mkdirSync} from 'node:fs'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {markerPlan,markerProbe,verifyMarker,markerPage} from '../skills/routemind/scripts/marker.mjs'
import {pinlessCheck,schematicCheck} from '../skills/routemind/scripts/schematic.mjs'
import {fileDigests,camFiles} from '../skills/routemind/scripts/cam-files.mjs'
const [root,summary,out]=process.argv.slice(2)
assert.ok(root&&summary)
const captures=[],sessions=new Set()
function read(key){
 const dir=join(root,key),p=project(dir)
 const data=Object.fromEntries(readdirSync(dir).filter(n=>/^host-\w+\.json$/.test(n)).map(n=>[n.slice(5,-5),json(join(dir,n))]))
 assert.equal(data.lines.value.source,p.b.digest)
 const session=data.net.value.target.parentProjectUuid
 assert.ok(session&&!sessions.has(session));sessions.add(session)
 captures.push(p)
 return {...p,data}
}
const a=read('baseline'),m=read('probe'),b=read('checked')
const live=read('live/source'),m2=read('live/probe'),b2=read('live/linked')
assert.equal(a.b.digest,'8380a936ab3587243638110b3d2dc1f42956cab4ea9790f970bfdd72fe01539f')
assert.equal(a.schematic.digest,'a845039d285dd7b5785dc3efa81b92e4665e0215ad9ffab705e5705ce4cab4ca')
assert.ok(a.src===live.src&&a.schematic.digest===live.schematic.digest)
const first=markerPlan(a.src,a.data,a.schematic)
assert.equal(first.report.sites.length,10)
const req=json(join(root,'live/selected.json'))
const second=markerPlan(live.src,live.data,live.schematic,req)
function check(plan,probe,final){
 assert.ok(probe.src===plan.board()&&probe.schematic.digest===plan.next.digest)
 const trial=markerProbe(plan,probe.data)
 assert.ok(final.src===trial.candidate&&final.schematic.digest===plan.next.digest)
 const v=verifyMarker(plan,probe.data,final.data)
 assert.equal(v.channel,'$1I1023')
 assert.deepEqual(v.drc,[1,0])
 assert.deepEqual(v.ratlines,[0,0])
 assert.deepEqual(v.formatBefore,[5,7])
 assert.deepEqual(v.formatAfter,[0,0])
 assert.deepEqual([v.matched,v.connected,v.nc,v.files,v.lines,v.vias,v.pads,v.caches],[74,693,24,17,1725,379,719,14])
 assert.deepEqual(v.retained,['J1.13','J1.14'])
 assert.equal(v.status,'HOLD')
 return v
}
const auto=check(first,m,b),manual=check(second,m2,b2)
const slots=first.report.slots.flatMap(g=>g.slots)
assert.equal(slots.length,4)
assert.equal(slots.reduce((n,t)=>n+t.exposures,0),16)
assert.deepEqual(first.report.slots,second.report.slots)
assert.deepEqual(manual,json(join(root,'live/recheck.json')))
assert.deepEqual(auto.site,[2100,200])
assert.deepEqual(manual.site,[1900,200])
assert.ok(b.src===b2.src&&auto.schematicHash!==manual.schematicHash)
const plots=d=>fileDigests(camFiles(d.cam,d.net.value.target),true)
const before=plots(a.data)
for(const doc of [m,b,live,m2,b2])assert.deepEqual(plots(doc.data),before)
assert.throws(()=>schematicCheck(b.src,b.data,b.schematic),/引脚清单/)
const sign=b.data.pads.value.components.find(t=>t.ref===manual.ref)
assert.ok(sign&&!sign.pads.length)
sign.pads.push({id:'injected'})
assert.throws(()=>pinlessCheck(b.src,b.data,b.schematic),/无引脚/)
sign.pads.pop()
for(const change of [{confirmBOM:false},{proof:'stale'},{site:[0,0]},{channel:'$1I1'}]){
 assert.throws(()=>markerPlan(a.src,a.data,a.schematic,{...req,...change}),/位置|确认/)
}
const mid=m.data.pair.value.schematic.components.UNIQUEU6.props
mid['Channel ID']=Object.values(a.data.pair.value.schematic.components).find(c=>c.props['Channel ID']).props['Channel ID']
assert.throws(()=>markerProbe(first,m.data),/通道/)
mid['Channel ID']='$1I99999'
assert.throws(()=>verifyMarker(first,m.data,b.data),/网表|不完整|不匹配/)
mid['Channel ID']=auto.channel
const stale=b.data.pair.value.comparison.diff[0].net1
stale.push('U6.1')
assert.throws(()=>verifyMarker(first,m.data,b.data),/网表/)
stale.pop()
const w=b.data.pair.value.schDrc.pop()
assert.throws(()=>verifyMarker(first,m.data,b.data),/警告/)
b.data.pair.value.schDrc.push(w)
const record={
 sample:'Repaired four-layer Prompt Badge with a board-only QR marker. Read channel from a separate native session. Original layout, pads, tracks, vias, existing pins and fabrication outputs retained. No board fabrication or electrical verification.',
 source:'https://github.com/easyeda/using-easyeda-cli-to-design-pcb-with-ai/tree/84560a02a06ae3804fc7fb548f816f890463e947/board/rev3-4layer',
 inputSchematic:a.schematic.digest,positions:first.report.sites.length,
 sessions:sessions.size,automatic:auto,manual}
if(existsSync(summary))assert.deepEqual(json(summary),record)
else write(summary,record)
for(const p of captures)p.unchanged()
if(out){
 mkdirSync(out)
 write(join(out,'marker.html'),markerPage(first))
 write(join(out,'marker-checked.html'),markerPage(second,manual))
}
console.log('Marker verified',sessions.size,'sessions',auto.site,manual.site,manual.drc,manual.files)
