// Cross-check the two sample selections against independent full-board
// captures. No interactive window or live design is needed for replay.
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {json,project,write} from '../skills/routemind/scripts/agent-host.mjs'
import {selectionReport,selectionPage} from '../skills/routemind/scripts/selection.mjs'
import {inspected} from '../skills/routemind/scripts/legacy.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
const [root,output]=process.argv.slice(2)
assert.ok(root&&output)
const script=sha(readFileSync(new URL('../skills/routemind/scripts/native-selection.js.txt',import.meta.url),'utf8').replaceAll('\r\n','\n'))
const summary=[]
for(const [name,source,expected] of [
 ['badge','badge-full/base-checked',[3,3,3,1,0,3]],
 ['h610','h610-contacts/verified/source',[773,6,1,4,4,4]]
]){
 const dir=join(root,'selection-'+name+'-precise'),path=join(root,source)
 const initial=json(join(dir,'source-info.json')),sourceBoard=project(path),p=project(dir)
 assert.equal(script,initial.script)
 assert.equal(initial.source,p.b.digest)
 assert.equal(sourceBoard.b.digest,p.b.digest)
 assert.equal(sourceBoard.schematic.digest,p.schematic.digest)
 const snapshot=json(join(dir,'selection-native.json')),r=selectionReport(snapshot)
 assert.deepEqual(initial.ids.toSorted(),r.selected.map(t=>t.id))
 const board=k=>json(join(path,'host-'+k+'.json'))
 const drc=board('drc'),lines=board('lines').value,bus=board('bus').value
 assert.equal(lines.source,p.b.digest)
 assert.equal(r.target.uuid,p.b.uuid)
 assert.notEqual(r.target.parentProjectUuid,drc.value.target.parentProjectUuid)
 const {rows}=inspected(drc,drc.value.target)
 assert.equal(r.total,rows.length)
 const extract=t=>({type:t.errorType,kind:t.errorObjType,ids:t.objs,rule:t.ruleName,layer:t.layer,
  printed:t.objs.map((_,i)=>t['obj'+(i+1)]?.suffix??''),actual:t.explanation.param.minDistance,required:t.explanation.param.shouldBe})
 const found=rows.filter(t=>t.objs.some(id=>initial.ids.includes(id))).map(extract)
 const asSet=a=>a.map(t=>JSON.stringify(t)).sort()
 assert.deepEqual(asSet(snapshot.findings),asSet(found))
 for(const t of r.selected.concat(r.peers)){
  const actual=t.type==='Line'?[t.id,t.net,t.layer,...t.a,...t.b,t.width,t.locked]:[t.id,t.net,...t.a,t.width,t.hole,t.locked,t.family]
  const full=t.type==='Line'?lines.shapes:bus.vias
  const match=full.filter(q=>q[0]===t.id)
  assert.equal(match.length,1)
  assert.deepEqual(actual,match[0])
 }
 let checked=0
 for(const t of r.lengths){
  const full=bus.lengths.find(l=>l.net===t.net)
  if(full){assert.equal(t.length,full.length);checked++}
  else{
   const sum=lines.shapes.filter(l=>l[1]===t.net).reduce((n,l)=>n+Math.hypot(l[3]-l[5],l[4]-l[6]),0)
   assert.ok(Math.abs(sum-t.length)<.001)
  }
 }
 const {counts}=r
 assert.deepEqual([r.total,r.issues.length,counts.lines,counts.vias,counts.locked,counts.affected],expected)
 summary.push({sample:name,board:p.b.digest,total:r.total,issues:r.issues.length,counts,peers:r.peers.length,
  exactTypedGeometry:r.selected.length+r.peers.length,netLengthControl:checked,
  geometricLengthControl:r.lengths.length-checked,mode:'Selection in a new headless offline test copy; no user window.'})
 sourceBoard.unchanged()
 p.unchanged()
}
// The third sample used an actual visible offline CLI window, --list and
// --session. Compare the saved report with a second call to the native
// reader, then with the separate headless sample. Only session IDs vary.
const visible=join(root,'selection-badge-visible'),original=join(root,'selection-badge-precise')
const info=json(join(visible,'source-info.json')),v=project(visible),ref=project(original)
assert.deepEqual(info,{source:summary[0].board,script,ids:json(join(original,'source-info.json')).ids,
 mode:'OFFLINE',origin:'cli',headless:false,listed:true,sameSelection:true,reportMatches:true})
assert.equal(v.b.digest,ref.b.digest)
assert.equal(v.schematic.digest,ref.schematic.digest)
const saved=json(join(visible,'guide','selection.json'))
const repeat=selectionReport(json(join(visible,'selection-native.json')))
const baseline=selectionReport(json(join(original,'selection-native.json')))
assert.deepEqual(saved,JSON.parse(JSON.stringify(repeat)))
const lf=s=>s.replaceAll('\r\n','\n')
assert.equal(lf(readFileSync(join(visible,'guide','index.html'),'utf8')),lf(selectionPage(repeat)))
assert.notEqual(repeat.target.tabId,baseline.target.tabId)
assert.notEqual(repeat.target.parentProjectUuid,baseline.target.parentProjectUuid)
const scope=({target:{tabId,parentProjectUuid,...target},...rest})=>({target,...rest})
assert.deepEqual(scope(repeat),scope(baseline))
v.unchanged()
ref.unchanged()
const record={script,samples:summary,visible:{sample:'badge',board:v.b.digest,selected:saved.selected.length,
 issues:saved.issues.length,networks:saved.lengths.length,mode:'OFFLINE',origin:'cli',headless:false,
 listed:info.listed,sameSelection:info.sameSelection,reportMatches:true,headlessMatches:true}}
if(existsSync(output))assert.deepEqual(json(output),record)
else write(output,record)
console.log('Selection evidence confirmed',summary.map(t=>[t.sample,t.issues,t.total]))
