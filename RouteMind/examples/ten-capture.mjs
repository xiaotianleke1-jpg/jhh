// Turn one fully replayed five-session experiment into a shareable
// measurement. Recalculate the projection from the actual CAM, never
// from the editable HTML report. No board file, XY pair, or path in JSON.
import assert from 'node:assert/strict'
import {join,resolve,dirname,relative,isAbsolute} from 'node:path'
import {realpathSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {project,workspace,write,json} from '../skills/routemind/scripts/agent-host.mjs'
import {innerPairPlan,innerPairTicket} from '../skills/routemind/scripts/inner-bank.mjs'
import {pairPages,pairPresentation} from '../skills/routemind/scripts/inner-pair-view.mjs'
import {captures} from '../skills/routemind/scripts/inner-progress.mjs'
import {replayInner} from '../skills/routemind/scripts/inner-resume.mjs'
import {routingStack} from '../skills/routemind/scripts/layer-stack.mjs'
import {referenceReport} from '../skills/routemind/scripts/reference-view.mjs'
import {jointSummary,pairTargets} from './ten-joint.mjs'

function outside(input,out){
 const base=realpathSync(input),dir=realpathSync(dirname(resolve(out))),p=relative(base,dir)
 assert.ok(isAbsolute(p)||p==='..'||/^\.\.[\\/]/.test(p),'输出目录应在已采集的工程之外')
}
export function measurements(trial){
 const summary=jointSummary(trial),v=trial.report
 const {channels}=pairPresentation(v)
 const {metrics:q,rows,comparison}=referenceReport(trial,21)
 assert.equal(q.board,summary.final)
 assert.equal(q.nets,128)
 assert.equal(q.tracks,v.lines)
 // Use fresh host lengths too. Never replace one of the target values
 // with an observed result to get a better score.
 const host=new Map(trial.output.data.bus.value.lengths.map(t=>[t.net,t.length]))
 const groups=channels.flatMap(c=>c.groups.map(g=>({
  group:g.group,targetMil:g.targetMil,
  lengths:g.items.map(item=>{
   const n=host.get('M_DATA_'+c.channel+item.id)
   assert.equal(+(n-g.targetMil).toFixed(6),item.deltaMil)
   return n
  }),
  layers:g.items.map(t=>t.layer),segments:g.items.map(t=>t.tracks)
 })))
 const plane={reference:q.reference,physical:q.physical.reference,
  center:q.center,full:q.full,routes:q.routes}
 const result={version:1,summary,groups,plane}
 if(summary.mode==='width'){
  const byNet=new Map(comparison.prior.map(t=>[t.net,t]))
  const moved=v.banks.flatMap(t=>t.reference.steps)
  const indexed=new Map(rows.map(t=>[t.net,t]))
  const lengths=['center','full']
  const routes=['A','B'].flatMap(bank=>Array.from({length:64},(_,i)=>{
   const net='M_DATA_'+bank+i,old=byNet.get(net),t=indexed.get(net)
   const values=Object.fromEntries(lengths.map(k=>{
    const after=t[k].interiorMil
    return [k,[old?.[k]??after,after]]
   }))
   const spans=t.full.ranges.filter(r=>!r.terminal).map(r=>r.spanMil)
   return {net,slides:moved.filter(t=>t.net===net).length,...values,spans:[old?.spans??spans,spans]}
  }))
  const {before,terminals,changed,slides}=comparison
  result.optimization={before,terminals,changed,slides,routes}
 }
 return result
}

export function recordStudy(dir,out){
 outside(dir,out)
 const result=measurements(replayInner(dir,{includeOutput:true}))
 write(out,JSON.stringify(result,null,2)+'\n')
 return result.summary
}

// The solver only reads the original capture. Prior routing results are
// consulted after planning to test reproducibility. No CLI or writeback.
export function automaticPreview(dir,out,log=console.log,width=false){
 outside(dir,out)
 const input=join(dir,'source'),f=project(input)
 const data=Object.fromEntries(captures.map(k=>[k,json(join(input,'host-'+k+'.json'))]))
 const targets=pairTargets(f.b.digest,width?'width-auto':'auto')
 const {report,blocks}=innerPairPlan(f.src,data,f.schematic,targets,21,log)
 const decision=blocks[1].decision
 assert.ok(decision,'未找到可核对的自动分流')
 const request=innerPairTicket(report)
 const reference=json(join(dir,'selected.json'))
 assert.deepEqual(request,reference,'预览与独立试验的具体分层或铜线候选不符')
 assert.equal(request.candidate,json(join(dir,'recheck.json')).hash)
 f.unchanged()
 const dst=workspace(out)
 pairPages(report,blocks,(name,_,html)=>write(join(dst,name),html),routingStack(f.b).order)
 const {cutX,...details}=decision
 const result={source:f.b.digest,hash:report.hash,decision:details,mode:'preview',status:'HOLD'}
 write(join(dst,'decision.json'),result)
 return result
}
export function main(args){
 const [mode,dir,out]=args
 if(args.length!==3||![dir,out].every(t=>t&&!t.startsWith('--'))||!['--record','--resolve','--resolve-width'].includes(mode))
  throw Error('用法  node examples/ten-capture.mjs --record 五步复核目录 新摘要.json | --resolve 精调复核目录 新预览目录 | --resolve-width 全宽复核目录 新预览目录')
 const result=mode==='--record'?recordStudy(dir,out):automaticPreview(dir,out,console.log,mode==='--resolve-width')
 console.log(JSON.stringify(result))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{main(process.argv.slice(2))}catch(e){console.error(String(e.message).slice(0,470));process.exitCode=1}
}
