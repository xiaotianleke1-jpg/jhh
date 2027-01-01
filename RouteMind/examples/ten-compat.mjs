// Only the two verified layouts of one locked fixture. This never edits a user's folder, saves a live
// document, reassigns a component, suppresses DRC, or approves manufacturing.
import assert from 'node:assert/strict'
import {isDeepStrictEqual as same} from 'node:util'
import {execFileSync} from 'node:child_process'
import {readFileSync,realpathSync} from 'node:fs'
import {join,dirname,resolve,relative,isAbsolute} from 'node:path'
import {pathToFileURL} from 'node:url'
import {project,inspectCopy,json,workspace,write} from '../skills/routemind/scripts/agent-host.mjs'
import {progressInfo} from '../skills/routemind/scripts/inner-resume.mjs'
import {captures} from '../skills/routemind/scripts/inner-progress.mjs'
import {compareExports} from '../skills/routemind/scripts/inner-compare.mjs'
import {compatibilityPlan,restoreCompatibility} from '../skills/routemind/scripts/compatibility.mjs'
import {verifiedCopperSnapshot} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {stableFindings,formatData} from '../skills/routemind/scripts/legacy.mjs'
import {laneMap,laneNets} from '../skills/routemind/scripts/lanes.mjs'
import {schematicCheck} from '../skills/routemind/scripts/schematic.mjs'
import {parseBoard,sha} from '../skills/routemind/scripts/copper.mjs'
import {memorySheets} from './ten-fixtures.mjs'
import {fixedDrawing} from './ten-open.mjs'

const drawings=new Map([
 ['86962793d409b96ff756cc08ac90dc4c9044620099714d8101e8f9a78a0b43d3','fine'],
 ['2c4a82d2865ac4e771012ce85620ed247d218331ee2db212e87b107653781566','width']
])
const equal=(a,b,label)=>assert.ok(same(a,b),label+'不一致')
const host=(dir,k)=>join(dir,'host-'+k+'.json')
const read=dir=>Object.fromEntries(captures.map(k=>[k,json(host(dir,k))]))
const withoutId=({projectId,...rest})=>rest
const outside=(dir,out)=>{
 const p=relative(realpathSync(dir),realpathSync(dirname(resolve(out))))
 assert.ok(isAbsolute(p)||p==='..'||/^\.\.[\\/]/.test(p),'必须在原目录之外新建文件或目录')
}
function preparation(input){
 const info=progressInfo(input)
 assert.ok(info.hasResult&&info.status==='HOLD'&&!info.remaining.length&&info.action==='route-inner-pair','需要五步复查完整的双通道精调练习')
 const dir=join(input,'poured'),f=project(dir),data=read(dir)
 const report=json(join(input,'recheck.json'))
 assert.equal(report.isolatedSha256,f.b.digest)
 assert.equal(info.proposal,report.hash)
 assert.equal(f.schematic?.digest,memorySheets)
 const layout=report.targets?.channels?.every(c=>c.referencePolicy==='full-width')?'width':'fine'
 assert.equal(drawings.get(fixedDrawing(f.src)),layout,'只支持指定公开练习的精调或全宽复查副本')
 const plan=compatibilityPlan(f.src,data.fmt,data.pads)
 equal(plan.report.before,{error:1384,warning:0,info:1},'起始格式问题')
 assert.ok(plan.report.extended===1231&&plan.report.detached===71&&plan.report.conflicts===46&&plan.report.parts===23)
 f.unchanged()
 return {f,data,plan}
}
function valid(src,fmt){
 const b=parseBoard(src),{counts,problems}=formatData(src,b,fmt)
 const p=problems[0]
 assert.ok(fmt.value.ok===true&&counts.error===0&&counts.warning===0&&counts.info===1&&
  p.code==='REF_UNVERIFIABLE'&&p.type==='META'&&p.field==='board'&&p.docUuid===b.uuid,
  '格式复核未通过 '+JSON.stringify(counts))
 return counts
}
function probe(f,data){
 for(const k of captures){
  assert.equal(data[k].ok,true,'采集未成功 '+k)
  if(k!=='fmt')equal(data[k].value.target,data.net.value.target,'同页采集 '+k)
 }
 assert.equal(data.lines.value.source,f.b.digest)
 const snapshot=verifiedCopperSnapshot(f.b,data)
 const {project:projectId,...link}=schematicCheck(f.src,data,f.schematic)
 assert.equal(projectId,data.net.value.target.parentProjectUuid)
 assert.ok(snapshot.layers.size===10&&snapshot.vias.length===6645&&!snapshot.rats.length&&
  snapshot.rows.length===1063&&snapshot.files.size===25&&data.bus.value.lengths.length===160)
 return {snapshot,projectId,link}
}

export function compareNative(f,a,g,b){
 const before=probe(f,a),after=probe(g,b)
 assert.notEqual(before.projectId,after.projectId,'需要独立重开')
 equal(a.pair.value.comparison,b.pair.value.comparison,'原生图纸差异')
 equal(before.link,after.link,'原理图检查')
 equal(withoutId(a.net.value.netlist),withoutId(b.net.value.netlist),'PCB 网表')
 equal(withoutId(a.pair.value.schematic),withoutId(b.pair.value.schematic),'原理图网表')
 for(const [k,t] of [['pads','components'],['lines','shapes'],['lines','stack'],['bus','vias'],['bus','lengths'],['lengths','pairs']]){
  const x=a[k].value[t],y=b[k].value[t]
  assert.ok(x&&y,'原生证据缺少 '+t)
  equal(x,y,t)
 }
 const left=before.snapshot,right=after.snapshot
 equal(stableFindings(left.rows),stableFindings(right.rows),'完整 DRC 明细')
 const cam=compareExports(left.files,right.files)
 return {drc:[left.rows.length,right.rows.length],ratlines:[left.rats.length,right.rats.length],
  layers:right.layers.size,vias:right.vias.length,flashes:right.layers.size*right.vias.length,
  components:b.pads.value.components.length,pads:right.pads.length,nets:b.bus.value.lengths.length,
  tracks:g.b.inventory.LINE,pours:g.b.inventory.POUR,link:after.link.summary,cam}
}

function verify({f,data,plan},root){
 const dir=join(root,'verified'),g=project(dir),newData=read(dir)
 assert.ok(g.b.digest===plan.report.candidate&&g.src===plan.candidate&&g.schematic?.digest===f.schematic.digest&&g.meta===f.meta,'待复核副本改变')
 equal(json(join(root,'plan.json')),plan.report,'处理清单')
 const journal=json(join(root,'rollback.json'))
 equal(journal,plan.journal,'还原记录')
 assert.ok(restoreCompatibility(g.src,journal)===f.src,'还原失败')
 const initial=valid(g.src,json(join(root,'preflight.json'))),after=valid(g.src,newData.fmt)
 equal(initial,after,'独立格式检查')
 const checked=compareNative(f,data,g,newData)
 f.unchanged();g.unchanged()
 return {version:1,...plan.report,after,restored:journal.source,...checked}
}
export function trial(input,out){
 outside(input,out)
 const start=preparation(input),{plan,f}=start
 const root=workspace(out),file=join(root,'candidate.epcb2')
 write(join(root,'rollback.json'),plan.journal)
 write(join(root,'plan.json'),plan.report)
 write(file,plan.candidate)
 const fmt=JSON.parse(execFileSync('lceda-pro',['format','validate','--file',file,'--max-problems','12000'],
  {encoding:'utf8',windowsHide:true,timeout:210000,maxBuffer:32*1024*1024}))
 write(join(root,'preflight.json'),fmt)
 valid(plan.candidate,fmt)
 assert.equal(sha(readFileSync(file)),plan.report.candidate)
 f.unchanged()
 console.log('格式预检通过，正在独立离线会话内读取网表和制板文件')
 const dir=join(root,'verified')
 const {data,missing}=inspectCopy(dir,f.meta,plan.candidate,laneNets(laneMap(f.src)),undefined,true,f.schematic)
 for(const k of captures)if(data[k])write(host(dir,k),data[k])
 assert.ok(!Object.keys(missing).length,'原生复检缺项 '+Object.keys(missing).join(' '))
 const result=verify(start,root)
 write(join(root,'result.json'),result)
 return result
}
export function replay(input,root){
 const result=verify(preparation(input),root)
 equal(json(join(root,'result.json')),result,'复查汇总')
 return result
}
export function restore(root,out){
 outside(root,out)
 const f=project(join(root,'verified')),journal=json(join(root,'rollback.json'))
 const text=restoreCompatibility(f.src,journal)
 assert.ok(drawings.has(fixedDrawing(text)),'还原结果不是指定样板')
 f.unchanged()
 write(out,text)
 assert.equal(sha(readFileSync(out)),journal.source)
 return {status:'HOLD',restored:journal.source}
}
// Offline proof of the published experiment, distinct from --replay.
export function checkCompatibility(v=json(new URL('../evidence/ten-compat.json',import.meta.url))){
 const start=json(new URL('../evidence/ten-comparison.json',import.meta.url)).series[2].summary
 assert.equal(v.version,1)
 assert.equal(v.status,'HOLD')
 assert.equal(v.source,start.final)
 assert.equal(v.restored,v.source)
 assert.notEqual(v.candidate,v.source)
 equal(v.before,{error:1384,warning:0,info:1},'格式初始数')
 equal(v.after,{error:0,warning:0,info:1},'格式终值')
 assert.equal(v.before.error,Object.values(v.fields).reduce((a,b)=>a+b,0)+v.detached)
 assert.equal(v.detached,v.matched+v.conflicts)
 assert.equal(v.fields['PCB.COMPONENT.footprintPrimitives'],v.components)
 assert.equal(v.extended,1231)
 assert.equal(v.link.sha256,memorySheets)
 equal(v.drc,[start.drc.at(-1),start.drc.at(-1)],'规则复核')
 equal(v.ratlines,[0,0],'连接复核')
 equal([v.layers,v.vias,v.tracks,v.pours,v.cam.files,v.cam.matching],
  [10,start.vias,start.tracks,start.pours,start.files,start.files],'制版复核')
 assert.equal(v.flashes,v.vias*v.layers)
 assert.equal(sha(JSON.stringify(v)),'7d4d944c1df72d5f3d729884b81631cb0a99a7a60564e348012fdd0a25462416','已发布的格式试验摘要不一致')
 return v
}
export function main(args){
 if(args.length===1&&args[0]==='--check'){
  const v=checkCompatibility()
  return {status:v.status,errors:[v.before.error,v.after.error],drc:v.drc,matching:v.cam.matching}
 }
 const [mode,a,b]=args
 if(args.length!==3||![a,b].every(t=>t&&!t.startsWith('--'))||!['--trial','--replay','--restore'].includes(mode))
  throw Error('用法  node examples/ten-compat.mjs --check | --trial 精调或全宽复检目录 新试验目录 | --replay 精调或全宽复检目录 已有试验目录 | --restore 已有试验目录 新文件.epcb2')
 if(mode==='--restore')assert.ok(/\.epcb2$/i.test(b))
 return mode==='--trial'?trial(a,b):mode==='--replay'?replay(a,b):restore(a,b)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{console.log(JSON.stringify(main(process.argv.slice(2))))}catch(e){console.error(String(e.stack).slice(0,620));process.exitCode=1}
}
