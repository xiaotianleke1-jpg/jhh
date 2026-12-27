// Offline-only CLI. No command opens the input in the editor.
import {join} from 'node:path'
import {mkdirSync} from 'node:fs'
import {project,workspace,inspectCopy,repourCopy,write,json} from '../skills/routemind/scripts/agent-host.mjs'
import {isolatePours} from '../skills/routemind/scripts/pair-pours.mjs'
import {reviewCopper} from '../skills/routemind/scripts/plane.mjs'
import {planMulti,verifyMulti} from './bridge.mjs'
import {reviewPage,snapshot} from './review.mjs'

const [exe,input,output,...paths]=process.argv.slice(2)
if(!exe||!input||!output||!paths.length||paths.length>4)
  throw Error('node native.mjs <jhhsolver> <project> <new-folder> <config.json> [config2.json ...]')
const original=project(input)
const {src,meta,schematic:sch,b}=original
if(!sch)throw Error('需要完整的原理图和 PCB 目录工程')
const configs=paths.map(path=>{
  const config=json(path)
  if(config.source!==undefined&&config.source!==b.digest)throw Error('避让条件来自另一个板图版本')
  if(Object.keys(config).some(k=>!['source','width','step','detour','layers','maxVias','zones'].includes(k)))
    throw Error('含未支持的布线参数')
  return config
})
const dir=workspace(output),cases=[]
function inspect(path,text,nets){
  const {data,missing}=inspectCopy(path,meta,text,nets,undefined,true,sch)
  for(const [k,v] of Object.entries(data))write(join(path,'host-'+k+'.json'),v)
  if(Object.keys(missing).length)throw Error('原生证据不完整 '+Object.keys(missing).join(' '))
  return data
}
try{
  const data=inspect(join(dir,'source'),src)
  const review=reviewCopper(src,data,sch)
  for(const [i,config] of configs.entries()){
    original.unchanged()
    const folder=join(dir,'case-'+(i+1))
    mkdirSync(folder)
    const plan=planMulti(exe,src,data,sch,config,review)
    write(join(folder,'request.json'),plan.request)
    write(join(folder,'job.json'),plan.job)
    write(join(folder,'candidate.epcb2'),plan.candidate)
    const {saved,raw}=repourCopy(join(folder,'rebuild'),meta,plan.candidate,undefined,sch)
    write(join(folder,'raw.json'),raw)
    const isolated=isolatePours(plan.candidate,saved,raw,true,true).candidate
    const last=inspect(join(folder,'reopened'),isolated,plan.request.routes.map(r=>r.net))
    const {verified}=verifyMulti(exe,src,data,sch,plan.request,plan.candidate,saved,raw,isolated,last)
    original.unchanged()
    cases.push(snapshot(plan,verified))
    write(join(folder,'verified.json'),verified)
    write(join(folder,'review.html'),reviewPage([cases.at(-1)]))
    console.log('方案',i+1,'待复核',verified.drc,verified.ratlines)
  }
  write(join(dir,'index.html'),reviewPage(cases))
  console.log(join(dir,'index.html'))
}finally{
  original.unchanged()
}
