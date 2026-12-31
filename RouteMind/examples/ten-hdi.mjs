// Public ten-layer challenge. Only the fixture generator and scorer have
// access to the intact reference. The router gets the damaged board,
// native DRC and project rules. Tuning takes scalar lengths only.
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join,resolve,dirname,basename} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {readKiCad,digest,layerAudit,distance,round,requireValue as check} from '../solver/kicad-stack.mjs'
import {solveKiCad,serializeKiCad,checkDrc,nativeGaps} from '../solver/kicad-gaps.mjs'
import {tuneKiCad} from '../solver/kicad-tune.mjs'
import {confirmRefill,verifyCAM} from '../solver/kicad-cam.mjs'
import {tauVersion,tauBoard,tauRules,damageTau,dataNames} from './kicad-exercise.mjs'

const prefix='tau-zero-rpi-clone'
const pcb=prefix+'.kicad_pcb',pro=prefix+'.kicad_pro'
const bundle='23111b3831c2390c3858025207b1a0e6a6bb2019c69f5e1ba9b9d49bdb23a9c0'
const damagedHash='fb673c913f734ebd7d1c89994cf31ceda95fe7347847315ac4d1a288f8a24484'
const read=file=>readFileSync(file,'utf8')
const json=file=>JSON.parse(read(file))
const write=(file,data)=>writeFileSync(file,typeof data==='string'?data:JSON.stringify(data,null,2)+'\n',{flag:'wx'})
const cn=v=>v.replace(/\r\n/g,'\n')
const status='HOLD'

export function pinnedHardware(input){
 const files=new Map()
 for(const dir of ['','lcsc.pretty','libs','libs/tau_zero.pretty']){
  for(const e of readdirSync(join(input,dir),{withFileTypes:true})){
   if(!e.isFile()||!(/\.kicad_(?:sch|pro|pcb|sym|mod)$/.test(e.name)||/^(fp|sym)-lib-table$/.test(e.name)))continue
   const name=dir?dir+'/'+e.name:e.name
   files.set(name,cn(read(join(input,name))))
  }
 }
 check(files.size===76&&digest(JSON.stringify([...files.keys()].sort().map(n=>[n,digest(files.get(n))])))===bundle&&
  digest(files.get(pcb))===tauBoard&&digest(files.get(pro))===tauRules,
  '板图、规则、图纸或库与指定 Tau Zero 版本不符，请检查版本与文件完整性')
 return files
}

function copy(files,src,where){
 mkdirSync(where)
 for(const [name,value] of files){
  if(name.includes('/'))mkdirSync(dirname(join(where,name)),{recursive:true})
  write(join(where,name),name===pcb?src:value)
 }
 return join(where,pcb)
}

function inspectReport(data,expected,version){
 const stats=checkDrc(data)
 check(data.source===pcb&&data.kicad_version===version&&stats.opens===expected&&stats.violations===expected*2,
  'KiCad 报告来源、版本、违规或未连接数不符')
 return stats
}

const total=(m,n)=>round(m.segments.filter(t=>t.net===n).reduce((a,t)=>a+distance(t.a,t.z),0))
function targets(reference){
 return Object.fromEntries(dataNames.map(n=>[n,total(reference,n)]))
}

export function scoreKiCad(base,open,first,tuned,final){
 const goal=targets(base)
 const lengths=tuned.tuning.changes
 const rows=lengths.map(t=>{
  const measured=total(final,t.net)
  check(t.targetMm===goal[t.net]&&measured===t.finalMm&&round(measured-t.targetMm)===t.deltaMm,
   '保存后的实测平面长度与目标表不符 '+t.net)
  const initial=first.summary.find(q=>q.net===t.net)
  return {...t,layer:initial.layer,initialDeltaMm:round(t.initialMm-t.targetMm)}
 })
 assert.deepEqual(rows.map(t=>t.net),dataNames)
 const max=k=>Math.max(...rows.map(t=>Math.abs(t[k])))
 const planar={maxInitialMm:max('initialDeltaMm'),maxTunedMm:max('deltaMm'),limitMm:.025,
  within:rows.filter(t=>Math.abs(t.deltaMm)<=.025).length,rows}
 check(planar.within===32&&rows.every(t=>!t.shortSegments),'仍有网络未达到本练习的平面长度目标或短折线限制')
 const projected=m=>m.segments.filter(t=>dataNames.includes(t.net)).reduce((s,t)=>s+distance(t.a,t.z),0)
 return {planar,missingMm:round(projected(base)-projected(open)),addedMm:round(projected(final)-projected(open))}
}

export function solvePass(input,report,rules){
 const model=readKiCad(input)
 const plan=solveKiCad(model,report,rules)
 check(plan.status===status,'未找到全组通路，已停止输出 '+(plan.reason??''))
 return {model,plan,output:serializeKiCad(input,report,rules,plan)}
}
export function tunePass(input,report,rules,pass,lengths){
 const plan=tuneKiCad(pass.model,report,rules,pass.plan,lengths)
 return {plan,output:serializeKiCad(input,report,rules,plan)}
}

export function recheckHDI(dir){
 const files=pinnedHardware(join(dir,'reference'))
 const source=files.get(pcb),rules=files.get(pro)
 const raw=(tag,file)=>read(join(dir,tag,file))
 const report=(tag,name='drc')=>json(join(dir,tag,name+'.json'))
 const version=report('reference').kicad_version
 const stages={}
 for(const tag of ['reference','damaged','blind','tuned','reopened']){
  for(const [name,text] of files)if(name!==pcb)check(raw(tag,name)===text,'工程配套文件变化 '+name)
  stages[tag]=inspectReport(report(tag),tag==='damaged'?32:0,version)
 }
 stages.saved=inspectReport(report('reopened','saved'),0,version)
 const damaged=raw('damaged',pcb),drc=report('damaged')
 check(digest(damaged)===damagedHash&&damageTau(source,rules).text===damaged,'存在试验外的故障或修改')
 const first=solvePass(damaged,drc,rules)
 const base=readKiCad(source),lengths=targets(base)
 const tuned=tunePass(damaged,drc,rules,first,lengths)
 assert.deepEqual(json(join(dir,'targets-mm.json')),lengths)
 check(first.output.text===raw('blind',pcb)&&tuned.output.text===raw('tuned',pcb),'求解结果与留存板图不同')
 const final=confirmRefill(tuned.output.text,raw('reopened',pcb))
 const cam=join(dir,'cam')
 const plots=verifyCAM(final,new Map(readdirSync(cam,{withFileTypes:true}).filter(t=>t.isFile()).map(t=>[t.name,read(join(cam,t.name))])))
 const compare=scoreKiCad(base,first.model,first.output,tuned.plan,final)
 const affected=[...new Set(nativeGaps(first.model,drc).map(t=>t.layer))]
 const metrics={type:'ten-hdi',status,sample:tauVersion,version,stages,source:base.hash,damaged:first.model.hash,
  blind:first.output.hash,tuned:tuned.output.hash,saved:final.hash,opens:32,affected:base.order.filter(l=>affected.includes(l)),
  before:layerAudit(base),after:layerAudit(final),initialSegments:first.output.added.length,addedSegments:tuned.output.added.length,
  minSegmentMm:round(Math.min(...tuned.output.added.map(t=>distance(t.a,t.z)))),
  states:first.plan.budget.states,optimizationStates:tuned.plan.tuning.states,plots,...compare}
 assert.equal(metrics.affected.length,5)
 assert.equal(metrics.before.vias,1066)
 assert.deepEqual(metrics.before.spans,metrics.after.spans)
 assert.equal(plots.tracks,metrics.after.segments)
 return metrics
}

export function runHDI(input,output,cli='kicad-cli',log=console.log){
 const files=pinnedHardware(resolve(input)),src=files.get(pcb),rules=files.get(pro),dir=resolve(output)
 check(/^kicad-cli(?:\.exe)?$/i.test(basename(cli)),'请指定本机 kicad-cli')
 const run=(...args)=>execFileSync(cli,args,{encoding:'utf8',windowsHide:true,timeout:240000,maxBuffer:8*1024*1024})
 const version=run('version').trim()
 check(/^10\./.test(version),'请使用 KiCad 10 CLI')
 mkdirSync(dir)
 write(join(dir,'.gitignore'),'*\n')
 function capture(tag,text,opens=0,save=false){
  const folder=join(dir,tag)
  const file=copy(files,text,folder)
  const drc=(name,flags)=>{
   const dest=join(folder,name+'.json')
   run('pcb','drc','--all-track-errors','--schematic-parity',...flags,...(opens?[]:['--exit-code-violations']),
     '--format','json','--output',dest,file)
   const data=json(dest)
   inspectReport(data,opens,version)
   return data
  }
  if(save)drc('saved',['--refill-zones','--save-board'])
  const report=drc('drc',save?[]:['--refill-zones'])
  log(tag+' · '+report.violations.length+' 项 DRC 记录，'+report.unconnected_items.length+' 条未连接')
  return report
 }
 capture('reference',src)
 const inputText=damageTau(src,rules).text
 check(digest(inputText)===damagedHash,'缺线输入不符')
 const drc=capture('damaged',inputText,32)
 const initial=solvePass(inputText,drc,rules)
 capture('blind',initial.output.text)
 const lengths=targets(readKiCad(src))
 write(join(dir,'targets-mm.json'),lengths)
 const tuned=tunePass(inputText,drc,rules,initial,lengths)
 capture('tuned',tuned.output.text)
 capture('reopened',tuned.output.text,0,true)
 const file=join(dir,'reopened',pcb),cam=join(dir,'cam')
 mkdirSync(cam)
 const layers=[...initial.model.order,'Edge.Cuts','F.Mask','B.Mask','F.Silkscreen','B.Silkscreen','F.Paste','B.Paste']
 run('pcb','export','gerbers','--layers',layers.join(','),'--output',cam+'/',file)
 run('pcb','export','drill','--excellon-separate-th','--output',cam+'/',file)
 const result=recheckHDI(dir)
 pinnedHardware(resolve(input))
 write(join(dir,'metrics.json'),result)
 return result
}
export function main(args){
 const [mode,input,output,cli]=args
 if(mode==='--inspect'&&args.length===2){
  console.log(JSON.stringify(layerAudit(readKiCad(read(input))),null,2))
  return
 }
 let v
 if(mode==='--run'&&[3,4].includes(args.length))v=runHDI(input,output,cli)
 else if(mode==='--replay'&&args.length===2){
  v=recheckHDI(input)
  assert.deepEqual(v,json(join(input,'metrics.json')))
 }else throw Error('用法  node examples/ten-hdi.mjs --run hardware目录 全新输出目录 [kicad-cli路径]\n      node examples/ten-hdi.mjs --replay 已完成目录\n      node examples/ten-hdi.mjs --inspect 板图.kicad_pcb')
 console.log('HOLD · '+v.opens+' → 0 条未连接，最大平面长度偏差 '+v.planar.maxInitialMm+' → '+v.planar.maxTunedMm+' mm')
 console.log('已核对 '+v.plots.tracks+' 段线、'+v.plots.viaPads+' 处孔环和 '+v.plots.drills+' 个过孔。未验证时序、电源完整性或实物。')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{main(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=1}
}
