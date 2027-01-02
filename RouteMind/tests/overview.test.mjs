import test from 'node:test'
import {memoryCount} from '../examples/inner-record.mjs'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmdirSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {aggregate,checkpoints,overview} from '../overview.mjs'
import {scatteredSamples} from '../examples/scattered-samples.mjs'
import {outputBase} from '../skills/routemind/scripts/agent-host.mjs'
import {included} from '../windows.mjs'
import {bundledSolver} from '../solver/bundled.mjs'
const commit='ac'.repeat(20)

test('H610 summary links every source to the right predecessor including the separate repeat',()=>{
 assert.deepEqual(checkpoints(),[1064,1000,993,838,837,777,773,570])
 for(const [name,change] of [
  ['h610-via-field',o=>o.metrics.source=aggregate('h610-end-boundary').metrics.hash],
  ['h610-nested',o=>o.metrics.repourCheck.rejected=false],
  ['h610-contacts',o=>o.metrics.reviewOnly=false],
  ['prompt-badge-full',o=>o.hardwareTested=true],
  ['h610-inner-a23-manual',o=>o.metrics.ratlines[3]=1],
  ['h610-inner-a0123',o=>o.metrics.drc[3]=0],
  ['h610-inner-a0123',o=>o.metrics.unchanged=127],
  ['h610-inner-a0123',o=>o.paths[0].lengthMil+=30],
  ['h610-inner-a0123-manual',o=>o.metrics.review.zones[0].gapMil=10],
  ['h610-inner-a0123-manual',o=>o.metrics.source=aggregate('h610-nested').metrics.hash],
  ['h610-inner-a0123-manual',o=>o.paths[1].lengthMil+=0.5],
  ['h610-inner-a0123-manual',o=>o.metrics.review.changed.push('M_DATA_A15')],
  ['h610-inner-a0123-manual',o=>o.metrics.drc[3]--],
  ['h610-inner-a6',o=>o.metrics.spreadMil=0],
  ['h610-inner-a6',o=>o.metrics.gaps.betweenMil=0],
  ['h610-inner-a456',o=>o.metrics.partial.retained[0].net='M_DATA_A4'],
  ['h610-inner-a456',o=>o.paths[0].segments++],
  ['h610-inner-a3-blocked',o=>o.metrics.candidate=true],
  ['h610-inner-split2',o=>o.metrics.partial.byGroup[1].group='A/1'],
  ['h610-inner-split2',o=>o.metrics.partial.retained[0].lengthMil+=.01],
  ['h610-inner-split8',o=>o.paths[0].dest='DIMMA1.25'],
  ['h610-inner-split8',o=>o.paths[0].beforeMil+=.1],
  ['h610-inner-split8',o=>o.metrics.transitions.pop()],
  ['h610-inner-split8',o=>o.metrics.groups[1].rules.transitions[0].topMil=4.2],
  ['h610-inner-split8',o=>o.metrics.groups[0].strobe.positiveNet='OTHER'],
  ['h610-inner-split8',o=>o.metrics.tracksBefore++],
  ['h610-inner-split2',o=>o.metrics.partial.retained[0].net='M_DATA_A6'],
  ['h610-inner-split2',o=>o.metrics.boundaries[0].nets.reverse()],
  ['h610-inner-split2',o=>o.metrics.boundaries[0].parts[1]=1000],
  ['h610-inner-split12',o=>o.metrics.risk.locked=false],
  ['h610-inner-split12',o=>o.metrics.groups[0].timing.peers[0].group='B/4'],
  ['h610-inner-split12',o=>o.metrics.groups[0].lines++],
  ['h610-inner-split12',o=>o.metrics.stale=0],
  ['h610-inner-split28-manual',o=>o.metrics.review.local.shiftMil--],
  ['h610-inner-split28-manual',o=>o.metrics.review.controls.changedLayers.push(15)],
  ['h610-inner-split28-manual',o=>o.metrics.review.controls.changedCacheRows--],
  ['h610-inner-split28-manual',o=>o.metrics.review.controls.before=o.metrics.review.controls.after],
  ['h610-inner-split28-manual',o=>o.metrics.review.zones[0].gapMil+=.001],
  ['h610-inner-split28-manual',o=>o.metrics.review.local.neighbor.offset--],
  ['h610-inner-split28-manual',o=>o.metrics.review.local.net='M_DATA_A8'],
  ['h610-inner-split28-manual',o=>o.metrics.avoid[0][1]--],
  ['h610-inner-split28-manual',o=>o.metrics.controlSha256='a'.repeat(64)],
  ['h610-inner-split12',o=>o.metrics.unchanged=160],
  ['h610-inner-split12',o=>o.metrics.maxDeviationMil=0],
  ['h610-inner-split12',o=>o.metrics.boundaries[3]=o.metrics.boundaries[0]],
  ['h610-recovery',o=>o.manual32.board.identical=true],
  ['h610-recovery',o=>o.seven.exports.matching--],
  ['h610-recovery',o=>o.sevenEarly.control.exports.matching--],
  ['h610-recovery',o=>o.sevenEarly.control.board.before=o.seven.board.before],
  ['h610-recovery',o=>o.manual32.proposal=o.seven.proposal],
  ['selection',o=>o.visible.headless=true]
 ]){
  assert.throws(()=>checkpoints(k=>{const o=aggregate(k);if(k===name)change(o);return o}))
 }
})
test('portable start page contains only the shipped examples, local page uses the blocked report',()=>{
 const page=overview(commit),local=overview(commit,true)
 for(const p of [page,local]){
  assert.match(p,/已被拦截/)
  assert.match(p,/HOLD/)
  assert.match(p,/尚未打样/)
  assert.doesNotMatch(p,/\{\{|<script|(?:https?|file):\/\//i)
  assert.equal((p.match(/<li><b>\d/g)||[]).length,8)
 }
 assert.doesNotMatch(page,/replay\/|jialicuan|packages\//i)
 const demos=new Set([...page.matchAll(/href="(demo\/[^"]+)"/g)].map(m=>m[1].split('#')[0]))
 assert.equal(demos.size,16)
 assert.ok(demos.has('demo/ten-calibration.html'))
 assert.ok(demos.has('demo/ten-return.html'))
 assert.ok(demos.has('demo/ten-power.html'))
 assert.ok(demos.has('demo/ten-ddr.html'))
 assert.ok(demos.has('demo/ten-kelvin.html'))
 assert.ok(demos.has('demo/ten-joint.html'))
 assert.ok(local.includes('replay/ten-layer/joint-fine-1/reference.html'))
 assert.ok(local.includes('replay/ten-layer/joint-width-overlay-1.html'))
 assert.ok(page.includes('href="evidence/ten-width.json"'))
 assert.ok(demos.has('demo/ten-review.html'))
 assert.ok(local.includes('replay/ten-layer/guided-restored-1/reference.html'))
 assert.ok(page.includes('href="evidence/ten-jlc.json"'))
 for(const count of [4,6,8,10])assert.ok(demos.has('demo/'+count+'-layers.html'))
 assert.match(page,/demo\/memory\.html/)
 assert.ok(local.includes('packages/jhh-windows-x64-'+commit.slice(0,10)+'/demo/memory.html'))
 assert.match(page,/demo\/acceptance\.html/)
 assert.equal((local.match(/href="replay\//g)||[]).length,46+scatteredSamples.size)
 for(const folder of ['a3','a9','28-32','29-30'])assert.ok(local.includes('replay/compare-local-'+folder+'/index.html'))
 assert.ok(page.includes('href="INNER-DIFF.md"')&&page.includes('jhh-diff.cmd'))
 assert.ok(!page.includes('compare-local-'))
 assert.ok(local.includes('replay/relief-review-a13/inner-checked.html'))
 assert.ok(local.includes('replay/relief-review-a03/inner-checked.html'))
 assert.ok(local.includes('replay/h610-blocked-net-review/pair23-blocked/inner-detour.html'))
 assert.ok(page.includes('href="demo/memory.html#blocked"'))
 assert.ok(page.includes('href="demo/memory.html#split28-manual"'))
 assert.ok(local.includes('replay/scattered-review-28-manual-v2/inner-checked.html'))
 assert.ok(local.includes('replay/scattered-review-28-v2/inner-bank.html'))
 for(const p of [page,local])assert.ok(p.includes('12.749242 mil'))
 assert.ok(page.includes('href="demo/memory.html#split2-blocked"'))
 assert.ok(local.includes('replay/h610-blocked-net-review/split2-blocked/inner-detour.html'))
 for(const p of [page,local])assert.ok(p.includes('至少超长 1.994159 mil'))
 for(const [key,t] of scatteredSamples){
  assert.ok(page.includes('href="demo/memory.html#'+key+'"'))
  assert.ok(local.includes('replay/scattered-review-'+t.numbers.length+'-v2/inner-checked.html'))
  for(const p of [page,local])assert.ok(p.includes('对照 '+memoryCount+' 份实测摘要'))
 }
 for(const name of ['resume-seven-after1-verified','resume-seven-after4-verified','resume-quad-manual-v1'])assert.ok(local.includes('replay/'+name+'/inner-checked.html'))
 for(const p of [page,local]){
  assert.equal((p.match(/class="resume-flow"/g)||[]).length,3)
  assert.equal((p.match(/class="cached"/g)||[]).length,8)
  assert.equal((p.match(/class="fresh"/g)||[]).length,7)
 }
 assert.ok(page.includes('href="RESUME.md"')&&page.includes('jhh-resume.cmd'))
 assert.ok(!page.includes('resume-quad-manual-v1'))
 for(const name of ['pair','six','seven'])assert.ok(local.includes('series-review-'+name+'/inner-checked.html'))
 for(const name of ['blocked','four-blocked','five-blocked'])assert.ok(local.includes('h610-blocked-net-review/'+name+'/inner-detour.html'))
 for(const name of ['single','trio','quad']){
  assert.ok(local.includes('replay/bank-review-'+name+'/inner-bank.html'))
  assert.ok(local.includes('replay/bank-review-'+name+'/inner-checked.html'))
 }
 assert.match(local,/h610-blocked-net-review\/blocked\/index\.html/)
 assert.match(local,/h610-contacts\/recorded\/index\.html/)
 assert.match(local,/bank-review-quad-manual\/inner-checked\.html/)
 assert.doesNotMatch(local,/h610-contacts\/verified/)
 assert.throws(()=>overview('../folder'))
})
test('archives accept only expected source paths and exclude project material and machine settings',()=>{
 for(const file of ['jhh-selection.cmd','jhh-runtime.cmd','skills/routemind/LICENSE.upstream',
  'solver/UPSTREAM-LICENSE','evidence/selection.json','skills/routemind/scripts/native-selection.js.txt'])assert.ok(included(file),file)
 for(const file of ['.env','.jhh-output.local','../README.md','skills/../secrets.md','runs/out.json','evidence/.env',
  'tests/raw.epcb2','examples/My.eprj3','solver/untrusted.exe','x:/config.json','solver\\src.go','a b.cmd','runs.log'])
  assert.equal(included(file),false,file)
 assert.equal(bundledSolver(new URL('../solver/example.json',import.meta.url)),undefined)
})
test('portable output follows the package directory in paths with spaces, absolute settings keep priority',t=>{
 const dir=mkdtempSync(join(process.cwd(),'jhh test 路径-')),file=join(dir,'.jhh-output.local'),dest=join(dir,'runs')
 const config=pathToFileURL(file)
 t.after(()=>{if(existsSync(file))unlinkSync(file);if(existsSync(dest))rmdirSync(dest);rmdirSync(dir)})
 writeFileSync(file,'./runs\r\n',{flag:'wx'})
 assert.throws(()=>outputBase(config))
 mkdirSync(dest)
 assert.equal(outputBase(config),dest)
 writeFileSync(file,'../runs')
 assert.throws(()=>outputBase(config))
 writeFileSync(file,dir+'\r\n')
 assert.equal(outputBase(config),dir)
})
test('every Windows entry point discovers a runtime before invoking a script and scopes changes locally',()=>{
 for(const name of ['jhh','jhh-selection','jhh-draft','jhh-constraints']){
  const script=readFileSync(new URL('../'+name+'.cmd',import.meta.url),'utf8')
  assert.match(script,/setlocal DisableDelayedExpansion/)
  assert.ok(script.includes('call "%~dp0jhh-runtime.cmd"'))
  assert.ok(script.includes('& $env:JHH_NODE $env:JHH_'))
  assert.doesNotMatch(script,/\bnode \$env:/)
  if(name!=='jhh-selection')assert.ok(script.includes("$base -ceq './runs'"))
 }
})
