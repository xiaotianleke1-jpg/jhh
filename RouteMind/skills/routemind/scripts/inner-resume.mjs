// Resume only the five independent sessions of an explicitly selected
// inner-bank request. Never run code or open a path supplied by a report.
import {existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,statSync} from 'node:fs'
import {basename,dirname,extname,isAbsolute,join,relative,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual as eq} from 'node:util'
import {runAgent} from './agent.mjs'
import {inspectCopy,repourCopy,repourOpenByte,repourOpenArray,project,json,write,outputBase} from './agent-host.mjs'
import {checkInnerTicket,innerPlan,verifyInner,innerPairPlan,checkPairTicket,verifyInnerPair} from './inner-bank.mjs'
import {requestTable} from './inner-pair.mjs'
import {copySchematic} from './schematic-source.mjs'
import {sha} from './copper.mjs'
import {channelTable} from './inner-targets.mjs'
import {steps,titles,captures,isPour,planKey,receipt} from './inner-progress.mjs'

const check=(v,m)=>{if(!v)throw Error(m)}
const outside=(root,target)=>{
 const rel=relative(root,target)
 return rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)
}
function fileAt(root,child,dir=false){
 const p=join(root,child)
 check(existsSync(p)&&!lstatSync(p).isSymbolicLink()&&realpathSync(p)===p&&
  (dir?statSync(p).isDirectory():statSync(p).isFile()),'记录缺失或路径异常 '+child)
 return p
}
const read=(root,name)=>json(fileAt(root,name))
const stageFiles=tag=>isPour(tag)?['repour.json']:captures.map(k=>'host-'+k+'.json')
const evidence=(dir,tag)=>isPour(tag)?read(dir,'repour.json'):
 Object.fromEntries(captures.map(k=>[k,read(dir,'host-'+k+'.json')]))
const binding=(v,name)=>check(typeof v==='string'&&/^[a-f0-9]{64}$/.test(v),'无法确认'+name+'指纹')

// Read only a continuous prefix. Ignore an unfinished final directory, but
// never skip a missing middle stage to combine unrelated native sessions.
export function recordedSteps(facts){
 check(facts.length===steps.length,'需要五个采集阶段')
 const count=facts.findIndex(t=>!t.complete)
 if(count<0)return facts.length
 check(count>0,'原板数据尚未完整保存，请从原工程重新检查')
 check(!facts.slice(count+1).some(t=>t.exists),'采集记录中间缺失，不能跨步骤拼接。请从原工程重新检查')
 return count
}
function inspectRun(path,shared){
 check(path&&existsSync(path),'未找到上次的结果目录或 selected.json')
 const input=realpathSync(path)
 const root=statSync(input).isDirectory()?input:dirname(input)
 check(input===root||basename(input)==='selected.json','请选输出目录或其中的 selected.json')
 const request=read(root,'selected.json')
 const paired=request?.action==='route-inner-pair'
 if(paired)requestTable(request)
 else check(request?.action==='route-inner-bank'&&request.confirmFixedEndpoints===true&&request.acknowledgeTiming===true&&
  typeof request.group==='string'&&(request.targets!==undefined||/^[A-Z]\/\d+(?: \+ [A-Z]\/\d+){0,3}$/.test(request.group))&&
  Array.isArray(request.avoid),'仅支持已确认的内存内层补线请求')
 binding(request.sha256,'原板');binding(request.sheets,'原理图')
 if(!paired&&request.targets!==undefined)channelTable(request.targets,request.sha256,request.group.split(' + '))
 const sealed=existsSync(join(root,'inner-checkpoint.json'))
 if(paired)check(sealed&&!shared,'联合补线需要同一板图的独立五步记录')
 const common=shared?realpathSync(shared):root
 if(shared)check(!sealed&&common===dirname(root)&&!existsSync(join(root,'source'))&&
  !existsSync(join(root,'control'))&&!existsSync(join(root,'reference')),'共用对照仅适用于旧版独立子目录')
 const record=existsSync(join(root,'report.json'))?read(root,'report.json'):null
 check(!record?.failed,'原复检已明确失败，不能当作中断继续。请先查看原报告')
 const previous=existsSync(join(root,'recheck.json'))?read(root,'recheck.json'):undefined
 if(record)check(record.source===request.sha256&&record.status==='HOLD'&&record.trial&&eq(record.trial,previous),'既有报告与复检记录不符')
 const stages=steps.map((tag,i)=>{
  const dir=join(i<3?common:root,tag),exists=existsSync(dir)
  if(exists)fileAt(dirname(dir),tag,true)
  const marker=i?'inner-complete.json':'inner-checkpoint.json'
  const markerDir=i?dir:root
  const hasMark=existsSync(join(markerDir,marker))
  check(sealed||!hasMark,'缺少本次运行的起始校验记录')
  const complete=exists&&(sealed?hasMark:stageFiles(tag).every(k=>existsSync(join(dir,k))))
  return {tag,dir,exists,complete}
 })
 const count=recordedSteps(stages)
 check(!previous||count===steps.length,'已有复检结果但缺少采集文件，拒绝补接')
 const progress=sealed?read(root,'inner-checkpoint.json'):null
 const legacy=!sealed&&(existsSync(join(root,'planned.json'))?read(root,'planned.json'):previous)
 check(sealed||legacy?.type==='route-inner-bank','缺少当时的布线方案或校验记录，请重新生成预览')
 if(legacy)checkInnerTicket(request,legacy)
 const first=stages[0].dir
 const meta=readFileSync(fileAt(first,'Review.eprj3'),'utf8')
 const key=progress?.key??planKey(request,legacy,meta)
 binding(key.candidate,'布线方案')
 check(key.version===1&&key.source===request.sha256&&key.sheets===request.sheets&&key.meta===sha(meta)&&
  key.request===sha(JSON.stringify(request)),'已确认请求或工程清单与保存时不符')
 if(previous)check(previous.hash===key.candidate&&previous.source===key.source&&previous.sheets===key.sheets,'旧结果不对应本次请求')
 let prior
 for(const part of stages.slice(0,count)){
  const {dir,tag}=part
  for(const name of stageFiles(tag))fileAt(dir,name)
  fileAt(dir,'Review.eprj3');fileAt(dir,'pcb',true);fileAt(dir,'sch',true)
  const board=fileAt(dir,join('pcb','PCB.epcb2'))
  const bytes=readFileSync(board),digest=sha(bytes)
  if(tag==='source')check(digest===key.source,'保存的输入板图已经改变')
  if(!sealed)continue
  const mark=tag==='source'?progress.first:read(dir,'inner-complete.json')
  check(eq(mark,receipt(key,tag,bytes,evidence(dir,tag),prior)),'阶段与板图、采集数据或之前的会话不符 '+tag)
  part.mark=prior=mark
 }
 return {root,common,first,stages,count,key,request,previous,legacy,meta}
}

export function progressInfo(path,shared){
 const {stages,count,key,request,previous}=inspectRun(path,shared)
 return {action:request.action,group:request.group??request.plans.map(t=>t.group).join(' + '),source:key.source,proposal:key.candidate,
  saved:steps.slice(0,count),remaining:steps.slice(count),next:titles[count]??null,
  unfinished:!!stages[count]?.exists,hasResult:!!previous,status:'HOLD'}
}

// Comparing two plans is read-only. Never resume an incomplete run or
// trust the coordinates of recheck.json alone. Replay the five captures
// against a fresh plan, including copper, lengths and manufacturing files.
export function replayInner(path,{includeOutput=false}={}){
 const {root,stages,count,key,meta,previous,request}=inspectRun(path)
 const paired=request.action==='route-inner-pair'
 check(count===steps.length&&previous?.type===request.action&&previous.status==='HOLD',
  '需要已有复检结果且五步记录完整的内层补线目录')
 const origin=project(stages[0].dir)
 check(origin.meta===meta&&origin.b.digest===key.source&&origin.schematic?.digest===key.sheets,
  '保存的原板或原理图不一致')
 let prior
 function stage(i){
  const {dir,tag,mark}=stages[i]
  const p=i?project(dir):origin
  check(p.schematic?.digest===key.sheets&&p.b.uuid===origin.b.uuid&&(isPour(tag)||p.meta===meta),
   '采集工程不一致 '+tag)
  const raw=evidence(dir,tag)
  prior=receipt(key,tag,p.src,raw,prior)
  if(mark)check(eq(mark,prior),'采集数据或会话顺序已改变 '+tag)
  p.unchanged()
  return {raw,src:p.src}
 }
 const {raw:data}=stage(0)
 const plan=paired?innerPairPlan(origin.src,data,origin.schematic,requestTable(request),request.plans[0].reviewedPlane?.layer):
  innerPlan(origin.src,data,origin.schematic,request.avoid,request.targets,request.reviewedPlane?.layer)
 if(paired)checkPairTicket(request,plan.report)
 else checkInnerTicket(request,plan.report)
 check(plan.report.hash===key.candidate,'重新规划的候选不一致，不能比较')
 if(stages[0].mark)check(eq(planKey(request,plan.report,meta),key),'复算结果与原始确认方案不符')
 function pair(i){
  const {raw,src:saved}=stage(i),{raw:last,src:isolated}=stage(i+1)
  return {raw,saved,isolated,last}
 }
 const control=pair(1),out=pair(3)
 const verify=paired?verifyInnerPair:verifyInner
 const result=verify(origin.src,data,origin.schematic,plan,control,out)
 check(eq(JSON.parse(JSON.stringify(result)),previous)&&eq(read(root,'recheck.json'),previous)&&
  eq(read(root,'selected.json'),request),'本地复算与保存的请求或复检记录不同')
 origin.unchanged()
 // Supply the exact snapshot just verified, without a second disk read.
 return {root,meta,board:origin.b,report:result,...(includeOutput?{output:{src:out.isolated,data:out.last}}:{})}
}

function cloneStage(dir,meta,text,sch){
 mkdirSync(dir)
 write(join(dir,'Review.eprj3'),meta)
 mkdirSync(join(dir,'pcb'))
 write(join(dir,'pcb','PCB.epcb2'),text)
 copySchematic(dir,sch)
}

// These adapters never expose any arbitrary command hook to the JSON
// request. Only explicit continuation may invoke our owned offline host.
export function recoverInner(path,{shared,input,out,finish=false,repour=false,log=()=>{},run}={}){
 const {first,key,stages,count,previous,request,root,common,meta,legacy}=inspectRun(path,shared)
 const full=count===steps.length
 check(full?!finish&&!repour:finish===true&&repour===true&&input,
  full?'五步采集完整，请使用 --restore 离线复算':'仍需采集，须核对原工程并明确指定 --finish --input 原工程 --repour')
 const original=realpathSync(input??first)
 const sourceRoot=statSync(original).isDirectory()?original:
  extname(original).toLowerCase()==='.epcb2'?dirname(dirname(original)):dirname(original)
 const parent=realpathSync(out?dirname(resolve(out)):outputBase())
 check([root,common,sourceRoot].every(dir=>outside(dir,parent)),'新结果必须位于原工程和原记录目录之外')
 if(out)check(!existsSync(out),'请指定尚不存在的新结果目录')
 const origin=project(original)
 check(origin.meta===meta&&origin.b.digest===key.source&&origin.schematic?.digest===key.sheets,'当前工程与原请求不符，请重新预览')
 let cursor=0,prior
 const events=[]
 function stage(tag,dir,text,sch,fresh){
  const i=cursor++
  check(tag===steps[i]&&basename(dir)===tag&&sch.digest===key.sheets,'恢复步骤或原理图不符')
  if(tag==='control'){
   // runAgent has re-planned from the input capture and validated the full
   // ticket before this callback. Compare geometry before any native action.
   const current=read(dirname(dir),'inner-checkpoint.json').key
   check(eq(current,key)||legacy===previous&&legacy&&current.candidate===key.candidate,
    '重新规划的候选与关机前不一致，请重新核实预览')
  }
  if(tag==='rebuild')check(sha(text)===key.candidate,'候选板图变化')
  const cached=i<count
  log((cached?'读取已保存记录 · ':'在新副本继续 · ')+titles[i])
  events.push({stage:tag,reused:cached})
  if(!cached){
   check(finish&&repour&&i>0,'离线复算不允许调用嘉立创')
   origin.unchanged()
   return fresh()
  }
  const part=stages[i],old=project(part.dir),pour=isPour(tag)
  check(old.schematic?.digest===key.sheets&&old.b.uuid===origin.b.uuid,'保存的原理图或板图身份不符 '+tag)
  if(!pour)check(old.meta===meta&&old.src===text,'记录与当前复算的板图不符 '+tag)
  const raw=evidence(part.dir,tag)
  prior=receipt(key,tag,old.src,raw,prior)
  if(part.mark)check(eq(prior,part.mark),'采集数据或会话顺序已改变 '+tag)
  cloneStage(dir,old.meta,old.src,old.schematic)
  old.unchanged()
  return pour?{saved:old.src,raw}:{data:raw}
 }
 const inspect=(dir,manifest,text,nets,_,cam,sch)=>{
  check(manifest===meta&&cam,'检查参数不符')
  return stage(basename(dir),dir,text,sch,()=>inspectCopy(dir,meta,text,nets,run,true,sch))
 }
 const controlRebuild=(dir,manifest,text,rats,sch,_,byGroup)=>{
  check(manifest===meta&&text===origin.src,'对照输入不符')
  return stage('control',dir,text,sch,()=>repourOpenByte(dir,meta,text,rats,sch,run,byGroup))
 }
 const arrayControl=(dir,manifest,text,rats,sch)=>{
  check(request.action==='route-inner-pair'&&manifest===meta&&text===origin.src,'联合对照输入不符')
  return stage('control',dir,text,sch,()=>repourOpenArray(dir,meta,text,rats,sch,run))
 }
 const rebuild=(dir,manifest,text,_,sch)=>{
  check(manifest===meta,'重铺输入不符')
  return stage('rebuild',dir,text,sch,()=>repourCopy(dir,meta,text,run,sch))
 }
 const formats=()=>{throw Error('内层恢复不应调用器件库修改')}
 const result=runAgent(original,{request,repour:true,out,inspect,controlRebuild,arrayControl,rebuild,formats,log,
  resume:{reused:count,expected:previous,events}})
 check(cursor===steps.length&&result.report.trial?.hash===key.candidate,'复检流程未全部完成')
 origin.unchanged()
 return result
}

export function parseRecovery(args){
 const [path,...rest]=args
 check(path&&!path.startsWith('--'),'请选择旧结果目录或 selected.json')
 const opts={}
 let mode
 while(rest.length){
  const flag=rest.shift()
  if(['--status','--restore','--finish'].includes(flag)&&!mode)mode=flag
  else if(flag==='--repour'&&!opts.repour)opts.repour=true
  else if(['--input','--shared','--out'].includes(flag)&&rest[0]&&!rest[0].startsWith('--')&&!opts[flag.slice(2)])opts[flag.slice(2)]=rest.shift()
  else throw Error('参数错误 '+flag)
 }
 mode??='--status'
 if(mode==='--status')check(!opts.input&&!opts.out&&!opts.repour,'状态检查不接受操作参数')
 if(mode==='--restore')check(!opts.repour,'离线复算不能指定重铺')
 if(mode==='--finish'){
  check(opts.input&&opts.repour,'继续复检须同时指定 --input 原工程 --repour')
  opts.finish=true
 }
 return {path,mode,opts}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const {path,mode,opts}=parseRecovery(process.argv.slice(2))
  if(mode==='--status')console.log(JSON.stringify(progressInfo(path,opts.shared)))
  else{
   const {dir,report}=recoverInner(path,{...opts,log:console.log})
   console.log('HOLD · 完成五步核验，飞线 '+report.trial.ratlines.join(' → ')+'。查看 '+join(dir,'inner-checked.html'))
  }
 }catch(e){console.error(String(e.message).slice(0,350));process.exitCode=1}
}
