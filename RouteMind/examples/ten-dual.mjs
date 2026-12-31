// Companion to ten-board --run guided. Only the fixed public exercise is
// eligible. Real projects require a separate review of each locked via.
import assert from 'node:assert/strict'
import {mkdirSync,realpathSync} from 'node:fs'
import {dirname,isAbsolute,join,relative,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {summary,strobeExercise} from './ten-board.mjs'
import {interruptByteBank,memorySheets} from './ten-fixtures.mjs'
import {runAgent} from '../skills/routemind/scripts/agent.mjs'
import {json,workspace,write,project,inspectCopy} from '../skills/routemind/scripts/agent-host.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {captures} from '../skills/routemind/scripts/inner-progress.mjs'
import {replayInner} from '../skills/routemind/scripts/inner-resume.mjs'
import {verifyLocked} from '../skills/routemind/scripts/locked-options.mjs'
import {inspected} from '../skills/routemind/scripts/legacy.mjs'
import {copySchematic} from '../skills/routemind/scripts/schematic-source.mjs'

// Native refill changes the serialized pour identifiers. Bind the public
// fixture and deterministic route candidate before binding the actual copy.
const specimen={
 source:'da91d6166fd725ff097ccab37aff93eebc6f9d62c2e1619d5dd46d8cd7227211',
 hash:'c894b3ad637176df61add9c4b5fdca71461df58beef207c8f6f700e6767d16d1'
}
export function fixtureRequest(record,digest){
 assert.equal(record.source,specimen.source)
 assert.equal(record.hash,specimen.hash)
 assert.equal(record.sheets,memorySheets)
 assert.match(digest,/^[0-9a-f]{64}$/)
 assert.equal(record.isolatedSha256,digest)
 return {action:'review-locked-vias',sha256:digest,sheets:memorySheets,copyOnly:true,
  acceptPositionChanges:false,acceptStackRemoval:true,
  reviewed:[{key:'stack/e25958/e28005',digest:'c85b148b27bdec67b1f0bfcf7715d8165337b0fb9e42b90088655a4e40369311'}]}
}
export function checkHole(t,ticket){
 assert.equal(t.type,'review-locked-vias')
 assert.equal(t.status,'HOLD')
 assert.equal(t.source,ticket.sha256)
 assert.deepEqual(t.retained,[['M_DATA_B59','e25958',[1,20]]])
 assert.deepEqual(t.drc,[1064,1063])
 assert.deepEqual(t.ratlines,[0,0])
 assert.deepEqual(t.overlapCounts,[9,8])
 assert.deepEqual([t.lockedBefore,t.lockedAfter,t.changed,t.removed,t.sites,t.links],[6360,6359,0,1,1,0])
 assert.deepEqual([t.drills,t.layers,t.viaFlashes,t.pours,t.formatErrors],[6645,10,66450,111,1384])
 return {status:t.status,drc:t.drc,ratlines:t.ratlines,drills:t.drills,viaFlashes:t.viaFlashes,retained:t.retained}
}
const capture=dir=>Object.fromEntries(captures.map(k=>[k,json(join(dir,'host-'+k+'.json'))]))
const same=(a,b)=>{
 assert.equal(a.meta,b.meta)
 assert.equal(a.b.uuid,b.b.uuid)
 assert.equal(a.schematic?.digest,memorySheets)
 assert.equal(b.schematic?.digest,memorySheets)
}
export function replayHole(dir,ticket,original){
 assert.deepEqual(json(join(dir,'selected.json')),ticket)
 const [before,rebuild,after]=['source','rebuild','poured'].map(tag=>project(join(dir,tag)))
 same(original,before)
 assert.equal(before.b.digest,original.b.digest)
 for(const p of [rebuild,after]){
  assert.equal(before.b.uuid,p.b.uuid)
  assert.equal(p.schematic?.digest,memorySheets)
 }
 const check=verifyLocked(before.src,capture(join(dir,'source')),before.schematic,ticket,
  rebuild.src,json(join(dir,'rebuild','repour.json')),after.src,capture(join(dir,'poured')))
 assert.equal(check.hash,after.b.digest)
 assert.deepEqual(JSON.parse(JSON.stringify(check)),json(join(dir,'recheck.json')))
 const report=json(join(dir,'report.json'))
 assert.ok(!report.failed&&report.status==='HOLD')
 assert.deepEqual(report.trial,json(join(dir,'recheck.json')))
 for(const p of [original,before,rebuild,after])p.unchanged()
 return {after,hole:checkHole(check,ticket)}
}

export function prepareDual(guided,out,replay=false,log=console.log,{includeInput=false}={}){
 const {report,output,root}=replayInner(guided,{includeOutput:true})
 summary('guided',report)
 const source=project(join(root,'poured'))
 const request=fixtureRequest(report,source.b.digest)
 assert.equal(source.src,output.src)
 const rel=relative(root,realpathSync(dirname(resolve(out))))
 assert.ok(isAbsolute(rel)||rel==='..'||/^\.\.[\\/]/.test(rel),'请在对照记录以外新建试验目录')
 const result=replay?realpathSync(out):workspace(out)
 const locked=join(result,'b59')
 if(!replay){
  log('仅在固定练习副本模拟合并 B59 重叠锁定孔，保留原中心及其他走线')
  const trial=runAgent(join(root,'poured'),{out:locked,request,repour:true,log}).report
  assert.ok(!trial.failed&&trial.trial)
  checkHole(trial.trial,request)
 }
 const {after,hole}=replayHole(locked,request,source)
 log('独立核对完毕，生成第二通道断线副本')
 const {src,removed}=interruptByteBank(after,'B',0,64)
 assert.equal(removed,4314)
 const input=join(result,'input'),open=join(result,'open')
 if(!replay){
  mkdirSync(input)
  mkdirSync(join(input,'pcb'))
  write(join(input,'Review.eprj3'),after.meta)
  write(join(input,'pcb','PCB.epcb2'),src)
  copySchematic(input,after.schematic)
 }
 const broken=project(input)
 same(after,broken)
 assert.equal(broken.src,src)
 assert.equal(broken.b.inventory.VIA,6645)
 if(!replay){
  const {data}=inspectCopy(open,broken.meta,src,laneNets(laneMap(src)),undefined,true,broken.schematic)
  for(const k of captures)write(join(open,'host-'+k+'.json'),JSON.stringify(data[k]))
  write(join(result,'length-targets.json'),strobeExercise(src,data,broken.b.digest,'B'))
 }
 const saved=project(open)
 same(broken,saved)
 assert.equal(saved.src,broken.src)
 const data=capture(open),raw=inspected(data.drc,data.net.value.target)
 const table=strobeExercise(src,data,broken.b.digest,'B')
 assert.deepEqual(json(join(result,'length-targets.json')),table)
 assert.equal(raw.rats.length,64)
 assert.equal(raw.rows.length,1191)
 for(const p of [source,after,broken,saved])p.unchanged()
 const facts={hole,removed,broken:broken.b.digest,ratlines:raw.rats.length,drc:raw.rows.length,groups:table.entries.length,status:'HOLD'}
 return includeInput?{facts,first:report,input,broken,data,table}:facts
}

export function main(argv){
 const [mode,path,out]=argv
 if(argv.length!==3||!['--prepare','--replay'].includes(mode))
  throw Error('用法  node examples/ten-dual.mjs --prepare|--replay guided的verified目录 试验目录')
 const check=prepareDual(path,out,mode==='--replay')
 console.log('HOLD · 只验证重叠孔试验和 B 通道断线起点')
 console.log(JSON.stringify(check,null,2))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{main(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=1}
}
