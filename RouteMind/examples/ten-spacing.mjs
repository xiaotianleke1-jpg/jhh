// Recheck the two separate native copies of the same post-routing
// clearance repair. No host operation, no board write, no trusting counts.
import assert from 'node:assert/strict'
import {isDeepStrictEqual as eq} from 'node:util'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {json,project,write} from '../skills/routemind/scripts/agent-host.mjs'
import {sha} from '../skills/routemind/scripts/copper.mjs'
import {verifySpacing,verifiedCopperSnapshot,drillOverlaps} from '../skills/routemind/scripts/stitch-spacing.mjs'
import {compareFilledBoards,compareExports} from '../skills/routemind/scripts/inner-compare.mjs'
import {formatData} from '../skills/routemind/scripts/legacy.mjs'
import {captures} from '../skills/routemind/scripts/inner-progress.mjs'
import {progressInfo} from '../skills/routemind/scripts/inner-resume.mjs'
import {projectionRoster} from '../skills/routemind/scripts/reference-view.mjs'
import {projectionSummary,preparePlane} from '../skills/routemind/scripts/reference-layer.mjs'
import {checkCompatibility,replay} from './ten-compat.mjs'
import {comparison,compareReading} from './ten-comparison.mjs'
import {measurements} from './ten-capture.mjs'

const capture=dir=>Object.fromEntries(captures.map(k=>[k,json(join(dir,'host-'+k+'.json'))]))
const equal=(a,b,label)=>assert.ok(eq(a,b),label+'不一致')
const compact=({hash,...t})=>t
function trial(dir,start,plans,final,seen,completed){
 const folder=name=>join(dir,name)
 const a=project(folder('source')),b=project(folder('rebuild')),c=project(folder('poured'))
 const data=capture(folder('source')),raw=json(join(folder('rebuild'),'repour.json')),last=capture(folder('poured'))
 for(const t of [a,b,c])assert.equal(t.schematic?.digest,start.schematic.digest)
 for(const id of [data.net.value.target,raw.value.target,last.net.value.target].map(t=>t.parentProjectUuid)){
  assert.ok(id&&!seen.has(id),'需要相互独立的检查、重铺和重开记录')
  seen.add(id)
 }
 assert.ok(a.src===start.src&&a.meta===start.meta&&a.meta===c.meta,'起始副本或工程文件不同')
 const source=verifiedCopperSnapshot(a.b,data)
 equal(compareExports(source.files,final.files).matching,25,'初始制版文件')
 const request=json(join(dir,'selected.json'))
 const result=verifySpacing(a.src,data,a.schematic,request,b.src,raw,c.src,last)
 if(completed)equal(result,json(join(dir,'recheck.json')),'试移复查结果')
 const snapshot=verifiedCopperSnapshot(c.b,last)
 assert.equal(drillOverlaps(snapshot.vias).length,8)
 equal(data.bus.value.lengths,last.bus.value.lengths,'试移后内存线长')
 equal(data.bus.value.lengths,plans.reference,'精调后内存线长')
 equal(last.pair.value.comparison,data.pair.value.comparison,'原理图差异')
 equal(last.lengths.value.pairs,data.lengths.value.pairs,'差分线长')
 equal(formatData(c.src,c.b,last.fmt).counts,{error:0,warning:0,info:1},'格式')
 assert.ok(last.fmt.value.ok&&data.bus.value.lengths.length===160)
 const {area,ink,order}=preparePlane(snapshot,plans.report.banks[0].layer,21)
 const {jobs,tracks,routes}=projectionRoster(c.b,plans.report.banks.map(t=>({...t,ratlines:plans.report.ratlines})),order,21)
 equal(routes,plans.plane.routes,'内存通道分层')
 const rows=jobs.map(({net,path,widthMil})=>({net,center:ink.trace(path,0),full:area.trace(path,widthMil)}))
 const center=projectionSummary(rows,'center'),full=projectionSummary(rows,'full')
 equal(center,plans.plane.center,'L8 中心线投影')
 equal(full,plans.plane.full,'L8 全线宽投影')
 const drc=Object.fromEntries(Object.entries(Object.groupBy(snapshot.rows,t=>t.errorObjType)).map(([k,v])=>[k,v.length]))
 const evidence={drc,measured:plans.reference.length,segments:tracks,nets:jobs.length,
  tracks:c.b.inventory.LINE,components:c.b.inventory.COMPONENT,pads:snapshot.pads.length,
  matchingProjection:true,unchangedLengths:true,centerMil:center.interiorMil,fullMil:full.interiorMil}
 a.unchanged();b.unchanged();c.unchanged();start.unchanged()
 return {result,evidence,request,src:c.src,files:snapshot.files}
}
export function compareTrials(fine,compat,first,repeat){
 const q=progressInfo(fine)
 assert.ok(q.hasResult&&q.status==='HOLD'&&!q.remaining.length)
 const verified=replay(fine,compat),start=project(join(compat,'verified'))
 assert.equal(verified.candidate,start.b.digest)
 const dir=join(fine,'poured')
 const report=json(join(fine,'recheck.json')),board=project(dir),captureA=capture(dir)
 const input=project(join(fine,'source'))
 const measuredTrial=measurements({report,board:input.b,output:{src:board.src,data:captureA}})
 assert.equal(measuredTrial.summary.mode,'fine')
 compareReading(measuredTrial)
 input.unchanged()
 const signal=comparison().series[2]
 const measured=new Map(captureA.bus.value.lengths.map(t=>[t.net,t.length]))
 for(const t of signal.rows)assert.equal(measured.get('M_DATA_'+t.name),t.n)
 const plans={report,plane:signal.plane,reference:captureA.bus.value.lengths}
 const before=capture(join(compat,'verified')),final=verifiedCopperSnapshot(start.b,before)
 const seen=new Set([captureA,before].map(t=>t.net.value.target.parentProjectUuid))
 const x=trial(first,start,plans,final,seen,false),y=trial(repeat,start,plans,final,seen,true)
 equal(x.request,y.request,'批次或候选请求')
 equal(compact(x.result),compact(y.result),'两次复算结果')
 equal(x.evidence,y.evidence,'布线和规则明细')
 const saved=compareFilledBoards(x.src,y.src),cam=compareExports(x.files,y.files)
 assert.equal(saved.after,y.result.hash)
 board.unchanged()
 return {version:1,status:'HOLD',fine:verified.source,compat:verified.candidate,first:saved.before,repeat:y.result,
  proof:y.evidence,changedRows:saved.changedRows,changedFillIds:saved.changedFillIds,cam}
}
export function checkRecord(v=json(new URL('../evidence/ten-spacing.json',import.meta.url))){
 const baseline=checkCompatibility(),s=v.repeat,p=v.proof
 equal([v.version,v.status,s.status],[1,'HOLD','HOLD'],'记录版本')
 equal([v.fine,v.compat,s.source],[baseline.source,baseline.candidate,baseline.candidate],'工程指纹链')
 equal([s.drc,s.holes,s.ratlines],[[baseline.drc[1],1056],[997,990],[0,0]],'移孔复核')
 equal([s.changed,s.verifiedAliases,s.transient,s.fixed,s.overlaps],[11,8,41,974,8],'显示编号及重铺')
 equal([s.drills,s.layers,s.viaFlashes,s.pours,s.formatErrors],[6645,10,66450,111,0],'铜层复核')
 assert.ok(s.maxTravelMil<=5&&s.minimumMil>s.ruleMil)
 assert.equal(Object.values(p.drc).reduce((a,b)=>a+b,0),s.drc.at(-1))
 equal([p.unchangedLengths,p.matchingProjection,p.nets,p.segments,p.measured],[true,true,128,6489,160],'内存走线')
 assert.equal(p.fullMil,comparison().series[2].plane.full.interiorMil)
 assert.equal(p.drc['Hole to Hole'],s.holes.at(-1))
 assert.equal(v.cam.matching,25)
 assert.equal(sha(JSON.stringify(v)),'7f21111359b606e6e3ce12862f6b03bef69e73611c8432778ef2cb2ac8c79f7f','已发布的试移摘要不一致')
 return {status:v.status,drc:s.drc,holes:s.holes,matching:v.cam.matching}
}
export function main(args){
 if(args.length===1&&args[0]==='--check')return checkRecord()
 if(args.length!==6||args[0]!=='--compare'||args.slice(1).some(a=>!a||a.startsWith('--'))||!args[5].endsWith('.json'))
  throw Error('用法  node examples/ten-spacing.mjs --compare 精调复检目录 兼容试验目录 第一次移孔目录 第二次移孔目录 新结果.json | --check')
 const result=compareTrials(...args.slice(1,5))
 write(args[5],JSON.stringify(result,null,2)+'\n')
 return result
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{console.log(JSON.stringify(main(process.argv.slice(2))))}catch(e){console.error(String(e.stack).slice(0,680));process.exitCode=1}
}
