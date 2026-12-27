// Replay native evidence without running the editor. Both input directories
// must be from the same PCB and schematic. Never use stored paths as commands.
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {isDeepStrictEqual as equal} from 'node:util'
import {readdirSync} from 'node:fs'
import {project,json,write} from '../skills/routemind/scripts/agent-host.mjs'
import {verifyMulti,planMulti} from './bridge.mjs'
import {memoryPlan,memoryVerify,memoryView} from './memory.mjs'
import {reviewPage,snapshot} from './review.mjs'

function capture(dir){
  const record=project(dir)
  const data={}
  for(const name of readdirSync(dir))if(/^host-(pads|net|pair|cam|bus|fmt|lengths|drc|lines)\.json$/.test(name))
    data[name.slice(5,-5)]=json(join(dir,name))
  return {...record,data}
}
export function replay(exe,dir){
  const q=json(join(dir,'selected.json')),v=json(join(dir,'recheck.json'))
  const memory=q.action==='memory-gaps'
  if((!memory&&q.engine!=='jhh-multi-v2')||!equal(v,json(join(dir,'poured','verified.json'))))
    throw Error('缺少一致的多层布线复检记录')
  const source=capture(join(dir,'source')),final=capture(join(dir,'poured'))
  const saved=project(join(dir,'rebuild'))
  if(!source.schematic||source.schematic.digest!==final.schematic?.digest||source.meta!==final.meta||
    source.b.uuid!==saved.b.uuid||final.b.uuid!==source.b.uuid)throw Error('工程或原理图身份变化')
  const raw=json(join(dir,'rebuild','repour.json'))
  const {src,data,schematic}=source
  let plan,verified
  if(memory){
    const trial=capture(join(dir,'trial'))
    if(trial.schematic?.digest!==schematic.digest||trial.meta!==source.meta||
      saved.schematic?.digest!==schematic.digest)throw Error('试布或重铺原理图变化')
    plan=memoryPlan(exe,src,data,schematic,q)
    verified=memoryVerify(plan,src,data,schematic,trial.src,trial.data,saved.src,raw,final.src,final.data).verified
    trial.unchanged()
  }else{
    const {candidate}=planMulti(exe,src,data,schematic,q.config)
    const result=verifyMulti(exe,src,data,schematic,q,candidate,saved.src,raw,final.src,final.data)
    plan=result.plan
    verified=result.verified
  }
  if(!equal(v,verified))throw Error('复检结论与存档不符')
  for(const t of source.b.shapes){
    const after=final.b.items.get(t.id)
    if(!after||final.b.rows[after.index]!==source.b.rows[t.index])throw Error('原有铜图元变化')
  }
  source.unchanged()
  final.unchanged()
  saved.unchanged()
  const view=memory?memoryView(plan,verified):snapshot(plan,verified)
  return {view,schematic:schematic.digest,verified}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [exe,output,...dirs]=process.argv.slice(2)
  if(!exe||!output||!dirs.length||dirs.length>4)throw Error('node compare-runs.mjs <solver> <new.html> <step-01> [step-01 ...]')
  const results=dirs.map(dir=>replay(exe,dir))
  if(results.some(t=>t.schematic!==results[0].schematic))throw Error('原理图不同')
  write(output,reviewPage(results.map(t=>t.view)))
  for(const {verified:v} of results)console.log(v.status,v.drc,v.ratlines,v.paths?.map(t=>[t.net,t.layers])??v.groups,v.retained)
}
